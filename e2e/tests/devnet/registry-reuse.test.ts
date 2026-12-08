import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Devnet } from "@starkware-libs/starknet-privacy-sdk/testing";
import {
  createEmptyRegistry,
  type CallAndProof,
  type PrivateRegistry,
} from "@starkware-libs/starknet-privacy-sdk";
import { createE2eTestEnv, type E2eTestEnv } from "../../src/harness.js";

// Each test runs one operation to give the registry a cursor, lets bob send alice a note the
// cursor does not cover, then spends alice's whole balance from the same registry.
describe("E2E registry reuse", () => {
  let devnet: Devnet;
  let env: E2eTestEnv;

  const freshDiscovery = {
    autoRegister: true,
    autoSetup: true,
    autoDiscover: { notes: "refresh", channels: "refresh" },
  } as const;

  async function submit(callAndProof: CallAndProof) {
    await devnet.executeOutside(callAndProof);
    await env.indexer.waitForBlock(devnet.url);
  }

  async function deposit(
    sender: "alice" | "bob",
    amount: bigint,
    recipient: string,
  ) {
    const { callAndProof } = await env.transfers[sender]
      .build(freshDiscovery)
      .with(env.env.strk)
      .deposit({ amount, recipient })
      .execute();
    await submit(callAndProof);
  }

  async function aliceWithdraws(registry: PrivateRegistry, amount: bigint) {
    const { callAndProof } = await env.transfers.alice
      .build({
        autoSelectNotes: "naive",
        autoDiscover: { notes: "refresh", channels: "refresh" },
        registry,
      })
      .with(env.env.strk)
      .withdraw({ amount, recipient: env.env.alice.address })
      .surplusTo(env.env.alice.address)
      .execute();
    await submit(callAndProof);
  }

  async function aliceUnspentAmounts(): Promise<bigint[]> {
    const { notes } = await env.transfers.alice.discoverNotes();
    return (notes.get(BigInt(env.env.strk)) ?? [])
      .map((note) => note.amount)
      .sort((a, b) => Number(a - b));
  }

  beforeAll(async () => {
    devnet = new Devnet();
    env = await createE2eTestEnv(devnet);
    for (const account of [env.env.alice, env.env.bob]) {
      await account.execute({
        contractAddress: env.env.strk,
        entrypoint: "approve",
        calldata: [env.env.privacy.address, 1000n, 0n],
      });
    }
    await deposit("alice", 100n, env.env.alice.address);
    await deposit("alice", 50n, env.env.alice.address);
  });

  afterAll(async () => {
    await env?.indexer.shutdown();
    await devnet?.cleanup();
  });

  it("keeps the registry's older notes when a new sender's note arrives", async () => {
    const registry = createEmptyRegistry();
    await aliceWithdraws(registry, 30n);
    expect(await aliceUnspentAmounts()).toEqual([50n, 70n]);

    // bob has no channel to alice yet, so this note opens one the cursor has not seen
    await deposit("bob", 40n, env.env.alice.address);
    expect(await aliceUnspentAmounts()).toEqual([40n, 50n, 70n]);

    await aliceWithdraws(registry, 160n);
    expect(await aliceUnspentAmounts()).toEqual([]);
  });

  it("finds a note that arrives on a channel the registry's cursor already covers", async () => {
    await deposit("alice", 60n, env.env.alice.address);
    await deposit("bob", 10n, env.env.alice.address);
    const registry = createEmptyRegistry();
    await aliceWithdraws(registry, 30n);

    // The cursor already covers bob's channel to alice and caches its note count
    await deposit("bob", 25n, env.env.alice.address);
    const unspentAmounts = await aliceUnspentAmounts();
    expect(unspentAmounts).toContain(25n);

    const balance = unspentAmounts.reduce((sum, amount) => sum + amount, 0n);
    await aliceWithdraws(registry, balance);
    expect(await aliceUnspentAmounts()).toEqual([]);
  });
});

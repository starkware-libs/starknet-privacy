import { describe, expect, it } from "vitest";
import { createTestEnv, AUTO_ALL } from "../helpers/test-fixtures.js";
import { Witness } from "../../src/interfaces.js";
import type { ClientAction } from "../../src/internal/client-actions.js";
import { compute_note_id } from "../../src/utils/hashes.js";
import { toBigInt } from "../../src/utils/index.js";

describe("MockPoolContract", () => {
  it("compiles a UseNote of a funded note and refuses one of a zero-amount note", async () => {
    const { env, transfers, mocknet } = createTestEnv();
    const { alice } = transfers;
    const ace = toBigInt(env.ace);

    mocknet.executeOutside(await alice.build().register().execute());
    mocknet.executeOutside(
      await alice
        .build(AUTO_ALL)
        .with(env.ace)
        .deposit({ amount: 100n, recipient: env.alice.address })
        .execute()
    );

    // Place a zero-amount note right after the funded note in Alice's channel to herself.
    const { channelKey, nonce } = (await alice.discoverNotes()).notes.get(ace)![0].witness;
    env.pool.setupNote(
      env.alice.address,
      {
        id: compute_note_id(channelKey, ace, nonce + 1),
        amount: 0n,
        witness: new Witness(channelKey, nonce + 1, 0x5a17n),
        sender: env.alice.address,
      },
      ace
    );

    const useNote = (index: number): ClientAction => ({
      type: "UseNote",
      input: { channel_key: channelKey, token: ace, index },
    });
    const compile = (...clientActions: ClientAction[]) =>
      env.pool.compile_actions(env.alice.address, env.alice.privateKey, clientActions);

    const withdrawFundedNote: ClientAction = {
      type: "Withdraw",
      input: { to_addr: env.alice.address, token: ace, amount: 100n, random: 0x7a2dn },
    };
    expect(compile(useNote(nonce), withdrawFundedNote).map((action) => action.type)).toEqual([
      "UseNote",
      "Withdraw",
    ]);

    expect(() => compile(useNote(nonce + 1))).toThrow("ZERO_NOTE_AMOUNT_USAGE");
  });
});

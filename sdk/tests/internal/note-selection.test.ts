import { describe, expect, it } from "vitest";
import { createTestEnv, AUTO_ALL } from "../helpers/test-fixtures.js";
import type { ExecuteOptions, PrivateTransfersInterface } from "../../src/interfaces.js";
import { Witness } from "../../src/interfaces.js";
import { compute_note_id } from "../../src/utils/hashes.js";
import { toBigInt } from "../../src/utils/index.js";

const SELECT_ALL: ExecuteOptions = { ...AUTO_ALL, autoSelectNotes: "all" };

async function unspentAmounts(user: PrivateTransfersInterface, token: bigint): Promise<bigint[]> {
  const { notes } = await user.discoverNotes();
  return (notes.get(token) ?? []).map((note) => note.amount).sort((a, b) => Number(a - b));
}

describe("Note auto-selection", () => {
  it.each([
    ["withdraw", 95n],
    ["transfer", 95n],
    ["deposit", 115n],
  ] as const)(
    '"all" on a %s spends every note that carries value and leaves a zero-amount note unspent',
    async (operation, expectedSurplus) => {
      const { env, transfers, mocknet } = createTestEnv();
      const { alice, bob } = transfers;
      const ace = toBigInt(env.ace);

      mocknet.executeOutside(await alice.build().register().execute());
      mocknet.executeOutside(await bob.build().register().execute());
      mocknet.executeOutside(
        await alice
          .build(AUTO_ALL)
          .with(env.ace)
          .deposit({ amount: 100n, recipient: env.alice.address })
          .execute()
      );
      mocknet.executeOutside(
        await bob
          .build(AUTO_ALL)
          .with(env.ace)
          .deposit({ amount: 5n, recipient: env.alice.address })
          .execute()
      );

      // Place a zero-amount note right after Bob's note in his channel to Alice.
      const bobNote = (await alice.discoverNotes()).notes
        .get(ace)!
        .find((note) => note.amount === 5n)!;
      const { channelKey, nonce } = bobNote.witness;
      env.pool.setupNote(
        env.alice.address,
        {
          id: compute_note_id(channelKey, ace, nonce + 1),
          amount: 0n,
          witness: new Witness(channelKey, nonce + 1, 0x5a17n),
          sender: env.bob.address,
        },
        ace
      );
      expect(await unspentAmounts(alice, ace)).toEqual([0n, 5n, 100n]);

      const builder = alice.build(SELECT_ALL).surplusTo(env.alice.address).with(env.ace);
      const operations = {
        withdraw: () => builder.withdraw({ amount: 10n }),
        transfer: () => builder.transfer({ recipient: env.bob.address, amount: 10n }),
        deposit: () => builder.deposit({ amount: 10n }),
      };
      mocknet.executeOutside(await operations[operation]().execute());

      // Both funded notes merge into one surplus note; the zero-amount note is still unspent.
      expect(await unspentAmounts(alice, ace)).toEqual([0n, expectedSurplus]);
    }
  );
});

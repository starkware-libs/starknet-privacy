import { describe, expect, it, vi } from "vitest";
import { ActionCompiler } from "../../src/internal/compiler.js";
import { createEmptyRegistry, SetupRequirement } from "../../src/interfaces.js";
import type { DiscoveryProviderInterface, Note } from "../../src/interfaces.js";
import { AddressMap } from "../../src/utils/maps.js";
import { Channel } from "../../src/internal/channel.js";
import type { IncomingChannelCursor } from "../../src/internal/channel.js";

const USER_ADDRESS = 0xa11cen;
const VIEWING_KEY = 0xbeefn;
const SENDER_ADDR = 0xb0b1n;
const TOKEN_ADDR = 0xace1n;

// A provider whose note scan finds no unspent notes
function createProviderFindingNoNotes() {
  return {
    discoverNotes: vi.fn().mockResolvedValue({
      timestamp: "0xblock",
      notes: new AddressMap<Note[]>(),
      cursor: { blockId: "0xblock", incomingChannels: new AddressMap() },
    }),
    discoverChannels: vi.fn().mockResolvedValue({
      timestamp: "0xblock",
      channels: new AddressMap<Channel>([[USER_ADDRESS, new Channel(0xaa1n, 0xcc1n)]]),
    }),
    discoverRequirement: vi.fn().mockResolvedValue(SetupRequirement.Ready),
  } satisfies DiscoveryProviderInterface;
}

function registryFromAnEarlierOperation() {
  const registry = createEmptyRegistry();
  registry.notes.set(TOKEN_ADDR, [
    {
      id: "0xspent",
      amount: 100n,
      witness: { channelKey: 0xc0n, nonce: 0, r: 1n },
      sender: SENDER_ADDR,
    },
  ]);
  registry.cursor = {
    blockId: "0xoldblock",
    incomingChannels: new AddressMap<IncomingChannelCursor>([
      [
        SENDER_ADDR,
        {
          channelKey: 0xc0n,
          subchannelIdIndex: 1,
          noteIndexes: new AddressMap<number>([[TOKEN_ADDR, 1]]),
          totalNoteCounts: new AddressMap<number>([[TOKEN_ADDR, 1]]),
        },
      ],
    ]),
  };
  return registry;
}

const withdraw40 = { withdraws: [{ token: TOKEN_ADDR, amount: 40n, recipient: USER_ADDRESS }] };

describe("ActionCompiler note refresh with a reused registry", () => {
  it("scans from the first note, keeping the cursor's block for reorg detection", async () => {
    const provider = createProviderFindingNoNotes();
    const compiler = new ActionCompiler(USER_ADDRESS, VIEWING_KEY, provider);

    const registry = registryFromAnEarlierOperation();
    registry.notes.clear();

    await expect(
      compiler.compile(withdraw40, {
        registry,
        autoDiscover: { notes: "refresh" },
        autoSelectNotes: "naive",
      })
    ).rejects.toThrow(/Insufficient balance/);

    const { cursor } = provider.discoverNotes.mock.calls[0][2];
    expect(cursor.blockId).toBe("0xoldblock");
    expect(cursor.incomingChannels.size).toBe(0);
  });

  it("drops the registry notes of a token the scan finds no notes for", async () => {
    const compiler = new ActionCompiler(USER_ADDRESS, VIEWING_KEY, createProviderFindingNoNotes());
    const registry = registryFromAnEarlierOperation();

    // The registry's only note was spent elsewhere; selecting it would prove a double spend
    await expect(
      compiler.compile(withdraw40, {
        registry,
        autoDiscover: { notes: "refresh" },
        autoSelectNotes: "naive",
      })
    ).rejects.toThrow(/need 40 more \(total available: 0\)/);
    expect(registry.notes.get(TOKEN_ADDR) ?? []).toEqual([]);
  });

  it("'all' drops the registry notes of every token the scan finds no notes for", async () => {
    const compiler = new ActionCompiler(USER_ADDRESS, VIEWING_KEY, createProviderFindingNoNotes());
    const registry = registryFromAnEarlierOperation();

    await expect(
      compiler.compile(withdraw40, {
        registry,
        autoDiscover: { notes: "all" },
        autoSelectNotes: "naive",
      })
    ).rejects.toThrow(/need 40 more \(total available: 0\)/);
    expect(registry.notes.get(TOKEN_ADDR) ?? []).toEqual([]);
  });
});

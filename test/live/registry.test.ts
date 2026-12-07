import { describe, it, expect, vi, afterEach } from "vitest";
import { BsoResolver, type BsoResolveResult } from "@bitsocial/bso-resolver";
import { BSO_REGISTRY } from "../../src/runtime/shared/resolver.js";
import { createTestLog } from "../test-log.js";

const log = createTestLog();

// Reads the deployed BSIP-13 registry (see BSO_REGISTRY) through public RPCs.
// Expected records come from the BSIP-13 seed list:
// https://github.com/bitsocialnet/BSIPs/blob/master/assets/bsip-13/seed-list.json
//
// Owners can change their records, so a record's value is only asserted at
// SEEDED_BLOCK, where the registry holds exactly the seed list. Reads at head
// assert what cannot change, or only the shape of the result.

// Set BSO_LIVE_PROVIDER to run every test against that one provider, with no
// failover. This is how the README's provider table is checked.
const ONLY_PROVIDER = process.env.BSO_LIVE_PROVIDER;

// Providers that keep historical state, needed for `blockNumber` resolves.
const ARCHIVE_PROVIDERS = ONLY_PROVIDER
  ? [ONLY_PROVIDER]
  : ["https://eth.drpc.org", "https://rpc.mevblocker.io", "https://eth-pokt.nodies.app"];

// Every provider the README recommends, plus viem's default, in order of
// preference. A test passes if it passes on any one of them, so one endpoint
// being down or rate-limited does not fail the run.
const PROVIDERS = ONLY_PROVIDER
  ? [ONLY_PROVIDER]
  : [
      ...ARCHIVE_PROVIDERS,
      "https://ethereum-rpc.publicnode.com",
      "https://ethereum.publicnode.com",
      "https://1rpc.io/eth",
      "viem",
    ];

// The block of the last seeding transaction. From here on every seeded name is
// registered, and at this block every record equals the seed list.
const SEEDED_BLOCK = 26_527_641n;

const UNREGISTERED = "bso-resolver-live-test-never-registered-7f3a9c.bso";
const UNREGISTERED_NON_ASCII = "日本語-bso-resolver-live-test-7f3a9c.bso";

const RECORD_3DCG = { publicKey: "12D3KooWBRCcwxWTx23tyK7Uhqs9ViE3MnSgvWSLip2ikrWaD3c2" };
const RECORD_BLOG = { publicKey: "12D3KooWSuX9mVvLCfPa1f421Le88phwhuqMHEcW4pd6Q9uEjAcQ" };

// Per-provider budget. One pass over every provider fits inside the test timeout.
const ATTEMPT_TIMEOUT_MS = 10_000;

/** Runs `run` against each provider in turn until one passes. Every lookup of
 *  a test goes inside one `run`, so a test makes a single pass over the
 *  providers however many names it resolves. */
async function withResolver<T>(
  run: (resolver: BsoResolver) => Promise<T>,
  providers: string[] = PROVIDERS
): Promise<T> {
  let lastError: unknown;
  for (const provider of providers) {
    const resolver = new BsoResolver({ key: `bso-live-${provider}`, provider });
    // A provider that accepts the request and never answers would otherwise
    // hold the test until it times out, so the next provider is never tried.
    // destroy() rejects the pending resolves, which moves the loop on.
    const deadline = setTimeout(() => void resolver.destroy({ log }), ATTEMPT_TIMEOUT_MS);
    try {
      return await run(resolver);
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(deadline);
      await resolver.destroy({ log });
    }
  }
  throw lastError;
}

/** A resolve at head of a name whose owner may have changed its record. */
function expectResultShape(result: BsoResolveResult | undefined) {
  if (result !== undefined) {
    expect(typeof result.publicKey).toBe("string");
    expect(result.publicKey.length).toBeGreaterThan(0);
  }
}

describe(`BSIP-13 registry on ${BSO_REGISTRY.chain.name} (live)`, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("at head", () => {
    it("resolves a seeded name and a seeded subdomain", async () => {
      await withResolver(async (resolver) => {
        expectResultShape(await resolver.resolve({ log, name: "3dcg-posting.bso" }));
        expectResultShape(await resolver.resolve({ log, name: "blog.bitsocial.bso" }));
      });
    });

    it("returns undefined for an unregistered name", async () => {
      await withResolver(async (resolver) => {
        expect(await resolver.resolve({ log, name: UNREGISTERED })).toBeUndefined();
      });
    });

    it("returns undefined for an unregistered non-ASCII name", async () => {
      await withResolver(async (resolver) => {
        expect(await resolver.resolve({ log, name: UNREGISTERED_NON_ASCII })).toBeUndefined();
      });
    });

    it("resolves a burst of concurrent names in a single eth_call", async () => {
      await withResolver(async (resolver) => {
        // Restored in `finally` so a failed attempt's calls are not counted
        // against the next provider.
        const fetchSpy = vi.spyOn(globalThis, "fetch");
        try {
          const results = await Promise.all(
            [
              "3dcg-posting.bso",
              "blog.bitsocial.bso",
              "5chan.bso",
              UNREGISTERED_NON_ASCII,
              UNREGISTERED,
            ].map((name) => resolver.resolve({ log, name }))
          );

          expect(results).toHaveLength(5);
          results.slice(0, 3).forEach(expectResultShape);
          expect(results.slice(3)).toEqual([undefined, undefined]);

          const ethCalls = fetchSpy.mock.calls.filter(([, init]) =>
            String(init?.body).includes('"eth_call"')
          );
          expect(ethCalls).toHaveLength(1);
        } finally {
          fetchSpy.mockRestore();
        }
      });
    });
  });

  describe("at a blockNumber (needs a provider that keeps historical state)", () => {
    it("resolves a seeded name to its seed-list record", async () => {
      await withResolver(async (resolver) => {
        expect(
          await resolver.resolve({ log, name: "3dcg-posting.bso", blockNumber: SEEDED_BLOCK })
        ).toEqual(RECORD_3DCG);
        // A spelling that normalization would change is not resolved as the seeded name.
        await expect(
          resolver.resolve({ log, name: "3DCG-posting.bso", blockNumber: SEEDED_BLOCK })
        ).rejects.toThrow("not in normalized form");
        // A bare name is not a .bso name.
        await expect(
          resolver.resolve({ log, name: "3dcg-posting", blockNumber: SEEDED_BLOCK })
        ).rejects.toThrow("Unsupported TLD");
      }, ARCHIVE_PROVIDERS);
    });

    it("resolves a seeded subdomain, hashing every label", async () => {
      await withResolver(async (resolver) => {
        expect(
          await resolver.resolve({ log, name: "blog.bitsocial.bso", blockNumber: SEEDED_BLOCK })
        ).toEqual(RECORD_BLOG);
        // The parent was seeded with no record, so a wrong node would not
        // accidentally return the subdomain's value.
        expect(
          await resolver.resolve({ log, name: "bitsocial.bso", blockNumber: SEEDED_BLOCK })
        ).toBeUndefined();
      }, ARCHIVE_PROVIDERS);
    });

    it("returns undefined for names seeded with an empty record", async () => {
      await withResolver(async (resolver) => {
        const results = await Promise.all(
          ["5chan.bso", "rinse.bso", "bso.bso"].map((name) =>
            resolver.resolve({ log, name, blockNumber: SEEDED_BLOCK })
          )
        );
        expect(results).toEqual([undefined, undefined, undefined]);
      }, ARCHIVE_PROVIDERS);
    });

    it("returns undefined at the deployment block, before the seed", async () => {
      await withResolver(async (resolver) => {
        expect(
          await resolver.resolve({
            log,
            name: "blog.bitsocial.bso",
            blockNumber: BSO_REGISTRY.deploymentBlock,
          })
        ).toBeUndefined();
      }, ARCHIVE_PROVIDERS);
    });

    it("throws for a blockNumber before the registry was deployed", async () => {
      await withResolver(async (resolver) => {
        await expect(
          resolver.resolve({
            log,
            name: "blog.bitsocial.bso",
            blockNumber: BSO_REGISTRY.deploymentBlock - 1n,
          })
        ).rejects.toThrow(/returned no data/);
      }, ARCHIVE_PROVIDERS);
    });
  });
});

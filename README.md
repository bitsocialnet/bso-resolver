# @bitsocial/bso-resolver

Resolve `.bso` names to their `bitsocial` TXT records from the [BSIP-13](https://bsips.bitsocial.net/bsip-13#resolving-bso-names) registry.

The registry is [`0x85085e9074542F7608D6B54F1151448f0f54b011`](https://etherscan.io/address/0x85085e9074542F7608D6B54F1151448f0f54b011#code) on Ethereum mainnet, deployed at block `26527619`. The address is fixed in the package and cannot be configured, so `provider` must be an Ethereum mainnet RPC.

## Install

```bash
npm install @bitsocial/bso-resolver
```

With pkc-js, use `@pkcprotocol/pkc-js` 0.0.175 or newer: it passes the `log` that `resolve()` and `destroy()` require, and it tests a name with `normalize()` before resolving it. pkc-js 0.0.175 and later require `normalize()` of every name resolver, so they need this package at 0.3.0 or newer. Without pkc-js, also install the logger:

```bash
npm install @pkcprotocol/pkc-logger
```



## With pkc-js

If you're wiring this into [`pkc-js`](https://github.com/pkcprotocol/pkc-js), create resolver instances per provider:

```ts
import Pkc from "@pkcprotocol/pkc-js";
import { BsoResolver } from "@bitsocial/bso-resolver";

const chainProviderUrls = [
  "https://eth.drpc.org", // see "Recommended chain providers" below
  "https://mainnet.infura.io/v3/YOUR_KEY",
  "wss://mainnet.infura.io/ws/v3/YOUR_KEY",
];

const resolvers = chainProviderUrls.map((url) => new BsoResolver({
  key: `bso-${new URL(url).origin}`,
  provider: url,
}));

const pkc = await Pkc({ nameResolvers: resolvers });

// Access a resolver instance later, it should not be needed in general:
const resolver = pkc.clients.nameResolvers["bso-https://eth.drpc.org"].resolver;

// Later, when shutting down:
await pkc.destroy(); // should cascade to resolver.destroy() for each resolver
```

## Usage

`resolve()` and `destroy()` require a `log`. pkc-js passes its own; standalone, create one with [`@pkcprotocol/pkc-logger`](https://github.com/pkcprotocol/pkc-logger):

```ts
import { BsoResolver } from "@bitsocial/bso-resolver";
import Logger from "@pkcprotocol/pkc-logger";

const log = Logger({ namespace: "my-app:bso" });

// Create a resolver instance
const resolver = new BsoResolver({ key: "bso-viem", provider: "viem" });

// Check if a name can be resolved
resolver.canResolve({ name: "example.bso" }); // true
resolver.canResolve({ name: "example.com" }); // false

// Resolve a name
const record = await resolver.resolve({ name: "example.bso", log });
// BsoResolveResult | undefined

// Resolve using a custom RPC URL
const resolver2 = new BsoResolver({
  key: "bso-infura",
  provider: "https://mainnet.infura.io/v3/YOUR_KEY",
});

// Optional cancellation with AbortController
const controller = new AbortController();
const record2 = await resolver.resolve({
  name: "example.bso",
  abortSignal: controller.signal,
  log,
});

// Optional: pin resolution to a historical block for deterministic reads
// (must be at or after 26527619, the block the registry was deployed at, and the
// provider must keep state for that block: see "Recommended chain providers")
const record3 = await resolver.resolve({
  name: "example.bso",
  blockNumber: 26527641n,
  log,
});

// Clean up when done
await resolver.destroy({ log });
await resolver2.destroy({ log });
```

## Verified reads with Helios (optional)

For current `.bso` records, `HeliosBsoResolver` uses an in-process Ethereum
light client. It runs the registry call locally with proofs from the execution
RPC. The standard resolver and its entry points stay unchanged.

```bash
npm install @a16z/helios@0.12.2
```

```ts
import { HeliosBsoResolver } from "@bitsocial/bso-resolver/helios";
import Logger from "@pkcprotocol/pkc-logger";

async function lookup(checkpoint: string) {
  const log = Logger({ namespace: "my-app:bso" });
  const resolver = new HeliosBsoResolver({
    key: "bso-helios-mainnet",
    provider: "https://ethereum-rpc.publicnode.com",
    consensusRpcUrl: "https://ethereum-beacon-api.publicnode.com",
    checkpoint,
  });

  try {
    return await resolver.resolve({ name: "example.bso", log });
  } finally {
    await resolver.destroy({ log });
  }
}
```

**Supply a recent trusted checkpoint.** Get the 32-byte block root of the
first slot of a finalized Ethereum mainnet epoch from an independent source
you trust. Follow [Helios checkpoint guidance](https://github.com/a16z/helios#usage)
and refresh the root before it ages out. The resolver checks the hex format.
You are responsible for its authenticity and freshness. A root supplied by
the same untrusted service would give that service control of your starting
point. This mode uses the explicit checkpoint, with no browser storage or
automatic checkpoint discovery.

Use one resolver per execution endpoint and reuse it across lookups.
`provider` must support execution proofs and `consensusRpcUrl` must support
Beacon light-client requests. Both take HTTP(S) URLs. Use HTTPS for remote
servers. The first lookup starts sync. Sync and verification add RPC calls
and can trigger rate limits. Historical `blockNumber` reads are unsupported.
A sync error, failed verification or a 30-second transport timeout rejects
the lookup. There is no fallback to a plain RPC read. Use a distinct cache
namespace and resolver key so that ordinary cached results are never used
as verified answers.

Cancellation stops the caller waiting. A shared sync or read may continue
in WebAssembly. `destroy()` rejects pending lookups immediately and releases
the client once its running calls settle. After a timeout, new reads fail
while those calls drain. The next lookup can then start a fresh sync.

## Recommended chain providers

The following free public mainnet RPCs are the recommended defaults. Each was checked against the registry on 2026-11-30 with the live suite (`BSO_LIVE_PROVIDER=<url> npm run test:live`):

| Provider | Resolve at head | Burst in one `eth_call` | Resolve with `blockNumber` |
| --- | --- | --- | --- |
| `https://eth.drpc.org` | yes | yes | yes |
| `https://rpc.mevblocker.io` | yes | yes | yes |
| `https://eth-pokt.nodies.app` | yes | yes | yes |
| `https://ethereum.publicnode.com` | yes | yes | no |
| `https://ethereum-rpc.publicnode.com` | yes | yes | no |
| `https://1rpc.io/eth` | yes | yes | unreliable |

A resolve with `blockNumber` needs a provider that keeps the chain state at that block. The two publicnode endpoints keep only the most recent blocks: a read about 300 blocks (one hour) behind head was refused, and the resolve threw. `https://1rpc.io/eth` answered some of those reads and refused others. Use one of the first three providers for `blockNumber` resolves.

`provider: "viem"` uses the default RPC of the installed viem version, `https://ethereum.reth.rs/rpc` in viem 2.58.8. It passed the same check, including the `blockNumber` resolves.

## API

### `new BsoResolver({ key, provider, batch? })`

Creates a resolver instance with a viem client. The client is lazily initialized on the first `resolve()` call.

- **`key`** - Unique identifier for this resolver instance (e.g. `` `bso-${new URL(chainProviderUrl).origin}` `` — `origin` keeps the scheme so `https://…` and `wss://…` to the same host don't collide)
- **`provider`** - Either `"viem"` for the default public transport, or an HTTP(S) RPC URL or a Websocket RPC URL
- **`batch`** (optional) - Multicall batching of concurrent resolves. Defaults to `{ wait: 200, batchSize: 1024 }`. Pass `false` to disable, or an object to tune (see [Batching](#batching))

```ts
const resolver = new BsoResolver({
  key: "bso-viem",
  provider: "viem",
});
```

> **Caching is not handled here.** This module is a thin network wrapper. Callers (such as `pkc-js`) are responsible for caching resolution results. Every call to `resolve()` makes a fresh RPC request.

#### `resolver.resolve({ name, log, blockNumber?, abortSignal?, batch? }): Promise<BsoResolveResult | undefined>`

Resolves a `.bso` name by reading its `bitsocial` TXT record from the BSIP-13 registry: the name is hashed with the `.bso` suffix kept (`node = namehash(name)`) and looked up with the registry's `text(node, "bitsocial")`. A name with any other TLD, or with no TLD, throws.

The name must already be in normalized form (see [`normalize`](#resolvernormalize-name--string)). A spelling that normalization would change, such as `Example.bso`, `example.BSO` or a name with a soft hyphen, is not resolved as the normalized name: `resolve()` throws for it without a network request, and the error names the normalized spelling when there is one (`error.details.normalized`). Consumers compare names as exact strings, so answering for a second spelling would let one name verify under several. Test a name with `normalize()` before resolving it, the same way `canResolve()` tests the TLD.

- **`name`** - The domain name to resolve (e.g. `"example.bso"`)
- **`log`** - A `Logger` from `@pkcprotocol/pkc-logger`. pkc-js passes one tagged with the name being resolved. A failed resolve is logged at `trace` level. Logs and `error.details.provider` show only the provider's host, never the full URL (which often carries an API key). Throws `TypeError` if missing.
- **`blockNumber`** (optional) - `bigint` block number to pin the text-record read to a canonical historical block. When omitted, resolves at head (`'latest'`). Useful when independent verifiers must read the same registry state deterministically. Must be `>= 26527619`, the block the registry was deployed at. An older block reads a chain state where the registry does not exist, so the resolve throws instead of returning `undefined`. The provider must also keep state for that block: some free RPCs only serve recent blocks and reject the request, which also throws (see [Recommended chain providers](#recommended-chain-providers)).
- **`abortSignal`** (optional) - Abort signal used to cancel an in-flight resolve
- **`batch`** (optional) - Set to `false` to send just this lookup immediately, even when other calls are batched.

Returns a [`BsoResolveResult`](#return-type-bsoresolveresult), or `undefined` if not found.

`undefined` specifically means the lookup completed successfully but no `bitsocial` TXT record exists for `name`: the name is unregistered, expired or in its grace period, or it is registered but has no `bitsocial` text record set. Network/RPC failures, malformed TXT records and names that are not in normalized form throw rather than return `undefined`, so callers that need to distinguish "not found" from "lookup failed" should both `try/catch` and check for `result === undefined`.

TXT value format: `<ipnsPublicKey>[;key=value;other=value]` -> `{ publicKey, key, other }`

##### Return type: `BsoResolveResult`

```ts
interface BsoResolveResult {
  /** Required. The IPNS public key from the first segment of the
   *  `bitsocial` TXT record. */
  publicKey: string;
  /** Custom metadata from key=value segments in the TXT record.
   *  Reserved key: publicKey. */
  [key: string]: string;
}
```

> **Note:** Each `bitsocial` TXT record value points to a single identity — either a community or an author. A future revision of the format may allow both in the same record.

#### `resolver.canResolve({ name }): boolean`

Returns `true` if the name ends with `.bso` (case-insensitive).

#### `resolver.normalize({ name }): string`

Returns the one normalized spelling of a `.bso` name. `.bso` names follow [ENSIP-15](https://docs.ens.domains/ensip/15), the same normalization as ENS. Synchronous and local: no client is created and no request is made.

```js
resolver.normalize({ name: "example.bso" }); // "example.bso" (already normalized)
resolver.normalize({ name: "Example.BSO" }); // "example.bso"
resolver.normalize({ name: "ex\u00ADample.bso" }); // "example.bso" (the soft hyphen is dropped)
resolver.normalize({ name: "ex\u200Dample.bso" }); // throws: the name has no normalized spelling
```

A name is valid only when `resolver.normalize({ name }) === name`. Use the return value to tell a user which spelling to use, never to rewrite a name that is already signed. The same function is exported as `normalizeBsoName({ name })` for code that has no resolver instance.

#### `resolver.destroy({ log }): Promise<void>`

Aborts in-flight resolves, closes the WebSocket connection (if any), and releases the viem client. Idempotent — safe to call multiple times.

- **`log`** - A `Logger` from `@pkcprotocol/pkc-logger` (pkc-js passes one). A failure to close the WebSocket is logged at `error` level. Throws `TypeError` if missing.

After `destroy()`, calling `resolve()` will throw, even if the resolver was never used. Shutdown does not wait for a pending WebSocket handshake. When the connection opens it is closed unless a replacement resolver for the same provider has already claimed it.

## Batching

Concurrent `resolve()` calls on the same resolver instance are batched into a single `Multicall3.aggregate3` `eth_call` (via viem's client-level multicall batching). Public RPC endpoints rate-limit exactly the burst pattern that name resolution produces (many small `eth_call`s in a short window), so batching reduces the possibility of RPC throttling — on a production cold start it cut 63 RPC requests down to 6 with identical results.

The default is `{ wait: 200, batchSize: 1024 }`:

- **`wait`** - Milliseconds to wait for more concurrent resolves before flushing the batch. Each resolve pays up to this much extra latency, which is acceptable because name resolution is a background path whose results are cached by the caller. Same semantics as viem's `batch.multicall.wait`.
- **`batchSize`** - Maximum combined inner calldata in bytes, excluding the multicall envelope. Each registry read uses 132 bytes. The default fits seven reads and keeps requests small on public RPCs. Raise it only after checking your provider’s limits.

```ts
// Default: batch concurrent resolves within a 200ms window
new BsoResolver({ key, provider });

// Only coalesce resolves issued in the same tick (no added latency)
new BsoResolver({ key, provider, batch: { wait: 0 } });

// Disable batching: every resolve is an individual eth_call immediately
new BsoResolver({ key, provider, batch: false });

// Skip the wait just for an interactive lookup on a batched resolver
await resolver.resolve({ name: "example.bso", log, batch: false });
```

Notes:

- Resolves pinned to a `blockNumber` only batch with other resolves at the same block; resolves at different blocks are never merged.
- Each call in the batch is independent (`allowFailure: true`) — one failing name does not poison the batch.
- If the batched RPC call itself fails, all names in that batch fail together; callers like `pkc-js` fall back to the next provider per name, where they re-batch.

## Caching

This module does not cache. Every call to `resolve()` makes a fresh RPC request to the configured provider. Caching is the consumer's responsibility — `pkc-js` (the primary consumer) maintains a persistent name-resolution cache with per-call freshness control and is the right layer for that policy.

## Testing

Run `npm ci` and `npm run typecheck` on Node 22 or 24 LTS. The type test uses the published `@pkcprotocol/pkc-js@0.0.194` declarations. On the first run, npm needs registry access unless the tarball is already cached. The test verifies its SHA-512 checksum and extracts only declarations and the package manifest into a temporary directory. It never installs or runs the SDK.

Run the full test suite with:

```bash
npm test
```

Install the Playwright browser binaries used by the browser suite with:

```bash
npm run test:browser:install
```

Run the live suite, which reads the deployed registry through public RPC endpoints, with:

```bash
npm run test:live
```

It is separate from `npm test` because it depends on the network; CI runs it as its own job.

Run the browser suite on Playwright's Chromium and Firefox engines with:

```bash
npm run test:browser
```

On Linux CI or fresh machines, Playwright may also require:

```bash
npx playwright install --with-deps chromium firefox
```

## Entry Points

The package publishes separate Node and browser entry points.

- Browser-aware bundlers should resolve the root package import to the browser build automatically.
- Explicit subpaths are also available:
  - `@bitsocial/bso-resolver/browser`
  - `@bitsocial/bso-resolver/node`
  - `@bitsocial/bso-resolver/helios` (requires the optional `@a16z/helios` peer)

## Publishing to npm

Publishing is automated via `.github/workflows/publish.yml`. When `release-it` creates a GitHub release (triggered by CI on `main`), the publish workflow builds and publishes to npm with `--provenance`.

### First-time setup

1. Create the `@bitsocial` organization on [npmjs.com](https://www.npmjs.com)
2. Do an initial manual publish: `npm login && npm run build && npm publish --access public`
3. On npmjs.com, go to the package settings → Publishing access → Configure trusted publishing
4. Add: owner=`bitsocialnet`, repo=`bso-resolver`, workflow=`publish.yml`

## License

GPL-2.0-only

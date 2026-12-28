import type { Logger } from "@pkcprotocol/pkc-logger";
import {
  createPublicClient,
  createTransport,
  http,
  RpcRequestError,
  webSocket,
  type PublicClient,
  type Transport,
} from "viem";
import { mainnet } from "viem/chains";
import { namehash, normalize } from "viem/ens";

/** Host of a provider for logs and errors. The full URL often carries an API
 *  key in its path or query, which must not end up in a log buffer. */
export function providerHost(provider: string): string {
  if (provider === "viem") return provider;
  try {
    return new URL(provider).host || "<invalid provider url>";
  } catch {
    return "<invalid provider url>";
  }
}

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>`]+/gi;

/** Error summary for logs. Prefers viem's `shortMessage` (its `message` embeds
 *  the request URL), and reduces any URL left in the text to its host, since
 *  other errors (native fetch, WebSocket) may embed a URL that carries an API
 *  key. */
function errorSummary(error: unknown): string {
  let text: string;
  if (error instanceof Error) {
    const shortMessage = (error as { shortMessage?: unknown }).shortMessage;
    text = typeof shortMessage === "string" ? shortMessage : error.message;
  } else {
    text = String(error);
  }
  return text.replace(URL_IN_TEXT, (url) => providerHost(url));
}

function assertLog(log: unknown, method: string): asserts log is Logger {
  if (!log || (typeof log !== "object" && typeof log !== "function")) {
    throw new TypeError(`${method}: "log" is required`);
  }
}

/** The BSIP-13 `.bso` registry every resolver reads from, on Ethereum mainnet.
 *  A protocol-level constant, not configurable: all clients must read the same
 *  contract. */
export const BSO_REGISTRY: {
  readonly chain: typeof mainnet;
  readonly address: `0x${string}`;
  readonly deploymentBlock: bigint;
} = {
  chain: mainnet,
  address: "0x85085e9074542F7608D6B54F1151448f0f54b011",
  /** Block the registry was deployed at. A `blockNumber` below this reads a
   *  chain state where the registry does not exist yet, so the resolve throws. */
  deploymentBlock: 26_527_619n,
};

const BSO_TXT_RECORD_KEY = "bitsocial";

const registryTextAbi = [
  {
    name: "text",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "node", type: "bytes32" },
      { name: "key", type: "string" },
    ],
    outputs: [{ name: "", type: "string" }],
  },
] as const;

export interface CanResolveBsoArgs {
  name: string;
}

export interface BsoResolveResult {
  publicKey: string;
  [key: string]: string;
}

export interface BsoResolverBatchOptions {
  /** Milliseconds to wait for more concurrent resolves before flushing the
   *  batch as a single Multicall3.aggregate3 eth_call. Same semantics as
   *  viem's `batch.multicall.wait`. */
  wait?: number;
  /** Maximum calldata size (in bytes) of a batched call before it is split.
   *  Counts the inner calldata, as in viem. The registry text call uses
   *  132 bytes before the multicall envelope, so 1024 fits seven names. */
  batchSize?: number;
}

export const DEFAULT_BATCH_OPTIONS: Required<BsoResolverBatchOptions> = {
  wait: 200,
  batchSize: 1024,
};

export interface BsoResolverArgs {
  key: string;
  provider: string;
  /** Batch concurrent resolves into a single Multicall3.aggregate3 eth_call.
   *  Defaults to `DEFAULT_BATCH_OPTIONS`. Pass `false` to disable batching,
   *  or `{ wait: 0 }` to only coalesce same-tick bursts. */
  batch?: false | BsoResolverBatchOptions;
}

export interface ResolverRuntime {
  createClient(
    provider: string,
    destroySignal: AbortSignal,
    batch?: false | BsoResolverBatchOptions
  ): PublicClient;
}

export function isBsoName(name: string): boolean {
  return name.toLowerCase().endsWith(".bso");
}

/** The one spelling of a `.bso` name: ENSIP-15 normalization, the same as ENS.
 *  Returns the name unchanged when it is already normalized, and throws when
 *  the name has no normalized spelling (a disallowed character, for example).
 *  A name is valid only when `normalizeBsoName({ name }) === name`. */
export function normalizeBsoName({ name }: { name: string }): string {
  return normalize(name);
}

/** The normalized spelling of `name`, or `undefined` when it has none. */
function normalizedSpellingOf(name: string): string | undefined {
  try {
    return normalizeBsoName({ name });
  } catch {
    return undefined;
  }
}

function createAbortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(abortSignal?: AbortSignal): void {
  if (abortSignal?.aborted) {
    throw createAbortError();
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function isWebSocketUrl(url: string): boolean {
  return url.startsWith("ws://") || url.startsWith("wss://");
}

function isValidIpnsPublicKey(value: string): boolean {
  const base58Value = value.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(base58Value)) {
    return false;
  }

  if (base58Value.startsWith("12D3Koo")) {
    return base58Value.length === 52;
  }

  if (base58Value.startsWith("Qm")) {
    return base58Value.length === 46;
  }

  return false;
}

function parseBitsocialTxtRecord(record: string): BsoResolveResult {
  const segments = record.split(";").map((segment) => segment.trim());
  const firstSegment = segments[0];
  if (!firstSegment) {
    throw new Error("Invalid bitsocial TXT record: missing publicKey.");
  }

  if (!isValidIpnsPublicKey(firstSegment)) {
    throw new Error(
      "Invalid bitsocial TXT record: expected a valid IPNS public key as the first segment."
    );
  }

  const parsed: BsoResolveResult = {
    publicKey: firstSegment,
  };

  for (const segment of segments.slice(1)) {
    const separatorIndex = segment.indexOf("=");
    if (separatorIndex <= 0) {
      throw new Error(
        `Invalid bitsocial TXT record: expected "key=value" segment, received "${segment}".`
      );
    }

    const key = segment.slice(0, separatorIndex).trim();
    if (!key) {
      throw new Error("Invalid bitsocial TXT record: metadata key cannot be empty.");
    }

    if (key === "publicKey") {
      throw new Error(`Invalid bitsocial TXT record: "${key}" suffix key is not allowed.`);
    }

    const value = segment.slice(separatorIndex + 1).trim();
    parsed[key] = value;
  }

  return parsed;
}

// Takes a function rather than a promise so that an already-aborted signal
// stops the work before it starts, instead of leaving it running unobserved.
async function withAbortSignal<T>(
  start: () => Promise<T>,
  abortSignal?: AbortSignal
): Promise<T> {
  if (!abortSignal) {
    return start();
  }

  throwIfAborted(abortSignal);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    abortSignal.addEventListener("abort", onAbort, { once: true });
    // The transport can synchronously trigger cancellation during startup.
    // Always observe its eventual result, including after an early abort.
    start().then(
      (result) => {
        abortSignal.removeEventListener("abort", onAbort);
        resolve(result);
      },
      (error) => {
        abortSignal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

async function resolveWithClient({
  client,
  name,
  blockNumber,
  batch,
}: {
  client: PublicClient;
  name: string;
  blockNumber?: bigint | undefined;
  batch?: false | undefined;
}): Promise<BsoResolveResult | undefined> {
  if (!isBsoName(name)) {
    throw new Error(`Unsupported TLD in "${name}". Only .bso names are supported.`);
  }

  // A spelling that normalization would change is not the name. Resolving it
  // as the normalized name would let one name verify under many spellings,
  // while every consumer compares names as exact strings. Callers test the
  // spelling with normalize() first, as they test the TLD with canResolve().
  const normalized = normalizedSpellingOf(name);
  if (normalized !== name) {
    const error = new Error(
      `${JSON.stringify(name)} is not in normalized form` +
        (normalized === undefined ? "." : `. Its normalized spelling is ${JSON.stringify(normalized)}.`)
    );
    (error as any).details = { name, normalized };
    throw error;
  }

  // The node is the namehash of the normalized name with the .bso suffix kept.
  const node = namehash(normalized);

  try {
    const record = await client.readContract({
      address: BSO_REGISTRY.address,
      abi: registryTextAbi,
      functionName: "text",
      args: [node, BSO_TXT_RECORD_KEY],
      // viem forwards the extra call options to call(). Keep this local to
      // the request so concurrent background lookups retain their scheduler.
      ...(batch === false ? { batch: false } : {}),
      ...(blockNumber !== undefined ? { blockNumber } : {}),
    });

    // The registry returns an empty string for names with no record, which
    // covers unregistered, expired and grace-period names.
    if (!record) {
      return undefined;
    }

    return parseBitsocialTxtRecord(record);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    if (error instanceof Error) {
      (error as any).details = {
        name,
        normalized,
        node,
        blockNumber,
        chain: BSO_REGISTRY.chain.name,
        registryAddress: BSO_REGISTRY.address,
      };
    }
    throw error;
  }
}

// viem coalesces same-URL dials in one batch, even across a destroy and
// immediate recreation. The first live request claims that client. A late
// cleanup must neither close a replacement's socket nor open one of its own.
const claimedSockets = new WeakSet<object>();
function createWebSocketTransport(url: string, destroySignal: AbortSignal): Transport<"webSocket"> {
  const transport = webSocket(url, { reconnect: false });
  return (params) => {
    const { config, value } = transport(params);
    const getClient = () => value!.getRpcClient();
    let connecting: ReturnType<typeof getClient> | undefined;
    let active: Awaited<ReturnType<typeof getClient>> | undefined;

    return createTransport(
      {
        ...config,
        request: (async ({ method, params }) => {
          throwIfAborted(destroySignal);
          // A separate handshake can overwrite viem's URL cache. Keep using
          // this resolver's own live socket until it actually disconnects.
          if (!active || active.socket.readyState !== active.socket.OPEN) {
            const pending = (connecting ??= getClient());
            try {
              const client = await pending;
              throwIfAborted(destroySignal);
              claimedSockets.add(client);
              active = client;
            } finally {
              if (connecting === pending) connecting = undefined;
            }
          }
          const body = { method, params };
          const { error, result } = await active.requestAsync({ body, timeout: config.timeout });
          if (error) throw new RpcRequestError({ body, error, url });
          return result;
        }) as typeof config.request,
      },
      {
        ...value,
        async closeResolverSocket() {
          if (!connecting) {
            active?.close();
            return;
          }
          const client = await connecting;
          // Let every promise in viem's connection batch deliver this handle
          // before closing an unclaimed dial. destroy() never waits on it.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          if (!claimedSockets.has(client)) {
            claimedSockets.add(client);
            client.close();
          }
        },
      }
    );
  };
}

class ResolverRuntimeImpl implements ResolverRuntime {
  createClient(
    provider: string,
    destroySignal: AbortSignal,
    batch?: false | BsoResolverBatchOptions
  ): PublicClient {
    const url = provider === "viem" ? undefined : provider;
    let transport;

    if (url && isWebSocketUrl(url)) {
      transport = createWebSocketTransport(url, destroySignal);
    } else {
      // viem 2.58.10 combines this signal with its per-request timeout.
      transport = http(url, { fetchOptions: { signal: destroySignal } });
    }

    return createPublicClient({
      chain: BSO_REGISTRY.chain,
      transport,
      ...(batch === false
        ? {}
        : { batch: { multicall: { ...DEFAULT_BATCH_OPTIONS, ...batch } } }),
    });
  }
}

export function createResolverRuntime(): ResolverRuntime {
  return new ResolverRuntimeImpl();
}

export function canResolveBso({ name }: CanResolveBsoArgs): boolean {
  return isBsoName(name);
}

export abstract class BaseBsoResolver {
  readonly key: string;
  readonly provider: string;

  private readonly runtime: ResolverRuntime;
  private readonly batch: false | BsoResolverBatchOptions | undefined;
  private readonly _destroyController = new AbortController();
  private _client: PublicClient | null = null;
  private _destroyed = false;

  protected constructor({ key, provider, batch }: BsoResolverArgs, runtime: ResolverRuntime) {
    this.key = key;
    this.provider = provider;
    this.batch = batch;
    this.runtime = runtime;
  }

  canResolve({ name }: CanResolveBsoArgs): boolean {
    return canResolveBso({ name });
  }

  /** The normalized spelling of a `.bso` name. Synchronous and local: no
   *  client, no network. See `normalizeBsoName`. */
  normalize({ name }: { name: string }): string {
    return normalizeBsoName({ name });
  }

  async resolve({
    name,
    blockNumber,
    abortSignal,
    batch,
    log,
  }: {
    name: string;
    blockNumber?: bigint;
    abortSignal?: AbortSignal;
    /** Send this lookup immediately, leaving concurrent calls batched. */
    batch?: false;
    log: Logger;
  }): Promise<BsoResolveResult | undefined> {
    assertLog(log, "resolve()");
    if (this._destroyed) {
      throw new Error("Cannot resolve after destroy() has been called.");
    }

    throwIfAborted(abortSignal);
    if (!this._client) {
      this._client = this.runtime.createClient(
        this.provider,
        this._destroyController.signal,
        this.batch
      );
    }

    const combinedSignal = abortSignal
      ? AbortSignal.any([this._destroyController.signal, abortSignal])
      : this._destroyController.signal;

    try {
      return await withAbortSignal(
        () => resolveWithClient({ client: this._client!, name, blockNumber, batch }),
        combinedSignal
      );
    } catch (error) {
      if (error instanceof Error && (error as any).details) {
        (error as any).details.provider = providerHost(this.provider);
      }
      log.trace(
        `Failed to resolve "${name}" with provider "${providerHost(this.provider)}": ${errorSummary(error)}`
      );
      throw error;
    }
  }

  async destroy(opts: { log: Logger }): Promise<void> {
    const log = opts?.log;
    assertLog(log, "destroy()");
    if (this._destroyed) return;
    this._destroyed = true;

    // Abort all in-flight resolves and cancel HTTP fetches via transport signal
    this._destroyController.abort();

    // A provider can stay silent during connect. Close that socket as soon as
    // it opens, without blocking destroy() or letting a retry send on it.
    const transport = this._client?.transport;
    if (
      transport?.type === "webSocket" &&
      "closeResolverSocket" in transport &&
      typeof transport.closeResolverSocket === "function"
    ) {
      void transport.closeResolverSocket().catch((error: unknown) => {
        log.error(
          `Failed to close WebSocket for provider "${providerHost(this.provider)}": ${errorSummary(error)}`
        );
      });
    }
    this._client = null;
  }
}

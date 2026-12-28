import { createHeliosProvider, type HeliosProvider } from "@a16z/helios";
import { createPublicClient, custom } from "viem";
import {
  BaseBsoResolver,
  BSO_REGISTRY,
  DEFAULT_BATCH_OPTIONS,
  type BsoResolverArgs,
  type ResolverRuntime,
} from "./runtime/shared/resolver.js";

export interface HeliosBsoResolverArgs extends BsoResolverArgs {
  /** Ethereum mainnet Beacon REST API with light-client support. */
  consensusRpcUrl: string;
  /** Recent, independently trusted finalized epoch boundary block root. */
  checkpoint: string;
}

function checkRpc(value: string, field: string) {
  try {
    const { protocol } = new URL(value);
    if (protocol === "http:" || protocol === "https:") return;
  } catch {
    // Native errors may carry the full URL.
  }
  throw new Error(`Helios requires an HTTP(S) URL for ${field}.`);
}

// Helios 0.12.2 must not free a WASM client during waitSynced() or a read.
// Stop accepting work immediately on destroy or timeout, but only release
// the provider once every outstanding WASM promise has settled.
function lightRuntime({ consensusRpcUrl, checkpoint }: HeliosBsoResolverArgs): ResolverRuntime {
  return {
    createClient(provider, signal, batch) {
      let instance: HeliosProvider | undefined;
      let ready: Promise<void> | undefined;
      let active = 0;
      let retiring = false;

      const releaseIfIdle = () => {
        if (active || (!signal.aborted && !retiring)) return;
        const client = instance;
        instance = undefined;
        ready = undefined;
        retiring = false;
        // Never propagate SDK error strings. They can include RPC credentials.
        void client?.shutdown().catch(() => {});
      };
      signal.addEventListener("abort", releaseIfIdle, { once: true });

      const start = async () => {
        try {
          instance = await createHeliosProvider(
            {
              network: "mainnet",
              executionRpc: provider,
              consensusRpc: consensusRpcUrl,
              checkpoint,
              dbType: "config",
            },
            "ethereum"
          );
          if (!signal.aborted && !retiring) await instance.waitSynced();
        } catch {
          retiring = true;
          throw new Error("Helios could not sync with the trusted checkpoint.");
        }
      };

      const read = async (params: unknown[]) => {
        active++;
        try {
          await (ready ??= start());
          if (signal.aborted || retiring || !instance) throw new Error("Helios is stopping.");
          try {
            return await instance.request({ method: "eth_call", params });
          } catch {
            throw new Error("Helios could not verify the registry read.");
          }
        } finally {
          active--;
          releaseIfIdle();
        }
      };

      const transport = custom(
        {
          async request({ method, params }: { method: string; params: unknown[] }) {
            if (method !== "eth_call" || params[1] !== "latest") {
              throw new Error("Helios only supports current registry reads.");
            }
            if (signal.aborted || retiring) throw new Error("Helios is stopping.");
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              return await Promise.race([
                read(params),
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => {
                    retiring = true;
                    reject(new Error("Helios registry read timed out."));
                  }, 30_000);
                }),
              ]);
            } finally {
              clearTimeout(timer);
            }
          },
        },
        { retryCount: 0 }
      );
      return createPublicClient({
        chain: BSO_REGISTRY.chain,
        ccipRead: false,
        transport,
        ...(batch === false
          ? {}
          : { batch: { multicall: { ...DEFAULT_BATCH_OPTIONS, ...batch } } }),
      });
    },
  };
}

/** Opt in explicitly. The standard resolver never loads Helios. */
export class HeliosBsoResolver extends BaseBsoResolver {
  constructor(args: HeliosBsoResolverArgs) {
    checkRpc(args.provider, "provider");
    checkRpc(args.consensusRpcUrl, "consensusRpcUrl");
    if (
      typeof args.checkpoint !== "string" ||
      !/^0x[0-9a-fA-F]{64}$/.test(args.checkpoint) ||
      /^0x0+$/.test(args.checkpoint)
    ) {
      throw new Error("Helios requires a trusted 32-byte checkpoint.");
    }
    super(args, lightRuntime(args));
  }
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters } from "viem";
import { HeliosBsoResolver } from "../../src/helios.js";
import { createTestLog } from "../test-log.js";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@a16z/helios", () => ({ createHeliosProvider: create }));

const key = "12D3KooWN5rLmRJ8fWMwTtkDN7w2RgPPGRM4mtWTnfbjpi1Sh7zR";
const text = (value: string) => encodeAbiParameters([{ type: "string" }], [value]);
const opts = {
  key: "verified",
  provider: "https://execution.test/secret-a",
  consensusRpcUrl: "https://consensus.test/secret-b",
  checkpoint: "0x" + "31".repeat(32),
  batch: false,
} as const;
const log = createTestLog();
const query = { name: "test.bso", log };
function fixture() {
  const instance = {
    waitSynced: vi.fn(async () => {}),
    request: vi.fn(async () => text(key)),
    shutdown: vi.fn(async () => {}),
  };
  create.mockResolvedValue(instance);
  return instance;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("opt-in Helios transport", () => {
  it.each([
    { provider: "viem" },
    { provider: "wss://execution.test" },
    { consensusRpcUrl: "" },
    { consensusRpcUrl: "file:///local" },
    { checkpoint: undefined },
    { checkpoint: "0x" + "a".repeat(63) },
    { checkpoint: "0x" + "00".repeat(32) },
    { checkpoint: "0x" + "gg".repeat(32) },
  ])("rejects incomplete or invalid settings before loading a provider (%o)", (change) => {
    expect(() => new HeliosBsoResolver({ ...opts, ...change } as typeof opts)).toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it("does not sync for a bad name, a historical read or an already aborted request", async () => {
    const resolver = new HeliosBsoResolver(opts);
    await expect(resolver.resolve({ ...query, name: "WRONG.bso" })).rejects.toThrow();
    await expect(resolver.resolve({ ...query, blockNumber: 26_527_650n })).rejects.toThrow();
    await expect(
      resolver.resolve({ ...query, abortSignal: AbortSignal.abort() })
    ).rejects.toThrow();
    await resolver.destroy({ log });
    expect(create).not.toHaveBeenCalled();
  });

  it("shares one verified mainnet sync and keeps the normal parsing and empty-record behavior", async () => {
    const sync = Promise.withResolvers<void>();
    const instance = fixture();
    instance.waitSynced.mockReturnValueOnce(sync.promise);
    const resolver = new HeliosBsoResolver(opts);
    const a = resolver.resolve(query);
    const b = resolver.resolve({ ...query, name: "second.bso" });
    await vi.waitFor(() => expect(instance.waitSynced).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledExactlyOnceWith(
      {
        network: "mainnet",
        executionRpc: opts.provider,
        consensusRpc: opts.consensusRpcUrl,
        checkpoint: opts.checkpoint,
        dbType: "config",
      },
      "ethereum"
    );
    expect(instance.request).not.toHaveBeenCalled();
    sync.resolve();
    expect(await Promise.all([a, b])).toEqual([{ publicKey: key }, { publicKey: key }]);
    expect(instance.request).toHaveBeenCalledTimes(2);
    expect(instance.request).toHaveBeenCalledWith(expect.objectContaining({ method: "eth_call" }));
    instance.request.mockResolvedValueOnce(text(""));
    await expect(resolver.resolve(query)).resolves.toBeUndefined();
    await resolver.destroy({ log });
    expect(instance.shutdown).toHaveBeenCalledOnce();
  });

  it("does not free a provider during sync or send a late read after destroy", async () => {
    const sync = Promise.withResolvers<void>();
    const instance = fixture();
    instance.waitSynced.mockReturnValueOnce(sync.promise);
    const resolver = new HeliosBsoResolver(opts);
    const pending = resolver.resolve(query);
    await vi.waitFor(() => expect(instance.waitSynced).toHaveBeenCalledOnce());
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await resolver.destroy({ log });
    await rejected;
    await resolver.destroy({ log });
    expect(instance.shutdown).not.toHaveBeenCalled();
    sync.resolve();
    await vi.waitFor(() => expect(instance.shutdown).toHaveBeenCalledOnce());
    expect(instance.request).not.toHaveBeenCalled();
  });

  it("retires a late creation without starting sync", async () => {
    const instance = fixture();
    const creating = Promise.withResolvers<typeof instance>();
    create.mockReturnValueOnce(creating.promise);
    const resolver = new HeliosBsoResolver(opts);
    const pending = resolver.resolve(query);
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await resolver.destroy({ log });
    await rejected;
    creating.resolve(instance);
    await vi.waitFor(() => expect(instance.shutdown).toHaveBeenCalledOnce());
    expect(instance.waitSynced).not.toHaveBeenCalled();
    expect(instance.request).not.toHaveBeenCalled();
  });

  it("waits for the last outstanding WASM read even if another caller cancelled", async () => {
    const first = Promise.withResolvers<ReturnType<typeof text>>();
    const second = Promise.withResolvers<ReturnType<typeof text>>();
    const instance = fixture();
    instance.request.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const resolver = new HeliosBsoResolver(opts);
    const controller = new AbortController();
    const a = resolver.resolve({ ...query, abortSignal: controller.signal });
    const b = resolver.resolve({ ...query, name: "other.bso" });
    await vi.waitFor(() => expect(instance.request).toHaveBeenCalledTimes(2));
    controller.abort();
    await expect(a).rejects.toMatchObject({ name: "AbortError" });
    second.resolve(text(key));
    await expect(b).resolves.toEqual({ publicKey: key });
    await resolver.destroy({ log });
    expect(instance.shutdown).not.toHaveBeenCalled();
    first.reject(new Error("network disconnected"));
    await vi.waitFor(() => expect(instance.shutdown).toHaveBeenCalledOnce());
  });

  it("bounds a stalled sync and retries only after cleanup", async () => {
    vi.useFakeTimers();
    const stalled = Promise.withResolvers<void>();
    const instance = fixture();
    instance.waitSynced.mockReturnValueOnce(stalled.promise);
    const resolver = new HeliosBsoResolver(opts);
    const stuck = expect(resolver.resolve(query)).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(30_001);
    await stuck;
    await expect(resolver.resolve(query)).rejects.toThrow(/stopping/);
    expect(create).toHaveBeenCalledOnce();
    expect(instance.shutdown).not.toHaveBeenCalled();
    stalled.resolve();
    await vi.advanceTimersByTimeAsync(1);
    expect(instance.request).not.toHaveBeenCalled();
    expect(instance.shutdown).toHaveBeenCalledOnce();
    fixture();
    await expect(resolver.resolve(query)).resolves.toEqual({ publicKey: key });
    expect(create).toHaveBeenCalledTimes(2);
    await resolver.destroy({ log });
  });

  it("does not fall back or expose either endpoint on sync or proof errors, and can retry", async () => {
    const raw = vi.fn();
    vi.stubGlobal("fetch", raw);
    const failed = fixture();
    failed.waitSynced.mockRejectedValueOnce(new Error(opts.consensusRpcUrl));
    const resolver = new HeliosBsoResolver(opts);
    await expect(resolver.resolve(query)).rejects.toThrow(/Helios/);
    expect(failed.shutdown).toHaveBeenCalledOnce();
    const ok = fixture();
    ok.request.mockRejectedValueOnce(new Error(opts.provider));
    await expect(resolver.resolve(query)).rejects.toThrow(/Helios/);
    await expect(resolver.resolve(query)).resolves.toEqual({ publicKey: key });
    expect(raw).not.toHaveBeenCalled();
    expect(JSON.stringify(log.trace.mock.calls)).not.toContain("secret-");
    await resolver.destroy({ log });
  });
});

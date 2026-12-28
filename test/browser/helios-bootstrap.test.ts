import { HeliosBsoResolver } from "@bitsocial/bso-resolver/helios";
import { expect, it, vi } from "vitest";
import { createTestLog } from "../test-log.js";

// Exercise the optional peer's real WASM build, never a public network.
it("a failed bootstrap in a browser stays on the configured consensus endpoint", async () => {
  const nativeFetch = globalThis.fetch;
  const attempts: URL[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.protocol === "data:" || url.origin === location.origin) return nativeFetch(input, init);
    attempts.push(url);
    const response = new Response("offline", { status: 503 });
    return Object.defineProperty(response, "url", { value: url.href });
  });
  const log = createTestLog();
  const checkpoint = "0x" + "91".repeat(32);
  const resolver = new HeliosBsoResolver({
    key: "browser",
    provider: "https://rpc.invalid",
    consensusRpcUrl: "https://beacon.invalid",
    checkpoint,
    batch: false,
  });
  try {
    await expect(resolver.resolve({ name: "test.bso", log })).rejects.toThrow(/Helios/);
    expect(attempts.length).toBeGreaterThan(0);
    for (const url of attempts) {
      expect(url.host).toBe("beacon.invalid");
      expect(url.pathname).toBe("/eth/v1/beacon/light_client/bootstrap/" + checkpoint);
    }
  } finally {
    await resolver.destroy({ log });
    vi.unstubAllGlobals();
  }
});

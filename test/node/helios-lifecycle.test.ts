import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { HeliosProvider } from "@a16z/helios";
import { HeliosBsoResolver } from "@bitsocial/bso-resolver/helios";
import { expect, it, vi } from "vitest";
import { createTestLog } from "../test-log.js";

// Use the published WASM and stop at a real, pending bootstrap request.
// Calling shutdown() before waitSynced() settles can crash Node in 0.12.2.
it("aborts the caller before releasing a syncing Helios client", async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const server = createServer(async (_req, response) => {
    started.resolve();
    await finish.promise;
    response.writeHead(503).end("offline");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const shutdown = vi.spyOn(HeliosProvider.prototype, "shutdown");
  const log = createTestLog();
  const resolver = new HeliosBsoResolver({
    key: "test",
    provider: url,
    consensusRpcUrl: url,
    checkpoint: "0x" + "91".repeat(32),
    batch: false,
  });
  try {
    const pending = resolver.resolve({ name: "test.bso", log });
    await Promise.race([started.promise, pending]);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await resolver.destroy({ log });
    await rejected;
    expect(shutdown).not.toHaveBeenCalled();
    finish.resolve();
    await vi.waitFor(() => expect(shutdown).toHaveBeenCalledOnce(), { timeout: 5000 });
    await shutdown.mock.results[0]!.value;
  } finally {
    finish.resolve();
    await resolver.destroy({ log });
    shutdown.mockRestore();
    server.close();
    server.closeAllConnections();
  }
});

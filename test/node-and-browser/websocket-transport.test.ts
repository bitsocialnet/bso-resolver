import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { encodeFunctionResult, type Hex } from "viem";
import { BsoResolver } from "@bitsocial/bso-resolver";
import { createTestLog } from "../test-log.js";

const log = createTestLog();

// Uses the real viem client against a fake platform WebSocket (viem loads it
// through isows, which picks up the global WebSocket on first use), so tests
// can drive connects, server-side closes and destroy() deterministically.

const VALID_PUBLIC_KEY = "12D3KooWN5rLmRJ8fWMwTtkDN7w2RgPPGRM4mtWTnfbjpi1Sh7zR";

const textResolverAbi = [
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

function encodeRegistryResult(txtValue: string): Hex {
  return encodeFunctionResult({
    abi: textResolverAbi,
    functionName: "text",
    result: txtValue,
  });
}

class FakeWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  /** Every socket created, in order. */
  static instances: FakeWebSocket[] = [];
  /** New sockets open on their own; when false they stay connecting until open(). */
  static autoOpen = true;
  /** eth_call requests get an answer; when false they stay pending. */
  static answer = true;

  readyState: number = FakeWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly ethCalls: { id: number; method: string }[] = [];

  constructor(readonly url: string) {
    super();
    FakeWebSocket.instances.push(this);
    if (FakeWebSocket.autoOpen) {
      setTimeout(() => this.open(), 0);
    }
  }

  open(): void {
    if (this.readyState !== FakeWebSocket.CONNECTING) return;
    this.readyState = FakeWebSocket.OPEN;
    this.emit(new Event("open"));
  }

  send(data: string): void {
    const body = JSON.parse(data);
    if (body.method !== "eth_call") return; // keep-alive pings
    this.ethCalls.push(body);
    if (!FakeWebSocket.answer) return;

    const response = JSON.stringify({
      jsonrpc: "2.0",
      id: body.id,
      result: encodeRegistryResult(VALID_PUBLIC_KEY),
    });
    setTimeout(() => {
      if (this.readyState !== FakeWebSocket.OPEN) return;
      this.emit(Object.assign(new Event("message"), { data: response }));
    }, 0);
  }

  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.emit(new Event("close"));
  }

  /** The server or the network closes the connection. */
  drop(): void {
    this.close();
  }

  private emit(event: Event): void {
    this.dispatchEvent(event);
    if (event.type === "open") this.onopen?.(event);
  }
}

// viem caches socket clients per URL, so each test uses its own provider URL.
let urlCounter = 0;
function uniqueProvider(): string {
  urlCounter += 1;
  return `wss://rpc-${urlCounter}.ws.test`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("BsoResolver WebSocket transport (real viem client)", () => {
  beforeAll(() => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    FakeWebSocket.instances = [];
    FakeWebSocket.autoOpen = true;
    FakeWebSocket.answer = true;
  });

  it("resolves over a WebSocket and closes it on destroy()", async () => {
    const resolver = new BsoResolver({ key: "bso-ws", provider: uniqueProvider(), batch: false });

    await expect(resolver.resolve({ log, name: "example.bso" })).resolves.toEqual({
      publicKey: VALID_PUBLIC_KEY,
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
    const [socket] = FakeWebSocket.instances;
    expect(socket!.ethCalls).toHaveLength(1);

    await resolver.destroy({ log });

    await vi.waitFor(() => expect(socket!.readyState).toBe(FakeWebSocket.CLOSED));
  });

  it("destroy() completes when closing the socket throws", async () => {
    const resolver = new BsoResolver({ key: "bso-ws", provider: uniqueProvider(), batch: false });
    await resolver.resolve({ log, name: "example.bso" });
    const [socket] = FakeWebSocket.instances;
    socket!.close = () => {
      throw new Error("close failed");
    };

    await expect(resolver.destroy({ log })).resolves.toBeUndefined();
    await expect(
      resolver.resolve({ log, name: "example.bso" })
    ).rejects.toThrow("Cannot resolve after destroy() has been called.");
  });

  it("destroy() during an in-flight request does not open another socket", async () => {
    vi.useFakeTimers();
    FakeWebSocket.answer = false;
    const resolver = new BsoResolver({ key: "bso-ws", provider: uniqueProvider(), batch: false });

    const pending = resolver.resolve({ log, name: "example.bso" });
    await vi.waitFor(() => expect(FakeWebSocket.instances[0]?.ethCalls).toHaveLength(1));

    await resolver.destroy({ log });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    // Drive the retry backoff and each queued connection attempt.
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0]!.readyState).toBe(FakeWebSocket.CLOSED);
  });

  it("destroy() inside the batch window opens no socket and sends nothing", async () => {
    vi.useFakeTimers();
    const resolver = new BsoResolver({
      key: "bso-ws",
      provider: uniqueProvider(),
      batch: { wait: 100 },
    });

    const pending = resolver.resolve({ log, name: "example.bso" });
    await resolver.destroy({ log });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    // Flush the batch and the following zero-delay connection queue.
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it("destroy() does not wait for a connect in progress, and closes that socket once it opens", async () => {
    FakeWebSocket.autoOpen = false;
    const resolver = new BsoResolver({ key: "bso-ws", provider: uniqueProvider(), batch: false });

    const pending = resolver.resolve({ log, name: "example.bso" });
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));

    const outcome = await Promise.race([
      resolver.destroy({ log }).then(() => "destroyed"),
      sleep(500).then(() => "still waiting"),
    ]);
    expect(outcome).toBe("destroyed");
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const [socket] = FakeWebSocket.instances;
    socket!.open();
    await vi.waitFor(() => expect(socket!.readyState).toBe(FakeWebSocket.CLOSED));
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(socket!.ethCalls).toHaveLength(0);
  });

  it("keeps the replacement socket when a destroyed resolver's dial opens late", async () => {
    const provider = uniqueProvider();
    FakeWebSocket.autoOpen = false;
    const first = new BsoResolver({ key: "first", provider, batch: false });
    const pending = first.resolve({ log, name: "a.bso" });
    await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
    await first.destroy({ log });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    FakeWebSocket.autoOpen = true;
    const second = new BsoResolver({ key: "second", provider, batch: false });
    await second.resolve({ log, name: "b.bso" });
    const [late, current] = FakeWebSocket.instances;
    late!.open();
    await vi.waitFor(() => expect(late!.readyState).toBe(FakeWebSocket.CLOSED));
    await second.resolve({ log, name: "c.bso" });
    await second.destroy({ log });

    expect(current!.readyState).toBe(FakeWebSocket.CLOSED);
    expect(current!.ethCalls).toHaveLength(2);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("lets a replacement claim the same queued viem connection without a retry", async () => {
    vi.useFakeTimers();
    const provider = uniqueProvider();
    const first = new BsoResolver({ key: "first", provider, batch: false });
    const pending = first.resolve({ log, name: "a.bso" });
    // The connection batch is queued, but its zero-delay timer has not run yet.
    await first.destroy({ log });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeWebSocket.instances).toHaveLength(0);

    const second = new BsoResolver({ key: "second", provider, batch: false });
    const result = second.resolve({ log, name: "b.bso" });
    // Browser module loading is independent of the fake clock. Wait for
    // viem to finish importing isows and send before driving the response.
    await vi.waitFor(() =>
      expect(FakeWebSocket.instances.some((socket) => socket.ethCalls.length > 0)).toBe(true)
    );
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toEqual({ publicKey: VALID_PUBLIC_KEY });
    await second.destroy({ log });
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0]!.ethCalls).toHaveLength(1);
    expect(FakeWebSocket.instances[0]!.readyState).toBe(FakeWebSocket.CLOSED);
  });

  it("reconnects once for concurrent requests after a dropped socket", async () => {
    const resolver = new BsoResolver({ key: "bso-ws", provider: uniqueProvider(), batch: false });
    await resolver.resolve({ log, name: "a.bso" });
    FakeWebSocket.instances[0]!.drop();
    const results = await Promise.all(["b.bso", "c.bso"].map((name) =>
      resolver.resolve({ log, name })
    ));
    expect(results).toEqual([{ publicKey: VALID_PUBLIC_KEY }, { publicKey: VALID_PUBLIC_KEY }]);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[1]!.ethCalls).toHaveLength(2);
    await resolver.destroy({ log });
    await vi.waitFor(() =>
      expect(FakeWebSocket.instances[1]!.readyState).toBe(FakeWebSocket.CLOSED)
    );
  });

  it("opens a new socket on the next resolve after the server closes the connection", async () => {
    const resolver = new BsoResolver({ key: "bso-ws", provider: uniqueProvider(), batch: false });
    await expect(resolver.resolve({ log, name: "a.bso" })).resolves.toEqual({
      publicKey: VALID_PUBLIC_KEY,
    });

    FakeWebSocket.instances[0]!.drop();

    await expect(resolver.resolve({ log, name: "b.bso" })).resolves.toEqual({
      publicKey: VALID_PUBLIC_KEY,
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[1]!.ethCalls).toHaveLength(1);

    await resolver.destroy({ log });
    await vi.waitFor(() =>
      expect(FakeWebSocket.instances[1]!.readyState).toBe(FakeWebSocket.CLOSED)
    );
  });
});

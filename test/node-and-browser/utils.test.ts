import { describe, it, expect } from "vitest";
import { namehash, normalize } from "viem/ens";
import {
  BSO_REGISTRY,
  isBsoName,
  canResolveBso,
  normalizeBsoName,
} from "../../src/runtime/shared/resolver.js";
import { BsoResolver } from "../../src/index.js";

describe("isBsoName", () => {
  it("returns true for .bso names", () => {
    expect(isBsoName("example.bso")).toBe(true);
    expect(isBsoName("sub.example.bso")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isBsoName("example.BSO")).toBe(true);
    expect(isBsoName("example.Bso")).toBe(true);
  });

  it("returns false for other TLDs", () => {
    expect(isBsoName("example.eth")).toBe(false);
    expect(isBsoName("example.com")).toBe(false);
    expect(isBsoName("example.sol")).toBe(false);
    expect(isBsoName("bso.example.eth")).toBe(false);
  });

  it("returns false for strings without a dot", () => {
    expect(isBsoName("example")).toBe(false);
    expect(isBsoName("bso")).toBe(false);
  });
});

describe("canResolveBso", () => {
  it("returns true for .bso names", () => {
    expect(canResolveBso({ name: "example.bso" })).toBe(true);
  });

  it("returns false for other names", () => {
    expect(canResolveBso({ name: "example.eth" })).toBe(false);
    expect(canResolveBso({ name: "example.com" })).toBe(false);
    expect(canResolveBso({ name: "example.sol" })).toBe(false);
    expect(canResolveBso({ name: "example" })).toBe(false);
  });
});

describe("BSIP-13 node vectors", () => {
  it("matches the BSIP-13 example for memes.bso", () => {
    expect(namehash(normalize("memes.bso"))).toBe(
      "0x32766e8bc53e343c21d132d673d112b27f0e1aa11965199b934d29721837a941"
    );
  });
});

describe("BSO_REGISTRY", () => {
  it("points at the mainnet registry", () => {
    expect(BSO_REGISTRY.chain.id).toBe(1);
    expect(BSO_REGISTRY.address).toBe("0x85085e9074542F7608D6B54F1151448f0f54b011");
    expect(BSO_REGISTRY.deploymentBlock).toBe(26_527_619n);
  });
});

describe("normalize", () => {
  const resolver = new BsoResolver({ key: "bso-viem", provider: "viem" });

  it("returns a normalized name unchanged", () => {
    for (const name of ["memes.bso", "blog.bitsocial.bso", "b\u00F6t.bso", "\u65E5\u672C\u8A9E.bso"]) {
      expect(resolver.normalize({ name })).toBe(name);
      expect(normalizeBsoName({ name })).toBe(name);
    }
  });

  it("returns the normalized spelling of a name that is not normalized", () => {
    expect(resolver.normalize({ name: "MeMeS.bso" })).toBe("memes.bso");
    expect(resolver.normalize({ name: "memes.BSO" })).toBe("memes.bso");
    expect(resolver.normalize({ name: "b\u00D6t.bso" })).toBe("b\u00F6t.bso");
    expect(resolver.normalize({ name: "me\u00ADmes.bso" })).toBe("memes.bso");
    expect(resolver.normalize({ name: "\uFF4Demes.bso" })).toBe("memes.bso");
  });

  it("throws for a name that has no normalized spelling", () => {
    expect(() => resolver.normalize({ name: "me\u200Dmes.bso" })).toThrow();
  });

  it("is synchronous and needs no client", () => {
    expect(resolver.normalize({ name: "memes.bso" })).toBeTypeOf("string");
  });
});

describe("package exports", () => {
  it("exports normalizeBsoName for callers with no resolver instance", async () => {
    const pkg = await import("../../src/index.js");
    expect(pkg.normalizeBsoName({ name: "MeMeS.bso" })).toBe("memes.bso");
  });
});

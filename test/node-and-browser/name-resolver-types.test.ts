import { expectTypeOf, test } from "vitest";
import type { Logger as PkcJsLogger, NameResolverInterface } from "@pkcprotocol/pkc-js";
import { BsoResolver } from "../../src/index.js";
import type { HeliosBsoResolver } from "../../src/helios.js";

test("BsoResolver structurally satisfies pkc-js NameResolverInterface", () => {
  expectTypeOf<NameResolverInterface>().not.toBeAny();
  expectTypeOf<PkcJsLogger>().not.toBeAny();
  expectTypeOf<NameResolverInterface["resolve"]>().not.toBeAny();
  expectTypeOf<BsoResolver>().toExtend<NameResolverInterface>();
  expectTypeOf<HeliosBsoResolver>().toExtend<NameResolverInterface>();
});

test("pkc-js requires normalize() of a name resolver, so the check above covers it", () => {
  expectTypeOf<Omit<BsoResolver, "normalize">>().not.toExtend<NameResolverInterface>();
  expectTypeOf<BsoResolver["normalize"]>().toEqualTypeOf<NameResolverInterface["normalize"]>();
});

test("the Logger pkc-js passes is accepted as resolve()/destroy() log", () => {
  type ResolveLog = Parameters<BsoResolver["resolve"]>[0]["log"];
  type DestroyLog = Parameters<BsoResolver["destroy"]>[0]["log"];
  expectTypeOf<PkcJsLogger>().toExtend<ResolveLog>();
  expectTypeOf<PkcJsLogger>().toExtend<DestroyLog>();
});

test("log is required in resolve() and destroy()", () => {
  type ResolveArgs = Parameters<BsoResolver["resolve"]>[0];
  type DestroyArgs = Parameters<BsoResolver["destroy"]>[0];
  expectTypeOf<{ name: string }>().not.toExtend<ResolveArgs>();
  expectTypeOf<{}>().not.toExtend<DestroyArgs>();
});

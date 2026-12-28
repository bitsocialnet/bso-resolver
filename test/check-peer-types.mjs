// Check the real public types without installing or running the peer's runtime.
// Keep the tarball integrity pinned just as it was in package-lock.json.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { extract } from "tar";

const peer = "@pkcprotocol/pkc-js";
const version = "0.0.194";
const sha512 = "5IJGy5Cocs+baD5BK/cvo5ZMoS2SsMlCyFHpQwqQ1zT+trAaqOWOdoyJBIoHGtNLurceuZedtN6R6z0Khhpgeg==";
const tmp = mkdtempSync("node_modules/.resolver-types-");

try {
  execFileSync(process.execPath, [
    process.env.npm_execpath, "pack", peer + "@" + version,
    "--ignore-scripts", "--prefer-offline", "--silent", "--pack-destination", tmp,
  ], { stdio: "inherit" });
  const file = join(tmp, "pkcprotocol-pkc-js-" + version + ".tgz");
  const actual = createHash("sha512").update(readFileSync(file)).digest("base64");
  if (actual !== sha512) throw new Error("Unexpected SDK tarball checksum");
  await extract({
    file, cwd: tmp, strict: true,
    filter: (path, entry) => entry.type === "File" &&
      (path === "package/package.json" || path.endsWith(".d.ts")),
  });

  // Preserve all tsconfig.test.json checks. Only the optional peer comes
  // from the fixture, and the real logger still resolves via node_modules.
  const config = join(tmp, "tsconfig.json");
  writeFileSync(config, JSON.stringify({
    extends: "../../tsconfig.test.json",
    compilerOptions: { paths: { [peer]: ["./package"] } },
  }));
  const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
  execFileSync(process.execPath, [tsc, "-p", config], { stdio: "inherit" });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

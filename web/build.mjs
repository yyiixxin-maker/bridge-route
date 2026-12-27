import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = process.env.CARGO_TARGET_DIR || join(root, "target");
const home = homedir();
const cargo = process.env.CARGO_HOME || join(home, ".cargo");
if (process.argv.includes("--compile")) {
  // Panic locations may survive symbol stripping. Never ship a developer's home path.
  const flags = [
    ...(process.env.CARGO_ENCODED_RUSTFLAGS?.split("\x1f") || process.env.RUSTFLAGS?.split(/\s+/) || []),
    "--remap-path-prefix=" + home + "=/user",
    "--remap-path-prefix=" + cargo + "=/cargo",
    "--remap-path-prefix=" + resolve(root) + "=/bridge-route",
  ].filter(Boolean);
  execFileSync(
    "cargo",
    ["build", "--locked", "--lib", "--release", "--target", "wasm32-unknown-unknown"],
    {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
    },
  );
}
const wasm = await readFile(resolve(target, "wasm32-unknown-unknown/release/bridge_solver.wasm"));
if (
  [home, cargo, resolve(root)].some(
    (path) => wasm.includes(path) || wasm.includes(path.replaceAll("\\", "/")),
  )
) {
  throw new Error("Local file path detected in binary. Use npm run build to remap paths.");
}
const { outputFiles } = await build({
  entryPoints: [join(root, "web/app.ts")],
  bundle: true,
  target: "es2022",
  write: false,
  minify: true,
  format: "iife",
  legalComments: "none",
  define: { SOLVER_WASM: JSON.stringify(wasm.toString("base64")) },
});
const css = await readFile(join(root, "web/style.css"), "utf8");
const notices = await Promise.all(
  ["LICENSE", "THIRD_PARTY_NOTICES.txt"].map((name) => readFile(join(root, name), "utf8")),
);
const html = (await readFile(join(root, "web/index.html"), "utf8"))
  .replace("@@css@@", () => css)
  .replace("@@licenses@@", () => notices.join("\n").replace(/<\/script/gi, "<\\/script"))
  .replace("@@js@@", () => outputFiles[0].text.replace(/<\/script/gi, "<\\/script"));
await mkdir(join(root, "docs"), { recursive: true });
await writeFile(join(root, "docs/index.html"), html);
console.log("Built docs/index.html (" + Buffer.byteLength(html) + " bytes, completely offline)");

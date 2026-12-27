import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";

const root = process.env.CARGO_TARGET_DIR || "target";
const binary = resolve(
  root,
  "release",
  process.platform === "win32" ? "bridge-route.exe" : "bridge-route",
);
const path = resolve(root, "wasm32-unknown-unknown/release/bridge_solver.wasm");
const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path))).exports;
function solve(text) {
  const bytes = Buffer.from(text);
  const start = wasm.reserve(bytes.length);
  assert.ok(start);
  new Uint8Array(wasm.memory.buffer, start, bytes.length).set(bytes);
  const result = wasm.calculate();
  return new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, result, wasm.output_length()));
}
for (const file of readdirSync("scenarios").filter((name) => name.endsWith(".json"))) {
  test("WebAssembly and CLI agree on " + file, () => {
    const text = readFileSync("scenarios/" + file, "utf8");
    const expected = execFileSync(binary, ["-"], { input: text, encoding: "utf8" }).trim();
    assert.equal(solve(text), expected);
  });
}
test("reject bad requests without poisoning the next invocation", () => {
  assert.equal(wasm.reserve(262145), 0);
  assert.match(JSON.parse(solve("not JSON")).error, /JSON/);
  const input = readFileSync("scenarios/morning.json", "utf8");
  const expected = solve(input);
  const size = wasm.memory.buffer.byteLength;
  for (let i = 0; i < 60; i++) {
    assert.ok(JSON.parse(solve("{}")).error);
    assert.equal(solve(input), expected);
  }
  assert.ok(wasm.memory.buffer.byteLength <= size + 262144, "unexpected memory growth");
});
test("the offline page includes the current binary", () => {
  assert.ok(readFileSync("docs/index.html", "utf8").includes(readFileSync(path).toString("base64")));
});

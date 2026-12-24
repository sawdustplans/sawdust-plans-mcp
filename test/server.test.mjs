import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCutListUrl, checkShelfSag, convertUsToUkAuLumber } from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(__dirname, "../src/index.mjs");

test("checkShelfSag flags 36-inch bare 23/32 plywood and passes with 1.5in front edging", () => {
  const bare = checkShelfSag({ span_in: 36, depth_in: 12, load_lb_per_ft: 25, material: "ply_23_32", front_edging: false });
  assert.equal(bare.passes_sagulator_limit, false);
  assert.ok(bare.deflection_in > 0.08 && bare.deflection_in < 0.11);

  const stiff = checkShelfSag({ span_in: 36, depth_in: 12, load_lb_per_ft: 25, material: "ply_23_32", front_edging: true });
  assert.equal(stiff.passes_sagulator_limit, true);
  assert.ok(stiff.deflection_in < bare.deflection_in);
});

test("buildCutListUrl creates valid Mixed Mode deep link with sheets + boards", () => {
  const res = buildCutListUrl({
    mode: "mixed",
    unit: "in",
    kerf: 0.125,
    sheet: "96x48",
    board: "96",
    parts: [
      { label: "Top", length: 48, width: 24, qty: 1, kind: "sheet" },
      { label: "Legs", length: 31.25, qty: 4, kind: "board" },
    ],
  });
  assert.match(res.url, /^https:\/\/sawdustplans\.com\/tools\/cut-list-optimizer\/\?/);
  assert.match(res.url, /mode=mixed/);
  assert.match(res.url, /Top%3A48x24x1%3As/);
  assert.match(res.url, /Legs%3A31\.25x1x4%3Ab/);
});

test("convertUsToUkAuLumber returns UK 18mm & AU 45x90mm mappings", () => {
  const ply = convertUsToUkAuLumber({ query: "18mm" });
  assert.ok(ply.matches.some((m) => m.key === "3/4_ply"));
  const stud = convertUsToUkAuLumber({ query: "2x4" });
  assert.ok(stud.matches.some((m) => m.au_equivalent.includes("45 x 90 mm")));
});

test("MCP stdio JSON-RPC initialize + tools/list + tools/call roundtrip", async () => {
  const child = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "pipe"] });
  const responses = [];
  let buffer = "";

  const waitForCount = (n) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${n} MCP responses (got ${responses.length})`)), 5000);
      const check = () => {
        if (responses.length >= n) {
          clearTimeout(timer);
          resolve();
        }
      };
      child.stdout.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let idx;
        while ((idx = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (line) responses.push(JSON.parse(line));
        }
        check();
      });
      check();
    });

  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } } }) + "\n");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_shelf_sag", arguments: { span_in: 36, material: "ply_18mm" } } }) + "\n");

  await waitForCount(3);
  child.kill();

  assert.equal(responses[0].result.serverInfo.name, "sawdust-plans-mcp");
  assert.equal(responses[1].result.tools.length, 6);
  const sagPayload = JSON.parse(responses[2].result.content[0].text);
  assert.equal(sagPayload.span_in, 36);
  assert.equal(sagPayload.passes_sagulator_limit, false);
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCutListUrl,
  calculateCabinetDoor,
  calculateDrawerBox,
  calculateEpoxyFinish,
  checkShelfSag,
  convertUsToUkAuLumber,
  generateToteRackCutList,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(__dirname, "../src/index.mjs");

test("checkShelfSag flags 36-inch bare 23/32 plywood, reports 5-10 yr creep, and passes with cleat or divider", () => {
  const bare = checkShelfSag({ span_in: 36, depth_in: 11.25, load_lb_per_ft: 25, material: "ply_23_32", front_edging: false });
  assert.equal(bare.passes_sagulator_limit, false);
  assert.ok(bare.deflection_in > 0.08 && bare.deflection_in < 0.11);
  assert.equal(bare.creep_multiplier, 1.5);
  assert.ok(bare.creep_5_10yr_in > bare.deflection_in * 1.45);

  const stiff = checkShelfSag({ span_in: 36, depth_in: 11.25, load_lb_per_ft: 25, material: "ply_23_32", front_edging: true });
  assert.equal(stiff.passes_sagulator_limit, true);
  assert.ok(stiff.deflection_in < bare.deflection_in);

  const pb = checkShelfSag({ span_in: 36, material: "pb_3_4", center_divider: true });
  assert.equal(pb.creep_multiplier, 2.0);
  assert.equal(pb.center_divider_applied, true);
  assert.equal(pb.passes_sagulator_limit, true);
});

test("calculateEpoxyFinish computes epoxy pour splits & wood finish coverage", () => {
  const pour = calculateEpoxyFinish({ mode: "epoxy", length_in: 48, width_in: 24, depth_in: 0.125, waste_pct: 10, mix_ratio: "1:1" });
  assert.equal(pour.cubic_inches, 144);
  assert.ok(pour.total_fl_oz > 85 && pour.total_fl_oz < 90);
  assert.equal(pour.part_a_resin_fl_oz, pour.part_b_hardener_fl_oz);

  const fin = calculateEpoxyFinish({ mode: "finish", area_sq_ft: 100, finish_type: "polyurethane", coats: 3, waste_pct: 10 });
  assert.equal(fin.total_coverage_sq_ft, 300);
  assert.ok(fin.quarts_needed > 2.5 && fin.quarts_needed < 2.8);
});

test("generateToteRackCutList outputs exact kerf-packed 2x4 counts and auto-switches to 10 ft for 5-wide", () => {
  const hdx = generateToteRackCutList({ brand: "hdx", cols: 4, rows: 3 });
  assert.equal(hdx.capacity_totes, 12);
  assert.equal(hdx.overall_footprint_in.width, 88);
  assert.equal(hdx.lumber_needed.boards_count, 18);
  assert.match(hdx.optimizer_url, /stock=96/);

  const wide = generateToteRackCutList({ brand: "costco", cols: 5, rows: 4 });
  assert.equal(wide.capacity_totes, 20);
  assert.match(wide.optimizer_url, /stock=120/);
});

test("calculateDrawerBox handles side-mount and flags 3/4 in sides on Blum 563H", () => {
  const side = calculateDrawerBox({ opening_width_in: 18, opening_height_in: 7, cabinet_depth_in: 22, slide_type: "side", side_thickness_in: 0.5, qty: 3 });
  assert.equal(side.box_outer_in.width, 17);
  assert.equal(side.recommended_slide_length_in, 21);
  assert.equal(side.warning, null);

  const badBlum = calculateDrawerBox({ opening_width_in: 18, slide_type: "blum563h", side_thickness_in: 0.75 });
  assert.ok(badBlum.warning && badBlum.warning.includes("563F"));
});

test("calculateCabinetDoor sizes double 1/2 in overlay doors & 5-piece Shaker cuts", () => {
  const dbl = calculateCabinetDoor({ width_in: 30, height_in: 28, style: "half", doors: 2 });
  assert.equal(dbl.finished_door_in.width, 15.438);
  assert.equal(dbl.finished_door_in.height, 29);
  assert.equal(dbl.shaker_5pc_cut_list_in.stiles.qty, 4);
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
  assert.equal(responses[1].result.tools.length, 10);
  const sagPayload = JSON.parse(responses[2].result.content[0].text);
  assert.equal(sagPayload.span_in, 36);
  assert.equal(sagPayload.passes_sagulator_limit, false);
  assert.equal(sagPayload.creep_multiplier, 1.5);
});

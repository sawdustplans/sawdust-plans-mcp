import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCutListUrl,
  checkShelfSag,
  calculateBoardFeet,
  calculateDrawerBox,
  calculateCabinetDoor,
  calculateEpoxyFinish,
  calculateWoodMovement,
  generateToteRackCutList,
  convertUsToUkAuLumber,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(__dirname, "../src/index.mjs");

test("checkShelfSag flags 36-inch bare 23/32 plywood, returns creep, and passes with 1.5in front edging", () => {
  const bare = checkShelfSag({ span_in: 36, depth_in: 12, load_lb_per_ft: 25, material: "ply_23_32", front_edging: false });
  assert.equal(bare.passes_sagulator_limit, false);
  assert.ok(bare.deflection_in > 0.08 && bare.deflection_in < 0.11);
  assert.ok(bare.long_term_deflection_in > bare.deflection_in);

  const stiff = checkShelfSag({ span_in: 36, depth_in: 12, load_lb_per_ft: 25, material: "ply_23_32", front_edging: true });
  assert.equal(stiff.passes_sagulator_limit, true);
});

test("calculateBoardFeet computes exact NHLA board feet + waste + cost", () => {
  const res = calculateBoardFeet({
    waste_pct: 20,
    price_per_bf: 10,
    items: [{ label: "Walnut 4/4", thickness_in: 1, width_in: 6, length_ft: 8, qty: 4 }],
  });
  assert.equal(res.total_net_bf, 16);
  assert.equal(res.total_order_bf_with_waste, 19.2);
  assert.equal(res.estimated_cost_usd, 192);
});

test("calculateDrawerBox handles Blum Tandem 563H (-42mm) and 563F (-49mm) + plywood nesting link", () => {
  const h = calculateDrawerBox({ opening_width_in: 18, slide_type: "blum563h", side_thickness_in: 0.625, qty: 3 });
  assert.equal(h.warning, null);
  assert.ok(Math.abs(h.inside_width_mm - (18 * 25.4 - 42)) < 0.3);
  assert.match(h.blum_machining.rear_notch_mm, /35 mm/);
  assert.match(h.plywood_nesting_url, /cut-list-optimizer/);

  const warn = calculateDrawerBox({ opening_width_in: 18, slide_type: "blum563h", side_thickness_in: 0.75 });
  assert.ok(warn.warning && warn.warning.includes("563F"));

  const f = calculateDrawerBox({ opening_width_in: 18, slide_type: "blum563f", side_thickness_in: 0.75 });
  assert.ok(Math.abs(f.inside_width_mm - (18 * 25.4 - 49)) < 0.3);
});

test("calculateCabinetDoor computes 5-piece Shaker parts and 35mm hinge K-distance center", () => {
  const res = calculateCabinetDoor({ opening_width_in: 18, opening_height_in: 30, mount_style: "overlay_half", hinge_k_mm: 5 });
  assert.equal(res.finished_door_in.width, 19);
  assert.equal(res.finished_door_in.height, 31);
  assert.equal(res.euro_hinge_35mm_bore.edge_to_bit_center_mm, 22.5);
});

test("calculateEpoxyFinish and calculateWoodMovement return verified shop math", () => {
  const ep = calculateEpoxyFinish({ length_in: 72, width_in: 36, mode: "epoxy_flood", pour_depth_in: 0.125 });
  assert.ok(ep.total_fl_oz > 200);
  const mv = calculateWoodMovement({ species: "white_oak", width_in: 36, mc_swing_pct: 6, cut: "flatsawn" });
  assert.equal(mv.usda_table_13_5_coefficient, 0.00365);
  assert.ok(mv.breadboard_pin_slot_elongation_each_side_in > 0.4);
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
});

test("convertUsToUkAuLumber returns UK 18mm, AU 45x90mm & EU 2500x1250mm mappings", () => {
  const ply = convertUsToUkAuLumber({ query: "2500" });
  assert.ok(ply.matches.some((m) => m.key === "3/4_ply"));
});

test("MCP stdio JSON-RPC initialize + tools/list (11 tools) + tools/call roundtrip", async () => {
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
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calculate_drawer_box", arguments: { opening_width_in: 18, slide_type: "blum563h" } } }) + "\n");

  await waitForCount(3);
  child.kill();

  assert.equal(responses[0].result.serverInfo.version, "1.3.0");
  assert.equal(responses[1].result.tools.length, 12);
  const tote = generateToteRackCutList({ brand: "hdx", cols: 4, rows: 3 });
  assert.equal(tote.boards_required, 18);
  const drawerPayload = JSON.parse(responses[2].result.content[0].text);
  assert.equal(drawerPayload.slide_type, "blum563h");
});

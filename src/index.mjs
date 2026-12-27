#!/usr/bin/env node
/**
 * Sawdust Plans Read-Only MCP Server v1.3.0 (Model Context Protocol over stdio JSON-RPC 2.0)
 *
 * The all-in-one read-only woodworking MCP server from https://sawdustplans.com:
 *  1. search_plans               — search 95+ CAD-verified 3D woodworking plans (/catalog.json)
 *  2. get_plan_spec              — fetch clean Markdown plan spec (/plans/<slug>.md)
 *  3. build_cut_list_url         — pre-filled 1D, 2D (4x8, 5x5, 2440x1220, 2500x1250, 2400x1200mm) & Mixed-Mode optimizer links
 *  4. check_shelf_sag            — Euler-Bernoulli shelf sag + 5-10 yr viscoelastic creep (plywood, MDF, melamine, hardwood)
 *  5. calculate_board_feet       — NHLA rough/dressed board feet, cubic meters, recommended waste factor & lumber cost
 *  6. calculate_drawer_box       — Blum Tandem 563H (-42mm) & 563F (-49mm) undermount (35x13mm notch, 6mm bore) & 1/2" side-mount + nesting URL
 *  7. calculate_cabinet_door     — 5-piece Shaker stile/rail/panel cut lists (overlay, frameless, inset) & 35mm Euro hinge K-distance bore
 *  8. calculate_epoxy_finish     — 1:1 tabletop & 2:1 deep-pour epoxy volume + 8 wood finish coverage & spray/brush waste
 *  9. calculate_wood_movement    — USDA Wood Handbook Table 13-5 seasonal expansion & breadboard-end slot elongation
 * 10. generate_tote_rack_cut_list — HDX / Costco Greenmade / Lowe's 27-gal straight-cut 2x4 tote rack cut list + optimizer URL
 * 11. convert_us_to_uk_au_lumber  — US dressed vs. UK CLS/18mm, AU 45x90 MGP10, Canadian hybrid & EU 2500x1250mm sheet reference
 * 12. get_platform_info           — live verified Markdown pricing, gifts, Creator Plan Shops, affiliates, guides, CAD study, /llms.txt
 *
 * Zero private geometry vaults, raw meshes, or paid PDFs are accessed.
 * Zero external runtime dependencies (Node.js >= 20).
 */

import { createInterface } from "node:readline";

const SITE_URL = (process.env.SAWDUST_BASE_URL || "https://sawdustplans.com").replace(/\/+$/, "");
const SERVER_INFO = { name: "sawdust-plans-mcp", version: "1.3.0" };
const SUPPORTED_PROTOCOL = "2024-11-05";
const CACHE_TTL_MS = 10 * 60 * 1000;

let catalogCache = { data: null, fetchedAt: 0 };

const LUMBER_MAP = [
  {
    key: "2x4",
    nominal_us: '2x4 (nominal 2" x 4")',
    dressed_us_in: '1-1/2" x 3-1/2" (38.1 x 88.9 mm)',
    uk_equivalent: "38 x 89 mm CLS C16/C24 (44 x 95 mm PAR)",
    au_equivalent: "45 x 90 mm MGP10 / 42 x 90 mm DAR",
    ca_eu_note: "Canada uses 38 x 89 mm (1-1/2\" x 3-1/2\") SPF framing alongside 18 mm metric Baltic birch & 35 mm Euro hinges; EU structural timber commonly runs 45 x 95 mm.",
    joint_drift_note: "Using nominal 2x4 math opens a 2-stile frame by +1.00 in; AU 45x90 mm is 6.9 mm thicker per stud than US 38.1 mm, narrowing interior spans by 13.8 mm across two legs.",
  },
  {
    key: "2x6",
    nominal_us: '2x6 (nominal 2" x 6")',
    dressed_us_in: '1-1/2" x 5-1/2" (38.1 x 139.7 mm)',
    uk_equivalent: "38 x 140 mm CLS or 44 x 145 mm C24",
    au_equivalent: "45 x 140 mm MGP10",
    ca_eu_note: "Canada 38 x 140 mm dressed SPF; EU 45 x 145 mm C24.",
    joint_drift_note: "AU 45 mm thickness adds +6.9 mm per stud vs. US 1-1/2 in.",
  },
  {
    key: "1x4",
    nominal_us: '1x4 (nominal 1" x 4")',
    dressed_us_in: '3/4" x 3-1/2" (19.05 x 88.9 mm)',
    uk_equivalent: "19 x 89 mm or 20.5 x 94 mm PAR",
    au_equivalent: "19 x 90 mm DAR pine",
    ca_eu_note: "19 x 89 mm in Canada; 18-20 x 95 mm planed softwood in EU.",
    joint_drift_note: "Near-exact match across US, UK, and AU; verify caliper width before cutting mitered frames.",
  },
  {
    key: "1x6",
    nominal_us: '1x6 (nominal 1" x 6")',
    dressed_us_in: '3/4" x 5-1/2" (19.05 x 139.7 mm)',
    uk_equivalent: "19 x 140 mm or 20.5 x 144 mm PAR",
    au_equivalent: "19 x 140 mm DAR pine",
    ca_eu_note: "19 x 140 mm in Canada; 18-20 x 145 mm planed softwood in EU.",
    joint_drift_note: "Two vertical 1x6 sides drop +0.50 in if modeled at nominal 1 in instead of actual 3/4 in.",
  },
  {
    key: "3/4_ply",
    nominal_us: '3/4" US cabinet plywood (23/32" actual)',
    dressed_us_in: '23/32" = 0.71875" (18.26 mm); 48" x 96" sheet',
    uk_equivalent: "18.0 mm birch/hardwood ply; 2440 x 1220 mm sheet",
    au_equivalent: "18.0 mm ply / 16 mm melamine; 2400 x 1200 mm sheet",
    ca_eu_note: "Canada hybrid shops mix 4x8 (18.26 mm) and 5x5 Baltic birch (1525 x 1525 mm, 18.0 mm); EU sheets run 2440 x 1220 mm or 2500 x 1250 mm (18.0 mm).",
    joint_drift_note: "US nominal 19.05 mm vs. UK/AU/EU 18.0 mm drifts 1.05 mm per sheet (4.2 mm across 4 dividers). Always size dadoes to calipered sheet thickness.",
  },
  {
    key: "1/2_ply",
    nominal_us: '1/2" US cabinet plywood (15/32" actual)',
    dressed_us_in: '15/32" = 0.46875" (11.91 mm); 48" x 96" sheet',
    uk_equivalent: "12.0 mm birch ply; 2440 x 1220 mm sheet",
    au_equivalent: "12.0 mm ply; 2400 x 1200 mm sheet",
    ca_eu_note: "12.0 mm Baltic birch (1525 x 1525 mm or 2500 x 1250 mm) is ideal for Blum Tandem 563H drawer sides (<= 16 mm max).",
    joint_drift_note: "12 mm metric ply is virtually identical to US 15/32 in (0.09 mm difference).",
  },
  {
    key: "1/4_ply",
    nominal_us: '1/4" US backing plywood (7/32"-1/4" actual)',
    dressed_us_in: '0.205"-0.236" (5.2-6.0 mm); 48" x 96" sheet',
    uk_equivalent: "6.0 mm ply or MDF; 2440 x 1220 mm sheet",
    au_equivalent: "6.0 mm ply or MDF; 2400 x 1200 mm sheet",
    ca_eu_note: "6.0 mm birch ply in Canada/EU fits 1/4\" (6.35 mm) drawer-bottom grooves cleanly.",
    joint_drift_note: "Measure actual thickness before cutting 1/4 in rabbet/dado grooves for cabinet backs.",
  },
];

const WOOD_MOVEMENT_SPECS = {
  red_oak: { name: "Red Oak (Commercial)", ct: 0.00369, cr: 0.00158 },
  white_oak: { name: "White Oak (Commercial)", ct: 0.00365, cr: 0.00180 },
  hard_maple: { name: "Hard Maple (Sugar Maple)", ct: 0.00353, cr: 0.00165 },
  beech: { name: "American Beech", ct: 0.00431, cr: 0.00190 },
  birch: { name: "Yellow Birch", ct: 0.00338, cr: 0.00256 },
  poplar: { name: "Yellow Poplar", ct: 0.00289, cr: 0.00158 },
  walnut: { name: "Black Walnut", ct: 0.00274, cr: 0.00190 },
  ash: { name: "White Ash", ct: 0.00274, cr: 0.00169 },
  doug_fir: { name: "Douglas-Fir (Coast)", ct: 0.00267, cr: 0.00165 },
  cherry: { name: "Black Cherry", ct: 0.00248, cr: 0.00126 },
  cedar: { name: "Western Red Cedar", ct: 0.00234, cr: 0.00111 },
  white_pine: { name: "Eastern White Pine", ct: 0.00212, cr: 0.00071 },
};

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "sawdust-plans-mcp/1.3 (+https://github.com/sawdustplans/sawdust-plans-mcp)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "sawdust-plans-mcp/1.3 (+https://github.com/sawdustplans/sawdust-plans-mcp)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function getCatalog() {
  const now = Date.now();
  if (catalogCache.data && now - catalogCache.fetchedAt < CACHE_TTL_MS) {
    return catalogCache.data;
  }
  const data = await fetchJson(`${SITE_URL}/catalog.json`);
  catalogCache = { data, fetchedAt: now };
  return data;
}

export function checkShelfSag({ span_in, depth_in = 12, load_lb_per_ft = 25, material = "ply_23_32", front_edging = false }) {
  const L = Number(span_in);
  const b = Number(depth_in);
  const wPerFt = Number(load_lb_per_ft);
  if (!Number.isFinite(L) || L <= 0 || L > 120) throw new Error("span_in must be between 1 and 120 inches.");
  if (!Number.isFinite(b) || b <= 0 || b > 48) throw new Error("depth_in must be between 1 and 48 inches.");
  if (!Number.isFinite(wPerFt) || wPerFt <= 0 || wPerFt > 200) throw new Error("load_lb_per_ft must be between 1 and 200.");

  const specs = {
    ply_23_32: { label: '3/4" US cabinet plywood (23/32" = 0.71875" actual)', t: 0.71875, E: 1_200_000, creep: 1.5 },
    ply_18mm: { label: "18 mm UK/AU/EU birch plywood (0.7087 in)", t: 18 / 25.4, E: 1_200_000, creep: 1.5 },
    ply_15_32: { label: '1/2" US plywood (15/32" = 0.46875" actual)', t: 0.46875, E: 1_200_000, creep: 1.5 },
    mdf_3_4: { label: '3/4" MDF (0.750" actual)', t: 0.75, E: 500_000, creep: 2.0 },
    pb_3_4: { label: '3/4" Melamine / Particleboard (0.750" actual)', t: 0.75, E: 400_000, creep: 2.0 },
    pine_3_4: { label: '3/4" solid pine (0.750" actual)', t: 0.75, E: 1_240_000, creep: 1.5 },
    oak_3_4: { label: '3/4" solid red oak (0.750" actual)', t: 0.75, E: 1_820_000, creep: 1.5 },
  };
  const mat = specs[material] || specs.ply_23_32;

  const W = wPerFt * (L / 12);
  let I = (b * Math.pow(mat.t, 3)) / 12;

  if (front_edging) {
    const bE = 0.75;
    const hE = 1.5;
    const aP = b * mat.t;
    const aE = bE * hE;
    const yP = mat.t / 2;
    const yE = hE / 2;
    const yBar = (aP * yP + aE * yE) / (aP + aE);
    const iP = (b * Math.pow(mat.t, 3)) / 12 + aP * Math.pow(yP - yBar, 2);
    const iE = (bE * Math.pow(hE, 3)) / 12 + aE * Math.pow(yE - yBar, 2);
    I = iP + iE;
  }

  const deflectionIn = (5 * W * Math.pow(L, 3)) / (384 * mat.E * I);
  const creep5yrIn = deflectionIn * mat.creep;
  const limitIn = 0.02 * (L / 12);
  const passes = deflectionIn <= limitIn;
  const passesWithCreep = creep5yrIn <= limitIn;

  return {
    material: mat.label,
    front_edging_applied: Boolean(front_edging),
    span_in: L,
    span_mm: Math.round(L * 25.4),
    depth_in: b,
    total_load_lb: Number(W.toFixed(1)),
    deflection_in: Number(deflectionIn.toFixed(4)),
    deflection_mm: Number((deflectionIn * 25.4).toFixed(2)),
    creep_factor_5_10yr: mat.creep,
    long_term_deflection_in: Number(creep5yrIn.toFixed(4)),
    long_term_deflection_mm: Number((creep5yrIn * 25.4).toFixed(2)),
    acceptable_limit_in: Number(limitIn.toFixed(4)),
    passes_sagulator_limit: passes,
    passes_long_term_creep: passesWithCreep,
    recommendation: passes
      ? passesWithCreep
        ? "Passes both initial and 5-10 yr viscoelastic creep limits (<= 0.02 in/ft)."
        : "Passes initial deflection, but 5-10 yr creep approaches/exceeds 0.02 in/ft — add a 1-1/2 in front edging strip for heavy permanent book loads."
      : front_edging
        ? "Still exceeds 0.02 in/ft even with a 1-1/2 in front cleat — add a center divider or back cleat."
        : "Exceeds 0.02 in/ft visible-sag limit — glue a 3/4 in x 1-1/2 in solid hardwood front edging strip or add a center divider.",
    calculator_url: `${SITE_URL}/tools/shelf-sag-calculator/?unit=in&mat=${encodeURIComponent(material)}&span=${L}&depth=${b}&load=${wPerFt}&edging=${front_edging ? "1.5" : "0"}`,
    benchmark_url: `${SITE_URL}/research/2026-woodworking-plan-accuracy-audit/`,
    note: "Non-structural shop estimate based on Euler-Bernoulli simply-supported beam math. Verify critical loads independently.",
  };
}

export function calculateBoardFeet({ items = [], waste_pct = 15, price_per_bf = 0 }) {
  if (!Array.isArray(items) || !items.length) {
    throw new Error("Provide at least one board item: [{ thickness_in, width_in, length_ft, qty }].");
  }
  const wasteMult = 1 + Math.max(0, Number(waste_pct) || 0) / 100;
  const rows = items.map((it, idx) => {
    const t = Number(it.thickness_in);
    const w = Number(it.width_in);
    const lIn = it.length_in !== undefined ? Number(it.length_in) : Number(it.length_ft) * 12;
    const qty = Math.max(1, Math.round(Number(it.qty) || 1));
    if (!Number.isFinite(t) || !Number.isFinite(w) || !Number.isFinite(lIn) || t <= 0 || w <= 0 || lIn <= 0) {
      throw new Error(`Invalid dimensions on item ${idx + 1}.`);
    }
    const bfOne = (t * w * lIn) / 144;
    const bfTotal = bfOne * qty;
    const price = it.price_per_bf !== undefined ? Number(it.price_per_bf) : Number(price_per_bf) || 0;
    return {
      label: String(it.label || `Board ${idx + 1}`),
      thickness_in: t,
      width_in: w,
      length_in: Number(lIn.toFixed(2)),
      qty,
      net_bf: Number(bfTotal.toFixed(2)),
      order_bf_with_waste: Number((bfTotal * wasteMult).toFixed(2)),
      est_cost_usd: price > 0 ? Number((bfTotal * wasteMult * price).toFixed(2)) : null,
    };
  });
  const totalNetBf = rows.reduce((s, r) => s + r.net_bf, 0);
  const totalOrderBf = totalNetBf * wasteMult;
  const totalCubicMeters = totalOrderBf * 0.00235974;
  const totalCost = rows.every((r) => r.est_cost_usd !== null)
    ? Number(rows.reduce((s, r) => s + (r.est_cost_usd || 0), 0).toFixed(2))
    : Number(price_per_bf) > 0
      ? Number((totalOrderBf * Number(price_per_bf)).toFixed(2))
      : null;

  return {
    formula: "Board Feet = (Thickness_in x Width_in x Length_in) / 144  [or (T_in x W_in x L_ft) / 12]",
    waste_pct: Number(waste_pct) || 0,
    waste_multiplier: Number(wasteMult.toFixed(2)),
    total_net_bf: Number(totalNetBf.toFixed(2)),
    total_order_bf_with_waste: Number(totalOrderBf.toFixed(2)),
    total_cubic_meters_with_waste: Number(totalCubicMeters.toFixed(4)),
    estimated_cost_usd: totalCost,
    nhla_note: "Use rough nominal quarter thickness (4/4 = 1\", 6/4 = 1.5\", 8/4 = 2\") for hardwood lumber-yard pricing; typical waste is 10% (S4S), 15% (FAS rough), or 20-25% (Common/rustic).",
    rows,
    calculator_url: `${SITE_URL}/tools/board-foot-calculator/`,
  };
}

export function calculateDrawerBox({
  opening_width_in,
  opening_height_in = 7,
  cabinet_depth_in = 22,
  slide_type = "blum563h",
  side_thickness_in = 0.625,
  joinery = "butt",
  bottom_groove_in = 0.25,
  qty = 1,
}) {
  const ow = Number(opening_width_in);
  const oh = Number(opening_height_in);
  const cd = Number(cabinet_depth_in);
  const th = Number(side_thickness_in);
  const gr = Math.max(0, Number(bottom_groove_in) || 0);
  const count = Math.max(1, Math.min(50, Math.round(Number(qty) || 1)));
  if (!Number.isFinite(ow) || ow < 4 || ow > 60) throw new Error("opening_width_in must be between 4 and 60 inches.");

  let slideLenIn = Math.max(9, Math.min(24, Math.floor((cd - 1.0) / 3) * 3));
  let outerW, boxH, boxD = slideLenIn, warning = null;
  let machining = null;

  if (slide_type === "blum563h") {
    const innerW = ow - 42 / 25.4;
    outerW = innerW + 2 * th;
    boxH = Math.max(2.5, oh - 0.875);
    if (th > 0.635) {
      warning = '3/4" (18-19 mm) sides exceed Blum Tandem 563H max 5/8" (16 mm) side thickness. Switch to Blum Tandem 563F (slide_type: "blum563f") or plane sides to 5/8" (16 mm).';
    }
    machining = {
      formula: "Inside Drawer Width = Cabinet Opening - 42 mm (1-21/32 in); Outer Width = Opening - 10 mm @ 16 mm sides",
      rear_notch_mm: "35 mm wide x 13 mm high (1-3/8 in x 1/2 in) on back panel",
      rear_hook_bore_mm: "6 mm diameter bore, 10 mm deep, centered 11 mm above drawer bottom edge",
      bottom_recess_mm: "13 mm (1/2 in) minimum underside clearance below drawer bottom",
    };
  } else if (slide_type === "blum563f") {
    const innerW = ow - 49 / 25.4;
    outerW = innerW + 2 * th;
    boxH = Math.max(2.5, oh - 0.875);
    machining = {
      formula: "Inside Drawer Width = Cabinet Opening - 49 mm (1-15/16 in); Outer Width = Opening - 11 mm @ 19 mm (3/4 in) sides",
      rear_notch_mm: "35 mm wide x 13 mm high (1-3/8 in x 1/2 in) on back panel",
      rear_hook_bore_mm: "6 mm diameter bore, 10 mm deep, centered 11 mm above drawer bottom edge",
      bottom_recess_mm: "13 mm (1/2 in) minimum underside clearance below drawer bottom",
    };
  } else if (slide_type === "wood") {
    outerW = ow - 0.125;
    boxD = Math.max(6, cd - 1.0);
    boxH = Math.max(2.5, oh - 0.1875);
    machining = { formula: "Outer Width = Cabinet Opening - 1/8 in (3 mm total clearance)" };
  } else {
    outerW = ow - 1.0;
    boxH = Math.max(2.5, oh - 1.0);
    machining = { formula: "Outer Width = Cabinet Opening - 1.00 in (1/2 in side-mount ball-bearing slide per side)" };
  }

  const innerW = Math.max(1, outerW - 2 * th);
  const innerD = Math.max(1, boxD - 2 * th);
  const fbLen = joinery === "dovetail" ? outerW : joinery === "rabbet" ? innerW + 0.5 : innerW;
  const botW = gr > 0 ? innerW + 2 * gr - 0.0625 : outerW;
  const botD = gr > 0 ? innerD + 2 * gr - 0.0625 : boxD;

  const r3 = (v) => Number(v.toFixed(3));
  const r1mm = (v) => Number((v * 25.4).toFixed(1));

  const nesting = buildCutListUrl({
    mode: "sheets",
    unit: "in",
    kerf: 0.125,
    sheet: "96x48",
    parts: [
      { label: "DrawerSide", length: r3(boxD), width: r3(boxH), qty: 2 * count, kind: "sheet" },
      { label: "FrontBack", length: r3(fbLen), width: r3(boxH), qty: 2 * count, kind: "sheet" },
    ],
  });

  return {
    slide_type,
    qty: count,
    warning,
    outer_box_in: { width: r3(outerW), depth: r3(boxD), height: r3(boxH) },
    outer_box_mm: { width: r1mm(outerW), depth: r1mm(boxD), height: r1mm(boxH) },
    inside_width_in: r3(innerW),
    inside_width_mm: r1mm(innerW),
    recommended_slide_length_in: slideLenIn,
    cut_list: [
      { part: "Left & Right Sides", qty: 2 * count, length_in: r3(boxD), width_in: r3(boxH), length_mm: r1mm(boxD), width_mm: r1mm(boxH) },
      { part: "Front & Back Panels", qty: 2 * count, length_in: r3(fbLen), width_in: r3(boxH), length_mm: r1mm(fbLen), width_mm: r1mm(boxH) },
      { part: '1/4" Plywood Bottom', qty: count, length_in: r3(botD), width_in: r3(botW), length_mm: r1mm(botD), width_mm: r1mm(botW) },
    ],
    blum_machining: machining,
    plywood_nesting_url: nesting.url,
    calculator_url: `${SITE_URL}/tools/drawer-box-calculator/`,
  };
}

export function calculateCabinetDoor({
  opening_width_in,
  opening_height_in,
  mount_style = "overlay_half",
  doors = 1,
  stile_width_in = 2.25,
  groove_depth_in = 0.375,
  center_gap_in = 0.125,
  hinge_k_mm = 5,
}) {
  const ow = Number(opening_width_in);
  const oh = Number(opening_height_in);
  const nDoors = Number(doors) === 2 ? 2 : 1;
  const sw = Number(stile_width_in) || 2.25;
  const gd = Number(groove_depth_in) || 0.375;
  const gap = Number(center_gap_in) || 0.125;
  const k = Math.max(3, Math.min(6, Number(hinge_k_mm) || 5));

  let totalW, doorH;
  if (mount_style === "overlay_full") {
    totalW = ow + 2.5;
    doorH = oh + 2.5;
  } else if (mount_style === "frameless") {
    totalW = ow - 0.125;
    doorH = oh - 0.125;
  } else if (mount_style === "inset") {
    totalW = ow - 0.25;
    doorH = oh - 0.25;
  } else {
    totalW = ow + 1.0;
    doorH = oh + 1.0;
  }

  const doorW = nDoors === 2 ? (totalW - gap) / 2 : totalW;
  const railLen = doorW - 2 * sw + 2 * gd;
  const panelW = doorW - 2 * sw + 2 * gd - 0.125;
  const panelH = doorH - 2 * sw + 2 * gd - 0.125;
  const r3 = (v) => Number(v.toFixed(3));

  return {
    mount_style,
    doors: nDoors,
    finished_door_in: { width: r3(doorW), height: r3(doorH) },
    shaker_cut_list_per_door: {
      stiles: { qty: 2, length_in: r3(doorH), width_in: sw },
      rails: { qty: 2, length_in: r3(railLen), width_in: sw },
      center_panel_1_4_ply: { qty: 1, width_in: r3(panelW), height_in: r3(panelH), expansion_allowance_in: 0.125 },
    },
    euro_hinge_35mm_bore: {
      bit_diameter_mm: 35,
      bore_depth_mm: 13.5,
      k_edge_setback_mm: k,
      edge_to_bit_center_mm: Number((k + 17.5).toFixed(1)),
      approx_overlay_0mm_plate_mm: Number((15 + k - 7).toFixed(1)),
    },
    calculator_url: `${SITE_URL}/tools/cabinet-door-calculator/`,
  };
}

export function calculateEpoxyFinish({
  length_in,
  width_in,
  mode = "epoxy_flood",
  pour_depth_in = 0.125,
  coats = 3,
  finish_type = "water_poly",
  application = "brush",
  include_underside = true,
}) {
  const L = Number(length_in);
  const W = Number(width_in);
  if (!Number.isFinite(L) || !Number.isFinite(W) || L <= 0 || W <= 0) throw new Error("Provide positive length_in and width_in.");
  const areaSqFt = (L * W) / 144;

  if (mode === "epoxy_flood" || mode === "epoxy_deep") {
    const D = Number(pour_depth_in) || (mode === "epoxy_deep" ? 1.5 : 0.125);
    const buffer = mode === "epoxy_flood" ? 1.1 : 1.08;
    const rawOz = (L * W * D) / 1.8047;
    const floodOz = rawOz * buffer;
    const sealOz = mode === "epoxy_flood" ? (areaSqFt / 40) * 128 : 0;
    const totalOz = floodOz + sealOz;
    return {
      mode,
      area_sq_ft: Number(areaSqFt.toFixed(2)),
      pour_depth_in: D,
      formula: "fl oz = (L_in x W_in x D_in) / 1.805  |  gallons = (L_in x W_in x D_in) / 231",
      seal_coat_fl_oz: Number(sealOz.toFixed(1)),
      main_pour_fl_oz_with_buffer: Number(floodOz.toFixed(1)),
      total_fl_oz: Number(totalOz.toFixed(1)),
      total_us_gallons: Number((totalOz / 128).toFixed(2)),
      total_liters: Number((totalOz * 0.0295735).toFixed(2)),
      mix_ratio: mode === "epoxy_deep" ? "2:1 deep-pour epoxy" : "1:1 tabletop epoxy",
      calculator_url: `${SITE_URL}/tools/epoxy-finish-calculator/`,
    };
  }

  const covMap = { water_poly: 500, oil_poly: 400, shellac: 350, tung_danish: 300, hardwax: 450, lacquer: 350, stain: 250, paint: 350 };
  const wasteMap = { brush: 1.1, hvlp: 1.55, conventional: 2.5 };
  const covGal = covMap[finish_type] || 500;
  const waste = wasteMap[application] || 1.1;
  const sides = include_underside ? 2 : 1;
  const nCoats = Math.max(1, Math.round(Number(coats) || 3));
  const totalArea = areaSqFt * sides * nCoats;
  const gallons = (totalArea / covGal) * waste;
  const quarts = gallons * 4;
  return {
    mode: "wood_finish",
    finish_type,
    application,
    coats: nCoats,
    total_coated_sq_ft: Number(totalArea.toFixed(1)),
    coverage_sq_ft_per_qt: Number((covGal / 4).toFixed(1)),
    waste_multiplier: waste,
    estimated_quarts: Number(quarts.toFixed(2)),
    estimated_fl_oz: Number((quarts * 32).toFixed(1)),
    recommended_purchase: quarts <= 0.5 ? "1 pint (16 fl oz)" : quarts <= 1.0 ? "1 quart (32 fl oz)" : `${Math.ceil(quarts)} quarts`,
    calculator_url: `${SITE_URL}/tools/epoxy-finish-calculator/`,
  };
}

export function calculateWoodMovement({ species = "walnut", width_in = 36, mc_swing_pct = 6, cut = "flatsawn" }) {
  const sp = WOOD_MOVEMENT_SPECS[species] || WOOD_MOVEMENT_SPECS.walnut;
  const W = Number(width_in);
  const dMC = Number(mc_swing_pct);
  const coeff = cut === "quartersawn" ? sp.cr : sp.ct;
  const deltaIn = W * coeff * dMC;
  const breadboardSlotPerSideIn = deltaIn / 2 + 0.0625;
  return {
    species: sp.name,
    cut,
    usda_table_13_5_coefficient: coeff,
    width_in: W,
    mc_swing_pct: dMC,
    formula: "deltaW = Width_in x C x deltaMC_pct",
    total_seasonal_movement_in: Number(deltaIn.toFixed(4)),
    total_seasonal_movement_mm: Number((deltaIn * 25.4).toFixed(2)),
    breadboard_pin_slot_elongation_each_side_in: Number(breadboardSlotPerSideIn.toFixed(3)),
    breadboard_rule: "Glue only the center 4-6 in tenon; elongate outer pin mortises/slots perpendicular to grain by deltaW/2 + 1/16 in margin each side.",
    calculator_url: `${SITE_URL}/tools/wood-movement-calculator/`,
  };
}

export function buildCutListUrl({
  mode = "mixed",
  unit = "in",
  kerf,
  grain = true,
  stock,
  sheet = "96x48",
  board = "96",
  parts = [],
}) {
  const cleanMode = ["boards", "sheets", "mixed"].includes(mode) ? mode : "mixed";
  const cleanUnit = unit === "mm" ? "mm" : "in";
  const defaultKerf = cleanUnit === "mm" ? "3" : "0.125";
  const params = new URLSearchParams();
  params.set("mode", cleanMode);
  params.set("unit", cleanUnit);
  params.set("kerf", String(kerf ?? defaultKerf));
  params.set("grain", grain ? "1" : "0");

  if (cleanMode === "mixed") {
    params.set("sheet", String(sheet || (cleanUnit === "mm" ? "2440x1220" : "96x48")));
    params.set("board", String(board || (cleanUnit === "mm" ? "2400" : "96")));
  } else if (cleanMode === "sheets") {
    params.set("stock", String(stock || sheet || (cleanUnit === "mm" ? "2440x1220" : "96x48")));
  } else {
    params.set("stock", String(stock || board || (cleanUnit === "mm" ? "2400" : "96")));
  }

  const encodedParts = [];
  for (const p of parts) {
    const label = String(p.label || "Part").replace(/[,:]/g, " ").trim().slice(0, 32);
    const qty = Math.max(1, Math.round(Number(p.qty) || 1));
    const len = Number(p.length);
    if (!Number.isFinite(len) || len <= 0) continue;
    if (cleanMode === "mixed") {
      const kind = p.kind === "board" || p.kind === "b" ? "b" : "s";
      const wid = kind === "b" ? Math.max(1, Number(p.width) || 1) : Number(p.width) || 12;
      encodedParts.push(`${label}:${len}x${wid}x${qty}:${kind}`);
    } else if (cleanMode === "sheets") {
      const wid = Number(p.width) || 12;
      encodedParts.push(`${label}:${len}x${wid}x${qty}`);
    } else {
      encodedParts.push(`${label}:${len}x${qty}`);
    }
  }
  if (encodedParts.length) params.set("parts", encodedParts.join(","));

  return {
    url: `${SITE_URL}/tools/cut-list-optimizer/?${params.toString()}`,
    mode: cleanMode,
    unit: cleanUnit,
    kerf: params.get("kerf"),
    parts_count: encodedParts.length,
    free_forever: true,
    notes: "Opens pre-filled in any browser (zero signup, zero daily cooldowns, 4x8 / 5x5 / 2440x1220 / 2500x1250 / 2400x1200 mm presets, Mixed Mode sheets + 2x4 boards, printable SVG diagrams).",
  };
}

export function generateToteRackCutList({ brand = "hdx", cols = 4, rows = 3 } = {}) {
  const brands = {
    hdx: { name: "Home Depot HDX (27-Gal Black & Yellow)", bay: 20.125, tier: 16.75, extraH: 7.0, depth: 28.5 },
    costco: { name: "Costco Greenmade (27-Gal Tough Tote)", bay: 20.625, tier: 17.0, extraH: 2.5, depth: 30.125 },
    lowes: { name: "Lowe's Commander / Sam's Member's Mark (27-Gal)", bay: 21.125, tier: 17.25, extraH: 4.25, depth: 30.625 },
  };
  const key = brands[brand] ? brand : "hdx";
  const cfg = brands[key];
  const c = Math.max(2, Math.min(5, Math.round(Number(cols) || 4)));
  const r = Math.max(2, Math.min(4, Math.round(Number(rows) || 3)));
  const widthIn = Number((c * cfg.bay + (c + 1) * 1.5).toFixed(3));
  const heightIn = Number((r * cfg.tier + cfg.extraH).toFixed(3));
  const depthIn = cfg.depth;
  const cleatIn = Number((depthIn - 3.0).toFixed(3));
  const nPosts = 2 * (c + 1);
  const nRails = 2 * r;
  const nCleats = (c + 1) * r;
  const stockIn = Math.max(widthIn, heightIn) > 95 ? 120 : 96;
  const allLens = [...Array(nPosts).fill(heightIn), ...Array(nRails).fill(widthIn), ...Array(nCleats).fill(cleatIn)].sort((a, b) => b - a);
  const bins = [];
  for (const len of allLens) {
    let placed = false;
    for (let i = 0; i < bins.length; i++) {
      if (bins[i] + len + 0.125 <= stockIn) {
        bins[i] += len + 0.125;
        placed = true;
        break;
      }
    }
    if (!placed) bins.push(len);
  }
  return {
    brand: cfg.name,
    bins_total: c * r,
    grid: `${c} wide x ${r} high`,
    overall_in: { width: widthIn, depth: depthIn, height: heightIn },
    stock_board: `2x4 x ${stockIn / 12} ft (${stockIn} in)`,
    boards_required: bins.length,
    cut_list: [
      { part: "Vertical Posts", qty: nPosts, length_in: heightIn },
      { part: "Horizontal Rails", qty: nRails, length_in: widthIn },
      { part: "Cross Cleats", qty: nCleats, length_in: cleatIn },
    ],
    optimizer_url: `${SITE_URL}/tools/cut-list-optimizer/?mode=boards&unit=in&stock=${stockIn}&kerf=0.125&parts=Post:${heightIn}x${nPosts},Rail:${widthIn}x${nRails},CrossCleat:${cleatIn}x${nCleats}`,
    guide_url: `${SITE_URL}/guides/27-gallon-tote-storage-rack-2x4-cut-list/`,
  };
}

export function convertUsToUkAuLumber({ query = "" } = {}) {
  const q = String(query || "").trim().toLowerCase();
  const matches = q
    ? LUMBER_MAP.filter(
        (r) =>
          r.key.includes(q) ||
          r.nominal_us.toLowerCase().includes(q) ||
          r.uk_equivalent.toLowerCase().includes(q) ||
          r.au_equivalent.toLowerCase().includes(q) ||
          r.ca_eu_note.toLowerCase().includes(q),
      )
    : LUMBER_MAP;
  return {
    matches: matches.length ? matches : LUMBER_MAP,
    metric_guide_url: `${SITE_URL}/guides/building-us-woodworking-plans-with-uk-18mm-plywood/`,
    metric_comparison_url: `${SITE_URL}/compare/best-woodworking-plans-apps-metric-uk-au/`,
  };
}

const TOOLS = [
  {
    name: "search_plans",
    description: "Search and filter 95+ CAD-checked interactive 3D woodworking plans on sawdustplans.com (/catalog.json) by keyword, category, difficulty, or max finished dimensions (in/mm).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword search across plan title, slug, category, and summary." },
        category: { type: "string", description: "Optional category: furniture, outdoor, storage, shop, home_decor, kids, lighting, seasonal." },
        difficulty: { type: "string", description: "Optional difficulty filter: Beginner, Intermediate, or Advanced." },
        max_length_in: { type: "number" },
        max_width_in: { type: "number" },
        has_moving_parts: { type: "boolean" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_plan_spec",
    description: "Fetch the clean Markdown specification twin (/plans/<slug>.md) for any Sawdust Original 3D plan.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } },
    },
  },
  {
    name: "build_cut_list_url",
    description: "Generate a pre-filled Sawdust Plans Cut List Optimizer URL supporting 1D boards, 2D sheets (4x8, 5x5, UK 2440x1220mm, EU 2500x1250mm, AU 2400x1200mm), or Mixed Mode (sheets + 2x4 boards in ONE job) with custom saw kerf and zero daily limits.",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["boards", "sheets", "mixed"] },
        unit: { type: "string", enum: ["in", "mm"] },
        kerf: { type: "number" },
        grain: { type: "boolean" },
        stock: { type: "string" },
        sheet: { type: "string" },
        board: { type: "string" },
        parts: {
          type: "array",
          items: {
            type: "object",
            required: ["label", "length"],
            properties: {
              label: { type: "string" },
              length: { type: "number" },
              width: { type: "number" },
              qty: { type: "number" },
              kind: { type: "string", enum: ["sheet", "board", "s", "b"] },
            },
          },
        },
      },
    },
  },
  {
    name: "check_shelf_sag",
    description: "Calculate Euler-Bernoulli shelf sag deflection + 5-10 yr viscoelastic creep for US 23/32\" ply, UK/AU/EU 18mm ply, MDF, melamine/particleboard, pine, or oak (bare or with glued 3/4\" x 1-1/2\" hardwood front cleat).",
    inputSchema: {
      type: "object",
      required: ["span_in"],
      properties: {
        span_in: { type: "number" },
        depth_in: { type: "number" },
        load_lb_per_ft: { type: "number" },
        material: { type: "string", enum: ["ply_23_32", "ply_18mm", "ply_15_32", "mdf_3_4", "pb_3_4", "pine_3_4", "oak_3_4"] },
        front_edging: { type: "boolean" },
      },
    },
  },
  {
    name: "calculate_board_feet",
    description: "Calculate NHLA hardwood/softwood board feet ((T x W x L)/144), cubic meters, recommended waste factor (10%/15%/20-25%), and estimated lumber cost.",
    inputSchema: {
      type: "object",
      required: ["items"],
      properties: {
        waste_pct: { type: "number", description: "Waste allowance % (default 15; use 10 for S4S, 15 for FAS rough, 20-25 for Common)." },
        price_per_bf: { type: "number", description: "Optional USD price per board foot." },
        items: {
          type: "array",
          items: {
            type: "object",
            required: ["thickness_in", "width_in"],
            properties: {
              label: { type: "string" },
              thickness_in: { type: "number" },
              width_in: { type: "number" },
              length_ft: { type: "number" },
              length_in: { type: "number" },
              qty: { type: "number" },
              price_per_bf: { type: "number" },
            },
          },
        },
      },
    },
  },
  {
    name: "calculate_drawer_box",
    description: "Calculate exact drawer box cut lists (sides, front/back, 1/4\" dado bottom), Blum Tandem 563H (Opening - 42mm, 35x13mm rear notch, 6mm hook bore) & 563F (Opening - 49mm) undermount clearances, 1/2\" side-mount clearances, and a 1-click plywood nesting URL.",
    inputSchema: {
      type: "object",
      required: ["opening_width_in"],
      properties: {
        opening_width_in: { type: "number" },
        opening_height_in: { type: "number" },
        cabinet_depth_in: { type: "number" },
        slide_type: { type: "string", enum: ["blum563h", "blum563f", "side", "wood"] },
        side_thickness_in: { type: "number" },
        joinery: { type: "string", enum: ["butt", "rabbet", "dovetail"] },
        bottom_groove_in: { type: "number" },
        qty: { type: "number" },
      },
    },
  },
  {
    name: "calculate_cabinet_door",
    description: "Calculate single/double cabinet door dimensions, 5-piece Shaker stile/rail/panel cut lists (1/2\" overlay, 1-1/4\" full overlay, frameless, 1/8\" inset), and 35mm European concealed hinge cup bore setbacks (K = 3-6mm).",
    inputSchema: {
      type: "object",
      required: ["opening_width_in", "opening_height_in"],
      properties: {
        opening_width_in: { type: "number" },
        opening_height_in: { type: "number" },
        mount_style: { type: "string", enum: ["overlay_half", "overlay_full", "frameless", "inset"] },
        doors: { type: "number", enum: [1, 2] },
        stile_width_in: { type: "number" },
        groove_depth_in: { type: "number" },
        center_gap_in: { type: "number" },
        hinge_k_mm: { type: "number" },
      },
    },
  },
  {
    name: "calculate_epoxy_finish",
    description: "Calculate 1:1 tabletop flood epoxy (seal coat + 1/8\" flood + buffer), 2:1 deep-pour river table volume, or wood finish coverage (polyurethane, shellac, hardwax oil, lacquer, stain) with brush (+10%) vs HVLP (+55%) spray waste.",
    inputSchema: {
      type: "object",
      required: ["length_in", "width_in"],
      properties: {
        length_in: { type: "number" },
        width_in: { type: "number" },
        mode: { type: "string", enum: ["epoxy_flood", "epoxy_deep", "wood_finish"] },
        pour_depth_in: { type: "number" },
        coats: { type: "number" },
        finish_type: { type: "string", enum: ["water_poly", "oil_poly", "shellac", "tung_danish", "hardwax", "lacquer", "stain", "paint"] },
        application: { type: "string", enum: ["brush", "hvlp", "conventional"] },
        include_underside: { type: "boolean" },
      },
    },
  },
  {
    name: "calculate_wood_movement",
    description: "Calculate USDA Wood Handbook Table 13-5 seasonal expansion/shrinkage across solid wood tabletops (walnut, white oak, red oak, maple, cherry, pine, cedar) and exact breadboard-end pin slot elongation.",
    inputSchema: {
      type: "object",
      required: ["width_in"],
      properties: {
        species: { type: "string", enum: Object.keys(WOOD_MOVEMENT_SPECS) },
        width_in: { type: "number" },
        mc_swing_pct: { type: "number" },
        cut: { type: "string", enum: ["flatsawn", "quartersawn"] },
      },
    },
  },
  {
    name: "generate_tote_rack_cut_list",
    description: "Generate a straight-cut 90-degree 2x4 garage tote rack cut list matched to Home Depot HDX, Costco Greenmade, or Lowe's Commander 27-gallon bins (2x2 up to 5x4 bins) with kerf-packed board count and optimizer URL.",
    inputSchema: {
      type: "object",
      properties: {
        brand: { type: "string", enum: ["hdx", "costco", "lowes"] },
        cols: { type: "number" },
        rows: { type: "number" },
      },
    },
  },
  {
    name: "convert_us_to_uk_au_lumber",
    description: "Look up actual dressed US lumber sizes alongside UK CLS/18mm ply (2440x1220mm), AU MGP10/18mm ply (2400x1200mm), Canadian hybrid (2x4 + 18mm Baltic birch), and EU 2500x1250mm sheet equivalents.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
    },
  },
  {
    name: "get_platform_info",
    description: "Fetch live verified Sawdust Plans Markdown docs: pricing (/pricing.md), gifts (/gifts.md), creator Plan Shops (/creators/index.md), affiliates (/affiliates.md), CAD accuracy study, or /llms.txt.",
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          enum: [
            "pricing",
            "gifts",
            "creators",
            "affiliates",
            "plan_shops",
            "accuracy_study",
            "llms_txt",
            "llms_full",
            "tools_hub",
            "shelf_sag",
            "epoxy_finish",
            "drawer_box",
            "cabinet_door",
            "fraction_calc",
            "tote_rack",
            "lemon_squeezy_migration",
            "sketchup_drafter_vs_3d",
            "one_sheet_plywood",
            "chromebook_woodshop",
            "sketchup_alternatives",
            "cut_list_optimizers",
            "sell_plans",
            "metric_uk_au",
          ],
        },
      },
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === "search_plans") {
    const cat = await getCatalog();
    const q = String(args.query || "").trim().toLowerCase();
    const category = String(args.category || "").trim().toLowerCase();
    const diff = String(args.difficulty || "").trim().toLowerCase();
    const maxL = args.max_length_in ? Number(args.max_length_in) : null;
    const maxW = args.max_width_in ? Number(args.max_width_in) : null;
    const limit = Math.max(1, Math.min(25, Number(args.limit) || 10));

    let items = (cat.originals || []).filter((p) => {
      if (category && String(p.category || "").toLowerCase() !== category) return false;
      if (diff && String(p.difficulty || "").toLowerCase() !== diff) return false;
      if (typeof args.has_moving_parts === "boolean" && Boolean(p.has_moving_parts) !== args.has_moving_parts) return false;
      if (maxL && p.dimensions_in && p.dimensions_in.length > maxL) return false;
      if (maxW && p.dimensions_in && p.dimensions_in.width > maxW) return false;
      if (q) {
        const hay = `${p.slug} ${p.title} ${p.category} ${p.summary || ""}`.toLowerCase();
        return q.split(/\s+/).every((tok) => hay.includes(tok));
      }
      return true;
    });

    return {
      total_catalog: cat.originals_count,
      matched: items.length,
      pricing_summary: cat.pricing_usd,
      results: items.slice(0, limit),
    };
  }

  if (name === "get_plan_spec") {
    const slug = String(args.slug || "").trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug)) {
      throw new Error("Invalid slug: use lowercase letters, numbers, and hyphens only.");
    }
    return await fetchText(`${SITE_URL}/plans/${slug}.md`);
  }

  if (name === "build_cut_list_url") return buildCutListUrl(args);
  if (name === "check_shelf_sag") return checkShelfSag(args);
  if (name === "calculate_board_feet") return calculateBoardFeet(args);
  if (name === "calculate_drawer_box") return calculateDrawerBox(args);
  if (name === "calculate_cabinet_door") return calculateCabinetDoor(args);
  if (name === "calculate_epoxy_finish") return calculateEpoxyFinish(args);
  if (name === "calculate_wood_movement") return calculateWoodMovement(args);
  if (name === "generate_tote_rack_cut_list") return generateToteRackCutList(args);
  if (name === "convert_us_to_uk_au_lumber") return convertUsToUkAuLumber(args);

  if (name === "get_platform_info") {
    const map = {
      pricing: "/pricing.md",
      gifts: "/gifts.md",
      creators: "/creators/index.md",
      plan_shops: "/c/index.md",
      affiliates: "/affiliates.md",
      accuracy_study: "/research/2026-woodworking-plan-accuracy-audit.md",
      llms_txt: "/llms.txt",
      llms_full: "/llms-full.txt",
      tools_hub: "/tools/index.md",
      shelf_sag: "/tools/shelf-sag-calculator.md",
      epoxy_finish: "/tools/epoxy-finish-calculator.md",
      drawer_box: "/tools/drawer-box-calculator.md",
      cabinet_door: "/tools/cabinet-door-calculator.md",
      fraction_calc: "/tools/fraction-calculator.md",
      tote_rack: "/guides/27-gallon-tote-storage-rack-2x4-cut-list.md",
      lemon_squeezy_migration: "/guides/migrating-woodworking-plans-off-lemon-squeezy-2027.md",
      sketchup_drafter_vs_3d: "/guides/cost-to-hire-sketchup-drafter-vs-3d-plan-shop.md",
      one_sheet_plywood: "/guides/one-sheet-4x8-plywood-woodworking-plans-cut-lists.md",
      chromebook_woodshop: "/guides/chromebook-woodshop-3d-plans-and-cut-list-tools.md",
      sketchup_alternatives: "/compare/sketchup-alternatives-for-woodworking.md",
      cut_list_optimizers: "/compare/best-cut-list-optimizers.md",
      sell_plans: "/compare/sell-woodworking-plans.md",
      metric_uk_au: "/compare/best-woodworking-plans-apps-metric-uk-au.md",
    };
    const rel = map[args.topic || "pricing"] || "/pricing.md";
    return await fetchText(`${SITE_URL}${rel}`);
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

async function handleRequest(req) {
  const { id, method, params } = req;
  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return;
  }
  try {
    if (method === "initialize") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || SUPPORTED_PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
      return;
    }
    if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }
    if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }
    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const out = await handleToolCall(toolName, toolArgs);
      const text = typeof out === "string" ? out : JSON.stringify(out, null, 2);
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
      return;
    }
    if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      send({
        jsonrpc: "2.0",
        id,
        result: { isError: true, content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }] },
      });
    }
  }
}

const isMain = import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("index.mjs");
if (isMain) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      void handleRequest(req);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    }
  });
}

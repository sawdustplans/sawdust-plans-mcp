#!/usr/bin/env node
/**
 * Sawdust Plans Read-Only MCP Server (Model Context Protocol over stdio JSON-RPC 2.0)
 *
 * Exposes public woodworking data & calculators from https://sawdustplans.com:
 *  - search_plans: query 95+ CAD-verified 3D plans from /catalog.json
 *  - get_plan_spec: fetch clean Markdown plan summary from /plans/<slug>.md
 *  - build_cut_list_url: build pre-filled 1D, 2D, or Mixed-Mode optimizer deep links
 *  - check_shelf_sag: Euler-Bernoulli deflection + 5-10 yr creep for 23/32" US, 18mm UK/AU, MDF, melamine & hardwoods
 *  - calculate_epoxy_finish: Epoxy pour volume (Part A/B splits) & multi-coat wood finish coverage
 *  - generate_tote_rack_cut_list: Brand-matched 27-gallon tote rack 2x4 cut list (HDX, Costco, Lowe's) + optimizer link
 *  - convert_us_to_uk_au_lumber: real dressed dimensions & joint-drift reference
 *  - get_platform_info: verified USD pricing (/pricing.md), creator terms (/creators/index.md), guides, comparisons, or /llms.txt
 *
 * Zero private geometry vaults, raw meshes, or paid PDFs are accessed.
 * Zero external runtime dependencies (Node.js >= 20).
 */

import { createInterface } from "node:readline";

const SITE_URL = (process.env.SAWDUST_BASE_URL || "https://sawdustplans.com").replace(/\/+$/, "");
const SERVER_INFO = { name: "sawdust-plans-mcp", version: "1.2.0" };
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
    joint_drift_note: "Using nominal 2x4 math opens a 2-stile frame by +1.00 in; AU 45x90 mm is 6.9 mm thicker per stud than US 38.1 mm, narrowing interior spans by 13.8 mm across two legs.",
  },
  {
    key: "2x6",
    nominal_us: '2x6 (nominal 2" x 6")',
    dressed_us_in: '1-1/2" x 5-1/2" (38.1 x 139.7 mm)',
    uk_equivalent: "38 x 140 mm CLS or 44 x 145 mm C24",
    au_equivalent: "45 x 140 mm MGP10",
    joint_drift_note: "AU 45 mm thickness adds +6.9 mm per stud vs. US 1-1/2 in.",
  },
  {
    key: "1x4",
    nominal_us: '1x4 (nominal 1" x 4")',
    dressed_us_in: '3/4" x 3-1/2" (19.05 x 88.9 mm)',
    uk_equivalent: "19 x 89 mm or 20.5 x 94 mm PAR",
    au_equivalent: "19 x 90 mm DAR pine",
    joint_drift_note: "Near-exact match across US, UK, and AU; verify caliper width before cutting mitered frames.",
  },
  {
    key: "1x6",
    nominal_us: '1x6 (nominal 1" x 6")',
    dressed_us_in: '3/4" x 5-1/2" (19.05 x 139.7 mm)',
    uk_equivalent: "19 x 140 mm or 20.5 x 144 mm PAR",
    au_equivalent: "19 x 140 mm DAR pine",
    joint_drift_note: "Two vertical 1x6 sides drop +0.50 in if modeled at nominal 1 in instead of actual 3/4 in.",
  },
  {
    key: "3/4_ply",
    nominal_us: '3/4" US cabinet plywood (23/32" actual)',
    dressed_us_in: '23/32" = 0.71875" (18.26 mm); 48" x 96" sheet',
    uk_equivalent: "18.0 mm birch/hardwood ply; 2440 x 1220 mm sheet",
    au_equivalent: "18.0 mm ply / 16 mm melamine; 2400 x 1200 mm sheet",
    joint_drift_note: "US nominal 19.05 mm vs. UK/AU 18.0 mm drifts 1.05 mm per sheet (4.2 mm across 4 dividers). Always size dadoes to calipered sheet thickness and keep 18 mm shelves <= 30 in (760 mm) unstiffened under books.",
  },
  {
    key: "1/2_ply",
    nominal_us: '1/2" US cabinet plywood (15/32" actual)',
    dressed_us_in: '15/32" = 0.46875" (11.91 mm); 48" x 96" sheet',
    uk_equivalent: "12.0 mm birch ply; 2440 x 1220 mm sheet",
    au_equivalent: "12.0 mm ply; 2400 x 1200 mm sheet",
    joint_drift_note: "12 mm metric ply is virtually identical to US 15/32 in (0.09 mm difference); check undermount drawer-slide max side thickness (usually 16 mm).",
  },
  {
    key: "1/4_ply",
    nominal_us: '1/4" US backing plywood (7/32"–1/4" actual)',
    dressed_us_in: '0.205"–0.236" (5.2–6.0 mm); 48" x 96" sheet',
    uk_equivalent: "6.0 mm ply or MDF; 2440 x 1220 mm sheet",
    au_equivalent: "6.0 mm ply or MDF; 2400 x 1200 mm sheet",
    joint_drift_note: "Measure actual thickness before cutting 1/4 in rabbet/dado grooves for cabinet backs.",
  },
];

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "sawdust-plans-mcp/1.2 (+https://github.com/sawdustplans/sawdust-plans-mcp)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "sawdust-plans-mcp/1.2 (+https://github.com/sawdustplans/sawdust-plans-mcp)" },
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

export function checkShelfSag({
  span_in,
  depth_in = 11.25,
  load_lb_per_ft = 25,
  material = "ply_23_32",
  front_edging = false,
  center_divider = false,
}) {
  const L = Number(span_in);
  const b = Number(depth_in);
  const wPerFt = Number(load_lb_per_ft);
  if (!Number.isFinite(L) || L <= 0 || L > 120) throw new Error("span_in must be between 1 and 120 inches.");
  if (!Number.isFinite(b) || b <= 0 || b > 48) throw new Error("depth_in must be between 1 and 48 inches.");
  if (!Number.isFinite(wPerFt) || wPerFt <= 0 || wPerFt > 200) throw new Error("load_lb_per_ft must be between 1 and 200.");

  // Material properties (E in psi, t in inches, 5-10 yr viscoelastic creep multiplier) — matches sawdustplans.com/tools/shelf-sag-calculator/
  const specs = {
    ply_23_32: { label: '3/4" US cabinet plywood (23/32" = 0.71875" actual)', t: 0.71875, E: 1_400_000, creep: 1.5, slug: "ply_23_32" },
    ply_18mm: { label: "18 mm UK/AU birch plywood (0.7087 in)", t: 18 / 25.4, E: 1_400_000, creep: 1.5, slug: "ply_18mm" },
    ply_15_32: { label: '1/2" US plywood (15/32" = 0.46875" actual)', t: 0.46875, E: 1_400_000, creep: 1.5, slug: "ply_15_32" },
    mdf_3_4: { label: '3/4" MDF (0.750" actual)', t: 0.75, E: 500_000, creep: 2.0, slug: "mdf_3_4" },
    pb_3_4: { label: '3/4" Melamine / Particleboard (0.750" actual)', t: 0.75, E: 450_000, creep: 2.0, slug: "pb_3_4" },
    pine_3_4: { label: '3/4" solid white pine (0.750" actual)', t: 0.75, E: 1_240_000, creep: 1.5, slug: "pine_3_4" },
    oak_3_4: { label: '3/4" solid red oak (0.750" actual)', t: 0.75, E: 1_820_000, creep: 1.5, slug: "red_oak_3_4" },
    red_oak_3_4: { label: '3/4" solid red oak (0.750" actual)', t: 0.75, E: 1_820_000, creep: 1.5, slug: "red_oak_3_4" },
    hard_maple_3_4: { label: '3/4" solid hard maple (0.750" actual)', t: 0.75, E: 1_830_000, creep: 1.5, slug: "hard_maple_3_4" },
  };
  const mat = specs[material] || specs.ply_23_32;

  const hasDiv = Boolean(center_divider);
  const effSpan = hasDiv ? L / 2 : L;
  // Simply-supported uniformly distributed load: delta = 5 * W * L^3 / (384 * E * I)
  const W = wPerFt * (effSpan / 12);
  const iShelf = (b * Math.pow(mat.t, 3)) / 12;
  let ei = mat.E * iShelf;

  if (front_edging) {
    // Transformed-section parallel-axis theorem with glued 3/4" wide x 1-1/2" tall solid hardwood front cleat flush at top
    const eEdge = Math.max(mat.E, 1_400_000);
    const n = eEdge / mat.E;
    const bE = 0.75;
    const hE = 1.5;
    const aP = b * mat.t;
    const aE = n * bE * hE;
    const yP = mat.t / 2;
    const yE = hE / 2;
    const yBar = (aP * yP + aE * yE) / (aP + aE);
    const iP = iShelf + aP * Math.pow(yP - yBar, 2);
    const iE = n * ((bE * Math.pow(hE, 3)) / 12) + aE * Math.pow(yE - yBar, 2);
    ei = mat.E * (iP + iE);
  }

  const deflectionIn = (5 * W * Math.pow(effSpan, 3)) / (384 * ei);
  const creepIn = deflectionIn * mat.creep;
  const limitIn = 0.02 * (effSpan / 12); // WoodBin Sagulator acceptable limit: 0.02 in/ft
  const passes = deflectionIn <= limitIn + 0.00005;

  const calcUrl = `${SITE_URL}/tools/shelf-sag-calculator/?unit=in&mat=${mat.slug}&span=${L}&depth=${b}&load=${wPerFt}&edging=${front_edging ? "1.5" : "0"}&div=${hasDiv ? "1" : "0"}`;

  return {
    material: mat.label,
    front_edging_applied: Boolean(front_edging),
    center_divider_applied: hasDiv,
    span_in: L,
    effective_bay_in: effSpan,
    span_mm: Math.round(L * 25.4),
    depth_in: b,
    total_shelf_load_lb: Number((wPerFt * (L / 12)).toFixed(1)),
    deflection_in: Number(deflectionIn.toFixed(4)),
    deflection_mm: Number((deflectionIn * 25.4).toFixed(2)),
    creep_multiplier: mat.creep,
    creep_5_10yr_in: Number(creepIn.toFixed(4)),
    creep_5_10yr_mm: Number((creepIn * 25.4).toFixed(2)),
    acceptable_limit_in: Number(limitIn.toFixed(4)),
    passes_sagulator_limit: passes,
    recommendation: passes
      ? hasDiv
        ? "Passes the 0.02 in/ft visible-sag limit (center divider cuts uniform-load deflection by 16x)."
        : "Passes the 0.02 in/ft visible-sag limit."
      : front_edging
        ? "Still exceeds 0.02 in/ft even with a 1-1/2 in front cleat — add a center divider or back cleat."
        : "Exceeds 0.02 in/ft visible-sag limit — glue a 3/4 in x 1-1/2 in solid hardwood front edging strip or add a center divider.",
    calculator_url: calcUrl,
    benchmark_url: `${SITE_URL}/research/2026-woodworking-plan-accuracy-audit/`,
    note: "Non-structural shop estimate based on Euler-Bernoulli simply-supported beam math. Verify critical loads independently.",
  };
}

export function calculateEpoxyFinish({
  mode = "epoxy",
  length_in = 48,
  width_in = 24,
  depth_in = 0.125,
  waste_pct = 10,
  mix_ratio = "1:1",
  area_sq_ft,
  finish_type = "polyurethane",
  coats = 2,
}) {
  const waste = Math.max(0, Math.min(50, Number(waste_pct) || 0));
  if (mode === "finish") {
    const sqFt = Number(area_sq_ft) > 0 ? Number(area_sq_ft) : (Number(length_in) * Number(width_in)) / 144;
    if (!Number.isFinite(sqFt) || sqFt <= 0) throw new Error("Provide positive area_sq_ft or length_in/width_in.");
    const nCoats = Math.max(1, Math.min(10, Math.round(Number(coats) || 2)));
    const rates = {
      polyurethane: { label: "Polyurethane / Polycrylic", sqFtPerQt: 125 },
      hardwax_oil: { label: "Hardwax Oil (e.g. Rubio Monocoat / Osmo)", sqFtPerQt: 378 },
      stain: { label: "Wood Stain / Dye", sqFtPerQt: 150 },
      latex_paint: { label: "Cabinet Enamel / Latex Paint", sqFtPerQt: 100 },
    };
    const spec = rates[finish_type] || rates.polyurethane;
    const totalSqFt = sqFt * nCoats;
    const quartsNeeded = (totalSqFt / spec.sqFtPerQt) * (1 + waste / 100);
    const flOz = quartsNeeded * 32;
    return {
      mode: "finish",
      finish: spec.label,
      area_sq_ft: Number(sqFt.toFixed(2)),
      coats: nCoats,
      total_coverage_sq_ft: Number(totalSqFt.toFixed(1)),
      waste_pct: waste,
      quarts_needed: Number(quartsNeeded.toFixed(2)),
      gallons_needed: Number((quartsNeeded / 4).toFixed(2)),
      fl_oz_needed: Number(flOz.toFixed(1)),
      ml_needed: Math.round(flOz * 29.5735),
      suggested_purchase: quartsNeeded <= 0.5 ? "1 pint (16 fl oz)" : quartsNeeded <= 1 ? "1 quart (32 fl oz)" : quartsNeeded <= 4 ? `${Math.ceil(quartsNeeded)} quarts or 1 gallon` : `${Math.ceil(quartsNeeded / 4)} gallons`,
      calculator_url: `${SITE_URL}/tools/epoxy-finish-calculator/`,
    };
  }

  const L = Number(length_in);
  const W = Number(width_in);
  const D = Number(depth_in);
  if (!Number.isFinite(L) || L <= 0 || !Number.isFinite(W) || W <= 0 || !Number.isFinite(D) || D <= 0) {
    throw new Error("length_in, width_in, and depth_in must all be positive numbers.");
  }
  const cubicIn = L * W * D;
  const netGal = cubicIn / 231;
  const totalGal = netGal * (1 + waste / 100);
  const totalFlOz = totalGal * 128;
  const totalMl = totalFlOz * 29.5735;
  const is2to1 = mix_ratio === "2:1";
  const partAFlOz = is2to1 ? (totalFlOz * 2) / 3 : totalFlOz / 2;
  const partBFlOz = is2to1 ? totalFlOz / 3 : totalFlOz / 2;

  return {
    mode: "epoxy",
    dimensions_in: { length: L, width: W, depth: D },
    cubic_inches: Number(cubicIn.toFixed(2)),
    waste_pct: waste,
    mix_ratio: is2to1 ? "2:1 (Deep Pour / Casting)" : "1:1 (Tabletop / Flood Coat)",
    total_fl_oz: Number(totalFlOz.toFixed(1)),
    total_gallons: Number(totalGal.toFixed(3)),
    total_liters: Number((totalMl / 1000).toFixed(2)),
    part_a_resin_fl_oz: Number(partAFlOz.toFixed(1)),
    part_b_hardener_fl_oz: Number(partBFlOz.toFixed(1)),
    exotherm_safety_note:
      D > 0.25 && !is2to1
        ? "Depth exceeds 1/4 in: standard 1:1 tabletop epoxy can overheat, yellow, or crack — switch to slow-cure 2:1 deep-pour casting resin or pour in 1/8-1/4 in layers."
        : "Follow resin datasheet max pour depth and room temperature (typically 70-75 F); always wear nitrile gloves and ventilate.",
    calculator_url: `${SITE_URL}/tools/epoxy-finish-calculator/`,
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

  // Deterministic 1D First-Fit Decreasing bin pack with 1/8" (0.125") saw kerf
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

  const optimizerUrl = `${SITE_URL}/tools/cut-list-optimizer/?mode=boards&unit=in&stock=${stockIn}&kerf=0.125&parts=Post:${heightIn}x${nPosts},Rail:${widthIn}x${nRails},CrossCleat:${cleatIn}x${nCleats}`;

  return {
    brand: cfg.name,
    capacity_totes: c * r,
    grid: { columns_wide: c, rows_high: r },
    overall_footprint_in: { width: widthIn, height: heightIn, depth: depthIn },
    straight_90deg_cuts_2x4: [
      { part: "Vertical Posts", qty: nPosts, length_in: heightIn },
      { part: "Front/Back Horizontal Rails", qty: nRails, length_in: widthIn },
      { part: "Front-to-Back Cross Cleats", qty: nCleats, length_in: cleatIn },
    ],
    lumber_needed: {
      stock_size: stockIn === 120 ? '10 ft (120") 2x4s' : '8 ft (96") 2x4s',
      boards_count: bins.length,
      kerf_in: 0.125,
      splices_required: 0,
    },
    optimizer_url: optimizerUrl,
    guide_url: `${SITE_URL}/guides/27-gallon-tote-storage-rack-2x4-cut-list/`,
    flat_shelf_3d_plan_url: `${SITE_URL}/plans/12-bin-27-gallon-tote-rack/`,
    safety_note: "Always measure one physical tote with lid snapped on before cutting, and anchor tall loaded tote racks into garage wall studs.",
  };
}

export function calculateDrawerBox({
  opening_width_in = 18,
  opening_height_in = 7,
  cabinet_depth_in = 22,
  slide_type = "side",
  side_thickness_in = 0.5,
  joinery = "butt",
  bottom_groove_in = 0.25,
  qty = 1,
} = {}) {
  const ow = Number(opening_width_in);
  const oh = Number(opening_height_in);
  const cd = Number(cabinet_depth_in);
  const th = Number(side_thickness_in) || 0.5;
  const gr = Number(bottom_groove_in) || 0;
  const n = Math.max(1, Math.min(20, Math.round(Number(qty) || 1)));
  if (!Number.isFinite(ow) || ow <= 4 || !Number.isFinite(oh) || oh <= 2 || !Number.isFinite(cd) || cd <= 8) {
    throw new Error("Provide realistic opening_width_in (>4), opening_height_in (>2), and cabinet_depth_in (>8).");
  }
  const slideLenIn = Math.min(24, Math.max(9, Math.floor((cd - 1.0) / 3) * 3));
  let outerW = ow - 1.0;
  let boxD = slideLenIn;
  let boxH = Math.max(2.5, oh - 1.0);
  let warning = null;

  if (slide_type === "blum563h") {
    const innerW = ow - 42 / 25.4;
    outerW = innerW + 2 * th;
    boxH = Math.max(2.5, oh - 0.875);
    if (th > 0.635) {
      warning = 'Side thickness exceeds Blum Tandem 563H max of 5/8" (16 mm) — use Blum 563F or 1/2"-5/8" sides.';
    }
  } else if (slide_type === "blum563f") {
    const innerW = ow - 49 / 25.4;
    outerW = innerW + 2 * th;
    boxH = Math.max(2.5, oh - 0.875);
  } else if (slide_type === "wood") {
    outerW = ow - 0.125;
    boxD = Math.max(6, cd - 1.0);
    boxH = Math.max(2.5, oh - 0.1875);
  }

  const innerW = Math.max(1, outerW - 2 * th);
  const innerD = Math.max(1, boxD - 2 * th);
  const fbLen = joinery === "dovetail" ? outerW : joinery === "rabbet" ? innerW + 0.5 : innerW;
  const botW = gr > 0 ? innerW + 2 * gr - 0.0625 : outerW;
  const botD = gr > 0 ? innerD + 2 * gr - 0.0625 : boxD;

  const r3 = (v) => Number(v.toFixed(3));
  const optUrl = `${SITE_URL}/tools/cut-list-optimizer/?mode=sheets&unit=in&stock=96x48&kerf=0.125&grain=1&parts=${encodeURIComponent(
    `DrawerSide:${r3(boxD)}x${r3(boxH)}x${2 * n},FrontBack:${r3(fbLen)}x${r3(boxH)}x${2 * n}`,
  )}`;

  return {
    slide_type,
    drawer_count: n,
    recommended_slide_length_in: slide_type === "wood" ? null : slideLenIn,
    box_outer_in: { width: r3(outerW), depth: r3(boxD), height: r3(boxH) },
    parts_cut_list_in: [
      { part: "Left & Right Sides", qty: 2 * n, length: r3(boxD), height: r3(boxH), thickness: th },
      { part: "Front & Back", qty: 2 * n, length: r3(fbLen), height: r3(boxH), thickness: th },
      { part: '1/4" Plywood Bottom', qty: n, width: r3(botW), depth: r3(botD) },
    ],
    warning,
    optimizer_url: optUrl,
    calculator_url: `${SITE_URL}/tools/drawer-box-calculator/`,
  };
}

export function calculateCabinetDoor({
  width_in = 30,
  height_in = 28,
  style = "half",
  doors = 2,
  gap_in = 0.125,
  stile_width_in = 2.25,
  groove_depth_in = 0.375,
} = {}) {
  const w = Number(width_in);
  const h = Number(height_in);
  const gap = Number(gap_in) || 0.125;
  const sw = Number(stile_width_in) || 2.25;
  const gr = Number(groove_depth_in) || 0.375;
  const nDoors = Number(doors) === 1 ? 1 : 2;
  if (!Number.isFinite(w) || w <= 4 || !Number.isFinite(h) || h <= 4) {
    throw new Error("Provide positive cabinet width_in and height_in (>4 in).");
  }

  let totalW = w;
  let doorH = h;
  let hinge = '1/2" overlay compact or 35 mm straight-arm Euro hinge (K = 5 mm, 22.5 mm bore center on 0 mm plate)';
  if (style === "half") {
    totalW = w + 1.0 - (nDoors === 2 ? gap : 0);
    doorH = h + 1.0;
  } else if (style === "full_ff") {
    totalW = w + 2.5 - (nDoors === 2 ? gap : 0);
    doorH = h + 2.5;
    hinge = '1-1/4" full-overlay face-frame hinge (verify jig setback, typically K = 3-5 mm)';
  } else if (style === "frameless") {
    totalW = w - gap - (nDoors === 2 ? gap : 0);
    doorH = h - gap;
    hinge = "Straight-arm 110 deg Euro hinge + 0 mm plate (K = 5 mm -> 13 mm overlay; 22.5 mm bore center)";
  } else {
    totalW = w - (nDoors === 2 ? 3 * gap : 2 * gap);
    doorH = h - 2 * gap;
    hinge = "Cranked inset 110 deg Euro hinge (0 mm plate, K = 4-5 mm) or mortised butt hinges";
  }

  const doorW = Math.max(3, nDoors === 2 ? totalW / 2 : totalW);
  const railLen = Math.max(1, doorW - 2 * sw + 2 * gr);
  const panelW = Math.max(1, doorW - 2 * sw + 2 * gr - 0.125);
  const panelH = Math.max(1, doorH - 2 * sw + 2 * gr - 0.125);
  const r3 = (v) => Number(v.toFixed(3));

  return {
    style,
    doors: nDoors,
    finished_door_in: { width: r3(doorW), height: r3(doorH) },
    shaker_5pc_cut_list_in: {
      stiles: { qty: 2 * nDoors, length: r3(doorH), width: sw },
      rails: { qty: 2 * nDoors, length: r3(railLen), width: sw },
      center_panel_1_4_ply: { qty: nDoors, width: r3(panelW), height: r3(panelH), expansion_clearance_in: 0.125 },
    },
    hinge_guidance: hinge,
    calculator_url: `${SITE_URL}/tools/cabinet-door-calculator/`,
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
    notes: "Opens pre-filled in any browser with zero sign-up, zero ads, and printable SVG cutting diagrams.",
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
          r.au_equivalent.toLowerCase().includes(q),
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
    description:
      "Search and filter 95+ CAD-checked interactive 3D woodworking plans on sawdustplans.com (/catalog.json) by keyword, category, difficulty, or max finished dimensions (inches or mm).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword search across plan title, slug, category, and summary (e.g. 'workbench', 'bookshelf', 'mudroom bench', 'cedar')." },
        category: { type: "string", description: "Optional category: furniture, outdoor, storage, shop, home_decor, kids, lighting, seasonal." },
        difficulty: { type: "string", description: "Optional difficulty filter: Beginner, Intermediate, or Advanced." },
        max_length_in: { type: "number", description: "Optional maximum overall length in inches." },
        max_width_in: { type: "number", description: "Optional maximum overall width/depth in inches." },
        has_moving_parts: { type: "boolean", description: "Optional filter for animated/hinged/folding builds." },
        limit: { type: "number", description: "Max results to return (default 10, max 25)." },
      },
    },
  },
  {
    name: "get_plan_spec",
    description:
      "Fetch the clean Markdown specification twin (/plans/<slug>.md) for any Sawdust Original 3D plan, including exact dimensions, part count, fasteners, build hours, and URLs.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string", description: "Plan slug from search_plans (lowercase letters, digits, hyphens — e.g. 'adirondack-chair', 'plywood-bookshelf')." },
      },
    },
  },
  {
    name: "build_cut_list_url",
    description:
      "Generate a clickable, pre-filled Sawdust Plans Cut List Optimizer URL supporting 1D boards, 2D plywood sheets (US 4x8, UK 2440x1220mm, AU 2400x1200mm), or Mixed Mode (sheets + boards combined) with custom saw kerf.",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["boards", "sheets", "mixed"], description: "Optimizer mode (default: mixed)." },
        unit: { type: "string", enum: ["in", "mm"], description: "Unit system (default: in)." },
        kerf: { type: "number", description: "Saw blade kerf (default 0.125 in or 3 mm)." },
        grain: { type: "boolean", description: "Lock grain direction on sheet parts (default: true)." },
        stock: { type: "string", description: "Stock size for boards ('96') or sheets ('96x48' or '2440x1220')." },
        sheet: { type: "string", description: "Sheet size for mixed mode (default '96x48' or '2440x1220')." },
        board: { type: "string", description: "Board length for mixed mode (default '96' or '2400')." },
        parts: {
          type: "array",
          description: "List of parts to nest.",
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
    description:
      "Calculate closed-form Euler-Bernoulli shelf sag deflection PLUS 5-10 year viscoelastic creep (1.5x ply/hardwood, 2.0x MDF/melamine) for US 23/32\" plywood, UK/AU 18mm plywood, MDF, melamine/particleboard, pine, red oak, or hard maple, with optional glued 3/4\" x 1-1/2\" front cleat or center divider.",
    inputSchema: {
      type: "object",
      required: ["span_in"],
      properties: {
        span_in: { type: "number", description: "Unsupported shelf span in inches (e.g. 36)." },
        depth_in: { type: "number", description: "Shelf depth in inches (default 11.25)." },
        load_lb_per_ft: { type: "number", description: "Uniform load in lb/ft (default 25 lb/ft for hardcover books; 35–40 for vinyl records)." },
        material: {
          type: "string",
          enum: ["ply_23_32", "ply_18mm", "ply_15_32", "mdf_3_4", "pb_3_4", "pine_3_4", "oak_3_4", "red_oak_3_4", "hard_maple_3_4"],
          description: "Shelf material (default ply_23_32).",
        },
        front_edging: { type: "boolean", description: "Include glued 3/4\" x 1-1/2\" solid hardwood front cleat (default false)." },
        center_divider: { type: "boolean", description: "Include vertical center divider (halves span -> 16x stiffer; default false)." },
      },
    },
  },
  {
    name: "calculate_epoxy_finish",
    description:
      "Calculate exact epoxy resin pour volume (gallons, fl oz, mL, Part A/B mix splits, 10% waste margin, and exothermic pour-depth warnings) OR multi-coat wood finish coverage (polyurethane, hardwax oil, stain, latex paint).",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["epoxy", "finish"], description: "Calculation mode (default: epoxy)." },
        length_in: { type: "number", description: "Surface or river-channel length in inches (default 48)." },
        width_in: { type: "number", description: "Surface or river-channel width in inches (default 24)." },
        depth_in: { type: "number", description: "Epoxy pour depth in inches (e.g. 0.0625 seal, 0.125 flood, 1.5 deep pour)." },
        waste_pct: { type: "number", description: "Waste/overage margin percent (default 10)." },
        mix_ratio: { type: "string", enum: ["1:1", "2:1"], description: "Epoxy Part A:B mix ratio (default 1:1)." },
        area_sq_ft: { type: "number", description: "For finish mode: total project surface area in square feet." },
        finish_type: { type: "string", enum: ["polyurethane", "hardwax_oil", "stain", "latex_paint"], description: "Finish type for finish mode." },
        coats: { type: "number", description: "Number of finish coats (default 2)." },
      },
    },
  },
  {
    name: "generate_tote_rack_cut_list",
    description:
      "Generate a straight-cut 90-degree 2x4 garage tote rack cut list matched to Home Depot HDX, Costco Greenmade, or Lowe's Commander 27-gallon bins (2x2 up to 5x4 bins), with kerf-packed 8 ft/10 ft board counts and a 1-click Cut List Optimizer URL.",
    inputSchema: {
      type: "object",
      properties: {
        brand: { type: "string", enum: ["hdx", "costco", "lowes"], description: "27-gallon tote brand (default: hdx)." },
        cols: { type: "number", description: "Columns wide (2 to 5; default 4)." },
        rows: { type: "number", description: "Rows high (2 to 4; default 3)." },
      },
    },
  },
  {
    name: "calculate_drawer_box",
    description:
      "Calculate exact drawer box side, front/back, and 1/4\" dado bottom cut lists for 1/2\" side-mount slides, Blum Tandem 563H (Opening - 42 mm; 5/8\" max sides), Blum Tandem 563F (Opening - 49 mm; 3/4\" sides), or wood runners + 1-click Cut List Optimizer link.",
    inputSchema: {
      type: "object",
      properties: {
        opening_width_in: { type: "number", description: "Inside cabinet opening width in inches (default 18)." },
        opening_height_in: { type: "number", description: "Inside cabinet opening height in inches (default 7)." },
        cabinet_depth_in: { type: "number", description: "Inside cabinet depth in inches (default 22)." },
        slide_type: { type: "string", enum: ["side", "blum563h", "blum563f", "euro", "wood"], description: "Slide hardware type (default: side)." },
        side_thickness_in: { type: "number", description: "Drawer side material thickness in inches (e.g. 0.5, 0.625, 0.71875, 0.75)." },
        joinery: { type: "string", enum: ["butt", "rabbet", "dovetail"], description: "Corner joinery (default: butt)." },
        bottom_groove_in: { type: "number", description: "1/4\" bottom dado depth in inches (default 0.25)." },
        qty: { type: "number", description: "Number of identical drawers (default 1)." },
      },
    },
  },
  {
    name: "calculate_cabinet_door",
    description:
      "Calculate single or double cabinet door dimensions for 1/2\" overlay, 1-1/4\" full overlay, frameless European cabinets, or inset doors, plus 5-piece Shaker stile/rail/panel cut lists and 35 mm Euro hinge K-distance bore guidance.",
    inputSchema: {
      type: "object",
      properties: {
        width_in: { type: "number", description: "Cabinet opening width (or carcass outer width for frameless) in inches (default 30)." },
        height_in: { type: "number", description: "Cabinet opening height (or carcass outer height for frameless) in inches (default 28)." },
        style: { type: "string", enum: ["half", "full_ff", "frameless", "inset"], description: "Overlay or inset cabinet style (default: half)." },
        doors: { type: "number", enum: [1, 2], description: "Single door (1) or double pair (2; default 2)." },
        gap_in: { type: "number", description: "Reveal / center gap in inches (default 0.125)." },
        stile_width_in: { type: "number", description: "Shaker stile/rail width in inches (default 2.25)." },
        groove_depth_in: { type: "number", description: "Shaker tongue & groove depth in inches (default 0.375)." },
      },
    },
  },
  {
    name: "convert_us_to_uk_au_lumber",
    description:
      "Look up actual dressed US lumber sizes (2x4, 1x6, 23/32\" ply, etc.) alongside UK CLS/18mm ply (2440x1220mm) and Australian MGP10/18mm ply (2400x1200mm) equivalents and interior-clearance drift warnings.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional material filter (e.g. '2x4', '3/4', '18mm', '1x6'). Omit for full table." },
      },
    },
  },
  {
    name: "get_platform_info",
    description:
      "Fetch live verified Sawdust Plans documentation in clean Markdown: pricing (/pricing.md), creator Plan Shops & affiliate terms (/creators/index.md), CAD accuracy study (/research/2026-woodworking-plan-accuracy-audit.md), or full index (/llms.txt).",
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          enum: [
            "pricing",
            "creators",
            "affiliates",
            "plan_shops",
            "accuracy_study",
            "llms_txt",
            "llms_full",
            "shelf_sag",
            "epoxy_finish",
            "drawer_box",
            "cabinet_door",
            "fraction_calc",
            "tools_hub",
            "tote_rack",
            "sketchup_alternatives",
            "cut_list_optimizers",
            "sell_plans",
            "metric_uk_au",
          ],
          description: "Which official Markdown page to retrieve (default: pricing).",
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
      throw new Error("Invalid slug: use lowercase letters, numbers, and hyphens only (e.g. 'adirondack-chair').");
    }
    const md = await fetchText(`${SITE_URL}/plans/${slug}.md`);
    return md;
  }

  if (name === "build_cut_list_url") {
    return buildCutListUrl(args);
  }

  if (name === "check_shelf_sag") {
    return checkShelfSag(args);
  }

  if (name === "calculate_epoxy_finish") {
    return calculateEpoxyFinish(args);
  }

  if (name === "generate_tote_rack_cut_list") {
    return generateToteRackCutList(args);
  }

  if (name === "calculate_drawer_box") {
    return calculateDrawerBox(args);
  }

  if (name === "calculate_cabinet_door") {
    return calculateCabinetDoor(args);
  }

  if (name === "convert_us_to_uk_au_lumber") {
    return convertUsToUkAuLumber(args);
  }

  if (name === "get_platform_info") {
    const map = {
      pricing: "/pricing.md",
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
      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text }],
        },
      });
      return;
    }
    if (id !== undefined) {
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  } catch (err) {
    if (id !== undefined) {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
        },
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

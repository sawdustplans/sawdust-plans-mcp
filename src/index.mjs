#!/usr/bin/env node
/**
 * Sawdust Plans Read-Only MCP Server (Model Context Protocol over stdio JSON-RPC 2.0)
 *
 * Exposes public woodworking data & calculators from https://sawdustplans.com:
 *  - search_plans: query 95+ CAD-verified 3D plans from /catalog.json
 *  - get_plan_spec: fetch clean Markdown plan summary from /plans/<slug>.md
 *  - build_cut_list_url: build pre-filled 1D, 2D, or Mixed-Mode optimizer deep links
 *  - check_shelf_sag: Euler-Bernoulli deflection check for 23/32" US & 18mm UK/AU plywood
 *  - convert_us_to_uk_au_lumber: real dressed dimensions & joint-drift reference
 *  - get_platform_info: verified USD pricing (/pricing.md), creator terms (/creators/index.md), or /llms.txt
 *
 * Zero private geometry vaults, raw meshes, or paid PDFs are accessed.
 * Zero external runtime dependencies (Node.js >= 20).
 */

import { createInterface } from "node:readline";

const SITE_URL = (process.env.SAWDUST_BASE_URL || "https://sawdustplans.com").replace(/\/+$/, "");
const SERVER_INFO = { name: "sawdust-plans-mcp", version: "1.0.0" };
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
    headers: { "User-Agent": "sawdust-plans-mcp/1.0 (+https://github.com/sawdustplans/sawdust-plans-mcp)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "sawdust-plans-mcp/1.0 (+https://github.com/sawdustplans/sawdust-plans-mcp)" },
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

  // Material properties (E in psi, t in inches) — matches woodworking-plan-accuracy-benchmark
  const specs = {
    ply_23_32: { label: '3/4" US cabinet plywood (23/32" = 0.71875" actual)', t: 0.71875, E: 1_200_000 },
    ply_18mm: { label: "18 mm UK/AU birch plywood (0.7087 in)", t: 18 / 25.4, E: 1_200_000 },
    ply_15_32: { label: '1/2" US plywood (15/32" = 0.46875" actual)', t: 0.46875, E: 1_200_000 },
    mdf_3_4: { label: '3/4" MDF (0.750" actual)', t: 0.75, E: 500_000 },
    pine_3_4: { label: '3/4" solid pine (0.750" actual)', t: 0.75, E: 1_240_000 },
    oak_3_4: { label: '3/4" solid red oak (0.750" actual)', t: 0.75, E: 1_820_000 },
  };
  const mat = specs[material] || specs.ply_23_32;

  // Simply-supported uniformly distributed load: delta = 5 * W * L^3 / (384 * E * I)
  const W = wPerFt * (L / 12);
  let I = (b * Math.pow(mat.t, 3)) / 12;

  if (front_edging) {
    // Parallel-axis theorem with 3/4" wide x 1-1/2" tall solid hardwood front cleat flush at top
    const bE = 0.75;
    const hE = 1.5;
    const aP = b * mat.t;
    const aE = bE * hE;
    const yP = mat.t / 2;
    const yE = hE / 2;
    const yBar = (aP * yP + aE * yE) / (aP + aE);
    const iP = (b * Math.pow(mat.t, 3)) / 12 + aP * Math.pow(yP - yBar, 2);
    const iE = (bE * Math.pow(hE, 3)) / 12 + aE * Math.pow(yE - yBar, 2);
    // Approximate composite stiffness using same E conservative baseline
    I = iP + iE;
  }

  const deflectionIn = (5 * W * Math.pow(L, 3)) / (384 * mat.E * I);
  const limitIn = 0.02 * (L / 12); // WoodBin Sagulator acceptable limit: 0.02 in/ft
  const passes = deflectionIn <= limitIn;

  return {
    material: mat.label,
    front_edging_applied: Boolean(front_edging),
    span_in: L,
    span_mm: Math.round(L * 25.4),
    depth_in: b,
    total_load_lb: Number(W.toFixed(1)),
    deflection_in: Number(deflectionIn.toFixed(4)),
    deflection_mm: Number((deflectionIn * 25.4).toFixed(2)),
    acceptable_limit_in: Number(limitIn.toFixed(4)),
    passes_sagulator_limit: passes,
    recommendation: passes
      ? "Passes the 0.02 in/ft visible-sag limit."
      : front_edging
        ? "Still exceeds 0.02 in/ft even with a 1-1/2 in front cleat — add a center divider or back cleat."
        : "Exceeds 0.02 in/ft visible-sag limit — glue a 3/4 in x 1-1/2 in solid hardwood front edging strip or add a center divider.",
    benchmark_url: `${SITE_URL}/research/2026-woodworking-plan-accuracy-audit/`,
    note: "Non-structural shop estimate based on Euler-Bernoulli simply-supported beam math. Verify critical loads independently.",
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
      "Calculate closed-form Euler-Bernoulli shelf sag deflection for US 23/32\" plywood, UK/AU 18mm plywood, MDF, pine, or oak (bare or with a 3/4\" x 1-1/2\" front hardwood stiffener) against the 0.02 in/ft acceptable sag limit.",
    inputSchema: {
      type: "object",
      required: ["span_in"],
      properties: {
        span_in: { type: "number", description: "Unsupported shelf span in inches (e.g. 36)." },
        depth_in: { type: "number", description: "Shelf depth in inches (default 12)." },
        load_lb_per_ft: { type: "number", description: "Uniform load in lb/ft (default 25 lb/ft for hardcover books; 35–40 for vinyl records)." },
        material: {
          type: "string",
          enum: ["ply_23_32", "ply_18mm", "ply_15_32", "mdf_3_4", "pine_3_4", "oak_3_4"],
          description: "Shelf material (default ply_23_32).",
        },
        front_edging: { type: "boolean", description: "Include glued 3/4\" x 1-1/2\" solid hardwood front cleat (default false)." },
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
          enum: ["pricing", "creators", "affiliates", "plan_shops", "accuracy_study", "llms_txt"],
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

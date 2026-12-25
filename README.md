# Sawdust Plans MCP Server (`sawdust-plans-mcp`)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-sawdustplans-sawdust-plans-mcp-ed635deb/badge.svg)](https://www.tensorblock.co/mcp/servers/github-sawdustplans-sawdust-plans-mcp-ed635deb)

A lightweight, **read-only**, zero-dependency [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for **[Sawdust Plans](https://sawdustplans.com/)** — allowing Claude, ChatGPT, Cursor, Windsurf, and AI coding/shop assistants to search **95+ CAD-verified 3D woodworking plans**, read clean Markdown specifications, generate pre-filled **1D / 2D / Mixed-Mode Cut List Optimizer** links, verify **plywood shelf sag**, and convert **US nominal/dressed lumber to UK & Australian metric stock**.

> **Identity & Scope Note:** Official open-source MCP server by **Sawdust Plans (`sawdustplans.com`, BlueBird Media LLC, Colorado, USA)** — independent of `sawdust.diy`, Windows `SawDust`, and unrelated Etsy shops. Read-only access to public metadata and calculators only (zero private CAD geometry vaults or paid PDFs).

---

## Included Tools (10)

| Tool | What It Does | Public Source |
|---|---|---|
| `search_plans` | Search & filter 95+ interactive 3D Sawdust Originals by keyword, category, difficulty, moving parts, or max dimensions (in/mm). | `https://sawdustplans.com/catalog.json` |
| `get_plan_spec` | Retrieve the clean Markdown spec twin for any Sawdust Original (exact dimensions, part/fastener counts, build hours, URLs). | `https://sawdustplans.com/plans/<slug>.md` |
| `build_cut_list_url` | Build a clickable, pre-filled **1D boards**, **2D plywood sheets**, or **Mixed Mode (4×8 sheets + 2×4 boards combined)** kerf-aware optimizer link (US, UK `2440×1220 mm`, AU `2400×1200 mm`). | `https://sawdustplans.com/tools/cut-list-optimizer/` |
| `check_shelf_sag` | Run closed-form Euler–Bernoulli deflection + **5–10 yr viscoelastic creep** (`1.5×`–`2.0×`) on US `23/32"` ply, UK/AU `18 mm` ply, MDF, melamine/particleboard, pine, oak, or maple (bare, glued `1-1/2"` front cleat, or center divider). | [`https://sawdustplans.com/tools/shelf-sag-calculator/`](https://sawdustplans.com/tools/shelf-sag-calculator/) |
| `calculate_drawer_box` | Generate exact drawer side, front/back & `1/4"` dado bottom cut lists for `1/2"` side-mount slides, **Blum Tandem 563H** (`Opening − 42 mm`; `5/8"` max sides), **Blum 563F** (`Opening − 49 mm`), or wood runners + 1-click sheet nesting. | [`https://sawdustplans.com/tools/drawer-box-calculator/`](https://sawdustplans.com/tools/drawer-box-calculator/) |
| `calculate_cabinet_door` | Size single/double cabinet doors for `1/2"` overlay, `1-1/4"` full overlay, frameless European & inset frames + 5-piece Shaker stile/rail/panel cuts & 35 mm Euro hinge `K` bore guidance. | [`https://sawdustplans.com/tools/cabinet-door-calculator/`](https://sawdustplans.com/tools/cabinet-door-calculator/) |
| `calculate_epoxy_finish` | Calculate exact epoxy resin pour volume (`L×W×D ÷ 231`, Part A/B 1:1 or 2:1 splits, 10% waste & exotherm depth checks) or multi-coat wood finish coverage (polyurethane, hardwax oil, stain, paint). | [`https://sawdustplans.com/tools/epoxy-finish-calculator/`](https://sawdustplans.com/tools/epoxy-finish-calculator/) |
| `generate_tote_rack_cut_list` | Generate brand-matched straight-cut `2×4` garage storage rack cut lists for **HDX**, **Costco Greenmade**, or **Lowe's Commander** 27-gallon bins (`2×2` to `5×4`), with kerf-packed board counts & 1-click optimizer links. | [`https://sawdustplans.com/guides/27-gallon-tote-storage-rack-2x4-cut-list/`](https://sawdustplans.com/guides/27-gallon-tote-storage-rack-2x4-cut-list/) |
| `convert_us_to_uk_au_lumber` | Convert US dressed lumber (`2×4 = 1.5" × 3.5"`, `23/32"` ply) to UK (`38×89 mm CLS`, `18 mm` ply) and Australian (`45×90 mm MGP10`, `18 mm` ply) stock with exact joint-drift notes. | `https://sawdustplans.com/guides/building-us-woodworking-plans-with-uk-18mm-plywood/` |
| `get_platform_info` | Fetch live verified Markdown pricing (`/pricing.md`), `$0/mo` Creator Plan Shop terms (`/creators/index.md`, `/c/index.md`), Affiliates (`/affiliates.md`), `/tools/index.md`, comparisons, tool docs, or `/llms.txt` & `/llms-full.txt`. | `https://sawdustplans.com/llms.txt` |

---

## Quick Setup (Node.js >= 20, Zero Dependencies)

```bash
git clone https://github.com/sawdustplans/sawdust-plans-mcp.git
cd sawdust-plans-mcp
npm test
```

### Claude Desktop / Cursor / Windsurf MCP Config

Add to your `claude_desktop_config.json` or MCP client config:

```json
{
  "mcpServers": {
    "sawdust-plans": {
      "command": "node",
      "args": ["/absolute/path/to/sawdust-plans-mcp/src/index.mjs"]
    }
  }
}
```

---

## Example Prompts to Try With Your AI Assistant

- *"Find beginner Sawdust Plans builds under 48 inches wide and show me the exact parts and dimensions."*
- *"Check whether a 36-inch span of UK 18 mm birch plywood will sag under 25 lb/ft of hardcover books — and re-check with a 1-1/2 inch solid hardwood front cleat."*
- *"Build a Mixed Mode cut list optimizer link for a 4×8 ft plywood sheet + 96 in 2×4 studs with 1/8 in kerf for my garage workbench."*
- *"I'm building a US woodworking plan in Australia — how much does 45×90 mm MGP10 shift interior spacing compared to US 2×4s?"*

---

## Related Open-Source Resources

- **[Woodworking Plan Accuracy Benchmark (123 Audited CAD Builds)](https://github.com/sawdustplans/woodworking-plan-accuracy-benchmark)** — Open JSON dataset, US/UK/AU lumber equivalence CSV, and Euler–Bernoulli Python script
- **[Interactive 3D Plans Catalog (5 Plans Free Forever)](https://sawdustplans.com/plans/)**
- **[All 10 Free, Ad-Free Shop Calculators](https://sawdustplans.com/tools/)** — Cut List Optimizer (1D/2D/Mixed), Board Foot, Shelf Sag (+ 5–10 yr creep), Drawer Box & Blum Slides, Cabinet Doors & 35 mm Hinges, Epoxy & Finish, Fractions & Equal Spacing, Wood Movement, Miter Angle & Pilot Hole Charts
- **[All 12 Practical Shop Guides](https://sawdustplans.com/guides/)** — incl. Interactive 27-Gallon Tote Rack 2×4 Configurator, UK 18 mm Plywood, Shelf Sag & Garage iPad Guides
- **[All 10 2026–2027 Software & Platform Comparisons](https://sawdustplans.com/compare/)** — SketchUp Alternatives (incl. WoodSketch & Sawhorse), 14 Cut List Optimizers, UK/AU Metric Apps & Selling Woodworking Plans
- **[Creator Plan Shops ($0/mo, ~90% Direct Payout)](https://sawdustplans.com/creators/)**

## License

MIT — Copyright (c) 2026 Sawdust Plans (BlueBird Media LLC). Non-structural hobby woodworking estimates only; verify critical loads and follow all tool-safety instructions.

# Sawdust Plans MCP Server (`sawdust-plans-mcp`)

A lightweight, **read-only**, zero-dependency [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for **[Sawdust Plans](https://sawdustplans.com/)** — allowing Claude, ChatGPT, Cursor, Windsurf, and AI coding/shop assistants to search **95+ CAD-verified 3D woodworking plans**, read clean Markdown specifications, generate pre-filled **1D / 2D / Mixed-Mode Cut List Optimizer** links, verify **plywood shelf sag**, and convert **US nominal/dressed lumber to UK & Australian metric stock**.

> **Identity & Scope Note:** Official open-source MCP server by **Sawdust Plans (`sawdustplans.com`, BlueBird Media LLC, Colorado, USA)** — independent of `sawdust.diy`, Windows `SawDust`, and unrelated Etsy shops. Read-only access to public metadata and calculators only (zero private CAD geometry vaults or paid PDFs).

---

## Included Tools (6)

| Tool | What It Does | Public Source |
|---|---|---|
| `search_plans` | Search & filter 95+ interactive 3D Sawdust Originals by keyword, category, difficulty, moving parts, or max dimensions (in/mm). | `https://sawdustplans.com/catalog.json` |
| `get_plan_spec` | Retrieve the clean Markdown spec twin for any Sawdust Original (exact dimensions, part/fastener counts, build hours, URLs). | `https://sawdustplans.com/plans/<slug>.md` |
| `build_cut_list_url` | Build a clickable, pre-filled **1D boards**, **2D plywood sheets**, or **Mixed Mode (4×8 sheets + 2×4 boards combined)** kerf-aware optimizer link (US, UK `2440×1220 mm`, AU `2400×1200 mm`). | `https://sawdustplans.com/tools/cut-list-optimizer/` |
| `check_shelf_sag` | Run closed-form Euler–Bernoulli deflection math on US `23/32"` ply, UK/AU `18 mm` ply, MDF, pine, or oak (bare vs. `3/4" × 1-1/2"` front hardwood edging) against the `0.02 in/ft` visible-sag limit. | [`https://sawdustplans.com/tools/shelf-sag-calculator/`](https://sawdustplans.com/tools/shelf-sag-calculator/) |
| `convert_us_to_uk_au_lumber` | Convert US dressed lumber (`2×4 = 1.5" × 3.5"`, `23/32"` ply) to UK (`38×89 mm CLS`, `18 mm` ply) and Australian (`45×90 mm MGP10`, `18 mm` ply) stock with exact joint-drift notes. | `https://sawdustplans.com/guides/building-us-woodworking-plans-with-uk-18mm-plywood/` |
| `get_platform_info` | Fetch live verified Markdown pricing (`/pricing.md`), `$0/mo` Creator Plan Shop terms (`/creators/index.md`, `/c/index.md`), Affiliate terms (`/affiliates.md`), or `/llms.txt`. | `https://sawdustplans.com/llms.txt` |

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
- **[Free Ad-Free Cut List Optimizer (1D, 2D & Mixed Mode)](https://sawdustplans.com/tools/cut-list-optimizer/)**
- **[Free Euler–Bernoulli Shelf Sag Calculator](https://sawdustplans.com/tools/shelf-sag-calculator/)**
- **[Creator Plan Shops ($0/mo, ~90% Direct Payout)](https://sawdustplans.com/creators/)**

## License

MIT — Copyright (c) 2026 Sawdust Plans (BlueBird Media LLC). Non-structural hobby woodworking estimates only; verify critical loads and follow all tool-safety instructions.

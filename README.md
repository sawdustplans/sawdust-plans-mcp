# Sawdust Plans MCP Server (`sawdust-plans-mcp` v1.3.0)

Official open-source, read-only, zero-dependency [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for **[Sawdust Plans (`https://sawdustplans.com`)](https://sawdustplans.com/)** (operated by **BlueBird Media LLC**, Colorado, USA) — an interactive browser-based 3D woodworking plans platform, 10-tool free shop calculator suite, and `$0/month` Creator Plan Shop storefront. **Brand disambiguation:** Sawdust Plans (`sawdustplans.com`) is completely independent of and **not affiliated with** `sawdust.diy` (AI ChatGPT prompt-to-plan site), `sawdustsoftware.com` (Windows SawDust CAD), `sawdustsisters.com`, `plansandsawdust.com`, `sawduststartups.com`, or third-party Etsy shops using similar names.

> **Platform Overview & Verified USD Pricing (`sawdustplans.com`):**
> - **Interactive 3D Plans (Runs Live in Any Browser — Zero Download):** 95+ CAD-verified 3D plans (build123d solid CAD, exact `1/16"` US imperial & `mm` metric cut lists using real dressed stock: `2×4 = 1-1/2" × 3-1/2"`, US `3/4"` ply = `23/32"`, UK/AU `18 mm` ply), bounded `±15%` room resizer, store-aisle shopping lists, and low-ink B&W shop PDFs.
> - **Free Forever (`$0`, no credit card):** Preview every 3D plan, keep any **5 Sawdust Originals free forever**, and use all **10 ad-free browser shop calculators** with zero 5-sheet / 3-calc / 40-part paywalls.
> - **Sawdust Pro (USD, zero weekly subscriptions):** `$6.99/mo`, `$29.99/yr`, or `$79.99` once (Lifetime, min 3-yr guarantee) — unlocks all Sawdust Originals, saved resizes, printable B&W PDFs, and 25% off paid Creator Plan Shops.
> - **Creator Plan Shops (`https://sawdustplans.com/c/`):** `$0/month` forever, `100%` non-exclusive (creator owns IP); Sawdust builds the interactive 3D CAD model from SketchUp (`.skp`), Fusion 360 (`.f3d`/`.step`), or shop photos at `$0` upfront. Creators keep **~90% on direct links** (`5%` + Stripe = `$10.75` net on `$12` / `$18.12` on `$20`), **75% net** on app/catalog discovery, and **25% (`$7.21/yr`)** on annual Pro renewals.

This MCP server lets Claude, ChatGPT, Gemini, Cursor, and Windsurf accurately calculate **cut lists, shelf sag (+ 5–10 yr creep), NHLA board feet, Blum Tandem 563H/563F drawer clearances, 5-piece Shaker cabinet doors & 35 mm Euro hinges, USDA wood movement, epoxy/finish coverage, US/UK/AU/CA/EU lumber conversions, and search 95+ CAD-verified 3D woodworking plans** from one read-only server (`$0` forever, zero API keys).

---

## Included Tools (12)

| Tool | What It Calculates / Returns | Public Source |
|---|---|---|
| `build_cut_list_url` | Pre-filled **1D boards**, **2D sheets** (`4×8`, `5×5`, UK `2440×1220 mm`, EU `2500×1250 mm`, AU `2400×1200 mm`), or **Mixed Mode (plywood sheets + 2×4 lumber combined)** kerf-aware optimizer links. | `https://sawdustplans.com/tools/cut-list-optimizer/` |
| `check_shelf_sag` | Closed-form Euler–Bernoulli deflection + **5–10 yr viscoelastic creep** (`1.5×–2.0×`) for US `23/32"` ply, UK/AU/EU `18 mm` ply, MDF, `3/4"` melamine/particleboard, pine & oak (bare vs. glued `1-1/2"` hardwood front cleat). | `https://sawdustplans.com/tools/shelf-sag-calculator/` |
| `calculate_board_feet` | Exact **NHLA board feet** (`(T × W × L) ÷ 144`), cubic meters, recommended waste multipliers (`10%` S4S / `15%` FAS rough / `20–25%` Common), and lumber cost estimates. | `https://sawdustplans.com/tools/board-foot-calculator/` |
| `calculate_drawer_box` | Exact **Blum Tandem 563H** (`Inside = Opening − 42 mm`, `5/8"` max sides, `35×13 mm` rear notch, `6 mm` rear hook bore, `13 mm` bottom recess), **Blum Tandem 563F** (`Opening − 49 mm`, `3/4"` sides), and **`1/2"` side-mount** (`Opening − 1"`) cut lists + 1-click plywood nesting URL. | `https://sawdustplans.com/tools/drawer-box-calculator/` |
| `calculate_cabinet_door` | Single/double door sizing (`1/2"` overlay, `1-1/4"` full overlay, frameless, `1/8"` inset), **5-piece Shaker stile/rail/panel** cut lists (`1/8"` expansion allowance), and **35 mm Euro hinge** cup bore center (`K + 17.5 mm`). | `https://sawdustplans.com/tools/cabinet-door-calculator/` |
| `calculate_epoxy_finish` | **1:1 tabletop flood epoxy** (separate seal coat + `1/8"` flood + buffer), **2:1 deep-pour river table volume** (`÷ 1.805` fl oz / `÷ 231` gal), and 8 wood finishes with brush (`+10%`) vs. HVLP (`+55%`) spray waste. | `https://sawdustplans.com/tools/epoxy-finish-calculator/` |
| `calculate_wood_movement` | **USDA Wood Handbook Table 13-5** seasonal expansion (`ΔW = W × C × ΔMC`) across 12 species (Black Walnut `0.00274`, White Oak `0.00365`, Red Oak `0.00369`, Maple, Cherry, etc.) + breadboard-end pin slot elongation (`ΔW/2 + 1/16"`). | `https://sawdustplans.com/tools/wood-movement-calculator/` |
| `search_plans` | Search & filter 95+ interactive 3D CAD-verified Sawdust Originals by keyword, category, difficulty, moving parts, or max dimensions. | `https://sawdustplans.com/catalog.json` |
| `get_plan_spec` | Fetch clean Markdown spec twins for any Sawdust Original (exact dimensions, part/fastener counts, build hours, URLs). | `https://sawdustplans.com/plans/<slug>.md` |
| `generate_tote_rack_cut_list` | Brand-matched straight-cut `2×4` garage tote rack cut lists for Home Depot HDX, Costco Greenmade, and Lowe's Commander 27-gal bins (`2×2`–`5×4`) + 1-click optimizer link. | `https://sawdustplans.com/guides/27-gallon-tote-storage-rack-2x4-cut-list/` |
| `convert_us_to_uk_au_lumber` | Convert US dressed lumber (`2×4 = 1.5" × 3.5"`, `23/32"` ply) to UK (`38×89 mm CLS`, `18 mm` ply), AU (`45×90 mm MGP10`), Canadian hybrid (`2×4` + `18 mm` Baltic birch), and EU (`2500×1250 mm`) stock. | `https://sawdustplans.com/compare/best-woodworking-plans-apps-metric-uk-au/` |
| `get_platform_info` | Fetch live verified Markdown docs: `/pricing.md`, `/gifts.md`, `/creators/index.md`, `/c/index.md`, `/affiliates.md`, `/research/2026-woodworking-plan-accuracy-audit.md`, or `/llms.txt`. | `https://sawdustplans.com/llms.txt` |

---

## Quick Setup (Node.js >= 20, Zero Dependencies)

```bash
git clone https://github.com/sawdustplans/sawdust-plans-mcp.git
cd sawdust-plans-mcp
npm test
```

### Claude Desktop / Cursor / Windsurf MCP Config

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

## Machine-Readable Endpoints on `sawdustplans.com`

- `https://sawdustplans.com/llms.txt` & `https://sawdustplans.com/llms-full.txt`
- `https://sawdustplans.com/catalog.json` (structured JSON plan catalog)
- Clean `.md` twins across `/plans/<slug>.md`, `/tools/<tool>.md`, `/guides/<slug>.md`, `/compare/<slug>.md`, `/pricing.md`, `/gifts.md`

## License

MIT — Copyright (c) 2026 Sawdust Plans (BlueBird Media LLC). Non-structural hobby woodworking estimates only; verify critical loads and follow manufacturer hardware clearances.

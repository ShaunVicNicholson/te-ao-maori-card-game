# Te Ao Māori Deck-Builder

**Stage 1 Playable Vertical Slice (`v0.1.0-stage1`)**

A 2.5D tactical auto-battler card game inspired by Te Ao Māori pūrākau, built with strict separation between the deterministic combat engine (**THE BRAIN**) and the 2.5D Three.js / React UI presentation layer (**THE SKIN**).

## Tech Stack

- **React 18** & **TypeScript**
- **Vite** (dev server & production bundler)
- **Three.js** & **React Three Fiber** (`@react-three/fiber`) for the angled 2.5D Wharenui battlefield
- **Vitest** for pure combat engine unit tests
- **Capacitor-ready** folder layout and touch-first 16:9 landscape controls

## Architecture (Strict Brain vs. Skin Separation)

The presentation layer never computes combat math, damage totals, targeting, or RNG. It reads immutable `MatchState` snapshots and `EngineEvent` logs emitted by `/src/engine/` and dispatches typed player actions.

```text
/src/engine/     Pure TypeScript deterministic combat engine (zero React, DOM, Three.js, or storage imports)
/src/data/       Data-driven cards, heroes, skills, and asset IDs (cards.json)
/src/scene/      2.5D Three.js / R3F Wharenui arena, GLSL Tā Moko & pāua shaders, dynamic lanes,
                 2.5D Graveyard pedestals, VFX, procedural canvas textures & Web Audio SFX fallbacks
/src/ui/         Touch-first 16:9 HUD, modals, 4-tab Entity Inspector, career persistence (localStorage,
                 ready for Supabase), and 3-way Reo Rua localization
/public/assets/  Asset drop folders (cards, frames, arenas, models, finishers, audio) preserved via .gitkeep
```

## Stage 1 Completed Features

- **Strict Alternating Player-by-Player Turns:** Deck Heroes-style turn flow where only the active side restacks, draws, ticks Wait Timers, deploys, triggers Whakapapa/Hero Skills, and attacks left-to-right, plus the **Wero Opening Phase** (*Measured Response* vs. *Fierce Challenge*).
- **Dynamic `0 → 10` On-Deploy Lanes:** Starts open with zero pre-drawn empty lane boxes; deploys push new split-lane tiles (`LANE_CREATED`) and trailing empties collapse (`LANES_COLLAPSED`). Supports split-lane terrains (*Ngahere Canopy* vs. *Rarohenga Mist*) and Tāne-over-Whiro **Instant Lane Terrain Override**.
- **Physical 2.5D Graveyard Pedestals:** Clickable stone-carved Graveyards on the right flank with stacked miniature cards, Inspector Drawer (**Graveyard** & **Exiled** tabs), Resurrection (`UNIT_RESURRECTED`), and 5-Star Anti-Resurrection (`GRAVEYARD_SEAL`, `DISPOSAL`, `EXILE_GRAVEYARD`).
- **Hero Whakapapa Thresholds (`2 / 4 / 6 / 8 / 10`):** Escalating 5-tier faction synergies with Hero 100-Mana Active Skills and converging energy threads/beams.
- **Full-Viewport Framing & Camera Zoom:** Aspect-aware 2.5D camera auto-fit with smooth user zoom controls (`-` / `Auto` / `+`, mouse wheel, and mobile pinch-to-zoom).
- **Deterministic Auto-Play:** Pure tactical helper (`computeAutoPlayActions`) driving paced automatic deployment synchronized with the playback speed toggle.
- **Unified 4-Tab Card & Hero Inspector Modals:** Accessible on every Creature card and both Heroes — *Bio & Stats*, *Abilities & Tā Moko Learnt Skill*, *Tā Moko History*, and *Battle Record & Kill Borders* (`100` / `1,000` / `10,000` / `100,000` visual-only Kill Milestone Borders).
- **Hero Lv 1–10 Shard Progression & Mauri Power:** Hero scaling via Star Level (`1–5 ★`) and Level (`Lv 1–10`) in `activeDeckMauriPower`, with Kill Borders contributing `0` combat power.
- **Hero Striking & Hook-Drag Mechanics:** Showcase `hero_maui_01` (**Māui — *Te Matau-a-Māui***) drags the strongest enemy to Lane 0 (`UNIT_DRAGGED_TO_FRONT`) and strikes `1x` (Lv 1–4), `2x` (Lv 5–9), or `5x` (Lv 10) sequentially (`HERO_STRIKE_RESOLVED`).
- **3-Way Reo Rua Toggle:** Switch cleanly between *English*, *Reo Rua* (bilingual with tap-to-read glossary), and *Full Te Reo Māori*.

## Local Commands

```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
```

> On Windows PowerShell where script execution policy restricts `npm.ps1`, use `npm.cmd` (e.g., `npm.cmd test`, `npm.cmd run build`).

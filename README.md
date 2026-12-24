# Te Ao Māori Deck-Builder

**Stage 2 Playable Alpha (`v0.2.0-stage2-alpha`)**

A 2.5D tactical auto-battler card game inspired by Te Ao Māori pūrākau, built with strict separation between the deterministic combat engine (**THE BRAIN**) and the 2.5D Three.js / React UI presentation layer (**THE SKIN**).

## Tech Stack

- **React 18** & **TypeScript**
- **Vite** (dev server & production bundler)
- **Three.js** & **React Three Fiber** (`@react-three/fiber`) for the angled 2.5D Split Hero-Domain battlefield
- **Vitest** for pure combat engine and deck-store unit tests
- **Capacitor-ready** folder layout and touch-first 16:9 landscape controls

## Architecture (Strict Brain vs. Skin Separation)

The presentation layer never computes combat math, damage totals, targeting, or RNG. It reads immutable `MatchState` snapshots and `EngineEvent` logs emitted by `/src/engine/` and dispatches typed player actions.

```text
/src/engine/     Pure TypeScript deterministic combat engine (zero React, DOM, Three.js, or storage imports)
/src/data/       Data-driven cards, heroes, skills, and asset IDs (cards.json)
/src/scene/      2.5D Three.js / R3F Split Hero-Domain battlefield, GLSL Tā Moko (single, 2-trait & 5-trait)
                 & pāua shaders, dynamic single-side lanes, 2.5D Deck & Graveyard pedestals, VFX,
                 procedural canvas textures & silent-until-asset audio engine
/src/ui/         Touch-first 16:9 HUD, Deck Builder, Maramataka Lunar Wheel, 4-tab Entity Inspector,
                 career/deck persistence (localStorage, ready for Supabase), and 3-way Reo Rua localization
/public/assets/  Asset drop folders (cards, frames, arenas, models, finishers, audio) preserved via .gitkeep
```

## Stage 2 Playable Alpha Features

### Roster (10 Heroes & 36 Creatures)
- **10 Playable Heroes (2 per Atua):** Five balanced `4★` Starters (*Te Wao Nui*, *Te Pōuri*, *Hinemoana*, *Hau-Rangi*, *Kāwhia Toa*) and five flagship `5★` Strikers/Ascension Heroes (*Kauri Ariki*, *Whiro-te-Tipua*, *Kupe-o-te-Moana*, *Te Āwhā Nui*, *Tū-Rangatira*) with **Lv 1–10 Shard progression**, `lv1 / lv5 / lv10` active skill milestones, Hook-Drag & Multi-Strike abilities, and full `2 / 4 / 6 / 8 / 10` Whakapapa trees.
- **36 Creatures (7 per Atua + Universal 5-Trait Māui):** Includes the 2-Trait `5★` hybrid **Te Pouākai** (`TAWHIRIMATEA` + `TANE_MAHUTA` Conditional Whakapapa Conduit) and **Māui-tikitiki-a-Taranga** (`tipua_maui`, `5★` Universal 5-Trait Tipua card contributing `+1` Wildcard to the dominant Whakapapa and locking/reshifting across all 5 elemental forms).

### Combat & Systems (`/src/engine/`)
- **Strict Alternating Player-by-Player Turns:** Only the active side restacks, draws, ticks Wait Timers, deploys, triggers Whakapapa/Hero Skills, and attacks left-to-right while the opponent defends.
- **Fair Initiative & Symmetric Wero:** Configurable Turn Order (`Random 50/50 | You First | Enemy First`) driven by deterministic `rngSeed`, auto-resolving Enemy Wero when the Player goes first (`WERO_RESOLVED`) with active Turn-1 opening tempo.
- **5-Atua Directional Counter Cycle & Instant Terrain Overrides:** `Tāwhirimātea → Tāne-mahuta → Whiro → Tangaroa → Tūmatauenga → Tāwhirimātea` (`+20%` damage dealt, `-15%` taken, and Instant Lane Terrain Override shatter shockwave).
- **Dynamic `0 → 10` Single-Side Lanes:** Starts open with zero pre-drawn empty lane boxes; each deploy manifests only the active player's lane half (`LANE_CREATED`) and trailing empties collapse cleanly (`LANES_COLLAPSED`).
- **Graveyards, Resurrection & 5-Star Anti-Resurrection:** Physical 2.5D Graveyard pedestals with Resurrection (`UNIT_RESURRECTED`), `GRAVEYARD_SEAL` lock chains, `DISPOSAL`, and `EXILE_GRAVEYARD`.
- **Deterministic 5-Phase Maramataka Lunar Cycle:** Rotates every 2 full rounds across *Hoata*, *Tangaroa-a-mua*, *Tamatea*, *Rākaunui*, and *Whiro* (`MARAMATAKA_SHIFTED`), paired with an interactive Maramataka Lunar Wheel HUD.
- **Career Records & Kill Milestone Borders:** Per-card and per-Hero lifetime combat ledgers (`localStorage`, ready for Supabase) with visual-only `100` / `1,000` / `10,000` / `100,000` Kill Milestone Borders.

### Deck Builder & UX (`/src/ui/`)
- **Account Level Progression (`Lv 1–100`) & Dynamic Weighted Deck Cost:** Slot unlocks (`Lv 1–10`), `10 → 180` max deck cost capacity, and per-card effective cost scaling (`base + level/3 + breakthrough + 4th skill`) validated purely by `validateDeck()`.
- **6 Unlockable Renameable Custom Deck Tabs (`Lv 1 / 5 / 10 / 15 / 20 / 25`):** Independent Hero + Card loadouts with Unicode / Te Reo Māori macron support (`ā ē ī ō ū`).
- **3 Native Layouts:** **Curve Stack** (*Rārangi Wā*), **Compact List** (*Rārangi Kōpaki*), and **Slot Grid** (*Pae Kāri*), persisted to `localStorage`.
- **Workflow & HUD Controls:** Real-time **Search**, **Clear All**, **Quick Save**, **Global Fullscreen (`⛶`)**, **Camera Zoom (`- / Auto / +`, wheel, pinch)**, **Auto-Play** toggle, de-crowded **`⚙ Settings` popover**, framed left-flank Hero portraits, collapsed **Reo Glossary (?)** drawer, and **3-way Reo Rua toggle** (*English* | *Reo Rua* | *Full Te Reo Māori*).
- **Silent Prototyping Audio:** Zero continuous procedural Web Audio drones or hums; crisp toggleable one-shot SFX play for actions while background stems load only when real `.ogg`/`.mp3` *Taonga Pūoro* files exist in `/public/assets/audio/`.

### 2.5D Visuals (`/src/scene/`)
- **Open Split Hero-Domain Battlefield & Perimeter Borders:** No brown wooden board slab or timber rails. Player (bottom) and Enemy (top) halves dynamically render their active Hero's Atua domain backdrop, ambient particles, and glowing carved elemental perimeter border (brightening with Whakapapa tiers `2 / 4 / 6 / 8 / 10`), with static asset hooks for `/assets/arenas/domain_{faction}.webp` and `/assets/frames/border_domain_{faction}.webp`.
- **Synchronized 5-Atua Theming Across All Surfaces:** Both Hero boxes, portrait frames, HP bars, Whakapapa pips, Split Hero-Domain halves/borders, face-down Enemy Hand card-back rims, and all four 2.5D pedestals (**Te Pūranga**, **Te Pō • Pile**, **Pūranga Hoariri**, **Rarohenga**) dynamically match their active Hero's Atua palette.
- **Independent Split-Half Center Lighting & Symmetric Fog-of-War:** Empty center horizon remains unlit; deployed halves light strictly in each card's own Atua color without cross-center bleed. Opponent Hand displays strictly face-down card backs via `getSanitizedMatchStateForPlayer()`.
- **Multi-Trait Split Tā Moko Shader:** Custom GLSL shaders (Three.js `r152+` color-managed) driving both 2-Trait *Te Pouākai* and 5-Trait *Māui* (`tipua_maui`), keeping dormant sectors in stone-grey while igniting active forms in their Atua color.

## Local Commands

```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
```

> On Windows PowerShell where script execution policy restricts `npm.ps1`, use `npm.cmd` (e.g., `npm.cmd test`, `npm.cmd run build`).

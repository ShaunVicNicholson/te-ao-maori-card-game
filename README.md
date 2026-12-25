# Kaitiaki of the Five Atua

*Kaitiakitanga Studios* — **Milestone `v0.3.0-88cards` / `v0.3.1-deckbuilder-polish`** (Full 88-Card & 25-Hero Expansion + Full-Stage Animated Deck Builder)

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
/src/data/       Data-driven cards, heroes, skills, and asset IDs (cards.json — 25 Heroes, 88 Creatures)
/src/scene/      2.5D Three.js / R3F Split Hero-Domain battlefield, GLSL Tā Moko (single, 2-trait & 5-trait)
                 & 5★ Mythic animated pāua shaders, dynamic single-side lanes, 2.5D Deck & Graveyard
                 pedestals, VFX, zero-404 drop-in asset resolvers, procedural textures & silent-until-asset audio
/src/ui/         Touch-first 16:9 HUD, Wharehanga two-tier Deck Builder, full-screen Hero backdrops,
                 5★ animated card surfaces, Maramataka Lunar Wheel, 4-tab Entity Inspector,
                 career/deck persistence (localStorage, ready for Supabase), and 3-way Reo Rua localization
/public/assets/  Asset drop folders (cards, frames, arenas, models, finishers, audio) preserved via .gitkeep
```

## Milestone `v0.3.0-88cards` Highlights

### Expanded Roster (25 Playable Heroes & 88 Unique Creatures)
- **25 Playable Heroes (5 per Atua — `1★` through `5★`):**
  - Added **15 new Starter & Early-Game Heroes** (`1★`, `2★`, and `3★` per Atua) with progressive Base HP (`1,600–2,700`) and rarity-gated `learnedWhakapapaTiers` scaling (`1★: [2, 4]`, `2★: [2, 4, 6]`, `3★: [2, 4, 6, 8]`, `4★–5★: [2, 4, 6, 8, 10]`).
  - Retains all **10 existing `4★` Veterans and `5★` Flagship Strikers** (*Te Wao Nui*, *Te Pōuri*, *Hinemoana*, *Hau-Rangi*, *Kāwhia Toa*, *Kauri Ariki*, *Whiro-te-Tipua*, *Kupe-o-te-Moana*, *Te Āwhā Nui*, *Tū-Rangatira*) with **Lv 1–10 Shard progression**, `lv1 / lv5 / lv10` skill milestones, and Hook-Drag / Multi-Strike abilities.
- **88 Unique Creatures:**
  - Full Aotearoa Pūrākau, Wildlife, **6 Habitat-Distinct Taniwha variants** (*Taniwha Awa*, *Taniwha Moana*, *Kaikaiāwaro*, *Horomatangi*, *Ngāke & Whātaitai*, *Pekehaua*), and all **12 Multi-Trait `5★` Legends & Primordials** (*Māui*, *Te Pouākai*, *Kupe*, *Hinenuitepō*, *Te Hoata*, *Rātā*, *Tāwhaki*, *Mataora*, *Ngā Matariki*, *Ngātoroirangi*, *Ranginui*, *Papatūānuku*).

### Space-Limit-Only Deck Freedom (`/src/engine/`)
- Zero artificial per-deck caps on Multi-Trait / multi-color cards, `5★`/`4★` rarities, or duplicate copies.
- Decks are balanced strictly by **Account Level Unlocked Slots (`1–10`)** and dynamic level-weighted **Deck Space (`10 → 180`)** evaluated purely by `validateDeck()`.
- Supports clearable blank drafting (`heroId: string | null`, down to `0` cards), gating **Launch Battle** until `1` Hero + `1+` cards are slotted within available Deck Space.

### Overhauled Deck Builder (`Wharehanga`) & Living `5★` Visuals (`/src/ui/` & `/src/scene/`)
- **Full-Stage Live `ResizeObserver` `5:7` Active Hero Slot & `2×5` Card Grid:** Boxless upper stage dynamically measures its container to maximize exact `5:7` playing-card dimensions directly over the full-screen Hero backdrop (`~94%–97%` fill with zero wrapper box or empty margins), pairing caption-free Hero crest art with a pixel-flush `2×5` grid, translucent dark glass slots, and proportional `cqw` typography across cards and Hero controls (and matching `Curve Stack` / `Compact List` height).
- **Full-Screen Equipped Hero Backdrops:** Dedicated fixed viewport backdrop behind the entire Deck Builder with smooth opacity crossfade, zero-404 drop-in support for `/assets/arenas/hero_backdrop_{heroId}.webp|.webm|.mov`, refined static Atua compositions for `1★–4★` Heroes, and live 60 FPS animated procedural canvases for `5★` Mythic Heroes (with `prefers-reduced-motion` guard).
- **Live Animated `5★` Mythic Creature Cards:** GPU-accelerated flowing Atua auras, rising elemental motes, *Tā Moko* shimmer, and diagonal iridescent *pāua* holographic foil sweeps (plus zero-404 `.webm`/`.mov` drop-in support and `IntersectionObserver` off-screen pause culling) across the Deck Builder conveyor, 10-card deck slots, 4-tab Inspector, Player Hand, and 2.5D Battlefield shader — while `1★–4★` cards remain crisp and static.
- **Click-Hero Selection Menu Modal:** Sideways-scrolling `25`-Hero framed portrait window with Search, Atua, `1★–5★`, `Lv 1/5/10` controls, and `‹` / `›` arrows. Left-click equips and closes the menu; right-click / `ⓘ` opens the 4-tab Hero Details Modal on top without closing the Hero Menu (`Escape` closes Inspector first).
- **Bottom Horizontal 88-Card Conveyor & Controls:** Unclipped filter & sort toolbar (`Search`, `Atua`, `Multi-Trait`, `Star`, `Wait`, `Sort: Wait | Cost | Rarity | ATK`), full-height flanking `‹` / `›` scroll arrows, mouse-wheel horizontal scroll, Left-Click Hold & Drag slotting (preserving touch horizontal swipe), and Right-Click (`onContextMenu`) / `ⓘ` / touch long-press 4-tab Card Details inspection.

## Core Combat & 2.5D Battlefield Systems

- **Strict Alternating Player-by-Player Turns:** Only the active side restacks, draws, ticks Wait Timers, deploys, triggers Whakapapa/Hero Skills, and attacks left-to-right while the opponent defends.
- **Fair Initiative & Symmetric Wero:** Configurable Turn Order (`Random 50/50 | You First | Enemy First`) driven by deterministic `rngSeed`, auto-resolving Enemy Wero when the Player goes first (`WERO_RESOLVED`) with active Turn-1 opening tempo.
- **5-Atua Directional Counter Cycle & Instant Terrain Overrides:** `Tāwhirimātea → Tāne-mahuta → Whiro → Tangaroa → Tūmatauenga → Tāwhirimātea` (`+20%` damage dealt, `-15%` taken, and Instant Lane Terrain Override shatter shockwave).
- **Dynamic `0 → 10` Single-Side Lanes:** Starts open with zero pre-drawn empty lane boxes; each deploy manifests only the active player's lane half (`LANE_CREATED`) and trailing empties collapse cleanly (`LANES_COLLAPSED`).
- **Graveyards, Resurrection & 5-Star Anti-Resurrection:** Physical 2.5D Graveyard pedestals with Resurrection (`UNIT_RESURRECTED`), `GRAVEYARD_SEAL` lock chains, `DISPOSAL`, and `EXILE_GRAVEYARD`.
- **Deterministic 5-Phase Maramataka Lunar Cycle:** Rotates every 2 full rounds across *Hoata*, *Tangaroa-a-mua*, *Tamatea*, *Rākaunui*, and *Whiro* (`MARAMATAKA_SHIFTED`), paired with an interactive Maramataka Lunar Wheel HUD.
- **Open Split Hero-Domain Battlefield & Synchronized 5-Atua Theming:** Player and Enemy halves, Hero panels, portrait frames, Whakapapa pips, face-down Enemy Hand rims, and all four 2.5D pedestals (**Te Pūranga**, **Te Pō • Pile**, **Pūranga Hoariri**, **Rarohenga**) dynamically match their active Hero's Atua palette, with silent prototyping audio (toggleable one-shot SFX only until real `.ogg`/`.mp3` *Taonga Pūoro* stems are added).
- **Career Records & Kill Milestone Borders:** Per-card and per-Hero lifetime combat ledgers (`localStorage`, ready for Supabase) with visual-only `100` / `1,000` / `10,000` / `100,000` Kill Milestone Borders.

## Local Commands

```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
```

> On Windows PowerShell where script execution policy restricts `npm.ps1`, use `npm.cmd` (e.g., `npm.cmd test`, `npm.cmd run build`).

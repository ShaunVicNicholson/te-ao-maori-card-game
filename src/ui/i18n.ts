import type { AtuaFaction, MaramatakaPhase, MatchEndReason } from '../engine';

export type LanguageMode = 'EN' | 'REO_RUA' | 'MI';

export function formatMatchEndReason(
  reason: MatchEndReason | undefined,
  winner: 'PLAYER' | 'ENEMY' | 'DRAW' | null,
  lang: LanguageMode
): string {
  if (!reason) {
    return winner === 'DRAW'
      ? lang === 'MI'
        ? 'Kua mutu te pakanga'
        : 'Match Complete'
      : lang === 'MI'
      ? 'Kua hinga te hoariri'
      : 'Victory Achieved';
  }
  if (reason === 'HERO_DEATH') {
    if (winner === 'DRAW') {
      return lang === 'MI'
        ? 'I hinga ngā Rangatira e rua'
        : lang === 'REO_RUA'
        ? 'Both Rangatira (Heroes) Fell'
        : 'Both Heroes Defeated';
    }
    if (winner === 'PLAYER') {
      return lang === 'MI'
        ? 'Kua hinga te Rangatira hoariri'
        : lang === 'REO_RUA'
        ? 'Enemy Rangatira (Hero) Defeated'
        : 'Enemy Hero Defeated';
    }
    return lang === 'MI'
      ? 'Kua hinga tō Rangatira'
      : lang === 'REO_RUA'
      ? 'Your Rangatira (Hero) Fell'
      : 'Your Hero Fell';
  }
  if (reason === 'BOARD_WIPE') {
    if (winner === 'DRAW') {
      return lang === 'MI'
        ? 'Kua kore ngā kāri katoa'
        : 'All Units on Both Sides Defeated';
    }
    if (winner === 'PLAYER') {
      return lang === 'MI'
        ? 'Kua hinga ngā hoariri katoa'
        : 'All Opposing Units Defeated';
    }
    return lang === 'MI'
      ? 'Kua hinga ō kāri katoa'
      : 'All Allied Units Defeated';
  }
  // SUDDEN_DEATH_TIMEOUT
  return lang === 'MI'
    ? 'Whakatau Mate Ohorere (Rauna 30)'
    : lang === 'REO_RUA'
    ? 'Sudden Death Resolution (Round 30)'
    : 'Sudden Death Resolution';
}

export interface ReoGlossaryEntry {
  term: string;
  pronunciation: string;
  meaning: string;
}

export const REO_GLOSSARY: Record<string, ReoGlossaryEntry> = {
  Whakapapa: {
    term: 'Whakapapa',
    pronunciation: 'FAH-kah-pah-pah',
    meaning: 'Genealogy, lineage & layered connection. Having 2 or 3 matching-Atua units on the battlefield awakens Hero Whakapapa bonuses.',
  },
  Mākutu: {
    term: 'Mākutu',
    pronunciation: 'MAH-koo-too',
    meaning: 'Curse or dark spiritual affliction used by Whiro (Silence, Backlash, and Locked Lane). Always distinct from Tapu.',
  },
  Whakanoa: {
    term: 'Whakanoa',
    pronunciation: 'FAH-kah-noh-ah',
    meaning: 'Purifying cleanse restoring balance. Removes active Mākutu seals, backlash curses, and blight before combat strikes.',
  },
  Wero: {
    term: 'Wero',
    pronunciation: 'WEH-roh',
    meaning: 'Ceremonial opening challenge replacing arbitrary coin flips. Player 2 chooses Measured Response or Fierce Challenge.',
  },
  Mauri: {
    term: 'Mauri',
    pronunciation: 'MOW-ree',
    meaning: 'Life force and vital essence. When a unit falls, its Mauri orb arcs into the Graveyard.',
  },
  Ngahere: {
    term: 'Ngahere',
    pronunciation: 'NGAH-heh-reh',
    meaning: 'Living forest domain of Tāne-mahuta. Regenerates HP and reinforces Root Barriers at round end.',
  },
  Rarohenga: {
    term: 'Rarohenga',
    pronunciation: 'RAH-roh-heh-ngah',
    meaning: 'Underworld realm of Whiro. Drains opposing ATK and inflicts necrotic chip damage.',
  },
  Mana: {
    term: 'Mana',
    pronunciation: 'MAH-nah',
    meaning: 'Spiritual authority & combat charge (0–100). Automatically unleashes your Hero’s active skill at 100 Mana.',
  },
  Atua: {
    term: 'Atua',
    pronunciation: 'AH-too-ah',
    meaning: 'Ancestral elemental deities governing each faction (Tāne-mahuta, Tangaroa, Tāwhirimātea, Tūmatauenga, and Whiro).',
  },
  Maramataka: {
    term: 'Maramataka',
    pronunciation: 'MAH-rah-mah-tah-kah',
    meaning: 'The Māori lunar calendar. Rotates every 2 full rounds across Hoata, Tangaroa-a-mua, Tamatea, Rākaunui, and Whiro to empower each Atua.',
  },
};

export interface MaramatakaPhaseI18n {
  title: Record<LanguageMode, string>;
  bonus: Record<LanguageMode, string>;
  shortLabel: Record<LanguageMode, string>;
  factionLabel: Record<LanguageMode, string>;
  glyph: string;
  color: string;
  ringGlow: string;
}

export const ATUA_LABELS: Record<AtuaFaction, Record<LanguageMode, string>> = {
  TANE_MAHUTA: { EN: 'Forest', REO_RUA: 'Tāne-mahuta', MI: 'Tāne-mahuta' },
  TANGAROA: { EN: 'Ocean', REO_RUA: 'Tangaroa', MI: 'Tangaroa' },
  TAWHIRIMATEA: { EN: 'Storm', REO_RUA: 'Tāwhirimātea', MI: 'Tāwhirimātea' },
  TUMATAUENGA: { EN: 'War', REO_RUA: 'Tūmatauenga', MI: 'Tūmatauenga' },
  WHIRO: { EN: 'Shadow', REO_RUA: 'Whiro', MI: 'Whiro' },
};

export const MARAMATAKA_I18N: Record<MaramatakaPhase, MaramatakaPhaseI18n> = {
  HOATA: {
    title: { EN: 'Hoata (Crescent)', REO_RUA: 'Hoata', MI: 'Hoata' },
    shortLabel: { EN: 'Hoata', REO_RUA: 'Hoata', MI: 'Hoata' },
    factionLabel: { EN: 'Forest (Tāne)', REO_RUA: 'Tāne-mahuta', MI: 'Tāne-mahuta' },
    bonus: {
      EN: 'Healing & Root Barriers +15%',
      REO_RUA: 'Tāne-mahuta: Healing & Root Barriers +15%',
      MI: 'Tāne-mahuta: Whakaora me ngā Ārai Pakiaka +15%',
    },
    glyph: '🌒',
    color: '#34d399',
    ringGlow: 'rgba(52, 211, 153, 0.5)',
  },
  TANGAROA_A_MUA: {
    title: { EN: 'Tangaroa-a-mua', REO_RUA: 'Tangaroa-a-mua', MI: 'Tangaroa-a-mua' },
    shortLabel: { EN: 'Tangaroa', REO_RUA: 'Tangaroa', MI: 'Tangaroa' },
    factionLabel: { EN: 'Ocean (Tangaroa)', REO_RUA: 'Tangaroa', MI: 'Tangaroa' },
    bonus: {
      EN: 'Dodge +10% (70% cap) & Frost/Ambush +15%',
      REO_RUA: 'Tangaroa: Dodge +10% (70% cap) & Frost/Ambush +15%',
      MI: 'Tangaroa: Kape +10% (70% teitei) me te Huka/Whakaeke +15%',
    },
    glyph: '🌓',
    color: '#22d3ee',
    ringGlow: 'rgba(34, 211, 238, 0.5)',
  },
  TAMATEA: {
    title: { EN: 'Tamatea (Storm Moon)', REO_RUA: 'Tamatea', MI: 'Tamatea' },
    shortLabel: { EN: 'Tamatea', REO_RUA: 'Tamatea', MI: 'Tamatea' },
    factionLabel: { EN: 'Storm (Tāwhirimātea)', REO_RUA: 'Tāwhirimātea', MI: 'Tāwhirimātea' },
    bonus: {
      EN: 'Lightning & Wind skill damage +15%',
      REO_RUA: 'Tāwhirimātea: Lightning/Wind skill damage +15%',
      MI: 'Tāwhirimātea: Tūkino Uira/Hau +15%',
    },
    glyph: '🌔',
    color: '#60a5fa',
    ringGlow: 'rgba(96, 165, 250, 0.55)',
  },
  RAKAUNUI: {
    title: { EN: 'Rākaunui (Full Moon)', REO_RUA: 'Rākaunui', MI: 'Rākaunui' },
    shortLabel: { EN: 'Rākaunui', REO_RUA: 'Rākaunui', MI: 'Rākaunui' },
    factionLabel: { EN: 'War (Tūmatauenga)', REO_RUA: 'Tūmatauenga', MI: 'Tūmatauenga' },
    bonus: {
      EN: 'Physical ATK +10% & +5 Mana on direct Hero strikes',
      REO_RUA: 'Tūmatauenga: Physical ATK +10% & +5 bonus Hero Mana on direct strikes',
      MI: 'Tūmatauenga: Kaha Tūkino +10% me +5 Mana ina pā ki te Rangatira',
    },
    glyph: '🌕',
    color: '#f87171',
    ringGlow: 'rgba(248, 113, 113, 0.55)',
  },
  WHIRO_MOON: {
    title: { EN: 'Whiro (Dark Moon)', REO_RUA: 'Whiro', MI: 'Whiro' },
    shortLabel: { EN: 'Whiro', REO_RUA: 'Whiro', MI: 'Whiro' },
    factionLabel: { EN: 'Shadow (Whiro)', REO_RUA: 'Whiro', MI: 'Whiro' },
    bonus: {
      EN: 'Mākutu Backlash, Blight & Drain +15%',
      REO_RUA: 'Whiro: Mākutu Backlash, Blight & Drain +15%',
      MI: 'Whiro: Mākutu, Mate Pō me te Miti Mauri +15%',
    },
    glyph: '🌑',
    color: '#c084fc',
    ringGlow: 'rgba(192, 132, 252, 0.55)',
  },
};

export interface UiStrings {
  round: string;
  turn: string;
  yourTurnBanner: string;
  enemyTurnBanner: string;
  phaseWero: string;
  phaseDeploy: string;
  phaseResolving: string;
  phaseEnded: string;
  endDeployBtn: string;
  newMatch: string;
  deck: string;
  graveyard: string;
  hand: string;
  wait: string;
  ready: string;
  mokoPreview: string;
  persistent: string;
  cardLinked: string;
  terrainMode: string;
  speed: string;
  mute: string;
  unmute: string;
  weroTitle: string;
  weroSubtitle: string;
  measuredTitle: string;
  measuredDesc: string;
  fierceTitle: string;
  fierceDesc: string;
  pickCardPrompt: string;
  confirmFierce: string;
  victoryTitle: string;
  defeatTitle: string;
  drawTitle: string;
  playAgain: string;
  dragHint: string;
  tapToInspect: string;
  close: string;
  overrideCallout: string;
  counterCallout: string;
  cleanseCallout: string;
  backlashCallout: string;
  noUnitsReady: string;
  deckBuilderBtn: string;
  deckBuilderTitle: string;
  maramatakaTitle: string;
  maramatakaActive: string;
  maramatakaRotation: string;
  roundsLeft: string;
  allFactions: string;
  allRarities: string;
  allWaits: string;
  heroSection: string;
  collectionSection: string;
  deckSection: string;
  heroLevelLabel: string;
  deckCountLabel: string;
  deckCostLabel: string;
  mauriPowerLabel: string;
  waitCurveLabel: string;
  factionBreakdownLabel: string;
  presetsLabel: string;
  savedDecksLabel: string;
  saveDeckBtn: string;
  loadBtn: string;
  deleteBtn: string;
  clearDeckBtn: string;
  opponentLabel: string;
  launchBattleBtn: string;
  backToBattleBtn: string;
  validationReady: string;
  validationIssues: string;
  slotNamePlaceholder: string;
  fullscreen: string;
  exitFullscreen: string;
  clearAll: string;
  quickSave: string;
  savedToast: string;
  searchPlaceholder: string;
  accountLevel: string;
  unlockedSlots: string;
  layoutStack: string;
  layoutList: string;
  layoutSlots: string;
  unlocksAtLv: string;
  emptyDraftHint: string;
  unsavedChanges: string;
  playerDeckPedestal: string;
  enemyDeckPedestal: string;
  settings: string;
  turnOrderLabel: string;
  turnOrderRandom: string;
  turnOrderPlayerFirst: string;
  turnOrderEnemyFirst: string;
  youGoFirstTitle: string;
  enemyChoseFierce: string;
  enemyChoseMeasured: string;
  alreadyReadyTurn2: string;
  deckControlHint: string;
  dropToAdd: string;
  dropToRemove: string;
  dropToEquipHero: string;
  heroSlotTitle: string;
  heroSlotEmptyHint: string;
  slotHeroAndCardPrompt: string;
  dropToUnequipHero: string;
  noHeroSlotted: string;
  clickToSelectHero: string;
  clickToChangeHero: string;
  selectHeroTitle: string;
  equippedBadge: string;
  dragUpHint: string;
  heroMenuHint: string;
  heroSearchPlaceholder: string;
  sortLabel: string;
  sortWait: string;
  sortCost: string;
  sortRarity: string;
  sortAtk: string;
  presetsBtn: string;
  matchSetupBtn: string;
}

export const UI_STRINGS: Record<LanguageMode, UiStrings> = {
  EN: {
    round: 'Round',
    turn: 'Turn',
    yourTurnBanner: 'YOUR TURN — ATTACKING',
    enemyTurnBanner: 'ENEMY TURN — DEFENDING',
    phaseWero: 'Opening Challenge',
    phaseDeploy: 'Deploy Phase',
    phaseResolving: 'Combat Resolving',
    phaseEnded: 'Match Complete',
    endDeployBtn: 'End Deploy / Start Combat',
    newMatch: 'New Match',
    deck: 'Deck',
    graveyard: 'Graveyard',
    hand: 'Hand',
    wait: 'Wait',
    ready: 'READY',
    mokoPreview: 'Moko Shader',
    persistent: 'Persistent',
    cardLinked: 'Card-Linked',
    terrainMode: 'Terrain',
    speed: 'Pace',
    mute: 'Sound On',
    unmute: 'Muted',
    weroTitle: 'Opening Challenge',
    weroSubtitle: 'Going second — choose your opening response before Round 1 begins.',
    measuredTitle: 'Measured Response',
    measuredDesc: 'Select 1 card in your opening Hand to immediately reduce its Wait Time by 1.',
    fierceTitle: 'Fierce Challenge',
    fierceDesc: 'Gain +25 Hero Energy immediately and convert Lane 1 (your half) to Forest Canopy.',
    pickCardPrompt: 'Tap a card below:',
    confirmFierce: 'Accept Fierce Challenge',
    victoryTitle: 'Victory!',
    defeatTitle: 'Defeat',
    drawTitle: 'Draw',
    playAgain: 'Play Again',
    dragHint: 'Drag a 0-Wait card onto the board (or tap to deploy)',
    tapToInspect: 'Tap any deployed card to inspect',
    close: 'Close',
    overrideCallout: 'TERRAIN OVERRIDE!',
    counterCallout: 'COUNTER +20%',
    cleanseCallout: 'CLEANSED',
    backlashCallout: 'BACKLASH',
    noUnitsReady: 'No 0-Wait cards ready',
    deckBuilderBtn: 'Deck Builder / New Match',
    deckBuilderTitle: 'Deck Builder & Match Setup',
    maramatakaTitle: 'Lunar Cycle',
    maramatakaActive: 'Active Phase',
    maramatakaRotation: '5-Phase Rotation (2 rounds each)',
    roundsLeft: 'rounds left',
    allFactions: 'All',
    allRarities: 'All ★',
    allWaits: 'All Wait',
    heroSection: 'Select Hero',
    collectionSection: 'Collection (35 Cards)',
    deckSection: 'Deck & Matchup',
    heroLevelLabel: 'Hero Lv',
    deckCountLabel: 'Deck',
    deckCostLabel: 'Cost',
    mauriPowerLabel: 'Power Rating',
    waitCurveLabel: 'Wait Curve',
    factionBreakdownLabel: 'Factions',
    presetsLabel: 'Presets',
    savedDecksLabel: 'Custom Slots',
    saveDeckBtn: 'Save Slot',
    loadBtn: 'Load',
    deleteBtn: 'Del',
    clearDeckBtn: 'Clear',
    opponentLabel: 'Opponent',
    launchBattleBtn: 'Launch Battle',
    backToBattleBtn: 'Return to Board',
    validationReady: 'Deck Valid — Ready for Battle',
    validationIssues: 'Deck Validation Issues',
    slotNamePlaceholder: 'Custom deck name...',
    fullscreen: 'Fullscreen',
    exitFullscreen: 'Exit Fullscreen',
    clearAll: 'Clear All',
    quickSave: 'Quick Save',
    savedToast: 'Saved!',
    searchPlaceholder: 'Search name, faction, skill...',
    accountLevel: 'Acct Lv',
    unlockedSlots: 'Slots',
    layoutStack: 'Curve Stack',
    layoutList: 'Compact List',
    layoutSlots: 'Slot Grid',
    unlocksAtLv: 'Unlocks Lv',
    emptyDraftHint: 'Empty draft — add 1+ card to battle.',
    unsavedChanges: 'Unsaved changes',
    playerDeckPedestal: 'YOUR DECK',
    enemyDeckPedestal: 'ENEMY DECK',
    settings: 'Settings',
    turnOrderLabel: 'Turn Order',
    turnOrderRandom: 'Random 50/50',
    turnOrderPlayerFirst: 'You First',
    turnOrderEnemyFirst: 'Enemy First',
    youGoFirstTitle: 'YOU GO FIRST — INITIATIVE!',
    enemyChoseFierce: 'Opponent chose Fierce Challenge (+25 Energy & Lane 1 Terrain)',
    enemyChoseMeasured: 'Opponent chose Measured Response (-1 Wait on an opening card)',
    alreadyReadyTurn2: 'Ready on Turn 2',
    deckControlHint: 'Left-drag to add • Right-click for details',
    dropToAdd: 'Drop to Add',
    dropToRemove: 'Release to Remove',
    dropToEquipHero: 'Drop to Equip Hero',
    heroSlotTitle: 'HERO SLOT',
    heroSlotEmptyHint: 'Drop or Click a Hero',
    slotHeroAndCardPrompt: 'Slot 1 Hero + at least 1 card to battle',
    dropToUnequipHero: 'Release to Unequip',
    noHeroSlotted: 'No Hero Slotted',
    clickToSelectHero: 'Click to Select Hero',
    clickToChangeHero: 'Click to Change Hero',
    selectHeroTitle: 'Select Hero',
    equippedBadge: 'Equipped',
    dragUpHint: 'Drag up to add • Right-click for details',
    heroMenuHint: 'Left-click to equip • Right-click or ⓘ for details',
    heroSearchPlaceholder: 'Search Hero name, title, skill...',
    sortLabel: 'Sort',
    sortWait: 'Wait',
    sortCost: 'Cost',
    sortRarity: 'Rarity',
    sortAtk: 'ATK',
    presetsBtn: 'Presets',
    matchSetupBtn: 'Opponent & Order',
  },
  REO_RUA: {
    round: 'Round',
    turn: 'Turn',
    yourTurnBanner: 'YOUR TURN — ATTACKING',
    enemyTurnBanner: 'ENEMY TURN — DEFENDING',
    phaseWero: 'Wero Phase',
    phaseDeploy: 'Deploy Phase',
    phaseResolving: 'Combat Resolving',
    phaseEnded: 'Match Complete',
    endDeployBtn: 'End Deploy / Start Combat',
    newMatch: 'New Match',
    deck: 'Deck',
    graveyard: 'Graveyard',
    hand: 'Hand',
    wait: 'Wait',
    ready: 'READY',
    mokoPreview: 'Tā Moko Preview',
    persistent: 'Persistent',
    cardLinked: 'Card-Linked',
    terrainMode: 'Terrain',
    speed: 'Pace',
    mute: 'Sound On',
    unmute: 'Muted',
    weroTitle: 'Wero — Opening Challenge',
    weroSubtitle: 'Player 2 responds to the taki — choose your opening counter before Round 1.',
    measuredTitle: 'Measured Response',
    measuredDesc: 'Select 1 opening Hand card to decrease its Wait Time by 1 immediately.',
    fierceTitle: 'Fierce Challenge',
    fierceDesc: 'Gain +25 Mana and convert Lane 1 (Player Half) into Ngahere Canopy.',
    pickCardPrompt: 'Tap 1 opening card:',
    confirmFierce: 'Hī! Fierce Challenge',
    victoryTitle: 'Te Wikitoria — Victory!',
    defeatTitle: 'Ka Hinga — Defeat',
    drawTitle: 'Ōrite — Draw',
    playAgain: 'Play Again',
    dragHint: 'Drag a READY card onto the board (or tap to deploy)',
    tapToInspect: 'Tap any 3D card to inspect',
    close: 'Close',
    overrideCallout: 'OVERRIDE!',
    counterCallout: 'COUNTER +20%',
    cleanseCallout: 'WHAKANOA',
    backlashCallout: 'MĀKUTU',
    noUnitsReady: 'No 0-Wait cards ready',
    deckBuilderBtn: 'Deck Builder / New Match',
    deckBuilderTitle: 'Wharehanga — Deck Builder & Match Setup',
    maramatakaTitle: 'Maramataka Lunar Wheel',
    maramatakaActive: 'Active Phase',
    maramatakaRotation: '5-Phase Rotation (2 full rounds each)',
    roundsLeft: 'rounds left',
    allFactions: 'All',
    allRarities: 'All ★',
    allWaits: 'All Wait',
    heroSection: 'Rangatira — Hero',
    collectionSection: 'Collection (35 Kāri)',
    deckSection: 'Pūranga & Matchup',
    heroLevelLabel: 'Hero Lv',
    deckCountLabel: 'Deck',
    deckCostLabel: 'Cost',
    mauriPowerLabel: 'Mauri Power',
    waitCurveLabel: 'Wait Curve',
    factionBreakdownLabel: 'Whakapapa Factions',
    presetsLabel: '6 Presets',
    savedDecksLabel: 'Saved Slots',
    saveDeckBtn: 'Save Slot',
    loadBtn: 'Load',
    deleteBtn: 'Del',
    clearDeckBtn: 'Clear',
    opponentLabel: 'Hoariri — Opponent',
    launchBattleBtn: 'Launch Battle',
    backToBattleBtn: 'Return to Board',
    validationReady: 'Valid — Ready for Battle',
    validationIssues: 'Validation Issues',
    slotNamePlaceholder: 'Deck name...',
    fullscreen: 'Fullscreen',
    exitFullscreen: 'Exit Fullscreen',
    clearAll: 'Clear All',
    quickSave: 'Quick Save',
    savedToast: 'Saved!',
    searchPlaceholder: 'Search EN / Reo, Atua, skill...',
    accountLevel: 'Acct Lv',
    unlockedSlots: 'Slots',
    layoutStack: 'Curve Stack',
    layoutList: 'Compact List',
    layoutSlots: 'Slot Grid',
    unlocksAtLv: 'Unlocks Lv',
    emptyDraftHint: 'Empty draft — add 1+ kāri to battle.',
    unsavedChanges: 'Unsaved changes',
    playerDeckPedestal: 'TE PŪRANGA',
    enemyDeckPedestal: 'PŪRANGA HOARIRI',
    settings: 'Settings',
    turnOrderLabel: 'Turn Order',
    turnOrderRandom: 'Random 50/50',
    turnOrderPlayerFirst: 'You First',
    turnOrderEnemyFirst: 'Enemy First',
    youGoFirstTitle: 'YOU GO FIRST — TAKI LAID!',
    enemyChoseFierce: 'Enemy chose Fierce Challenge (+25 Mana & Lane 1 Terrain)',
    enemyChoseMeasured: 'Enemy chose Measured Response (-1 Wait on an opening card)',
    alreadyReadyTurn2: 'Ready on Turn 2',
    deckControlHint: 'Left-drag to add • Right-click for details',
    dropToAdd: 'Drop to Add',
    dropToRemove: 'Release to Remove',
    dropToEquipHero: 'Drop to Equip Hero',
    heroSlotTitle: 'HERO SLOT • TE POU RANGATIRA',
    heroSlotEmptyHint: 'Drop or Click a Hero',
    slotHeroAndCardPrompt: 'Slot 1 Hero + at least 1 card to battle',
    dropToUnequipHero: 'Release to Unequip',
    noHeroSlotted: 'No Hero Slotted',
    clickToSelectHero: 'Click to Select Hero',
    clickToChangeHero: 'Click to Change Hero',
    selectHeroTitle: 'Kōwhiri Rangatira — Select Hero',
    equippedBadge: 'Equipped',
    dragUpHint: 'Drag up to add • Right-click for details',
    heroMenuHint: 'Left-click to equip • Right-click or ⓘ for details',
    heroSearchPlaceholder: 'Search Hero name, Reo title, skill...',
    sortLabel: 'Sort',
    sortWait: 'Wait',
    sortCost: 'Cost',
    sortRarity: 'Rarity',
    sortAtk: 'ATK',
    presetsBtn: 'Presets',
    matchSetupBtn: 'Opponent & Turn Order',
  },
  MI: {
    round: 'Rauna',
    turn: 'Hurihanga',
    yourTurnBanner: 'TŌ WĀ — E KĀKIRI ANA',
    enemyTurnBanner: 'WĀ HOARIRI — E ĀRAI ANA',
    phaseWero: 'Te Wero',
    phaseDeploy: 'Wā Whakanoho',
    phaseResolving: 'Wā Pakanga',
    phaseEnded: 'Kua Mutu',
    endDeployBtn: 'Mutu Whakanoho / Tīmata Pakanga',
    newMatch: 'Kēmu Hou',
    deck: 'Pūranga',
    graveyard: 'Urupā',
    hand: 'Ringa',
    wait: 'Tatari',
    ready: 'RITE',
    mokoPreview: 'Tā Moko',
    persistent: 'Pūmau',
    cardLinked: 'Hono Kāri',
    terrainMode: 'Whenua',
    speed: 'Tere',
    mute: 'Oro Kei',
    unmute: 'Wahangū',
    weroTitle: 'Te Wero — Te Takunetanga',
    weroSubtitle: 'Tuarua koe — kōwhiria tō whakautu i mua i te Rauna 1.',
    measuredTitle: 'Whakautu Āta Haere',
    measuredDesc: 'Kōwhiria kia 1 kāri i tō ringa kia heke tōna wā tatari mā te 1.',
    fierceTitle: 'Whakautu Kaha',
    fierceDesc: 'Whiwhi +25 Mana, ka huri te Ara 1 ki Te Ngahere o Tāne.',
    pickCardPrompt: 'Pāwhiria kia 1 kāri:',
    confirmFierce: 'Hī! Whakautu Kaha',
    victoryTitle: 'Kua Wini!',
    defeatTitle: 'Kua Hinga',
    drawTitle: 'Ōrite',
    playAgain: 'Tākaro Anō',
    dragHint: 'Tōia te kāri RITE ki te papa (pā rānei)',
    tapToInspect: 'Pāwhiria he kāri hei tirotiro',
    close: 'Kati',
    overrideCallout: 'HURI WHENUA!',
    counterCallout: 'KĀKIRI +20%',
    cleanseCallout: 'WHAKANOA',
    backlashCallout: 'MĀKUTU',
    noUnitsReady: 'Kāore he kāri RITE',
    deckBuilderBtn: 'Waihanga Pūranga / Kēmu Hou',
    deckBuilderTitle: 'Waihanga Pūranga Kāri',
    maramatakaTitle: 'Maramataka',
    maramatakaActive: 'Wā o Nāianei',
    maramatakaRotation: 'Hurihanga 5 (2 rauna ia wā)',
    roundsLeft: 'rauna toe',
    allFactions: 'Katoa',
    allRarities: 'Katoa ★',
    allWaits: 'Katoa Tatari',
    heroSection: 'Rangatira',
    collectionSection: 'Ngā Kāri (35)',
    deckSection: 'Pūranga & Pakanga',
    heroLevelLabel: 'Taumata',
    deckCountLabel: 'Pūranga',
    deckCostLabel: 'Utu',
    mauriPowerLabel: 'Mauri',
    waitCurveLabel: 'Wā Tatari',
    factionBreakdownLabel: 'Whakapapa',
    presetsLabel: 'Ngā Tauira (6)',
    savedDecksLabel: 'Kua Tiakina',
    saveDeckBtn: 'Tiaki',
    loadBtn: 'Uta',
    deleteBtn: 'Muku',
    clearDeckBtn: 'Ūkui',
    opponentLabel: 'Hoariri',
    launchBattleBtn: 'Tīmata Pakanga',
    backToBattleBtn: 'Hoki ki te Papa',
    validationReady: 'Ka tika te Pūranga',
    validationIssues: 'Ngā Hapa Pūranga',
    slotNamePlaceholder: 'Ingoa pūranga...',
    fullscreen: 'Mata Katoa',
    exitFullscreen: 'Puta Mata Katoa',
    clearAll: 'Whakawātea',
    quickSave: 'Tiaki Tere',
    savedToast: 'Kua Tiakina!',
    searchPlaceholder: 'Rapu ingoa, Atua, pūkenga...',
    accountLevel: 'Taumata',
    unlockedSlots: 'Wāhi',
    layoutStack: 'Rārangi Wā',
    layoutList: 'Rārangi Kōpaki',
    layoutSlots: 'Pae Kāri',
    unlocksAtLv: 'Huaki Lv',
    emptyDraftHint: 'Pūranga wātea — tāpirihia 1+ kāri.',
    unsavedChanges: 'Kāore anō kia tiakina',
    playerDeckPedestal: 'TE PŪRANGA',
    enemyDeckPedestal: 'PŪRANGA HOARIRI',
    settings: 'Tautuhinga',
    turnOrderLabel: 'Raupapa',
    turnOrderRandom: 'Matapōkere 50/50',
    turnOrderPlayerFirst: 'Koe Tuatahi',
    turnOrderEnemyFirst: 'Hoariri Tuatahi',
    youGoFirstTitle: 'KOE TUATAHI — KUA TAKOTO TE TAKI!',
    enemyChoseFierce: 'I whiriwhiri te hoariri i te Whakautu Kaha (+25 Mana)',
    enemyChoseMeasured: 'I whiriwhiri te hoariri i te Whakautu Āta Haere (-1 Tatari)',
    alreadyReadyTurn2: 'Rite i te Hurihanga 2',
    deckControlHint: 'Tō-mauī ki te tāpiri • Pāwhiri-matau mō ngā taipitopito',
    dropToAdd: 'Tukua kia Tāpiri',
    dropToRemove: 'Tukua kia Tango',
    dropToEquipHero: 'Tukua kia Tīpako Rangatira',
    heroSlotTitle: 'TE POU RANGATIRA',
    heroSlotEmptyHint: 'Tukua, pāwhiritia rānei he Rangatira',
    slotHeroAndCardPrompt: 'Tīpakohia 1 Rangatira + 1 kāri kia whawhai',
    dropToUnequipHero: 'Tukua kia Tangohia',
    noHeroSlotted: 'Kāore he Rangatira',
    clickToSelectHero: 'Pāwhiri hei Tīpako Rangatira',
    clickToChangeHero: 'Pāwhiri hei Huri Rangatira',
    selectHeroTitle: 'Kōwhiri Rangatira',
    equippedBadge: 'Kua Tīpakohia',
    dragUpHint: 'Tōia whakarunga • Pāwhiri-matau mō ngā taipitopito',
    heroMenuHint: 'Pāwhiri-mauī hei tīpako • Pāwhiri-matau mō ngā taipitopito',
    heroSearchPlaceholder: 'Rapu Rangatira, taitara, pūkenga...',
    sortLabel: 'Raupapa',
    sortWait: 'Tatari',
    sortCost: 'Utu',
    sortRarity: 'Whetū',
    sortAtk: 'Kaha',
    presetsBtn: 'Ngā Tauira',
    matchSetupBtn: 'Hoariri & Raupapa',
  },
};

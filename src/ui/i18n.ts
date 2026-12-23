export type LanguageMode = 'EN' | 'REO_RUA' | 'MI';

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
    meaning: 'Ancestral elemental deities governing each faction (Tāne-mahuta vs. Whiro in Stage 1).',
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
  },
};

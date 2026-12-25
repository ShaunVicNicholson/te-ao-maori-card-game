import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CATALOG, KILL_BORDER_META, getHeroDefinition, type KillBorderTier, type Side } from '../engine';
import {
  BattlefieldCanvas,
  CAMERA_ZOOM_STEP,
  DEFAULT_CAMERA_ZOOM,
  MAX_CAMERA_ZOOM,
  MIN_CAMERA_ZOOM,
  clampCameraZoom,
  computeVisibleLaneCount,
  isAudioMuted,
  setAudioMuted,
} from '../scene';
import { DeckBuilderScreen } from './DeckBuilderScreen';
import { EnemyHandRow } from './EnemyHandRow';
import { EntityInspectorModal, type InspectedEntity } from './EntityInspectorModal';
import { FloatingPopups } from './FloatingPopups';
import { GraveyardDrawer } from './GraveyardDrawer';
import { HandDock } from './HandDock';
import { HeroHud } from './HeroHud';
import { REO_GLOSSARY, UI_STRINGS, type LanguageMode } from './i18n';
import { MaramatakaWheel } from './MaramatakaWheel';
import { useFullscreen } from './useFullscreen';
import { useMatchSession } from './useMatchSession';
import { WeroModal } from './WeroModal';

export function App() {
  const {
    matchState,
    career,
    onEquipKillBorder,
    isResolving,
    eventTicker,
    activeCombatLane,
    speed,
    setSpeed,
    autoPlay,
    setAutoPlay,
    terrainPersistence,
    setTerrainPersistence,
    activeSetup,
    initiativeBanner,
    dismissInitiativeBanner,
    maramatakaShiftTs,
    startCustomMatch,
    shockwaves,
    mauriOrbs,
    resurrectionRises,
    exileBursts,
    cardDraws,
    whakapapaPulses,
    playerWhakapapaFlashTs,
    enemyWhakapapaFlashTs,
    hookDrags,
    heroStrikes,
    dodgeBlurs,
    tideSlides,
    lightningArcs,
    skyDives,
    pierceSlashes,
    milestoneToast,
    sealFlash,
    lunges,
    popups,
    dispatchAction,
    restartMatch,
  } = useMatchSession();

  const [lang, setLang] = useState<LanguageMode>('REO_RUA');
  const [mokoPreview, setMokoPreview] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deckBuilderOpen, setDeckBuilderOpen] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);
  const [cameraZoom, setCameraZoom] = useState(DEFAULT_CAMERA_ZOOM);
  const [inspectedEntity, setInspectedEntity] = useState<InspectedEntity | null>(null);
  const [muted, setMuted] = useState(isAudioMuted());
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const [draggingReadyCard, setDraggingReadyCard] = useState(false);
  const [openGraveyardSide, setOpenGraveyardSide] = useState<Side | null>(null);

  const cardKillBorders = useMemo(() => {
    const map: Record<string, KillBorderTier> = {};
    for (const [id, entry] of Object.entries(career.cards)) {
      map[id] = entry.equippedKillBorder;
    }
    return map;
  }, [career.cards]);

  const s = UI_STRINGS[lang];

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
  };

  const phaseText = matchState.winner
    ? s.phaseEnded
    : matchState.activePhase === 'WERO'
    ? s.phaseWero
    : isResolving
    ? s.phaseResolving
    : s.phaseDeploy;

  const endDeployEnabled =
    !isResolving &&
    !matchState.winner &&
    matchState.activeSide === 'PLAYER' &&
    matchState.activePhase === 'DEPLOY';

  const turnBannerText =
    matchState.activeSide === 'PLAYER' ? s.yourTurnBanner : s.enemyTurnBanner;

  return (
    <div className="game-shell">
      {/* Single Slim Top Control Bar with inline Turn Status */}
      <header className="top-bar">
        <div className="top-bar-left">
          <div className="round-pill" data-testid="round-badge">
            {s.round} {matchState.roundNumber} • {s.turn} {matchState.turnNumber}
          </div>
          <div className="phase-pill" data-testid="phase-badge">
            {phaseText}
          </div>
        </div>

        <div className="top-bar-center">
          {matchState.activePhase !== 'WERO' && !matchState.winner && (
            <div
              className={`turn-banner ${matchState.activeSide === 'PLAYER' ? 'banner-player' : 'banner-enemy'}`}
              data-testid="turn-banner"
              aria-live="polite"
            >
              <span className="turn-banner-title">{turnBannerText}</span>
              {eventTicker && (
                <span className="turn-banner-ticker" data-testid="event-ticker">
                  • {eventTicker}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="top-bar-controls">
          {/* 1x / 2x / 3x Speed Toggle */}
          <button
            type="button"
            className={`toggle-pill ${speed > 1 ? 'active' : ''}`}
            onClick={() => setSpeed((v) => (v === 1 ? 2 : v === 2 ? 3 : 1))}
            data-testid="speed-toggle"
          >
            {s.speed}: {speed}x
          </button>

          {/* Compact Camera Zoom Controls (- / Auto / +) */}
          <div className="zoom-group" role="group" aria-label="Camera zoom">
            <button
              type="button"
              className="zoom-btn"
              onClick={() => setCameraZoom((z) => clampCameraZoom(z - CAMERA_ZOOM_STEP))}
              disabled={cameraZoom <= MIN_CAMERA_ZOOM}
              data-testid="zoom-out-btn"
              title="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className={`zoom-btn zoom-auto ${Math.abs(cameraZoom - DEFAULT_CAMERA_ZOOM) < 0.01 ? 'active' : ''}`}
              onClick={() => setCameraZoom(DEFAULT_CAMERA_ZOOM)}
              data-testid="zoom-auto-btn"
              title="Reset zoom to Auto"
            >
              {Math.abs(cameraZoom - DEFAULT_CAMERA_ZOOM) < 0.01 ? 'Auto' : `${cameraZoom.toFixed(1)}x`}
            </button>
            <button
              type="button"
              className="zoom-btn"
              onClick={() => setCameraZoom((z) => clampCameraZoom(z + CAMERA_ZOOM_STEP))}
              disabled={cameraZoom >= MAX_CAMERA_ZOOM}
              data-testid="zoom-in-btn"
              title="Zoom in"
            >
              +
            </button>
          </div>

          {fullscreenSupported && (
            <button
              type="button"
              className={`toggle-pill ${isFullscreen ? 'active' : ''}`}
              onPointerUp={toggleFullscreen}
              data-testid="fullscreen-toggle-btn"
              title={isFullscreen ? s.exitFullscreen : s.fullscreen}
            >
              {isFullscreen ? '⤡' : '⛶'}
            </button>
          )}

          {/* Consolidated Secondary Controls inside dismissible ⚙ Settings Popover */}
          <div className="settings-wrap">
            <button
              type="button"
              className={`toggle-pill settings-btn ${settingsOpen ? 'active' : ''}`}
              onPointerUp={() => setSettingsOpen((v) => !v)}
              data-testid="settings-toggle-btn"
              aria-expanded={settingsOpen}
              aria-label={s.settings}
            >
              ⚙ {s.settings}
            </button>

            {settingsOpen && (
              <>
                <div
                  className="settings-backdrop"
                  onPointerUp={() => setSettingsOpen(false)}
                />
                <aside
                  className="settings-popover"
                  role="dialog"
                  aria-label={s.settings}
                  data-testid="settings-popover"
                >
                  <div className="settings-pop-head">
                    <strong>⚙ {s.settings}</strong>
                    <button
                      type="button"
                      className="preset-close"
                      aria-label={s.close}
                      onPointerUp={() => setSettingsOpen(false)}
                    >
                      ×
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">{s.terrainMode}</span>
                    <button
                      type="button"
                      className={`toggle-pill ${terrainPersistence === 'card-linked' ? 'active' : ''}`}
                      onPointerUp={() =>
                        setTerrainPersistence(terrainPersistence === 'persistent' ? 'card-linked' : 'persistent')
                      }
                      data-testid="terrain-persistence-toggle"
                    >
                      {terrainPersistence === 'persistent' ? s.persistent : s.cardLinked}
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">{s.mokoPreview}</span>
                    <button
                      type="button"
                      className={`toggle-pill ${mokoPreview ? 'active' : ''}`}
                      onPointerUp={() => setMokoPreview((v) => !v)}
                      data-testid="moko-preview-toggle"
                    >
                      {mokoPreview ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">Audio</span>
                    <button
                      type="button"
                      className="toggle-pill"
                      onPointerUp={handleToggleMute}
                      data-testid="audio-mute-toggle"
                    >
                      {muted ? s.unmute : s.mute}
                    </button>
                  </div>

                  <div className="settings-row settings-row-col">
                    <span className="settings-label">Language / Reo</span>
                    <div className="lang-group" role="group" aria-label="Language mode">
                      {(['EN', 'REO_RUA', 'MI'] as const).map((code) => (
                        <button
                          key={code}
                          type="button"
                          className={`lang-btn ${lang === code ? 'active' : ''}`}
                          onPointerUp={() => setLang(code)}
                          data-testid={`lang-${code}`}
                        >
                          {code === 'EN' ? 'EN' : code === 'REO_RUA' ? 'Reo Rua' : 'Te Reo'}
                        </button>
                      ))}
                    </div>
                  </div>
                </aside>
              </>
            )}
          </div>

          <button
            type="button"
            className={`toggle-pill db-open-btn ${deckBuilderOpen ? 'active' : ''}`}
            onPointerUp={() => setDeckBuilderOpen(true)}
            data-testid="open-deck-builder-btn"
          >
            {s.deckBuilderBtn}
          </button>
        </div>
      </header>

      {/* Main 2.5D Three.js Battlefield */}
      <main className="arena-stage">
        <BattlefieldCanvas
          matchState={matchState}
          mokoPreview={mokoPreview}
          draggingReadyCard={draggingReadyCard}
          cameraZoom={cameraZoom}
          onChangeCameraZoom={setCameraZoom}
          shockwaves={shockwaves}
          mauriOrbs={mauriOrbs}
          resurrectionRises={resurrectionRises}
          exileBursts={exileBursts}
          cardDraws={cardDraws}
          whakapapaPulses={whakapapaPulses}
          hookDrags={hookDrags}
          heroStrikes={heroStrikes}
          dodgeBlurs={dodgeBlurs}
          tideSlides={tideSlides}
          lightningArcs={lightningArcs}
          skyDives={skyDives}
          pierceSlashes={pierceSlashes}
          lunges={lunges}
          cardKillBorders={cardKillBorders}
          activeCombatLane={activeCombatLane}
          playerDeckLabel={s.playerDeckPedestal}
          enemyDeckLabel={s.enemyDeckPedestal}
          sealFlashSide={sealFlash?.side ?? null}
          sealFlashTimestamp={sealFlash?.ts}
          onSelectUnit={(unit, card) => setInspectedEntity({ kind: 'CARD', unit, card })}
          onOpenGraveyard={(side) => setOpenGraveyardSide(side)}
        />

        {/* Symmetric Fog-of-War Hidden Enemy Hand Row (face-down card backs only) */}
        <EnemyHandRow
          redactedHand={matchState.redactedOpponentHand}
          enemyFaction={getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG).faction}
          lang={lang}
        />

        {/* Interactive Maramataka Lunar Wheel HUD (Top-Right Safe Zone) */}
        <MaramatakaWheel
          maramatakaState={matchState.maramatakaState}
          shiftTimestamp={maramatakaShiftTs}
          lang={lang}
        />

        {/* Non-blocking Fair Initiative & Enemy Wero Announcement Banner */}
        {initiativeBanner && !matchState.winner && (
          <div
            className="initiative-banner"
            role="status"
            data-testid="initiative-banner"
            onPointerUp={dismissInitiativeBanner}
          >
            <strong>{s.youGoFirstTitle}</strong>
            <span>
              {initiativeBanner.choice === 'FIERCE_CHALLENGE'
                ? s.enemyChoseFierce
                : s.enemyChoseMeasured}
            </span>
          </div>
        )}

        {/* Kill Milestone Celebration Banner */}
        {milestoneToast && milestoneToast.borderTier !== 'NONE' && (
          <div className="milestone-toast" role="status" data-testid="milestone-toast">
            ★ {KILL_BORDER_META[milestoneToast.borderTier].name} Unlocked ({milestoneToast.totalKills.toLocaleString()} Kills)!
          </div>
        )}

        <FloatingPopups
          popups={popups}
          visibleLaneCount={computeVisibleLaneCount(matchState, draggingReadyCard)}
        />

        {/* Left-Flank Stacked Heroes (Enemy upper-left, Player lower-left) */}
        <div className="left-hero-stack" data-testid="left-hero-stack">
          <HeroHud
            matchState={matchState}
            side="ENEMY"
            lang={lang}
            heroLevel={career.heroes[matchState.enemyHero.definitionId]?.level ?? 1}
            killBorder={career.heroes[matchState.enemyHero.definitionId]?.equippedKillBorder ?? 'NONE'}
            whakapapaFlashTs={enemyWhakapapaFlashTs}
            onOpenGraveyard={setOpenGraveyardSide}
            onInspectHero={(side) => setInspectedEntity({ kind: 'HERO', side })}
          />
          <HeroHud
            matchState={matchState}
            side="PLAYER"
            lang={lang}
            heroLevel={career.heroes[matchState.playerHero.definitionId]?.level ?? 1}
            killBorder={career.heroes[matchState.playerHero.definitionId]?.equippedKillBorder ?? 'NONE'}
            whakapapaFlashTs={playerWhakapapaFlashTs}
            onOpenGraveyard={setOpenGraveyardSide}
            onInspectHero={(side) => setInspectedEntity({ kind: 'HERO', side })}
          />
        </div>

        {/* Compact Collapsed Bottom-Left Reo Glossary Toggle & Drawer */}
        <button
          type="button"
          className={`glossary-toggle-btn ${glossaryOpen ? 'active' : ''}`}
          onClick={() => setGlossaryOpen((v) => !v)}
          data-testid="glossary-toggle-btn"
          aria-expanded={glossaryOpen}
        >
          {lang === 'MI' ? 'Kupu Māori (?)' : 'Reo Glossary (?)'}
        </button>

        {glossaryOpen && (
          <aside className="glossary-drawer" role="dialog" aria-label="Reo Māori Glossary" data-testid="glossary-drawer">
            <div className="glossary-drawer-header">
              <strong>{lang === 'MI' ? 'Papakupu Māori' : 'Reo Rua Glossary'}</strong>
              <button
                type="button"
                className="glossary-drawer-close"
                onClick={() => setGlossaryOpen(false)}
                aria-label={s.close}
              >
                ×
              </button>
            </div>
            <div className="glossary-drawer-list">
              {Object.values(REO_GLOSSARY).map((entry) => (
                <div key={entry.term} className="glossary-entry">
                  <div className="glossary-entry-head">
                    <span className="glossary-entry-term">{entry.term}</span>
                    <span className="glossary-entry-pron">{entry.pronunciation}</span>
                  </div>
                  <div className="glossary-entry-meaning">{entry.meaning}</div>
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* Bottom-Right Auto-Play Toggle & End Deploy / Start Combat Controls */}
        <div className="bottom-right-actions">
          <button
            type="button"
            className={`btn-autoplay ${autoPlay ? 'is-on' : ''}`}
            onClick={() => setAutoPlay((v) => !v)}
            disabled={Boolean(matchState.winner)}
            aria-pressed={autoPlay}
            data-testid="autoplay-toggle-btn"
          >
            {autoPlay ? 'Auto: ON' : 'Auto: OFF'}
          </button>

          <button
            type="button"
            className="btn-end-turn"
            disabled={!endDeployEnabled}
            onClick={() => dispatchAction({ type: 'END_TURN' })}
            data-testid="end-turn-btn"
          >
            {s.endDeployBtn}
          </button>
        </div>

        {/* Bottom Touch-First Hand Dock */}
        <HandDock
          matchState={matchState}
          lang={lang}
          disabled={isResolving || Boolean(matchState.winner)}
          cardKillBorders={cardKillBorders}
          onDeployCard={(handIndex) => dispatchAction({ type: 'DEPLOY_CARD', handIndex })}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onDraggingChange={setDraggingReadyCard}
        />
      </main>

      {/* Wero Opening Phase Modal — ONLY shown when Enemy goes first (human is Player 2) */}
      {matchState.activePhase === 'WERO' &&
        matchState.firstPlayer === 'ENEMY' &&
        !matchState.winner &&
        !deckBuilderOpen && (
          <WeroModal
          matchState={matchState}
          lang={lang}
          onChoose={(choice) => dispatchAction({ type: 'WERO_CHOICE', choice })}
        />
      )}

      {/* Touch-First 10-Card Mixed-Faction Deck Builder & Match Setup Screen */}
      {deckBuilderOpen && (
        <DeckBuilderScreen
          initialSetup={activeSetup}
          lang={lang}
          isFullscreen={isFullscreen}
          fullscreenSupported={fullscreenSupported}
          isInspectorOpen={Boolean(inspectedEntity)}
          onToggleFullscreen={toggleFullscreen}
          onChangeLang={setLang}
          onInspectHero={(heroId, level) => setInspectedEntity({ kind: 'HERO_DEF', heroId, level })}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onLaunchBattle={(setup) => {
            startCustomMatch(setup);
            setDeckBuilderOpen(false);
          }}
          onClose={() => setDeckBuilderOpen(false)}
        />
      )}

      {/* Unified 4-Tab Card & Hero Inspector Modal */}
      {inspectedEntity && (
        <EntityInspectorModal
          entity={inspectedEntity}
          matchState={matchState}
          career={career}
          lang={lang}
          globalMokoPreview={mokoPreview}
          onEquipKillBorder={onEquipKillBorder}
          onClose={() => setInspectedEntity(null)}
        />
      )}

      {/* Interactive Graveyard Inspector Drawer (Te Pō / Rarohenga + Exiled tab) */}
      {openGraveyardSide && (
        <GraveyardDrawer
          side={openGraveyardSide}
          matchState={matchState}
          lang={lang}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onClose={() => setOpenGraveyardSide(null)}
        />
      )}

      {/* Victory / Defeat Modal */}
      {matchState.winner && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Match result">
          <div className="victory-modal">
            <h2>
              {matchState.winner === 'PLAYER'
                ? s.victoryTitle
                : matchState.winner === 'ENEMY'
                ? s.defeatTitle
                : s.drawTitle}
            </h2>
            <p>
              {s.round} {matchState.roundNumber} • {matchState.endReason}
            </p>
            <div className="victory-actions">
              <button type="button" className="btn-primary" onClick={restartMatch}>
                {s.playAgain}
              </button>
              <button
                type="button"
                className="toggle-pill"
                onPointerUp={() => setDeckBuilderOpen(true)}
              >
                {s.deckBuilderBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

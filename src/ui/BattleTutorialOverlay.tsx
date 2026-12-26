import { useEffect, useMemo, useState } from 'react';
import type { MatchState } from '../engine/types';
import type { LanguageMode } from './i18n';

export type TutorialTargetId =
  | 'player-hand-dock'
  | 'ready-hand-card'
  | 'player-hero-box'
  | 'end-deploy-btn'
  | 'player-hero-mana'
  | 'top-utility-bar';

interface TutorialStepCopy {
  title: string;
  body: string;
  pointerLabel?: string;
}

interface TutorialStepDef {
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  target: TutorialTargetId;
  interactive: boolean;
  allowDragAbove?: boolean;
  pointerDir?: 'DOWN' | 'RIGHT' | 'LEFT' | 'UP';
  copy: Record<LanguageMode, TutorialStepCopy>;
}

const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    stepNumber: 1,
    target: 'player-hand-dock',
    interactive: false,
    pointerDir: 'DOWN',
    copy: {
      EN: {
        title: 'Your Hand & Wait Timers',
        body: 'Here sit your Deck (TE PŪRANGA), 5 Hand Slots, and Graveyard (TE PŌ • PILE). Each card ticks down its Wait Timer every turn — when it hits 0 it glows green and is READY to deploy!',
        pointerLabel: 'Your Hand Dock',
      },
      REO_RUA: {
        title: 'Your Hand & Wait Timers',
        body: 'Your Deck (TE PŪRANGA), 5 Hand Slots, and Graveyard (TE PŌ • PILE) sit right here. Cards with Wait 0 glow green and are READY to summon onto the battlefield!',
        pointerLabel: 'Hand & Wait Timers',
      },
      MI: {
        title: 'Ō Kāri me te Wā Tatari',
        body: 'Kei konei tō Pūranga (TE PŪRANGA), ngā pae kāri e 5, me te Pō (TE PŌ • PILE). Ka heke te wā tatari i ia huri — ina eke ki te 0, ka kā kākāriki ka RITE!',
        pointerLabel: 'Ō Kāri',
      },
    },
  },
  {
    stepNumber: 2,
    target: 'ready-hand-card',
    interactive: true,
    allowDragAbove: true,
    pointerDir: 'DOWN',
    copy: {
      EN: {
        title: 'Play Your Cards!',
        body: 'Click or drag your glowing 0-Wait card onto the green + DEPLOY zone to summon it onto the battlefield! Deploy BOTH starter cards.',
        pointerLabel: 'Click / Drag Here!',
      },
      REO_RUA: {
        title: 'Play Your Cards! • Whakanohohia',
        body: 'Click or drag your glowing 0-Wait kāri onto the green + DEPLOY zone to summon it! Deploy BOTH starter kāri now.',
        pointerLabel: 'Click / Drag Here!',
      },
      MI: {
        title: 'Whakanohohia Ō Kāri!',
        body: 'Pāwhiria, tōia rānei tō kāri kā-kākāriki (0-Wait) ki te papa + DEPLOY! Whakanohohia ngā kāri tīmata E RUA.',
        pointerLabel: 'Pāwhiria / Tōia!',
      },
    },
  },
  {
    stepNumber: 3,
    target: 'player-hero-box',
    interactive: false,
    pointerDir: 'LEFT',
    copy: {
      EN: {
        title: 'Whakapapa Synergy & Living Land',
        body: 'With 2 matching Tāne-mahuta units on the board, your Hero’s Whakapapa 2 pip lights up! It heals your forces every turn (Ngahere Vitality) and blends their emerald land into your Hero’s living realm.',
        pointerLabel: 'Whakapapa 2 Lit!',
      },
      REO_RUA: {
        title: 'Whakapapa Synergy & Living Land',
        body: 'Two matching Tāne-mahuta allies ignite Whakapapa 2! It triggers Ngahere Vitality healing every turn and merges emerald land seamlessly into your Hero’s living realm.',
        pointerLabel: 'Whakapapa 2!',
      },
      MI: {
        title: 'Te Whakapapa me te Papa Ora',
        body: 'Nā ngā toa Tāne-mahuta e 2 ka kā te Whakapapa Taumata 2! Ka whakaora i ia huri (Ngahere Vitality), ka hono tō rātou whenua ki tō Rangatira.',
        pointerLabel: 'Whakapapa 2!',
      },
    },
  },
  {
    stepNumber: 4,
    target: 'end-deploy-btn',
    interactive: true,
    pointerDir: 'RIGHT',
    copy: {
      EN: {
        title: 'Attack & Defense',
        body: 'Click End Deploy / Start Combat! Your units attack Left-to-Right on YOUR TURN, then defend with Root Barrier when the enemy strikes back.',
        pointerLabel: 'Click Here!',
      },
      REO_RUA: {
        title: 'Attack & Defense • Kākiri & Ārai',
        body: 'Click End Deploy / Start Combat! Your units strike Left-to-Right on YOUR TURN, then defend with Root Barrier on the enemy’s turn.',
        pointerLabel: 'Click Here!',
      },
      MI: {
        title: 'Te Kākiri me te Ārai',
        body: 'Pāwhiria End Deploy / Start Combat! Ka kākiri ō toa i te mauī ki te matau i TŌ WĀ, kātahi ka ārai mā te Ārai Pakiaka.',
        pointerLabel: 'Pāwhiria Konei!',
      },
    },
  },
  {
    stepNumber: 5,
    target: 'player-hero-mana',
    interactive: false,
    pointerDir: 'LEFT',
    copy: {
      EN: {
        title: 'Abilities, Inspector & 100-Mana Skill',
        body: 'Creature abilities fire automatically in battle! Tap or right-click any card or Hero to open its 4-tab Inspector (Bio, Abilities, Tā Moko, Battle Record). Fill Mana to 100 to unleash your Hero’s Active Skill!',
        pointerLabel: '0–100 Mana Gauge',
      },
      REO_RUA: {
        title: 'Abilities, Inspector & 100-Mana Skill',
        body: 'Creature skills fire automatically! Tap any kāri or Rangatira for its 4-tab Inspector (Bio, Abilities, Tā Moko, Record). Reach 100 Mana to unleash your Hero’s signature skill!',
        pointerLabel: 'Mana 0–100',
      },
      MI: {
        title: 'Ngā Pūkenga me te Mana 100',
        body: 'Ka pupū aunoa ngā pūkenga toa! Pāwhiria tētahi kāri, Rangatira rānei mō te tirotiro. Ka kī te Mana ki te 100, ka pupū te pūkenga o tō Rangatira!',
        pointerLabel: 'Mana 0–100',
      },
    },
  },
  {
    stepNumber: 6,
    target: 'top-utility-bar',
    interactive: false,
    pointerDir: 'UP',
    copy: {
      EN: {
        title: 'Battlefield Options & Controls',
        body: 'Up here you’ll find Pace (1x/2x/3x), Auto-Play, Camera Zoom, 🔒 Cam Lock (for 6–10 lane battles), ⛶ Fullscreen, and ⚙ Settings (including the 3-way Reo Rua language toggle).',
        pointerLabel: 'Top Controls',
      },
      REO_RUA: {
        title: 'Battlefield Options & Controls',
        body: 'Control Pace (1x/2x/3x), Auto-Play, Zoom, 🔒 Cam Lock, ⛶ Fullscreen, and ⚙ Settings (incl. EN / Reo Rua / Te Reo Māori) right here anytime.',
        pointerLabel: 'Top Bar',
      },
      MI: {
        title: 'Ngā Taputapu Papa',
        body: 'Kei runga nei te Tere (1x/2x/3x), Auto-Play, Topa, 🔒 Cam Lock, ⛶ Mata Katoa, me ⚙ Tautuhinga (reo EN / Reo Rua / Te Reo Māori).',
        pointerLabel: 'Pae Runga',
      },
    },
  },
];

interface TargetRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

interface BattleTutorialOverlayProps {
  matchState: MatchState;
  isResolving: boolean;
  lang: LanguageMode;
  onComplete: () => void;
  onSkip: () => void;
}

function rectsClose(a: TargetRect | null, b: TargetRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.left - b.left) < 1 &&
    Math.abs(a.top - b.top) < 1 &&
    Math.abs(a.width - b.width) < 1 &&
    Math.abs(a.height - b.height) < 1
  );
}

/**
 * Real In-Battle "Click Here!" Interactive Spotlight Tutorial Coach for Ch 1-1:
 * Uses 4 surrounding scrim panels so the spotlight cutout hole itself has ZERO DOM overlay
 * blocking real clicks, taps, or card drags straight onto the live 2.5D Battlefield.
 */
export function BattleTutorialOverlay({
  matchState,
  isResolving,
  lang,
  onComplete,
  onSkip,
}: BattleTutorialOverlayProps) {
  const [stepIdx, setStepIdx] = useState(0); // 0..5 -> Step 1..6
  const [awaitingFirstClash, setAwaitingFirstClash] = useState(false);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const currentStep = TUTORIAL_STEPS[stepIdx] ?? TUTORIAL_STEPS[0];
  const playerUnitCount = useMemo(
    () => matchState.lanes.filter((l) => l.playerSide !== null).length,
    [matchState.lanes]
  );
  const readyHandCount = useMemo(
    () => matchState.playerHand.filter((h) => h.currentWait === 0).length,
    [matchState.playerHand]
  );

  // Step 2 auto-advance once the player deploys BOTH starter cards (or no 0-Wait cards remain after deploying >= 1)
  useEffect(() => {
    if (stepIdx !== 1 || awaitingFirstClash) return;
    if (playerUnitCount >= 2 || (playerUnitCount >= 1 && readyHandCount === 0)) {
      setStepIdx(2);
    }
  }, [stepIdx, awaitingFirstClash, playerUnitCount, readyHandCount]);

  // Step 4 auto-advance: detect player clicking End Deploy -> watch Turn 1 Attack & Turn 2 Defense -> show Step 5
  useEffect(() => {
    if (stepIdx !== 3) return;
    const combatStarted =
      isResolving ||
      matchState.activeSide !== 'PLAYER' ||
      matchState.turnNumber > 1 ||
      matchState.activePhase === 'COMBAT';

    if (!awaitingFirstClash && combatStarted) {
      setAwaitingFirstClash(true);
      return;
    }
    if (
      awaitingFirstClash &&
      !isResolving &&
      matchState.activeSide === 'PLAYER' &&
      matchState.activePhase === 'DEPLOY' &&
      matchState.turnNumber >= 2 &&
      !matchState.winner
    ) {
      setAwaitingFirstClash(false);
      setStepIdx(4);
    }
  }, [stepIdx, awaitingFirstClash, isResolving, matchState.activeSide, matchState.activePhase, matchState.turnNumber, matchState.winner]);

  // Live target measurement via getBoundingClientRect() + resize + rAF loop
  useEffect(() => {
    if (awaitingFirstClash) {
      setTargetRect(null);
      return;
    }
    let rafId = 0;
    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));

      let el = document.querySelector<HTMLElement>(
        `[data-tutorial-target="${currentStep.target}"]`
      );
      if (!el && currentStep.target === 'ready-hand-card') {
        el = document.querySelector<HTMLElement>('[data-tutorial-target="player-hand-dock"]');
      }
      if (!el) {
        setTargetRect((prev) => (prev === null ? prev : null));
      } else {
        const r = el.getBoundingClientRect();
        const pad = 8;
        const left = Math.max(0, Math.round(r.left - pad));
        const top = Math.max(0, Math.round(r.top - pad));
        const right = Math.min(vw, Math.round(r.right + pad));
        const bottom = Math.min(vh, Math.round(r.bottom + pad));
        const next: TargetRect = {
          left,
          top,
          right,
          bottom,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
        setTargetRect((prev) => (rectsClose(prev, next) ? prev : next));
      }
      rafId = window.requestAnimationFrame(measure);
    };

    rafId = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
    };
  }, [currentStep.target, awaitingFirstClash]);

  if (awaitingFirstClash) {
    return null;
  }

  const copy = currentStep.copy[lang];
  const isCompact = viewport.h <= 460 || viewport.w <= 920;
  const cardWidth = Math.min(isCompact ? 320 : 410, Math.max(240, viewport.w - 28));

  // Position the floating coach card safely outside the cutout & off center combat lanes when possible
  const cardStyle: React.CSSProperties = { width: `${cardWidth}px` };
  if (targetRect) {
    const targetMidX = targetRect.left + targetRect.width / 2;
    const targetMidY = targetRect.top + targetRect.height / 2;

    if (currentStep.stepNumber === 1 || currentStep.stepNumber === 2) {
      // Target is at the bottom -> float cleanly above the target + pointer pill
      const bottomGap = Math.max(12, viewport.h - targetRect.top + 54);
      cardStyle.bottom = `${Math.min(viewport.h - 170, bottomGap)}px`;
      cardStyle.left = `${Math.max(12, Math.min(viewport.w - cardWidth - 12, targetMidX - cardWidth / 2))}px`;
    } else if (currentStep.stepNumber === 3 || currentStep.stepNumber === 5) {
      // Target is on the lower-left Hero column -> clear space for the pointer pill between Hero & card
      const pointerReserve = isCompact ? 18 : 185;
      cardStyle.left = `${Math.max(12, Math.min(viewport.w - cardWidth - 12, targetRect.right + pointerReserve))}px`;
      cardStyle.top = `${Math.max(58, Math.min(viewport.h - 210, targetMidY - 82))}px`;
    } else if (currentStep.stepNumber === 4) {
      // Target is bottom-right End Deploy button -> place cleanly above-left
      cardStyle.right = `${Math.max(12, viewport.w - targetRect.right + 6)}px`;
      cardStyle.bottom = `${Math.max(12, viewport.h - targetRect.top + 52)}px`;
    } else {
      // Step 6: Top Utility Bar -> place cleanly underneath it, centered
      cardStyle.top = `${Math.min(viewport.h - 210, targetRect.bottom + 54)}px`;
      cardStyle.left = `${Math.max(12, Math.min(viewport.w - cardWidth - 12, viewport.w / 2 - cardWidth / 2))}px`;
    }
  } else {
    cardStyle.top = '50%';
    cardStyle.left = '50%';
    cardStyle.transform = 'translate(-50%, -50%)';
  }

  // Animated bouncing arrow pointer position anchored beside/above the spotlight cutout
  let pointerStyle: React.CSSProperties | undefined;
  let pointerArrow = '👇';
  if (targetRect && copy.pointerLabel) {
    if (currentStep.pointerDir === 'DOWN') {
      pointerArrow = '👇';
      pointerStyle = {
        left: `${Math.max(82, Math.min(viewport.w - 82, targetRect.left + targetRect.width / 2))}px`,
        top: `${Math.max(8, targetRect.top - 42)}px`,
        transform: 'translateX(-50%)',
      };
    } else if (currentStep.pointerDir === 'UP') {
      pointerArrow = '👆';
      pointerStyle = {
        left: `${Math.max(82, Math.min(viewport.w - 82, targetRect.left + targetRect.width / 2))}px`,
        top: `${Math.min(viewport.h - 42, targetRect.bottom + 10)}px`,
        transform: 'translateX(-50%)',
      };
    } else if (currentStep.pointerDir === 'LEFT') {
      pointerArrow = '👈';
      if (isCompact) {
        pointerArrow = '👇';
        pointerStyle = {
          left: `${Math.max(82, Math.min(viewport.w - 82, targetRect.left + targetRect.width / 2))}px`,
          top: `${Math.max(8, targetRect.top - 36)}px`,
          transform: 'translateX(-50%)',
        };
      } else {
        pointerStyle = {
          left: `${Math.min(viewport.w - 175, targetRect.right + 12)}px`,
          top: `${Math.max(16, Math.min(viewport.h - 46, targetRect.top + targetRect.height / 2 - 16))}px`,
        };
      }
    } else if (currentStep.pointerDir === 'RIGHT') {
      pointerArrow = '👉';
      pointerStyle = {
        left: `${Math.max(12, targetRect.left - 140)}px`,
        top: `${Math.max(16, Math.min(viewport.h - 46, targetRect.top + targetRect.height / 2 - 16))}px`,
      };
    }
  }

  const remainingDeployCount = Math.max(0, 2 - playerUnitCount);
  const skipLabel =
    lang === 'MI' ? 'Whakawātea' : lang === 'REO_RUA' ? 'Skip • Whakawātea' : 'Skip Tutorial';
  const nextLabel =
    currentStep.stepNumber === 6
      ? lang === 'MI'
        ? 'Kua Mārama — Kia Toa!'
        : 'Got It — Finish the Fight!'
      : lang === 'MI'
      ? 'Panuku →'
      : 'Next →';

  return (
    <div
      className="btut-layer"
      role="dialog"
      aria-modal="false"
      aria-label={`Battle Tutorial Step ${currentStep.stepNumber} of 6`}
      data-testid="battle-tutorial-overlay"
      data-tutorial-step={currentStep.stepNumber}
    >
      {/* 4 Surrounding Scrim Panels — Cutout Hole Has ZERO Covering Element */}
      {targetRect && (
        <>
          <div
            className="btut-scrim"
            style={{
              top: 0,
              left: 0,
              right: 0,
              height: `${targetRect.top}px`,
              // Allow dragging cards straight up onto the 3D + DEPLOY drop zone during Step 2
              pointerEvents: currentStep.allowDragAbove ? 'none' : 'auto',
            }}
          />
          <div
            className="btut-scrim"
            style={{
              top: `${targetRect.bottom}px`,
              left: 0,
              right: 0,
              bottom: 0,
              pointerEvents: 'auto',
            }}
          />
          <div
            className="btut-scrim"
            style={{
              top: `${targetRect.top}px`,
              left: 0,
              width: `${targetRect.left}px`,
              height: `${targetRect.height}px`,
              pointerEvents: currentStep.allowDragAbove ? 'none' : 'auto',
            }}
          />
          <div
            className="btut-scrim"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.right}px`,
              right: 0,
              height: `${targetRect.height}px`,
              pointerEvents: currentStep.allowDragAbove ? 'none' : 'auto',
            }}
          />

          {/* Pulsing Gold/Pounamu Spotlight Ring Around the Live Target */}
          <div
            className="btut-ring"
            aria-hidden="true"
            style={{
              left: `${targetRect.left}px`,
              top: `${targetRect.top}px`,
              width: `${targetRect.width}px`,
              height: `${targetRect.height}px`,
            }}
          />
        </>
      )}

      {/* Animated Bouncing Arrow Pointer */}
      {pointerStyle && copy.pointerLabel && (
        <div
          className={`btut-pointer is-dir-${(currentStep.pointerDir ?? 'DOWN').toLowerCase()}`}
          style={pointerStyle}
          data-testid="tutorial-pointer"
          aria-hidden="true"
        >
          <span className="btut-pointer-arrow">{pointerArrow}</span>
          <span className="btut-pointer-label">{copy.pointerLabel}</span>
        </div>
      )}

      {/* Floating Readable Coach Card */}
      <div className="btut-card" style={cardStyle} data-testid="tutorial-coach-card">
        <div className="btut-card-head">
          <span className="btut-step-pill" data-testid="tutorial-step-counter">
            Step {currentStep.stepNumber} / 6
          </span>
          <button
            type="button"
            className="btut-skip-btn"
            onPointerUp={onSkip}
            data-testid="tutorial-skip-btn"
          >
            {skipLabel}
          </button>
        </div>

        <h3 className="btut-title">{copy.title}</h3>
        <p className="btut-body">{copy.body}</p>

        <div className="btut-footer">
          {currentStep.interactive ? (
            <span className="btut-action-hint" data-testid="tutorial-action-hint">
              {currentStep.stepNumber === 2
                ? remainingDeployCount > 0
                  ? `Deploy ${remainingDeployCount} more card${remainingDeployCount === 1 ? '' : 's'}…`
                  : 'All set!'
                : 'Click the glowing button to continue!'}
            </span>
          ) : (
            <button
              type="button"
              className="btn-primary btut-next-btn"
              onPointerUp={() => {
                if (stepIdx < TUTORIAL_STEPS.length - 1) {
                  setStepIdx((i) => i + 1);
                } else {
                  onComplete();
                }
              }}
              data-testid="tutorial-next-btn"
            >
              {nextLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

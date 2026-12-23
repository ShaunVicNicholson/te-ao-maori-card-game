import { AVAILABLE_ASSETS } from 'virtual:asset-manifest';
import type { CardDefinition } from '../engine/types';

/**
 * Lightweight Web Audio API Taonga Pūoro-inspired procedural SFX engine.
 * Plays real .ogg/.mp3 files from public/assets/audio/ when present via assetIds.sfxTrigger;
 * synthesizes procedural tones when absent so Stage 1 runs with zero 404 errors.
 */

export type SynthSfxKind =
  | 'click'
  | 'deploy'
  | 'attack'
  | 'heal'
  | 'cleanse'
  | 'barrier'
  | 'makutu'
  | 'override'
  | 'death'
  | 'whakapapa'
  | 'hero_skill'
  | 'victory'
  | 'seal'
  | 'exile'
  | 'resurrect';

let audioCtx: AudioContext | null = null;
let muted = false;

function getCtx(): AudioContext | null {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setAudioMuted(nextMuted: boolean): void {
  muted = nextMuted;
}

export function isAudioMuted(): boolean {
  return muted;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + Math.min(0.025, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playSfx(kind: SynthSfxKind, card?: CardDefinition): void {
  if (muted) return;

  // Resolve real audio file if present on disk
  if (card?.assetIds.sfxTrigger && AVAILABLE_ASSETS.audio.includes(card.assetIds.sfxTrigger)) {
    const audio = new Audio(`./assets/audio/${card.assetIds.sfxTrigger}`);
    audio.volume = 0.45;
    void audio.play().catch(() => {});
    return;
  }

  const ctx = getCtx();
  if (!ctx) return;

  switch (kind) {
    case 'click':
      playTone(ctx, 260, 120, 0.07, 'triangle', 0.14);
      break;
    case 'deploy':
      // Wooden tōtara click + soft pahu thud
      playTone(ctx, 180, 62, 0.18, 'triangle', 0.22);
      playTone(ctx, 520, 310, 0.06, 'square', 0.05);
      break;
    case 'attack':
      playTone(ctx, 220, 75, 0.14, 'sawtooth', 0.14);
      break;
    case 'heal':
    case 'cleanse':
      // Breathy kōauau flute triad
      playTone(ctx, 523, 528, 0.28, 'sine', 0.1);
      playTone(ctx, 659, 664, 0.3, 'sine', 0.08, 0.05);
      playTone(ctx, 784, 790, 0.32, 'sine', 0.07, 0.1);
      break;
    case 'barrier':
      playTone(ctx, 392, 587, 0.22, 'triangle', 0.11);
      break;
    case 'makutu':
      // Low oscillating pūrerehua hum
      playTone(ctx, 118, 84, 0.38, 'sawtooth', 0.09);
      playTone(ctx, 124, 79, 0.36, 'triangle', 0.08, 0.04);
      break;
    case 'override':
      // Crystalline shatter + deep pahu hit
      playTone(ctx, 130, 48, 0.34, 'triangle', 0.26);
      playTone(ctx, 988, 1318, 0.16, 'sine', 0.1, 0.02);
      playTone(ctx, 1318, 659, 0.24, 'triangle', 0.08, 0.08);
      break;
    case 'death':
      // Fading mauri soul chime
      playTone(ctx, 440, 220, 0.42, 'sine', 0.1);
      break;
    case 'whakapapa':
      playTone(ctx, 294, 440, 0.35, 'triangle', 0.11);
      playTone(ctx, 440, 587, 0.4, 'sine', 0.1, 0.08);
      break;
    case 'hero_skill':
      // Resonant pūtātara conch horn swell + pahu cadence
      playTone(ctx, 196, 198, 0.65, 'sawtooth', 0.09);
      playTone(ctx, 294, 296, 0.65, 'triangle', 0.08, 0.05);
      playTone(ctx, 110, 46, 0.4, 'triangle', 0.24);
      break;
    case 'victory':
      playTone(ctx, 392, 392, 0.25, 'triangle', 0.14);
      playTone(ctx, 494, 494, 0.25, 'triangle', 0.14, 0.12);
      playTone(ctx, 587, 587, 0.45, 'sine', 0.16, 0.24);
      break;
    case 'seal':
      // Heavy obsidian stone-clang lock SFX
      playTone(ctx, 180, 52, 0.28, 'square', 0.16);
      playTone(ctx, 420, 140, 0.22, 'sawtooth', 0.08, 0.02);
      break;
    case 'exile':
      // Dispersing void banish chime
      playTone(ctx, 640, 120, 0.35, 'sawtooth', 0.1);
      playTone(ctx, 320, 88, 0.38, 'triangle', 0.12, 0.05);
      break;
    case 'resurrect':
      // Rising spirit chord
      playTone(ctx, 261, 392, 0.3, 'triangle', 0.12);
      playTone(ctx, 392, 523, 0.32, 'sine', 0.11, 0.08);
      break;
  }
}

import { AVAILABLE_ASSETS } from 'virtual:asset-manifest';
import type { AtuaFaction, CardDefinition } from '../engine/types';

/**
 * Taonga Pūoro Audio Engine — Crisp One-Shot SFX + File-Only Adaptive Music Stems.
 *
 * Strict Silence Rule (THE SKIN Sections 7, 9 #3, and 10 #3):
 * - Background music stems ONLY play when real recorded `.ogg`/`.mp3` files exist on disk
 *   in `/public/assets/audio/` (listed in `AVAILABLE_ASSETS.audio`).
 * - NEVER generates continuous procedural Web Audio drones, oscillators, noise loops, or
 *   repeating ambient intervals.
 * - One-shot action/combat SFX cues remain lightweight, brief, and toggleable via Sound On/Off.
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
  | 'resurrect'
  | 'maramataka'
  | 'dodge'
  | 'tide_shift'
  | 'freeze'
  | 'chain_lightning'
  | 'pierce'
  | 'sky_strike';

const AMBIENT_STEM_CANDIDATES: Record<AtuaFaction, readonly string[]> = {
  TANE_MAHUTA: ['stem_tane.ogg', 'stem_tane.mp3'],
  TANGAROA: ['stem_tangaroa.ogg', 'stem_tangaroa.mp3'],
  TAWHIRIMATEA: ['stem_tawhirimatea.ogg', 'stem_tawhirimatea.mp3'],
  TUMATAUENGA: ['stem_tumatauenga.ogg', 'stem_tumatauenga.mp3'],
  WHIRO: ['stem_whiro.ogg', 'stem_whiro.mp3'],
};

let audioCtx: AudioContext | null = null;
let muted = false;

// Real file-only HTMLAudioElement stem cache (remains empty when no .ogg/.mp3 files exist)
const loadedStemElements = new Map<AtuaFaction, HTMLAudioElement>();
let activeStemFaction: AtuaFaction | null = null;
let lastDominantFaction: AtuaFaction | null = null;
let lastIntensity = 0.5;

function findRealStemFile(faction: AtuaFaction): string | null {
  const candidates = AMBIENT_STEM_CANDIDATES[faction];
  for (const filename of candidates) {
    if (AVAILABLE_ASSETS.audio.includes(filename)) {
      return filename;
    }
  }
  return null;
}

function getCtx(): AudioContext | null {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
  if (nextMuted) {
    for (const el of loadedStemElements.values()) {
      el.pause();
      el.volume = 0;
    }
  } else if (lastDominantFaction) {
    updateAdaptiveAmbience(lastDominantFaction, lastIntensity);
  }
}

export function isAudioMuted(): boolean {
  return muted;
}

export function hasActiveBackgroundAudio(): boolean {
  for (const el of loadedStemElements.values()) {
    if (!el.paused && el.volume > 0) return true;
  }
  return false;
}

/**
 * Plays a real recorded `.ogg`/`.mp3` background stem from `/public/assets/audio/` ONLY if the
 * file exists on disk and audio is unmuted. Completely silent otherwise — zero synth fallback.
 */
export function updateAdaptiveAmbience(
  dominantFaction: AtuaFaction | null,
  intensity = 0.5
): void {
  lastDominantFaction = dominantFaction;
  lastIntensity = Math.max(0, Math.min(1, intensity));

  if (typeof window === 'undefined') return;

  if (muted || !dominantFaction) {
    for (const el of loadedStemElements.values()) {
      el.pause();
      el.volume = 0;
    }
    activeStemFaction = null;
    return;
  }

  const realFile = findRealStemFile(dominantFaction);
  if (!realFile) {
    // No real stem file on disk -> pause any other stem and stay strictly silent.
    for (const el of loadedStemElements.values()) {
      el.pause();
      el.volume = 0;
    }
    activeStemFaction = null;
    return;
  }

  let stemEl = loadedStemElements.get(dominantFaction);
  if (!stemEl) {
    stemEl = new Audio(`./assets/audio/${realFile}`);
    stemEl.loop = true;
    stemEl.preload = 'auto';
    loadedStemElements.set(dominantFaction, stemEl);
  }

  if (activeStemFaction && activeStemFaction !== dominantFaction) {
    const prev = loadedStemElements.get(activeStemFaction);
    if (prev) {
      prev.pause();
      prev.volume = 0;
    }
  }

  stemEl.volume = 0.14 + lastIntensity * 0.14;
  activeStemFaction = dominantFaction;
  if (stemEl.paused) {
    void stemEl.play().catch(() => {});
  }
}

export function stopAdaptiveAmbience(): void {
  for (const el of loadedStemElements.values()) {
    el.pause();
    el.currentTime = 0;
    el.volume = 0;
  }
  activeStemFaction = null;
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

function playNoiseBurst(
  ctx: AudioContext,
  duration: number,
  filterFreq: number,
  filterType: BiquadFilterType,
  gainPeak: number,
  delay = 0
): void {
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.Q.setValueAtTime(1.8, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + Math.min(0.03, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.02);
}

/**
 * Plays a brief, crisp one-shot action/combat SFX cue (toggleable via Sound On/Off).
 * Uses real `.ogg`/`.mp3` files via `card.assetIds.sfxTrigger` when present on disk.
 */
export function playSfx(kind: SynthSfxKind, card?: CardDefinition): void {
  if (muted) return;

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
      playTone(ctx, 180, 62, 0.18, 'triangle', 0.22);
      playTone(ctx, 520, 310, 0.06, 'square', 0.05);
      break;
    case 'attack':
      playTone(ctx, 220, 75, 0.14, 'sawtooth', 0.14);
      break;
    case 'heal':
    case 'cleanse':
      playTone(ctx, 523, 528, 0.28, 'sine', 0.1);
      playTone(ctx, 659, 664, 0.3, 'sine', 0.08, 0.05);
      playTone(ctx, 784, 790, 0.32, 'sine', 0.07, 0.1);
      break;
    case 'barrier':
      playTone(ctx, 392, 587, 0.22, 'triangle', 0.11);
      break;
    case 'makutu':
      playTone(ctx, 118, 84, 0.38, 'sawtooth', 0.09);
      playTone(ctx, 124, 79, 0.36, 'triangle', 0.08, 0.04);
      break;
    case 'override':
      playTone(ctx, 130, 48, 0.34, 'triangle', 0.26);
      playTone(ctx, 988, 1318, 0.16, 'sine', 0.1, 0.02);
      playTone(ctx, 1318, 659, 0.24, 'triangle', 0.08, 0.08);
      break;
    case 'death':
      playTone(ctx, 440, 220, 0.42, 'sine', 0.1);
      break;
    case 'whakapapa':
      playTone(ctx, 294, 440, 0.35, 'triangle', 0.11);
      playTone(ctx, 440, 587, 0.4, 'sine', 0.1, 0.08);
      break;
    case 'hero_skill':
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
      playTone(ctx, 180, 52, 0.28, 'square', 0.16);
      playTone(ctx, 420, 140, 0.22, 'sawtooth', 0.08, 0.02);
      break;
    case 'exile':
      playTone(ctx, 640, 120, 0.35, 'sawtooth', 0.1);
      playTone(ctx, 320, 88, 0.38, 'triangle', 0.12, 0.05);
      break;
    case 'resurrect':
      playTone(ctx, 261, 392, 0.3, 'triangle', 0.12);
      playTone(ctx, 392, 523, 0.32, 'sine', 0.11, 0.08);
      break;
    case 'maramataka':
      playTone(ctx, 523.25, 523.25, 0.65, 'sine', 0.13);
      playTone(ctx, 783.99, 783.99, 0.72, 'triangle', 0.09, 0.07);
      playTone(ctx, 1046.5, 1046.5, 0.8, 'sine', 0.07, 0.15);
      break;
    case 'dodge':
      playNoiseBurst(ctx, 0.16, 1600, 'bandpass', 0.14);
      playTone(ctx, 580, 920, 0.11, 'sine', 0.08);
      break;
    case 'tide_shift':
      playNoiseBurst(ctx, 0.38, 460, 'lowpass', 0.18);
      playTone(ctx, 180, 320, 0.28, 'sine', 0.09);
      break;
    case 'freeze':
      playTone(ctx, 1760, 1320, 0.18, 'sine', 0.09);
      playTone(ctx, 2240, 1680, 0.14, 'triangle', 0.07, 0.04);
      playNoiseBurst(ctx, 0.14, 3400, 'highpass', 0.08, 0.02);
      break;
    case 'chain_lightning':
      playTone(ctx, 920, 140, 0.18, 'sawtooth', 0.11);
      playTone(ctx, 1480, 260, 0.12, 'square', 0.06, 0.03);
      playNoiseBurst(ctx, 0.16, 2600, 'bandpass', 0.1, 0.02);
      break;
    case 'pierce':
      playTone(ctx, 160, 42, 0.24, 'triangle', 0.28);
      playTone(ctx, 740, 180, 0.14, 'sawtooth', 0.12, 0.01);
      break;
    case 'sky_strike':
      playTone(ctx, 1280, 320, 0.26, 'sine', 0.09);
      playNoiseBurst(ctx, 0.22, 1200, 'bandpass', 0.09, 0.04);
      break;
  }
}

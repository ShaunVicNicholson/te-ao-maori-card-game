import { AVAILABLE_ASSETS } from 'virtual:asset-manifest';
import * as THREE from 'three';
import type { AtuaFaction, CardDefinition, HeroDefinition, LaneUnit } from '../engine/types';

/**
 * Runtime assetIds resolution with zero-404 procedural canvas fallbacks.
 * Covers all 5 Atua factions, all 35 Stage 2 Creatures, all 6 Heroes,
 * high-contrast engraved colorblind terrain glyphs, and R/G Split Tā Moko masks.
 */

const CARD_W = 512;
const CARD_H = 716; // Exact 750:1050 aspect ratio

interface FactionPalette {
  primary: string;
  secondary: string;
  silhouette: string;
  bgTop: string;
  bgMid: string;
  bgBot: string;
  rayColor: string;
  glowRgba: string;
  glowMidRgba: string;
  frameOuter: string;
  frameTrim: string;
  frameEpic: string;
}

const FACTION_PALETTE: Record<AtuaFaction, FactionPalette> = {
  TANE_MAHUTA: {
    primary: '#4ef09a',
    secondary: '#f1d483',
    silhouette: '#0c2419',
    bgTop: '#0c2e20',
    bgMid: '#174f35',
    bgBot: '#091812',
    rayColor: '#8ef5b5',
    glowRgba: 'rgba(60, 224, 140, 0.48)',
    glowMidRgba: 'rgba(22, 102, 62, 0.2)',
    frameOuter: '#3a2b1c',
    frameTrim: '#2ea06a',
    frameEpic: '#45e598',
  },
  TANGAROA: {
    primary: '#36e3f5',
    secondary: '#d8f9ff',
    silhouette: '#082530',
    bgTop: '#072a38',
    bgMid: '#0e5266',
    bgBot: '#06161f',
    rayColor: '#78efff',
    glowRgba: 'rgba(42, 212, 238, 0.46)',
    glowMidRgba: 'rgba(18, 104, 128, 0.22)',
    frameOuter: '#142c36',
    frameTrim: '#22a8bd',
    frameEpic: '#45e8fa',
  },
  TAWHIRIMATEA: {
    primary: '#57abff',
    secondary: '#e8f4ff',
    silhouette: '#101d33',
    bgTop: '#121d33',
    bgMid: '#243a63',
    bgBot: '#0c1220',
    rayColor: '#98cbff',
    glowRgba: 'rgba(72, 162, 255, 0.48)',
    glowMidRgba: 'rgba(34, 72, 138, 0.24)',
    frameOuter: '#1e2536',
    frameTrim: '#4086d6',
    frameEpic: '#6bb8ff',
  },
  TUMATAUENGA: {
    primary: '#f2583d',
    secondary: '#f5cb75',
    silhouette: '#2e100a',
    bgTop: '#36120c',
    bgMid: '#6e2316',
    bgBot: '#1c0a07',
    rayColor: '#ff906e',
    glowRgba: 'rgba(235, 86, 52, 0.48)',
    glowMidRgba: 'rgba(128, 34, 18, 0.24)',
    frameOuter: '#3b1b12',
    frameTrim: '#c4462c',
    frameEpic: '#ff704d',
  },
  WHIRO: {
    primary: '#b86dff',
    secondary: '#4a1b7a',
    silhouette: '#10081a',
    bgTop: '#12081f',
    bgMid: '#2b1246',
    bgBot: '#0b0512',
    rayColor: '#b76dff',
    glowRgba: 'rgba(165, 70, 255, 0.44)',
    glowMidRgba: 'rgba(68, 22, 118, 0.25)',
    frameOuter: '#1b1424',
    frameTrim: '#8243b8',
    frameEpic: '#c175ff',
  },
};

const textureCache = new Map<string, THREE.Texture>();
const portraitDataUrlCache = new Map<string, string>();
const heroPortraitDataUrlCache = new Map<string, string>();
const textureLoader = new THREE.TextureLoader();

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural texture.');
  }
  return [canvas, ctx];
}

function drawKoru(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  lineWidth: number,
  flip = 1
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(flip, 1);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const angle = t * Math.PI * 2.35;
    const r = radius * (1 - t * 0.72);
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(
    Math.cos(Math.PI * 2.35) * radius * 0.28,
    Math.sin(Math.PI * 2.35) * radius * 0.28,
    lineWidth * 1.15,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();
}

function drawLightningBolt(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  height: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 18, cy - height * 0.5);
  ctx.lineTo(cx - 28, cy - height * 0.08);
  ctx.lineTo(cx + 14, cy - height * 0.04);
  ctx.lineTo(cx - 22, cy + height * 0.5);
  ctx.stroke();
  ctx.restore();
}

function drawWaveMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  primary: string,
  secondary: string
): void {
  ctx.save();
  for (let row = -1; row <= 1; row++) {
    const y = cy + row * 48;
    ctx.strokeStyle = row === 0 ? secondary : primary;
    ctx.lineWidth = row === 0 ? 7 : 5;
    ctx.beginPath();
    for (let i = -24; i <= 24; i++) {
      const t = i / 24;
      const x = cx + t * (width / 2);
      const wy = y + Math.sin(t * Math.PI * 2.2 + row * 0.9) * 18;
      if (i === -24) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawCardMotif(ctx: CanvasRenderingContext2D, card: CardDefinition): void {
  const faction = card.traits[0];
  const pal = FACTION_PALETTE[faction];
  const cx = CARD_W / 2;
  const cy = CARD_H * 0.43;
  const primary = pal.primary;
  const secondary = pal.secondary;
  const sil = pal.silhouette;

  ctx.save();
  const halo = ctx.createRadialGradient(cx, cy, 18, cx, cy, 210);
  halo.addColorStop(0, pal.glowRgba);
  halo.addColorStop(0.55, pal.glowMidRgba);
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 210, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = sil;
  ctx.strokeStyle = primary;
  ctx.lineWidth = 4;

  switch (card.id) {
    // --- Stage 1 Tāne ---
    case 'tane_kauri_scout':
      ctx.fillRect(cx - 22, cy + 20, 44, 150);
      ctx.beginPath();
      ctx.arc(cx, cy - 28, 95, Math.PI, 0);
      ctx.arc(cx - 65, cy + 8, 56, Math.PI * 0.9, Math.PI * 0.1);
      ctx.arc(cx + 65, cy + 8, 56, Math.PI * 0.9, Math.PI * 0.1);
      ctx.fill();
      drawKoru(ctx, cx, cy - 20, 46, primary, 5);
      break;
    case 'tane_ngahere_runner':
      for (let i = -2; i <= 2; i++) {
        ctx.save();
        ctx.translate(cx, cy + 125);
        ctx.rotate(i * 0.34);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-24, -120, 0, -210);
        ctx.quadraticCurveTo(24, -120, 0, 0);
        ctx.fillStyle = i === 0 ? '#1f5e3e' : sil;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      drawKoru(ctx, cx, cy - 40, 36, secondary, 5, -1);
      break;
    case 'tane_tohunga_healer':
      ctx.beginPath();
      ctx.arc(cx, cy - 50, 70, 0, Math.PI * 2);
      ctx.strokeStyle = secondary;
      ctx.stroke();
      ctx.fillRect(cx - 10, cy - 110, 20, 260);
      ctx.beginPath();
      ctx.moveTo(cx, cy - 145);
      ctx.lineTo(cx + 46, cy - 75);
      ctx.lineTo(cx, cy - 5);
      ctx.lineTo(cx - 46, cy - 75);
      ctx.closePath();
      ctx.fillStyle = '#184b36';
      ctx.fill();
      ctx.strokeStyle = primary;
      ctx.stroke();
      drawKoru(ctx, cx, cy - 75, 24, secondary, 4);
      break;
    case 'tane_patupaiarehe_weaver':
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, 120 - i * 14, 52 + i * 16, i * 0.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawKoru(ctx, cx - 50, cy - 10, 42, secondary, 4, 1);
      drawKoru(ctx, cx + 50, cy - 10, 42, primary, 4, -1);
      break;
    case 'tane_totara_warden':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 150);
      ctx.lineTo(cx + 96, cy - 80);
      ctx.lineTo(cx + 76, cy + 95);
      ctx.lineTo(cx, cy + 160);
      ctx.lineTo(cx - 76, cy + 95);
      ctx.lineTo(cx - 96, cy - 80);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 6;
      ctx.stroke();
      drawKoru(ctx, cx, cy - 12, 58, primary, 6);
      break;
    case 'tane_forest_taniwha':
      drawKoru(ctx, cx, cy + 5, 118, '#175438', 22);
      drawKoru(ctx, cx, cy + 5, 118, primary, 5);
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.arc(cx - 32, cy - 35, 10, 0, Math.PI * 2);
      ctx.arc(cx + 32, cy - 35, 10, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'tane_kereru_messenger':
      // Sweeping emerald kererū wing silhouette
      ctx.beginPath();
      ctx.moveTo(cx, cy - 90);
      ctx.quadraticCurveTo(cx - 155, cy - 75, cx - 135, cy + 45);
      ctx.quadraticCurveTo(cx - 50, cy + 10, cx, cy + 125);
      ctx.quadraticCurveTo(cx + 50, cy + 10, cx + 135, cy + 45);
      ctx.quadraticCurveTo(cx + 155, cy - 75, cx, cy - 90);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e8f7ee';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10, 34, 64, 0, 0, Math.PI * 2);
      ctx.fill();
      drawKoru(ctx, cx, cy - 25, 24, secondary, 4);
      break;

    // --- Stage 1 + 2 Whiro ---
    case 'whiro_shadow_imp':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 135);
      ctx.lineTo(cx + 85, cy + 20);
      ctx.lineTo(cx + 35, cy + 10);
      ctx.lineTo(cx + 68, cy + 125);
      ctx.lineTo(cx, cy + 60);
      ctx.lineTo(cx - 68, cy + 125);
      ctx.lineTo(cx - 35, cy + 10);
      ctx.lineTo(cx - 85, cy + 20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.arc(cx - 22, cy - 28, 9, 0, Math.PI * 2);
      ctx.arc(cx + 22, cy - 28, 9, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'whiro_fallen_toa':
      for (const ang of [-0.55, 0.55]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.ellipse(0, -45, 42, 115, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(-10, 60, 20, 95);
        ctx.restore();
      }
      break;
    case 'whiro_curse_weaver':
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((i * Math.PI) / 2);
        drawKoru(ctx, 0, 0, 108, i % 2 === 0 ? primary : secondary, 5);
        ctx.restore();
      }
      break;
    case 'whiro_hex_tohunga':
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const x = cx + Math.cos(a) * 112;
        const y = cy + Math.sin(a) * 112;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 80, cy - 80);
      ctx.lineTo(cx + 80, cy + 80);
      ctx.moveTo(cx + 80, cy - 80);
      ctx.lineTo(cx - 80, cy + 80);
      ctx.strokeStyle = '#ff6ef0';
      ctx.lineWidth = 6;
      ctx.stroke();
      break;
    case 'whiro_ngarara_stalker':
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const x = cx + Math.sin(t * Math.PI * 3) * 86;
        const y = cy - 125 + t * 265;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 30;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = '#ff72f6';
      ctx.beginPath();
      ctx.arc(cx - 18, cy - 115, 9, 0, Math.PI * 2);
      ctx.arc(cx + 18, cy - 115, 9, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'whiro_rarohenga_reaper':
      // Crescent soul-scythe / manaia blade + void orbs
      ctx.beginPath();
      ctx.arc(cx, cy - 25, 112, Math.PI * 0.85, Math.PI * 2.05);
      ctx.quadraticCurveTo(cx + 28, cy - 75, cx - 95, cy + 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(cx - 8, cy - 30, 16, 175);
      drawKoru(ctx, cx, cy - 25, 36, '#ff6ef0', 5);
      break;
    case 'whiro_rarohenga_lord':
      ctx.beginPath();
      ctx.moveTo(cx - 120, cy - 110);
      ctx.lineTo(cx - 58, cy - 35);
      ctx.lineTo(cx, cy - 155);
      ctx.lineTo(cx + 58, cy - 35);
      ctx.lineTo(cx + 120, cy - 110);
      ctx.lineTo(cx + 92, cy + 120);
      ctx.lineTo(cx, cy + 165);
      ctx.lineTo(cx - 92, cy + 120);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = '#ff6ef0';
      ctx.beginPath();
      ctx.ellipse(cx, cy - 10, 48, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d0417';
      ctx.beginPath();
      ctx.arc(cx, cy - 10, 12, 0, Math.PI * 2);
      ctx.fill();
      break;

    // --- Tangaroa (7 cards) ---
    case 'tangaroa_reef_runner':
    case 'tangaroa_paua_diver':
    case 'tangaroa_tide_caller':
      drawWaveMotif(ctx, cx, cy + 40, 260, primary, secondary);
      drawKoru(ctx, cx, cy - 36, card.id === 'tangaroa_tide_caller' ? 76 : 58, primary, 10, 1);
      drawKoru(ctx, cx, cy - 36, card.id === 'tangaroa_paua_diver' ? 40 : 32, secondary, 4, -1);
      break;
    case 'tangaroa_kaitiaki_wheke':
      // Multi-tentacled wheke guardian
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 12);
        ctx.quadraticCurveTo(
          cx + Math.cos(a + 0.3) * 86,
          cy + Math.sin(a + 0.3) * 86,
          cx + Math.cos(a) * 135,
          cy + Math.sin(a) * 135
        );
        ctx.strokeStyle = i % 2 === 0 ? primary : secondary;
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy - 18, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 5;
      ctx.stroke();
      break;
    case 'tangaroa_manaia_guardian':
      // Carved coastal Manaia shield emblem
      ctx.beginPath();
      ctx.arc(cx, cy, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 8;
      ctx.stroke();
      drawWaveMotif(ctx, cx, cy + 12, 170, primary, secondary);
      drawKoru(ctx, cx, cy - 28, 46, secondary, 5, -1);
      break;
    case 'tangaroa_coastal_taniwha':
    case 'tangaroa_te_parata': {
      // Colossal coiled sea serpent / Te Parata whirlpool
      const isParata = card.id === 'tangaroa_te_parata';
      ctx.strokeStyle = isParata ? '#147b96' : '#0f5c73';
      ctx.lineWidth = isParata ? 28 : 20;
      ctx.beginPath();
      ctx.arc(cx, cy, isParata ? 120 : 102, 0.3, Math.PI * 1.9);
      ctx.stroke();
      drawKoru(ctx, cx, cy, isParata ? 116 : 96, primary, 6, -1);
      drawWaveMotif(ctx, cx, cy + 100, 260, primary, secondary);
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.arc(cx - 26, cy - 26, 9, 0, Math.PI * 2);
      ctx.arc(cx + 26, cy - 26, 9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    // --- Tāwhirimātea (7 cards, incl. Dual-Trait Te Pouākai) ---
    case 'tawhiri_gale_scout':
    case 'tawhiri_uira_striker':
    case 'tawhiri_cloud_tohunga':
      ctx.strokeStyle = 'rgba(135, 200, 255, 0.42)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(cx, cy, 62 + i * 32, i * 0.6, i * 0.6 + Math.PI * 1.35);
        ctx.stroke();
      }
      drawLightningBolt(ctx, cx, cy, 220, primary);
      if (card.id !== 'tawhiri_gale_scout') {
        drawLightningBolt(ctx, cx - 58, cy + 20, 150, secondary);
        drawLightningBolt(ctx, cx + 58, cy - 16, 150, secondary);
      }
      break;
    case 'tawhiri_storm_kahu':
    case 'tawhiri_hokioi_herald':
      ctx.beginPath();
      ctx.moveTo(cx, cy - 110);
      ctx.lineTo(cx - 165, cy - 20);
      ctx.lineTo(cx - 85, cy + 10);
      ctx.lineTo(cx - 48, cy + 125);
      ctx.lineTo(cx, cy + 62);
      ctx.lineTo(cx + 48, cy + 125);
      ctx.lineTo(cx + 85, cy + 10);
      ctx.lineTo(cx + 165, cy - 20);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 5;
      ctx.stroke();
      if (card.id === 'tawhiri_hokioi_herald') {
        drawLightningBolt(ctx, cx, cy - 10, 160, secondary);
      }
      break;
    case 'tawhiri_squall_weaver':
      for (let i = 0; i < 5; i++) {
        drawKoru(ctx, cx, cy, 118 - i * 16, i % 2 === 0 ? primary : secondary, 4, i % 2 === 0 ? 1 : -1);
      }
      break;
    case 'tawhiri_te_pouakai':
      // Dual-Trait 5-Star Te Pouākai: Storm left wing (electric-blue) + Forest right wing (pounamu emerald)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 132);
      ctx.lineTo(cx - 185, cy - 45);
      ctx.lineTo(cx - 105, cy + 18);
      ctx.lineTo(cx - 58, cy + 140);
      ctx.lineTo(cx, cy + 66);
      ctx.closePath();
      ctx.fillStyle = '#0e2445';
      ctx.fill();
      ctx.strokeStyle = '#57abff';
      ctx.lineWidth = 7;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, cy - 132);
      ctx.lineTo(cx + 185, cy - 45);
      ctx.lineTo(cx + 105, cy + 18);
      ctx.lineTo(cx + 58, cy + 140);
      ctx.lineTo(cx, cy + 66);
      ctx.closePath();
      ctx.fillStyle = '#0c3322';
      ctx.fill();
      ctx.strokeStyle = '#4ef09a';
      ctx.lineWidth = 7;
      ctx.stroke();

      drawLightningBolt(ctx, cx - 55, cy - 22, 140, '#8ec8ff');
      drawKoru(ctx, cx + 56, cy - 12, 42, '#62f5a9', 5, -1);
      ctx.restore();
      break;

    // --- Tūmatauenga (7 cards) ---
    case 'tu_toa_vanguard':
    case 'tu_taiaha_skirmisher':
    case 'tu_pouwhenua_champion':
      // Crossed taiaha / pouwhenua silhouettes
      for (const ang of card.id === 'tu_taiaha_skirmisher' ? [0.42] : [-0.45, 0.45]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        ctx.fillStyle = sil;
        ctx.strokeStyle = primary;
        ctx.lineWidth = 4;
        ctx.fillRect(-10, -140, 20, 290);
        ctx.beginPath();
        ctx.moveTo(0, -172);
        ctx.lineTo(24, -122);
        ctx.lineTo(-24, -122);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = secondary;
        ctx.fillRect(-14, 24, 28, 12);
        ctx.restore();
      }
      break;
    case 'tu_kokowai_berserker':
    case 'tu_haka_caller':
      // Chevron war-shield & haka rays
      for (let i = 0; i < 3; i++) {
        const y = cy - 60 + i * 56;
        ctx.strokeStyle = i === 1 ? secondary : primary;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(cx - 108, y + 36);
        ctx.lineTo(cx, y - 34);
        ctx.lineTo(cx + 108, y + 36);
        ctx.stroke();
      }
      break;
    case 'tu_patu_executioner':
      // Stone patu / mere club emblem
      ctx.beginPath();
      ctx.ellipse(cx, cy - 35, 62, 128, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.fillRect(cx - 16, cy + 75, 32, 85);
      drawKoru(ctx, cx, cy - 42, 34, secondary, 5);
      break;
    case 'tipua_maui': {
      // 5-Trait Māui-tikitiki-a-Taranga: Radiant celestial ring with 5 Atua elemental crests + Te Matau-a-Māui hook
      const crestColors = ['#4ef09a', '#2cdbf0', '#5aaeff', '#f05a3c', '#b76aff'];
      ctx.save();
      ctx.strokeStyle = 'rgba(241, 201, 107, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy - 8, 156, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 5; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const px = cx + Math.cos(ang) * 144;
        const py = cy - 8 + Math.sin(ang) * 144;
        ctx.fillStyle = crestColors[i];
        ctx.beginPath();
        ctx.arc(px, py, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0d1016';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // Central enchanted jawbone fishhook (Te Matau-a-Māui)
      ctx.strokeStyle = '#f8df8c';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx - 4, cy + 8, 72, Math.PI * 0.08, Math.PI * 1.38);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 4 + Math.cos(Math.PI * 0.08) * 72, cy + 8 + Math.sin(Math.PI * 0.08) * 72);
      ctx.lineTo(cx + 42, cy - 72);
      ctx.stroke();
      ctx.strokeStyle = '#5ef5a8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx - 4, cy + 8, 72, Math.PI * 0.14, Math.PI * 1.32);
      ctx.stroke();
      ctx.restore();
      break;
    }
    /* === 88-Card Expansion: 6 Distinct Habitat Taniwha Silhouettes === */
    case 'tane_taniwha_awa':
      // River guardian serpent coiled around freshwater bends & ponga fern fronds
      ctx.strokeStyle = primary;
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 120, cy + 125);
      ctx.bezierCurveTo(cx - 165, cy + 10, cx + 140, cy - 10, cx + 70, cy - 108);
      ctx.stroke();
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 110, cy + 125);
      ctx.bezierCurveTo(cx - 140, cy + 30, cx + 120, cy + 10, cx + 66, cy - 90);
      ctx.stroke();
      drawKoru(ctx, cx + 65, cy - 108, 42, '#86efac', 7, 1);
      drawWaveMotif(ctx, cx, cy + 110, 270, '#38bdf8', '#22d3ee');
      break;
    case 'tangaroa_taniwha_moana':
      // Deep-sea harbour leviathan jaw & curling abyssal swell
      drawWaveMotif(ctx, cx, cy + 95, 300, '#22d3ee', '#67e8f9');
      ctx.beginPath();
      ctx.arc(cx, cy - 15, 112, Math.PI * 0.18, Math.PI * 1.52);
      ctx.lineTo(cx + 35, cy - 42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 7;
      ctx.stroke();
      drawKoru(ctx, cx - 16, cy - 18, 46, '#0891b2', 7, -1);
      break;
    case 'tangaroa_kaikaiawaro':
      // Graceful leaping dolphin / ocean guide arc over tide ripples
      ctx.fillStyle = '#0e7490';
      ctx.beginPath();
      ctx.moveTo(cx - 135, cy + 48);
      ctx.quadraticCurveTo(cx - 30, cy - 160, cx + 128, cy - 28);
      ctx.quadraticCurveTo(cx + 15, cy - 55, cx - 135, cy + 48);
      ctx.fill();
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 6;
      ctx.stroke();
      drawWaveMotif(ctx, cx, cy + 88, 280, '#22d3ee', '#67e8f9');
      break;
    case 'tu_horomatangi':
      // Geothermal Taupō lake dragon rising from boiling steam geysers
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 10;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 36, cy + 145);
        ctx.quadraticCurveTo(cx + i * 24, cy + 30, cx + i * 52, cy - 115);
        ctx.stroke();
      }
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.arc(cx, cy + 12, 86, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 8;
      ctx.stroke();
      drawKoru(ctx, cx, cy + 12, 42, '#fde047', 6, 1);
      break;
    case 'tawhiri_ngake_whataitai':
      // Twin harbour-carving dragon loops + storm bolts
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(cx - 46, cy - 12, 68, Math.PI * 0.25, Math.PI * 1.9);
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(cx + 46, cy + 18, 68, Math.PI * 1.25, Math.PI * 2.9);
      ctx.stroke();
      drawLightningBolt(ctx, cx, cy - 130, 120, '#bae6fd');
      break;
    case 'whiro_pekehaua':
      // Subterranean cave spring maw & hex snare rings
      ctx.fillStyle = '#1e1033';
      ctx.beginPath();
      ctx.arc(cx, cy + 8, 118, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy + 8, 68, 0, Math.PI * 2);
      ctx.stroke();
      drawKoru(ctx, cx, cy + 8, 44, '#c084fc', 7, -1);
      break;
    /* === Celestial / Solar / Lunar / Primordial Legends === */
    case 'tawhiri_tamanuitera':
      // Blazing Tamanuiterā solar disc with 12 radiating kōwhai rays
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx, cy - 8, 82, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 8;
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI * 2) / 12;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 94, cy - 8 + Math.sin(a) * 94);
        ctx.lineTo(cx + Math.cos(a) * 158, cy - 8 + Math.sin(a) * 158);
        ctx.stroke();
      }
      break;
    case 'tawhiri_rona_marama':
      // Crescent moon cradling the ngaio tree silhouette
      ctx.fillStyle = '#dbeafe';
      ctx.beginPath();
      ctx.arc(cx, cy - 10, 118, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cx + 46, cy - 34, 96, 0, Math.PI * 2);
      ctx.fill();
      drawKoru(ctx, cx - 42, cy + 28, 46, '#60a5fa', 6, 1);
      break;
    case 'tawhiri_uenuku': {
      // Prismatic arching rainbow bands
      const rb = ['#f87171', '#fb923c', '#facc15', '#34d399', '#38bdf8', '#a855f7'];
      rb.forEach((col, i) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(cx, cy + 88, 152 - i * 16, Math.PI, Math.PI * 2);
        ctx.stroke();
      });
      break;
    }
    case 'multi_nga_matariki': {
      // Nine-star Matariki celestial cluster
      const stars: Array<[number, number, number]> = [
        [0, 0, 26], [-82, -48, 16], [84, -36, 18], [-110, 42, 14], [108, 48, 15],
        [-36, -98, 15], [44, -92, 14], [-34, 92, 15], [48, 86, 13],
      ];
      stars.forEach(([ox, oy, r]) => {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy - 8, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 3;
        ctx.stroke();
      });
      break;
    }
    case 'multi_ranginui':
      // Primal Sky Father arching firmament dome & golden star rays
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(cx, cy + 70, 158, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 5;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 38, cy - 95);
        ctx.lineTo(cx + i * 18, cy + 125);
        ctx.stroke();
      }
      drawKoru(ctx, cx, cy + 10, 56, '#60a5fa', 7, 1);
      break;
    case 'multi_papatuanuku':
      // Primal Earth Mother layered green-earth cradle & intertwined koru roots
      ctx.fillStyle = '#14532d';
      ctx.beginPath();
      ctx.arc(cx, cy + 28, 132, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 9;
      ctx.stroke();
      drawKoru(ctx, cx - 54, cy + 24, 52, '#bbf7d0', 7, 1);
      drawKoru(ctx, cx + 54, cy + 24, 52, '#fde047', 7, -1);
      drawWaveMotif(ctx, cx, cy + 110, 270, '#86efac', '#4ade80');
      break;
    case 'multi_kupe':
    case 'multi_rata':
      // Voyaging waka hull & carved tauihu prow + sail
      ctx.strokeStyle = '#f8df8c';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(cx - 140, cy + 44);
      ctx.quadraticCurveTo(cx, cy + 118, cx + 148, cy + 24);
      ctx.stroke();
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy + 56);
      ctx.lineTo(cx - 10, cy - 122);
      ctx.lineTo(cx + 96, cy + 4);
      ctx.closePath();
      ctx.fill();
      drawWaveMotif(ctx, cx, cy + 112, 290, '#22d3ee', '#67e8f9');
      break;
    case 'multi_hinenuitepo':
    case 'whiro_kaitiaki_te_po':
      // Gateway of Te Pō arch + serene spirit orb
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(cx, cy + 10, 118, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(cx, cy - 6, 36, 0, Math.PI * 2);
      ctx.fill();
      drawKoru(ctx, cx, cy - 6, 26, '#e9d5ff', 5, 1);
      break;
    case 'multi_mataora':
      // Sacred Tā Moko spiral mask emblem
      drawKoru(ctx, cx - 54, cy - 38, 56, '#4ade80', 8, 1);
      drawKoru(ctx, cx + 54, cy - 38, 56, '#f87171', 8, -1);
      drawKoru(ctx, cx - 44, cy + 58, 48, '#c084fc', 7, -1);
      drawKoru(ctx, cx + 44, cy + 58, 48, '#fbbf24', 7, 1);
      break;
    case 'tangaroa_wheke_muturangi':
      // Colossal octopus dome & sweeping tentacles
      ctx.fillStyle = '#0f766e';
      ctx.beginPath();
      ctx.arc(cx, cy - 48, 72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 8;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 18, cy + 10);
        ctx.quadraticCurveTo(cx + i * 48, cy + 85, cx + i * 32, cy + 148);
        ctx.stroke();
      }
      break;
    case 'tangaroa_paikea':
      // Great Tohorā whale fluke silhouette over ocean horizon
      ctx.fillStyle = '#0369a1';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 85);
      ctx.quadraticCurveTo(cx - 125, cy - 12, cx - 138, cy - 92);
      ctx.quadraticCurveTo(cx - 32, cy - 38, cx, cy - 22);
      ctx.quadraticCurveTo(cx + 32, cy - 38, cx + 138, cy - 92);
      ctx.quadraticCurveTo(cx + 125, cy - 12, cx, cy + 85);
      ctx.fill();
      drawWaveMotif(ctx, cx, cy + 105, 280, '#67e8f9', '#22d3ee');
      break;
    case 'tu_ruaumoko':
    case 'multi_te_hoata':
    case 'tu_mahuika':
      // Fracturing volcanic earth chevron & radiant kōkōwai flame crown
      ctx.fillStyle = '#991b1b';
      ctx.beginPath();
      ctx.moveTo(cx - 132, cy + 115);
      ctx.lineTo(cx - 48, cy - 68);
      ctx.lineTo(cx, cy - 148);
      ctx.lineTo(cx + 52, cy - 62);
      ctx.lineTo(cx + 132, cy + 115);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 8;
      ctx.stroke();
      drawLightningBolt(ctx, cx, cy - 108, 165, '#fde047');
      break;
    case 'tane_moa_nui':
    case 'tane_kiwi_po':
    case 'tane_kakapo':
    case 'tane_piwakawaka':
    case 'tane_tui':
      // Taonga native bird crest with fanned tail & forest koru
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10, 74, 112, 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 7;
      ctx.stroke();
      drawKoru(ctx, cx - 22, cy - 42, 38, '#fef08a', 6, 1);
      break;
    case 'tu_rangatira_ariki':
    default:
      // Supreme Rangatira war-crest (gold & crimson crown + taiaha rays)
      ctx.beginPath();
      ctx.moveTo(cx - 125, cy - 95);
      ctx.lineTo(cx - 56, cy - 36);
      ctx.lineTo(cx, cy - 160);
      ctx.lineTo(cx + 56, cy - 36);
      ctx.lineTo(cx + 125, cy - 95);
      ctx.lineTo(cx + 88, cy + 125);
      ctx.lineTo(cx, cy + 160);
      ctx.lineTo(cx - 88, cy + 125);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 64, cy + 28);
      ctx.lineTo(cx, cy - 48);
      ctx.lineTo(cx + 64, cy + 28);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function drawProceduralPortraitCanvas(card: CardDefinition): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  const primaryFaction = card.traits[0];
  const pal = FACTION_PALETTE[primaryFaction];
  const isDual = card.traits.length > 1;

  if (isDual) {
    const secPal = FACTION_PALETTE[card.traits[1]];
    const split = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    split.addColorStop(0, pal.bgMid);
    split.addColorStop(0.5, pal.bgBot);
    split.addColorStop(1, secPal.bgMid);
    ctx.fillStyle = split;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, CARD_H);
    bg.addColorStop(0, pal.bgTop);
    bg.addColorStop(0.5, pal.bgMid);
    bg.addColorStop(1, pal.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }

  // Subtle faction rays
  ctx.save();
  ctx.globalAlpha = 0.14;
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = isDual && i >= 7 ? FACTION_PALETTE[card.traits[1]].rayColor : pal.rayColor;
    ctx.fillRect(i * 42 - 20, 0, 12, CARD_H);
  }
  ctx.restore();

  drawCardMotif(ctx, card);

  // Lower nameplate scrim
  const scrim = ctx.createLinearGradient(0, CARD_H * 0.62, 0, CARD_H);
  scrim.addColorStop(0, 'rgba(6, 8, 10, 0)');
  scrim.addColorStop(0.55, 'rgba(6, 8, 10, 0.85)');
  scrim.addColorStop(1, 'rgba(6, 8, 10, 0.96)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, CARD_H * 0.62, CARD_W, CARD_H * 0.38);

  // Rarity stars
  ctx.fillStyle = '#f2c86b';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('★'.repeat(card.rarity), CARD_W / 2, CARD_H * 0.72);

  // Title & Reo Name
  ctx.fillStyle = '#f6f1e6';
  ctx.font = 'bold 32px Georgia, serif';
  ctx.fillText(card.name, CARD_W / 2, CARD_H * 0.785);

  ctx.fillStyle = pal.primary;
  ctx.font = 'italic 23px Georgia, serif';
  ctx.fillText(card.reoName, CARD_W / 2, CARD_H * 0.835);

  ctx.fillStyle = 'rgba(235, 228, 210, 0.82)';
  ctx.font = '600 18px system-ui, sans-serif';
  const skillSummary = card.skills.map((s) => s.name).join(' • ');
  ctx.fillText(skillSummary.slice(0, 44), CARD_W / 2, CARD_H * 0.895);

  return canvas;
}

function buildProceduralFrameTexture(card: CardDefinition): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  const pal = FACTION_PALETTE[card.traits[0]];
  const isDual = card.traits.length > 1;
  const trim = card.rarity >= 5 ? '#f5cf6e' : card.rarity === 4 ? pal.frameEpic : pal.frameTrim;

  ctx.clearRect(0, 0, CARD_W, CARD_H);

  ctx.strokeStyle = pal.frameOuter;
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, CARD_W - 34, CARD_H - 34);

  if (isDual) {
    const grad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    grad.addColorStop(0, FACTION_PALETTE[card.traits[0]].primary);
    grad.addColorStop(0.5, '#f5cf6e');
    grad.addColorStop(1, FACTION_PALETTE[card.traits[1]].primary);
    ctx.strokeStyle = grad;
  } else {
    ctx.strokeStyle = trim;
  }
  ctx.lineWidth = 6;
  ctx.strokeRect(30, 30, CARD_W - 60, CARD_H - 60);

  const cornerSize = 48;
  const corners = [
    [34, 34, 1, 1],
    [CARD_W - 34, 34, -1, 1],
    [34, CARD_H - 34, 1, -1],
    [CARD_W - 34, CARD_H - 34, -1, -1],
  ];
  ctx.lineWidth = 4;
  for (let i = 0; i < corners.length; i++) {
    const [x, y, sx, sy] = corners[i];
    const cColor = isDual && i >= 2 ? FACTION_PALETTE[card.traits[1]].primary : trim;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, sy);
    ctx.strokeStyle = cColor;
    ctx.beginPath();
    ctx.moveTo(0, cornerSize);
    ctx.lineTo(0, 0);
    ctx.lineTo(cornerSize, 0);
    ctx.stroke();
    drawKoru(ctx, 20, 20, 14, cColor, 3);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates Tā Moko Emissive Masks:
 * - Single-trait cards encode carved koru/puhoro density in the R channel.
 * - Multi-trait cards (e.g., Te Pouākai) encode primary trait lines in pure RED (R channel)
 *   and secondary trait lines in pure GREEN (G channel) for independent Split Shader ignition.
 */
function buildProceduralMokoMaskTexture(card: CardDefinition): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  if (card.traits.length >= 3) {
    // Generalized 3/4/5-Trait Split Tā Moko Mask: R = 255 line opacity, G = Atua sector index 0..4
    // Order matches TANE_MAHUTA=0, TANGAROA=1, TAWHIRIMATEA=2, TUMATAUENGA=3, WHIRO=4
    const sectorOrder = ['TANE_MAHUTA', 'TANGAROA', 'TAWHIRIMATEA', 'TUMATAUENGA', 'WHIRO'];
    const cx = CARD_W * 0.5;
    const cy = CARD_H * 0.41;
    const n = card.traits.length;
    ctx.lineWidth = 10;
    for (let k = 0; k < n; k++) {
      const sectorIdx = Math.max(0, sectorOrder.indexOf(card.traits[k]));
      const gVal = Math.round(((sectorIdx + 0.5) / 5) * 255);
      const col = `rgb(255, ${gVal}, 0)`;
      const ang = -Math.PI / 2 + (k * Math.PI * 2) / n;
      const px = cx + Math.cos(ang) * 148;
      const py = cy + Math.sin(ang) * 148;
      drawKoru(ctx, px, py, 54, col, 9, k % 2 === 0 ? 1 : -1);
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.arc(cx, cy, 118, ang - (Math.PI / n) * 0.72, ang + (Math.PI / n) * 0.72);
      ctx.stroke();
    }
  } else if (card.traits.length > 1) {
    // Primary trait (e.g., TAWHIRIMATEA storm): LEFT side & upper wing lines in pure RED (#ff0000)
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = 9;
    drawKoru(ctx, CARD_W * 0.24, CARD_H * 0.24, 54, '#ff0000', 8, 1);
    drawKoru(ctx, CARD_W * 0.26, CARD_H * 0.60, 48, '#ff0000', 7, -1);
    drawLightningBolt(ctx, CARD_W * 0.34, CARD_H * 0.42, 165, '#ff0000');
    for (let i = 0; i < 6; i++) {
      const y = 135 + i * 76;
      ctx.beginPath();
      ctx.moveTo(26, y);
      ctx.quadraticCurveTo(78, y + 18, 44, y + 38);
      ctx.stroke();
    }

    // Secondary trait (e.g., TANE_MAHUTA forest): RIGHT side & canopy koru lines in pure GREEN (#00ff00)
    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = 9;
    drawKoru(ctx, CARD_W * 0.76, CARD_H * 0.24, 54, '#00ff00', 8, -1);
    drawKoru(ctx, CARD_W * 0.66, CARD_H * 0.42, 68, '#00ff00', 8, 1);
    drawKoru(ctx, CARD_W * 0.74, CARD_H * 0.60, 48, '#00ff00', 7, 1);
    for (let i = 0; i < 6; i++) {
      const y = 135 + i * 76;
      ctx.beginPath();
      ctx.moveTo(CARD_W - 26, y);
      ctx.quadraticCurveTo(CARD_W - 78, y + 18, CARD_W - 44, y + 38);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    drawKoru(ctx, CARD_W * 0.22, CARD_H * 0.22, 48, '#ffffff', 7, 1);
    drawKoru(ctx, CARD_W * 0.78, CARD_H * 0.22, 48, '#ffffff', 7, -1);
    drawKoru(ctx, CARD_W * 0.5, CARD_H * 0.44, 88, '#ffffff', 8, card.traits[0] === 'TANE_MAHUTA' ? 1 : -1);
    drawKoru(ctx, CARD_W * 0.22, CARD_H * 0.62, 42, '#ffffff', 6, -1);
    drawKoru(ctx, CARD_W * 0.78, CARD_H * 0.62, 42, '#ffffff', 6, 1);

    for (let i = 0; i < 6; i++) {
      const y = 140 + i * 74;
      ctx.beginPath();
      ctx.moveTo(26, y);
      ctx.quadraticCurveTo(72, y + 18, 42, y + 36);
      ctx.moveTo(CARD_W - 26, y);
      ctx.quadraticCurveTo(CARD_W - 72, y + 18, CARD_W - 42, y + 36);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function resolveCardTextures(card: CardDefinition): {
  portrait: THREE.Texture;
  frame: THREE.Texture;
  mokoMask: THREE.Texture;
} {
  const pKey = `portrait:${card.assetIds.portrait}`;
  let portrait = textureCache.get(pKey);
  if (!portrait) {
    if (AVAILABLE_ASSETS.cards.includes(card.assetIds.portrait)) {
      portrait = textureLoader.load(`./assets/cards/${card.assetIds.portrait}`);
      portrait.colorSpace = THREE.SRGBColorSpace;
    } else {
      const canvas = drawProceduralPortraitCanvas(card);
      portrait = new THREE.CanvasTexture(canvas);
      portrait.colorSpace = THREE.SRGBColorSpace;
      portrait.needsUpdate = true;
      portraitDataUrlCache.set(card.id, canvas.toDataURL('image/png'));
    }
    textureCache.set(pKey, portrait);
  }

  const fKey = `frame:${card.assetIds.frame}`;
  let frame = textureCache.get(fKey);
  if (!frame) {
    if (AVAILABLE_ASSETS.frames.includes(card.assetIds.frame)) {
      frame = textureLoader.load(`./assets/frames/${card.assetIds.frame}`);
      frame.colorSpace = THREE.SRGBColorSpace;
    } else {
      frame = buildProceduralFrameTexture(card);
    }
    textureCache.set(fKey, frame);
  }

  const maskFile = card.assetIds.mokoMask ?? '';
  const mKey = `moko:${card.traits.length > 1 ? `split:${card.id}` : maskFile || card.id}`;
  let mokoMask = textureCache.get(mKey);
  if (!mokoMask) {
    if (card.traits.length === 1 && maskFile && AVAILABLE_ASSETS.cards.includes(maskFile)) {
      mokoMask = textureLoader.load(`./assets/cards/${maskFile}`);
      mokoMask.colorSpace = THREE.NoColorSpace;
    } else {
      mokoMask = buildProceduralMokoMaskTexture(card);
    }
    textureCache.set(mKey, mokoMask);
  }

  return { portrait, frame, mokoMask };
}

export function getCardPortraitDataUrl(card: CardDefinition): string {
  if (AVAILABLE_ASSETS.cards.includes(card.assetIds.portrait)) {
    return `./assets/cards/${card.assetIds.portrait}`;
  }
  let cached = portraitDataUrlCache.get(card.id);
  if (!cached) {
    const canvas = drawProceduralPortraitCanvas(card);
    cached = canvas.toDataURL('image/png');
    portraitDataUrlCache.set(card.id, cached);
  }
  return cached;
}

/**
 * Generates crisp dynamic ATK, HP, Barrier, and active Status badges rendered over deployed 3D cards.
 */
export function buildUnitBadgeCanvas(unit: LaneUnit, card: CardDefinition): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  const pal = FACTION_PALETTE[card.traits[0]];
  ctx.clearRect(0, 0, CARD_W, CARD_H);

  const barrier = unit.activeStatuses.find((s) => s.type === 'BARRIER')?.value ?? 0;
  if (barrier > 0) {
    ctx.fillStyle = 'rgba(20, 110, 82, 0.92)';
    ctx.strokeStyle = '#7bf2b3';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(24, 24, 150, 56, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eafff2';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🛡 ${barrier}`, 99, 62);
  } else {
    ctx.fillStyle = 'rgba(18, 22, 28, 0.85)';
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(58, 58, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8f2e4';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('0', 58, 68);
  }

  const statusPills: Array<{ label: string; bg: string; fg: string }> = [];
  for (const st of unit.activeStatuses) {
    if (st.type === 'MAKUTU_BACKLASH') {
      statusPills.push({ label: `BACKLASH ${st.value ?? ''}`.trim(), bg: '#5a176e', fg: '#f8c8ff' });
    } else if (st.type === 'MAKUTU_SEAL') {
      statusPills.push({ label: 'SILENCE', bg: '#451257', fg: '#e7aaff' });
    } else if (st.type === 'BLIGHT') {
      statusPills.push({ label: `BLIGHT ${st.value ?? ''}`.trim(), bg: '#3e2910', fg: '#d6ff70' });
    } else if (st.type === 'PARALYZE') {
      statusPills.push({ label: 'PARALYZE', bg: '#18345e', fg: '#92d2ff' });
    } else if (st.type === 'FREEZE') {
      statusPills.push({ label: 'FREEZE', bg: '#0f4c63', fg: '#b5f7ff' });
    }
  }

  statusPills.slice(0, 3).forEach((pill, i) => {
    const py = 28 + i * 44;
    ctx.fillStyle = pill.bg;
    ctx.strokeStyle = pill.fg;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(CARD_W - 196, py, 174, 34, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pill.fg;
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pill.label, CARD_W - 109, py + 23);
  });

  // Bottom-left ATK pill
  ctx.fillStyle = 'rgba(72, 26, 16, 0.94)';
  ctx.strokeStyle = '#f2b85c';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(22, CARD_H - 96, 134, 70, 16);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffe5ad';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${unit.currentAtk}`, 89, CARD_H - 50);

  // Bottom-right HP pill
  const hpColor = unit.currentHp < unit.maxHp * 0.4 ? '#ff8b8b' : '#b7ffce';
  ctx.fillStyle = 'rgba(14, 48, 32, 0.94)';
  ctx.strokeStyle = hpColor;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(CARD_W - 156, CARD_H - 96, 134, 70, 16);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = hpColor;
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${unit.currentHp}`, CARD_W - 89, CARD_H - 50);

  return canvas;
}

/**
 * Generates procedural split-lane terrain textures across ALL 5 Atua factions with
 * high-contrast engraved colorblind glyphs.
 */
export function getTerrainTexture(terrain: AtuaFaction | 'NEUTRAL', laneIndex: number): THREE.Texture {
  const key = `terrain:${terrain}:${laneIndex}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = createCanvas(256, 384);
  if (terrain === 'TANE_MAHUTA') {
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, '#133e28');
    grad.addColorStop(0.5, '#1d5d3b');
    grad.addColorStop(1, '#103321');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(98, 224, 146, 0.14)' : 'rgba(12, 34, 20, 0.25)';
      ctx.beginPath();
      ctx.arc((i * 73) % 256, (i * 129) % 384, 3 + (i % 6), 0, Math.PI * 2);
      ctx.fill();
    }

    // Engraved Tāne-mahuta glyph (vertical growth + twin koru)
    ctx.strokeStyle = 'rgba(165, 255, 204, 0.6)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(128, 300);
    ctx.lineTo(128, 120);
    ctx.stroke();
    drawKoru(ctx, 100, 185, 34, 'rgba(165, 255, 204, 0.65)', 6, 1);
    drawKoru(ctx, 156, 185, 34, 'rgba(165, 255, 204, 0.65)', 6, -1);
  } else if (terrain === 'TANGAROA') {
    // Surging Tide: translucent turquoise ocean water with caustic refraction shimmer
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, '#093d4d');
    grad.addColorStop(0.5, '#116e85');
    grad.addColorStop(1, '#082c38');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    // Caustic light cells
    ctx.strokeStyle = 'rgba(130, 244, 255, 0.24)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 10; i++) {
      ctx.beginPath();
      ctx.ellipse((i * 61) % 256, (i * 89) % 384, 34 + (i % 3) * 14, 16 + (i % 2) * 8, i * 0.4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shoreline foam arcs
    ctx.strokeStyle = 'rgba(218, 252, 255, 0.38)';
    ctx.lineWidth = 4;
    for (const fy of [58, 326]) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 16) {
        const y = fy + Math.sin(x * 0.06 + laneIndex) * 8;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Engraved high-contrast Tangaroa wave / koru-tide glyph
    drawWaveMotif(ctx, 128, 198, 148, 'rgba(170, 248, 255, 0.72)', 'rgba(235, 255, 255, 0.85)');
    drawKoru(ctx, 128, 134, 26, 'rgba(180, 250, 255, 0.68)', 5, 1);
  } else if (terrain === 'TAWHIRIMATEA') {
    // Raging Squall: storm-swept slate stone, electric-blue static fissures, wind streaks
    const grad = ctx.createLinearGradient(0, 0, 256, 384);
    grad.addColorStop(0, '#18243b');
    grad.addColorStop(0.5, '#2b3e63');
    grad.addColorStop(1, '#121929');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    // High-velocity wind streaks
    ctx.strokeStyle = 'rgba(148, 210, 255, 0.25)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 12; i++) {
      const y = 20 + i * 31;
      ctx.beginPath();
      ctx.moveTo((i * 37) % 100, y);
      ctx.lineTo(140 + ((i * 43) % 116), y - 22);
      ctx.stroke();
    }

    // Electric-blue static crackle lines
    ctx.strokeStyle = 'rgba(110, 200, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(42, 30);
    ctx.lineTo(88, 110);
    ctx.lineTo(62, 165);
    ctx.lineTo(106, 260);
    ctx.stroke();

    // Engraved high-contrast Tāwhirimātea cyclone / wind-spiral glyph
    drawKoru(ctx, 128, 192, 62, 'rgba(165, 220, 255, 0.78)', 7, 1);
    drawKoru(ctx, 128, 192, 36, 'rgba(232, 246, 255, 0.82)', 4, -1);
  } else if (terrain === 'TUMATAUENGA') {
    // Kōkōwai Battleground: deep red-ochre earth & charred pā palisade trim (NO lava)
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, '#42160f');
    grad.addColorStop(0.5, '#6e281a');
    grad.addColorStop(1, '#31110b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    // Earth grit & ochre stipple
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(224, 130, 82, 0.16)' : 'rgba(38, 14, 10, 0.28)';
      ctx.fillRect((i * 67) % 256, (i * 113) % 384, 4 + (i % 6), 3 + (i % 4));
    }

    // Charred timber border frame
    ctx.strokeStyle = 'rgba(28, 14, 12, 0.82)';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 370);

    // Engraved high-contrast Tūmatauenga taiaha / chevron war glyph
    ctx.strokeStyle = 'rgba(255, 206, 132, 0.78)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(64, 178);
    ctx.lineTo(128, 108);
    ctx.lineTo(192, 178);
    ctx.moveTo(64, 224);
    ctx.lineTo(128, 154);
    ctx.lineTo(192, 224);
    ctx.moveTo(128, 96);
    ctx.lineTo(128, 286);
    ctx.stroke();
  } else if (terrain === 'WHIRO') {
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, '#170c26');
    grad.addColorStop(0.5, '#2c1447');
    grad.addColorStop(1, '#11071c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    ctx.strokeStyle = 'rgba(186, 104, 255, 0.28)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(20 + i * 38, 0);
      ctx.lineTo(40 + ((i * 59) % 180), 192);
      ctx.lineTo(15 + ((i * 83) % 210), 384);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(222, 165, 255, 0.65)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(74, 150);
    ctx.lineTo(128, 260);
    ctx.lineTo(182, 150);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 192, 14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(222, 165, 255, 0.72)';
    ctx.fill();
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, '#24211f');
    grad.addColorStop(0.5, '#2e2a26');
    grad.addColorStop(1, '#1e1b19');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    ctx.strokeStyle = 'rgba(196, 166, 110, 0.16)';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, 220, 348);
  }

  ctx.fillStyle = 'rgba(255, 244, 214, 0.26)';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${laneIndex + 1}`, 128, 346);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getTukutukuTexture(): THREE.Texture {
  const key = 'tukutuku:rail';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = createCanvas(256, 64);
  ctx.fillStyle = '#1b120d';
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = '#3c291b';
  for (let y = 6; y < 64; y += 16) {
    ctx.fillRect(0, y, 256, 6);
  }

  for (let x = 16; x < 256; x += 32) {
    ctx.strokeStyle = '#d9bf8e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 12, 32);
    ctx.lineTo(x, 12);
    ctx.lineTo(x + 12, 32);
    ctx.lineTo(x, 52);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#9c3a2c';
    ctx.beginPath();
    ctx.arc(x, 32, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Post-to-post carved tukutuku rail texture with an exact integer number of centered diamonds
 * capped inside clean solid dark tōtara end-margins (zero half-cut diamonds at corner posts).
 */
export function getTukutukuRailTexture(diamondCount: number): THREE.Texture {
  const safeCount = Math.max(4, Math.floor(diamondCount));
  const key = `tukutuku:exact:${safeCount}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const endPad = 24;
  const pitch = 36;
  const w = endPad * 2 + safeCount * pitch;
  const h = 64;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#1b120d';
  ctx.fillRect(0, 0, w, h);

  // Warm horizontal carved tōtara timber ribs
  ctx.fillStyle = '#3f2b1c';
  for (let y = 6; y < h; y += 16) {
    ctx.fillRect(0, y, w, 6);
  }

  // Exact integer centered diamonds strictly inside [endPad, w - endPad]
  for (let i = 0; i < safeCount; i++) {
    const cx = endPad + i * pitch + pitch / 2;
    ctx.strokeStyle = '#dfca9b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 12, 32);
    ctx.lineTo(cx, 12);
    ctx.lineTo(cx + 12, 32);
    ctx.lineTo(cx, 52);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#a83c2d';
    ctx.beginPath();
    ctx.arc(cx, 32, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Solid carved dark tōtara endcaps framing left & right corner posts cleanly
  ctx.fillStyle = '#241811';
  ctx.fillRect(0, 0, endPad - 4, h);
  ctx.fillRect(w - endPad + 4, 0, endPad - 4, h);
  ctx.fillStyle = '#8f7245';
  ctx.fillRect(endPad - 4, 6, 3, h - 12);
  ctx.fillRect(w - endPad + 1, 6, 3, h - 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Tactile warm carved tōtara timber & volcanic basalt empty-board arena floor
 * with plank grain, subtle recessed perimeter border, and carved center kōwhaiwhai groove.
 */
export function getArenaFloorTexture(): THREE.Texture {
  const key = 'arena:carved-floor';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const w = 1024;
  const h = 512;
  const [canvas, ctx] = createCanvas(w, h);

  const bg = ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, w * 0.56);
  bg.addColorStop(0, '#3a2c22');
  bg.addColorStop(0.55, '#28201b');
  bg.addColorStop(1, '#1a1514');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical carved timber planks / basalt slabs
  const plankCount = 12;
  const pw = w / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const x = i * pw;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 224, 178, 0.032)' : 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(x, 0, pw, h);
    ctx.fillStyle = 'rgba(10, 7, 6, 0.35)';
    ctx.fillRect(x, 0, 2, h);

    // Fine wood/stone grain lines
    ctx.strokeStyle = 'rgba(218, 182, 128, 0.05)';
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 6; g++) {
      const gx = x + 8 + ((i * 19 + g * 17) % Math.max(10, pw - 16));
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + 5, h * 0.33, gx - 5, h * 0.66, gx + 2, h);
      ctx.stroke();
    }
  }

  // Carved inner wharenui border frame recess
  ctx.strokeStyle = 'rgba(218, 182, 108, 0.22)';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 18, w - 40, h - 36);
  ctx.strokeStyle = 'rgba(12, 9, 8, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 26, w - 56, h - 52);

  // Subtle etched center kōwhaiwhai groove inlay along the horizon
  ctx.save();
  ctx.strokeStyle = 'rgba(222, 186, 118, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(32, h / 2);
  for (let x = 32; x <= w - 32; x += 24) {
    const wave = Math.sin(((x - 32) / 48) * Math.PI) * 14;
    ctx.lineTo(x, h / 2 + wave);
  }
  ctx.stroke();
  ctx.restore();

  // Subtle carved double-koru watermark center motifs on Player & Enemy halves
  drawKoru(ctx, w * 0.5, h * 0.26, 46, 'rgba(218, 182, 108, 0.11)', 4, 1);
  drawKoru(ctx, w * 0.5, h * 0.74, 46, 'rgba(218, 182, 108, 0.11)', 4, -1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getDeployDropZoneTexture(): THREE.Texture {
  const key = 'ui:deploy-drop-zone';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = createCanvas(256, 384);
  ctx.clearRect(0, 0, 256, 384);

  const grad = ctx.createRadialGradient(128, 192, 18, 128, 192, 190);
  grad.addColorStop(0, 'rgba(60, 240, 152, 0.28)');
  grad.addColorStop(1, 'rgba(16, 62, 40, 0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(10, 10, 236, 364);

  ctx.strokeStyle = 'rgba(104, 245, 178, 0.85)';
  ctx.lineWidth = 5;
  ctx.setLineDash([16, 12]);
  ctx.strokeRect(14, 14, 228, 356);
  ctx.setLineDash([]);

  ctx.strokeStyle = '#a8ffd6';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 130);
  ctx.lineTo(128, 198);
  ctx.moveTo(94, 164);
  ctx.lineTo(162, 164);
  ctx.stroke();

  ctx.fillStyle = '#e8fff3';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DEPLOY', 128, 248);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Resolves a Hero portrait from public/assets/cards/{hero.assetIds.portrait}, falling back
 * to a cached faction-themed procedural canvas portrait for all 25 Heroes (zero 404s).
 * Set `includeCaption: false` to omit baked-in bottom Name/Reo text when displayed inside
 * UI cards that render their own crisp text block below the artwork.
 */
export function getHeroPortraitDataUrl(
  hero: HeroDefinition,
  options?: { includeCaption?: boolean }
): string {
  const filename = hero.assetIds?.portrait;
  if (filename && AVAILABLE_ASSETS.cards.includes(filename)) {
    return `./assets/cards/${filename}`;
  }
  const includeCaption = options?.includeCaption ?? true;
  const cacheKey = includeCaption ? hero.id : `${hero.id}::art`;
  const cached = heroPortraitDataUrlCache.get(cacheKey);
  if (cached) return cached;

  const pal = FACTION_PALETTE[hero.faction];
  const gold = '#f1c96b';
  const [canvas, ctx] = createCanvas(320, 400);

  const bg = ctx.createRadialGradient(160, includeCaption ? 170 : 200, 24, 160, 200, 260);
  bg.addColorStop(0, pal.bgMid);
  bg.addColorStop(0.55, pal.bgTop);
  bg.addColorStop(1, pal.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 320, 400);

  if (!includeCaption) {
    ctx.save();
    ctx.translate(0, 20);
  }

  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = pal.primary;
  ctx.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(160, 185);
    ctx.lineTo(160 + i * 70, 0);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = pal.silhouette;
  ctx.strokeStyle = pal.primary;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(160, 178, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (hero.id === 'hero_tangaroa_02') {
    // Kupe-o-te-Moana: Te Matau-a-Tangaroa ocean hook & cresting waves
    drawWaveMotif(ctx, 160, 212, 152, pal.primary, pal.secondary);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(158, 168, 48, Math.PI * 0.1, Math.PI * 1.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(158 + Math.cos(Math.PI * 0.1) * 48, 168 + Math.sin(Math.PI * 0.1) * 48);
    ctx.lineTo(190, 112);
    ctx.stroke();
  } else if (hero.id === 'hero_tumatauenga_02') {
    // Tū-Rangatira: Crossed kōkōwai taiaha & blazing sun halo
    ctx.strokeStyle = '#ff9a52';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(160, 178, 74, 0, Math.PI * 2);
    ctx.stroke();
    for (const ang of [-0.52, 0.52]) {
      ctx.save();
      ctx.translate(160, 178);
      ctx.rotate(ang);
      ctx.strokeStyle = gold;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(0, -76);
      ctx.lineTo(0, 76);
      ctx.stroke();
      ctx.fillStyle = pal.primary;
      ctx.beginPath();
      ctx.moveTo(0, -90);
      ctx.lineTo(14, -60);
      ctx.lineTo(-14, -60);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else if (hero.id === 'hero_tane_02') {
    // Kauri Ariki: Ancient Kauri crown & concentric emerald rings
    drawKoru(ctx, 160, 174, 72, pal.primary, 9, 1);
    drawKoru(ctx, 160, 174, 44, gold, 6, -1);
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(104, 146);
    ctx.lineTo(132, 110);
    ctx.lineTo(160, 134);
    ctx.lineTo(188, 110);
    ctx.lineTo(216, 146);
    ctx.stroke();
  } else if (hero.id === 'hero_whiro_02') {
    // Whiro-te-Tipua: Obsidian abyssal crown & twin spears
    drawKoru(ctx, 160, 182, 70, pal.primary, 9, -1);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(108, 224);
    ctx.lineTo(136, 118);
    ctx.moveTo(212, 224);
    ctx.lineTo(184, 118);
    ctx.stroke();
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(118, 118);
    ctx.lineTo(160, 88);
    ctx.lineTo(202, 118);
    ctx.stroke();
  } else if (hero.id === 'hero_tawhirimatea_02') {
    // Te Āwhā Nui: Twin storm lightning bolts & cyclone halo
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(160, 178, 72, 0, Math.PI * 2);
    ctx.stroke();
    drawLightningBolt(ctx, 134, 176, 136, pal.secondary);
    drawLightningBolt(ctx, 186, 176, 136, gold);
  } else if (hero.faction === 'TANE_MAHUTA') {
    drawKoru(ctx, 160, 178, 62, pal.primary, 8, 1);
    drawKoru(ctx, 160, 178, 36, gold, 4, -1);
  } else if (hero.faction === 'TANGAROA') {
    drawWaveMotif(ctx, 160, 182, 130, pal.primary, pal.secondary);
    drawKoru(ctx, 160, 148, 34, gold, 5, 1);
  } else if (hero.faction === 'TAWHIRIMATEA') {
    drawKoru(ctx, 160, 178, 60, pal.primary, 6, 1);
    drawLightningBolt(ctx, 160, 178, 126, pal.secondary);
  } else if (hero.faction === 'TUMATAUENGA') {
    ctx.strokeStyle = gold;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(116, 214);
    ctx.lineTo(160, 134);
    ctx.lineTo(204, 214);
    ctx.moveTo(160, 118);
    ctx.lineTo(160, 240);
    ctx.stroke();
  } else {
    drawKoru(ctx, 160, 178, 62, pal.primary, 8, -1);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(116, 134);
    ctx.lineTo(204, 222);
    ctx.moveTo(204, 134);
    ctx.lineTo(116, 222);
    ctx.stroke();
  }

  if (!includeCaption) {
    ctx.restore();
  }

  const outerBorder =
    hero.starLevel >= 4 ? gold : hero.starLevel === 3 ? pal.secondary : hero.starLevel === 2 ? '#cbd5e1' : '#8b7e6b';
  ctx.strokeStyle = outerBorder;
  ctx.lineWidth = hero.starLevel === 5 ? 9 : hero.starLevel >= 3 ? 6 : 4;
  ctx.strokeRect(10, 10, 300, 380);
  if (hero.starLevel >= 3) {
    ctx.strokeStyle = hero.starLevel === 5 ? '#fff1b5' : pal.primary;
    ctx.lineWidth = hero.starLevel === 5 ? 3 : 2;
    ctx.strokeRect(18, 18, 284, 364);
  }

  if (includeCaption) {
    ctx.fillStyle = 'rgba(8, 10, 16, 0.84)';
    ctx.fillRect(18, 306, 284, 76);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff6dc';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.fillText(hero.name, 160, 340);
    ctx.fillStyle = pal.primary;
    ctx.font = 'italic 15px Georgia, serif';
    ctx.fillText(hero.reoTitle, 160, 366);
  }

  const dataUrl = canvas.toDataURL('image/png');
  heroPortraitDataUrlCache.set(cacheKey, dataUrl);
  return dataUrl;
}

const cardBackDataUrlCache = new Map<string, string>();

function createCardBackCanvas(faction?: AtuaFaction): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(320, 448); // Exact 750:1050 ratio
  const pal = faction ? FACTION_PALETTE[faction] : null;
  const primary = pal?.primary ?? '#36e3b3';
  const secondary = pal?.secondary ?? '#f1c96b';

  // Deep obsidian base subtly infused with the active Hero's Atua tone
  const bg = ctx.createRadialGradient(160, 224, 24, 160, 224, 270);
  bg.addColorStop(0, pal?.bgMid ?? '#1e222a');
  bg.addColorStop(0.55, pal?.bgBot ?? '#12151c');
  bg.addColorStop(1, '#090b10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 320, 448);

  // Subtle woven tukutuku diamond lattice background
  ctx.save();
  ctx.strokeStyle = 'rgba(218, 182, 108, 0.14)';
  ctx.lineWidth = 1.5;
  const step = 28;
  for (let y = -448; y < 896; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(320, y + 320);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(320, y);
    ctx.lineTo(0, y + 320);
    ctx.stroke();
  }
  ctx.restore();

  // Hero-faction glowing outer rim trim
  const rimGrad = ctx.createLinearGradient(0, 0, 320, 448);
  rimGrad.addColorStop(0, primary);
  rimGrad.addColorStop(0.5, secondary);
  rimGrad.addColorStop(1, primary);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 304, 432);

  // Inner carved whakairo frame
  ctx.strokeStyle = primary;
  ctx.lineWidth = 3.5;
  ctx.strokeRect(20, 20, 280, 408);
  ctx.strokeStyle = 'rgba(241, 201, 107, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, 260, 388);

  // Corner koru flourishes
  drawKoru(ctx, 56, 56, 22, secondary, 3, 1);
  drawKoru(ctx, 264, 56, 22, secondary, 3, -1);
  drawKoru(ctx, 56, 392, 22, secondary, 3, 1);
  drawKoru(ctx, 264, 392, 22, secondary, 3, -1);

  // Center double-koru medallion themed to active Hero's Atua
  ctx.save();
  ctx.fillStyle = '#0c1017';
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(160, 224, 76, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = primary;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(160, 224, 62, 0, Math.PI * 2);
  ctx.stroke();

  drawKoru(ctx, 138, 224, 34, secondary, 5, 1);
  drawKoru(ctx, 182, 224, 34, primary, 5, -1);

  // Diamond center star
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath();
  ctx.moveTo(160, 208);
  ctx.lineTo(172, 224);
  ctx.lineTo(160, 240);
  ctx.lineTo(148, 224);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  return canvas;
}

export function getCardBackTexture(faction?: AtuaFaction): THREE.Texture {
  const key = `__card_back__:${faction ?? 'DEFAULT'}`;
  const cached = textureCache.get(key);
  if (cached) return cached;
  const canvas = createCardBackCanvas(faction);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getCardBackDataUrl(faction?: AtuaFaction): string {
  const key = faction ?? 'DEFAULT';
  const cached = cardBackDataUrlCache.get(key);
  if (cached) return cached;
  const url = createCardBackCanvas(faction).toDataURL('image/png');
  cardBackDataUrlCache.set(key, url);
  return url;
}

const FACTION_DOMAIN_SLUG: Record<AtuaFaction, string> = {
  TANE_MAHUTA: 'tane',
  TANGAROA: 'tangaroa',
  TAWHIRIMATEA: 'tawhirimatea',
  TUMATAUENGA: 'tumatauenga',
  WHIRO: 'whiro',
};

/**
 * Resolves a Hero half-arena domain backdrop from `/assets/arenas/domain_{heroId|slug|faction}.webp`
 * if present on disk, or renders a rich 1024×512 atmospheric procedural fallback with zero HTTP 404s.
 * Top edge (y = 0) aligns to the center dividing kōwhaiwhai horizon line with a clean soft fade.
 */
export function getHeroDomainBackdropTexture(
  faction: AtuaFaction,
  heroId?: string
): THREE.Texture {
  const slug = FACTION_DOMAIN_SLUG[faction];
  const candidates = [
    heroId ? `domain_${heroId}.webp` : null,
    `domain_${slug}.webp`,
    `domain_${faction.toLowerCase()}.webp`,
  ].filter((v): v is string => Boolean(v));

  const matchedFile = candidates.find((file) => AVAILABLE_ASSETS.arenas.includes(file));
  if (matchedFile) {
    const key = `arena:file:${matchedFile}`;
    const cached = textureCache.get(key);
    if (cached) return cached;
    const tex = textureLoader.load(`./assets/arenas/${matchedFile}`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textureCache.set(key, tex);
    return tex;
  }

  const key = `domain-bg:${faction}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const w = 1024;
  const h = 512;
  const [canvas, ctx] = createCanvas(w, h);

  if (faction === 'TANE_MAHUTA') {
    // Deep emerald Ngahere canopy twilight backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#04120c');
    bg.addColorStop(0.28, '#0b2c1e');
    bg.addColorStop(0.68, '#0d3624');
    bg.addColorStop(1, '#04100b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Soft golden-emerald twilight sunbeams
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const bx = 90 + i * 170;
      const beam = ctx.createLinearGradient(bx, 0, bx + 95, h);
      beam.addColorStop(0, 'rgba(90, 238, 160, 0.0)');
      beam.addColorStop(0.45, 'rgba(110, 235, 160, 0.085)');
      beam.addColorStop(1, 'rgba(241, 212, 131, 0.02)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(bx - 36, 0);
      ctx.lineTo(bx + 54, 0);
      ctx.lineTo(bx + 150, h);
      ctx.lineTo(bx + 18, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Silhouetted kauri root arcs & subtle fern frond curves framing outer corners
    ctx.save();
    ctx.strokeStyle = 'rgba(46, 178, 112, 0.2)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(0, h - i * 38);
      ctx.quadraticCurveTo(180 + i * 35, h - 110 - i * 24, 340 + i * 40, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w, h - i * 38);
      ctx.quadraticCurveTo(w - (180 + i * 35), h - 110 - i * 24, w - (340 + i * 40), h);
      ctx.stroke();
    }
    // Soft canopy spore bokeh
    for (let i = 0; i < 42; i++) {
      const px = (i * 197 + 41) % w;
      const py = 46 + ((i * 113 + 29) % (h - 60));
      const r = 2 + (i % 5) * 1.4;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r * 3.2);
      g.addColorStop(0, i % 3 === 0 ? 'rgba(241, 218, 136, 0.38)' : 'rgba(84, 244, 158, 0.36)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (faction === 'TANGAROA') {
    // Deep abyssal turquoise Moana tide backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#03131d');
    bg.addColorStop(0.28, '#083244');
    bg.addColorStop(0.7, '#0c4457');
    bg.addColorStop(1, '#031018');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Sweeping ngaru current ribbons
    ctx.save();
    for (let r = 0; r < 9; r++) {
      const yBase = 48 + r * 52;
      ctx.strokeStyle = r % 2 === 0 ? 'rgba(64, 224, 245, 0.16)' : 'rgba(182, 248, 255, 0.1)';
      ctx.lineWidth = 3 + (r % 3);
      ctx.beginPath();
      ctx.moveTo(0, yBase);
      for (let x = 0; x <= w; x += 64) {
        ctx.lineTo(x, yBase + Math.sin(x * 0.012 + r * 0.9) * 18);
      }
      ctx.stroke();
    }
    // Layered caustic shimmer web highlights
    for (let i = 0; i < 28; i++) {
      const px = (i * 229 + 30) % w;
      const py = 58 + ((i * 97 + 19) % (h - 70));
      const rx = 28 + (i % 4) * 18;
      const ry = 12 + (i % 3) * 8;
      ctx.strokeStyle = 'rgba(116, 244, 255, 0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, (i % 5) * 0.18, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  } else if (faction === 'TAWHIRIMATEA') {
    // Dark storm-lit Hau-Rangi sky-ridge backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#060c1b');
    bg.addColorStop(0.32, '#132447');
    bg.addColorStop(0.72, '#192d54');
    bg.addColorStop(1, '#060b16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Sweeping diagonal wind-gust bands & ridge cloud layers
    ctx.save();
    for (let i = 0; i < 14; i++) {
      const y = 38 + i * 35;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(128, 198, 255, 0.2)' : 'rgba(84, 152, 238, 0.1)';
      ctx.lineWidth = 2.5 + (i % 2) * 1.5;
      ctx.beginPath();
      ctx.moveTo(-40, y + 26);
      ctx.bezierCurveTo(w * 0.32, y - 22, w * 0.68, y + 36, w + 40, y - 16);
      ctx.stroke();
    }
    // Fine electric storm-blue static veins
    ctx.strokeStyle = 'rgba(166, 218, 255, 0.16)';
    ctx.lineWidth = 2;
    for (let b = 0; b < 4; b++) {
      let lx = 140 + b * 240;
      let ly = 48;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      for (let step = 0; step < 6; step++) {
        lx += ((step + b) % 2 === 0 ? 34 : -28);
        ly += 62;
        ctx.lineTo(lx, ly);
      }
      ctx.stroke();
    }
    ctx.restore();
  } else if (faction === 'TUMATAUENGA') {
    // Dark obsidian & kōkōwai red-ochre war-earth backdrop (strictly war & earth — NO lava)
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#120807');
    bg.addColorStop(0.28, '#2b110c');
    bg.addColorStop(0.7, '#35140e');
    bg.addColorStop(1, '#0e0706');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle carved niho taniwha war-earth chevron relief
    ctx.save();
    ctx.strokeStyle = 'rgba(218, 86, 56, 0.15)';
    ctx.lineWidth = 3;
    for (let row = 0; row < 4; row++) {
      const yBase = 88 + row * 108;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 64) {
        if (x === 0) ctx.moveTo(x, yBase + 22);
        else ctx.lineTo(x, yBase + ((x / 64) % 2 === 0 ? 22 : -22));
      }
      ctx.stroke();
    }
    // Smoky ochre war-dust & sparse rising cinder motes
    for (let i = 0; i < 36; i++) {
      const px = (i * 181 + 53) % w;
      const py = 52 + ((i * 131 + 17) % (h - 68));
      const r = 1.6 + (i % 4) * 1.1;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r * 3.4);
      g.addColorStop(0, i % 2 === 0 ? 'rgba(238, 128, 72, 0.34)' : 'rgba(212, 76, 48, 0.28)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else {
    // WHIRO: Deep Rarohenga subterranean mist backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a0514');
    bg.addColorStop(0.28, '#1e0d36');
    bg.addColorStop(0.7, '#261042');
    bg.addColorStop(1, '#07040e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle cracked obsidian veins & shadow mist puffs
    ctx.save();
    ctx.strokeStyle = 'rgba(180, 96, 255, 0.16)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 8; i++) {
      const sx = 64 + i * 124;
      ctx.beginPath();
      ctx.moveTo(sx, 28);
      ctx.lineTo(sx + ((i % 2 === 0 ? 1 : -1) * 42), h * 0.44);
      ctx.lineTo(sx + ((i % 2 === 0 ? -1 : 1) * 28), h);
      ctx.stroke();
    }
    // Faint mākutu rune rings along outer depth
    ctx.strokeStyle = 'rgba(208, 140, 255, 0.14)';
    ctx.lineWidth = 2;
    for (const [rx, ry, rad] of [
      [w * 0.22, h * 0.62, 68],
      [w * 0.5, h * 0.7, 84],
      [w * 0.78, h * 0.62, 68],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rx, ry, rad * 0.72, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Soft horizon seam fade along y = 0..48 so opposing Hero domains blend smoothly at center line
  const seam = ctx.createLinearGradient(0, 0, 0, 56);
  seam.addColorStop(0, 'rgba(7, 10, 16, 0.88)');
  seam.addColorStop(1, 'rgba(7, 10, 16, 0)');
  ctx.fillStyle = seam;
  ctx.fillRect(0, 0, w, 56);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Resolves a Hero outer perimeter border trim from `/assets/frames/border_domain_{heroId|slug|faction}.webp`
 * or builds a sleek 1024×64 procedural carved elemental border texture with zero HTTP 404s.
 */
export function getHeroDomainBorderTexture(
  faction: AtuaFaction,
  heroId?: string
): THREE.Texture {
  const slug = FACTION_DOMAIN_SLUG[faction];
  const candidates = [
    heroId ? `border_domain_${heroId}.webp` : null,
    `border_domain_${slug}.webp`,
    `border_domain_${faction.toLowerCase()}.webp`,
  ].filter((v): v is string => Boolean(v));

  const matchedFile = candidates.find((file) => AVAILABLE_ASSETS.frames.includes(file));
  if (matchedFile) {
    const key = `frame:file:${matchedFile}`;
    const cached = textureCache.get(key);
    if (cached) return cached;
    const tex = textureLoader.load(`./assets/frames/${matchedFile}`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textureCache.set(key, tex);
    return tex;
  }

  const key = `domain-border:${faction}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const w = 1024;
  const h = 64;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#0c1018';
  ctx.fillRect(0, 0, w, h);

  const pal = FACTION_PALETTE[faction];
  // Outer and inner crisp glowing edge rules
  ctx.fillStyle = pal.primary;
  ctx.fillRect(0, 2, w, 4);
  ctx.fillRect(0, h - 6, w, 4);

  ctx.save();
  if (faction === 'TANE_MAHUTA') {
    // Luminous pounamu-green carved koru scrolling border
    for (let x = 32; x < w - 16; x += 64) {
      drawKoru(ctx, x, 32, 18, pal.primary, 3, (x / 64) % 2 === 0 ? 1 : -1);
      ctx.fillStyle = '#dfbe6e';
      ctx.beginPath();
      ctx.arc(x + 32, 32, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (faction === 'TANGAROA') {
    // Cyan-teal cresting ngaru wave-scroll border
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const y = 32 + Math.sin((x / 64) * Math.PI * 2) * 14;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = '#c4fbff';
    ctx.lineWidth = 2;
    for (let x = 16; x < w; x += 64) {
      ctx.beginPath();
      ctx.arc(x, 22, 8, Math.PI * 0.9, Math.PI * 2.1);
      ctx.stroke();
    }
  } else if (faction === 'TAWHIRIMATEA') {
    // Electric storm-blue wind-spiral & lightning chevron border
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 3.5;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x + 4, 46);
      ctx.lineTo(x + 22, 18);
      ctx.lineTo(x + 34, 34);
      ctx.lineTo(x + 46, 16);
      ctx.stroke();
    }
  } else if (faction === 'TUMATAUENGA') {
    // Bold crimson-ochre niho taniwha serrated chevron border
    for (let x = 0; x < w; x += 48) {
      ctx.fillStyle = '#d9452e';
      ctx.beginPath();
      ctx.moveTo(x, h - 10);
      ctx.lineTo(x + 24, 12);
      ctx.lineTo(x + 48, h - 10);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f0bc70';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else {
    // Glowing obsidian-violet mākutu rune border
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 3;
    for (let x = 32; x < w - 16; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x - 16, 32);
      ctx.lineTo(x, 14);
      ctx.lineTo(x + 16, 32);
      ctx.lineTo(x, 50);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#e5bcff';
      ctx.beginPath();
      ctx.arc(x, 32, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export type HeroBackdropAsset =
  | { kind: 'video'; url: string }
  | { kind: 'image'; url: string }
  | { kind: 'procedural' };

/**
 * Zero-404 drop-in resolver for full-screen Deck Builder Hero backgrounds.
 * Checks AVAILABLE_ASSETS.arenas before emitting any URL.
 */
export function resolveHeroBackdropAsset(heroId: string, isFiveStar: boolean): HeroBackdropAsset {
  const arenas = AVAILABLE_ASSETS.arenas;
  if (isFiveStar) {
    const webm = `hero_backdrop_${heroId}.webm`;
    if (arenas.includes(webm)) {
      return { kind: 'video', url: `./assets/arenas/${webm}` };
    }
    const mov = `hero_backdrop_${heroId}.mov`;
    if (arenas.includes(mov)) {
      return { kind: 'video', url: `./assets/arenas/${mov}` };
    }
  }
  const webp = `hero_backdrop_${heroId}.webp`;
  if (arenas.includes(webp)) {
    return { kind: 'image', url: `./assets/arenas/${webp}` };
  }
  return { kind: 'procedural' };
}

/**
 * Zero-404 drop-in resolver for looping 5★ Mythic animated creature cards.
 * Checks AVAILABLE_ASSETS.cards before emitting any URL.
 */
export function resolveAnimatedCardAsset(cardId: string): string | null {
  const cards = AVAILABLE_ASSETS.cards;
  const webm = `${cardId}_animated.webm`;
  if (cards.includes(webm)) {
    return `./assets/cards/${webm}`;
  }
  const mov = `${cardId}_animated.mov`;
  if (cards.includes(mov)) {
    return `./assets/cards/${mov}`;
  }
  return null;
}

/**
 * Zero-404 drop-in resolver for 2.5D battlefield Living Animated Full-Half Hero Realms.
 * Checks hero-specific files first, then faction files, then falls back cleanly to procedural GLSL.
 */
export function resolveHeroRealmAsset(heroId: string, faction: AtuaFaction): HeroBackdropAsset {
  const arenas = AVAILABLE_ASSETS.arenas;
  const facKey = faction.toLowerCase();
  const candidates: Array<{ name: string; kind: 'video' | 'image' }> = [
    { name: `hero_realm_${heroId}.webm`, kind: 'video' },
    { name: `hero_realm_${heroId}.mov`, kind: 'video' },
    { name: `hero_realm_${heroId}.webp`, kind: 'image' },
    { name: `hero_realm_${facKey}.webm`, kind: 'video' },
    { name: `hero_realm_${facKey}.mov`, kind: 'video' },
    { name: `hero_realm_${facKey}.webp`, kind: 'image' },
  ];
  for (const c of candidates) {
    if (arenas.includes(c.name)) {
      return { kind: c.kind, url: `./assets/arenas/${c.name}` };
    }
  }
  return { kind: 'procedural' };
}

export type HeroPortraitAnimAsset =
  | { kind: 'video'; url: string }
  | { kind: 'rive'; url: string }
  | { kind: 'static' };

/**
 * Zero-404 drop-in resolver for animated Left-Flank Hero Frame portraits.
 * Checks AVAILABLE_ASSETS.models, finishers, and cards before emitting any URL.
 */
export function resolveHeroPortraitAnimationAsset(heroId: string): HeroPortraitAnimAsset {
  const buckets: Array<{ dir: string; files: readonly string[] }> = [
    { dir: 'models', files: AVAILABLE_ASSETS.models },
    { dir: 'finishers', files: AVAILABLE_ASSETS.finishers },
    { dir: 'cards', files: AVAILABLE_ASSETS.cards },
  ];
  for (const bucket of buckets) {
    for (const ext of ['webm', 'mov', 'riv'] as const) {
      const filename = `hero_portrait_${heroId}.${ext}`;
      if (bucket.files.includes(filename)) {
        return {
          kind: ext === 'riv' ? 'rive' : 'video',
          url: `./assets/${bucket.dir}/${filename}`,
        };
      }
    }
  }
  return { kind: 'static' };
}

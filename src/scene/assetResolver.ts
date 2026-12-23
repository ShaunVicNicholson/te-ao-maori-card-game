import { AVAILABLE_ASSETS } from 'virtual:asset-manifest';
import * as THREE from 'three';
import type { AtuaFaction, CardDefinition, HeroDefinition, LaneUnit } from '../engine/types';

/**
 * Runtime assetIds resolution with zero-404 procedural canvas fallbacks.
 * Checks `virtual:asset-manifest` (built from public/assets/*) before issuing any network load.
 */

const CARD_W = 512;
const CARD_H = 716; // Exact 750:1050 aspect ratio

const textureCache = new Map<string, THREE.Texture>();
const portraitDataUrlCache = new Map<string, string>();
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
  ctx.arc(Math.cos(Math.PI * 2.35) * radius * 0.28, Math.sin(Math.PI * 2.35) * radius * 0.28, lineWidth * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCardMotif(ctx: CanvasRenderingContext2D, card: CardDefinition): void {
  const isTane = card.traits.includes('TANE_MAHUTA');
  const cx = CARD_W / 2;
  const cy = CARD_H * 0.44;
  const primary = isTane ? '#4ef09a' : '#b86dff';
  const secondary = isTane ? '#f1d483' : '#4a1b7a';
  const sil = isTane ? '#0c2419' : '#10081a';

  ctx.save();
  // Ambient aura halo
  const halo = ctx.createRadialGradient(cx, cy, 18, cx, cy, 200);
  halo.addColorStop(0, isTane ? 'rgba(60, 224, 140, 0.48)' : 'rgba(165, 70, 255, 0.44)');
  halo.addColorStop(0.55, isTane ? 'rgba(22, 102, 62, 0.2)' : 'rgba(68, 22, 118, 0.25)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 210, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = sil;
  ctx.strokeStyle = primary;
  ctx.lineWidth = 4;

  switch (card.id) {
    case 'tane_kauri_scout':
      // Ancient kauri trunk + tiered canopy
      ctx.fillRect(cx - 22, cy + 20, 44, 150);
      ctx.beginPath();
      ctx.arc(cx, cy - 28, 95, Math.PI, 0);
      ctx.arc(cx - 65, cy + 8, 56, Math.PI * 0.9, Math.PI * 0.1);
      ctx.arc(cx + 65, cy + 8, 56, Math.PI * 0.9, Math.PI * 0.1);
      ctx.fill();
      drawKoru(ctx, cx, cy - 20, 46, primary, 5);
      break;
    case 'tane_ngahere_runner':
      // Sweeping pounamu koru fern fronds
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
      // Ceremonial tokotoko staff + radiant whakanoa diamond
      ctx.beginPath();
      ctx.arc(cx, cy - 50, 70, 0, Math.PI * 2);
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = sil;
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
      // Twin crescent mist spirits + weaving threads
      ctx.strokeStyle = primary;
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, 120 - i * 14, 52 + i * 16, i * 0.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawKoru(ctx, cx - 50, cy - 10, 42, secondary, 4, 1);
      drawKoru(ctx, cx + 50, cy - 10, 42, primary, 4, -1);
      break;
    case 'tane_totara_warden':
      // Carved tōtara shield/pouwhenua silhouette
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
      // Coiled great forest taniwha + golden-emerald crown
      ctx.lineWidth = 10;
      ctx.strokeStyle = primary;
      drawKoru(ctx, cx, cy + 5, 118, '#175438', 22);
      drawKoru(ctx, cx, cy + 5, 118, primary, 5);
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.arc(cx - 32, cy - 35, 10, 0, Math.PI * 2);
      ctx.arc(cx + 32, cy - 35, 10, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'whiro_shadow_imp':
      // Jagged shadow claw silhouette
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
      // Crossed obsidian patu blades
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
      // Inverted Mākutu vortex spiral
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((i * Math.PI) / 2);
        drawKoru(ctx, 0, 0, 108, i % 2 === 0 ? primary : secondary, 5);
        ctx.restore();
      }
      break;
    case 'whiro_hex_tohunga':
      // Chained hex sigil ring
      ctx.strokeStyle = primary;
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
      // Coiled reptilian ngārara ridge + glowing eyes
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
    default:
      // Lord of Rarohenga — crown of obsidian horns + void eye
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
  }
  ctx.restore();
}

function drawProceduralPortraitCanvas(card: CardDefinition): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  const isTane = card.traits.includes('TANE_MAHUTA');

  // Rich atmospheric faction backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, CARD_H);
  if (isTane) {
    bg.addColorStop(0, '#0c2e20');
    bg.addColorStop(0.5, '#174f35');
    bg.addColorStop(1, '#091812');
  } else {
    bg.addColorStop(0, '#12081f');
    bg.addColorStop(0.5, '#2b1246');
    bg.addColorStop(1, '#0b0512');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Subtle vertical ngahere / rarorenga texture rays
  ctx.save();
  ctx.globalAlpha = 0.14;
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = isTane ? '#8ef5b5' : '#b76dff';
    ctx.fillRect(i * 42 - 20, 0, 12, CARD_H);
  }
  ctx.restore();

  // Unique card silhouette art
  drawCardMotif(ctx, card);

  // Lower nameplate scrim
  const scrim = ctx.createLinearGradient(0, CARD_H * 0.62, 0, CARD_H);
  scrim.addColorStop(0, 'rgba(6, 8, 10, 0)');
  scrim.addColorStop(0.55, 'rgba(6, 8, 10, 0.85)');
  scrim.addColorStop(1, 'rgba(6, 8, 10, 0.96)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, CARD_H * 0.62, CARD_W, CARD_H * 0.38);

  // Rarity stars
  const stars = '★'.repeat(card.rarity);
  ctx.fillStyle = '#f2c86b';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(stars, CARD_W / 2, CARD_H * 0.72);

  // Card Title & Reo Name
  ctx.fillStyle = '#f6f1e6';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText(card.name, CARD_W / 2, CARD_H * 0.785);

  ctx.fillStyle = isTane ? '#7bf2b3' : '#d2a2ff';
  ctx.font = 'italic 24px Georgia, serif';
  ctx.fillText(card.reoName, CARD_W / 2, CARD_H * 0.835);

  // Skill tag line
  ctx.fillStyle = 'rgba(235, 228, 210, 0.82)';
  ctx.font = '600 20px system-ui, sans-serif';
  const skillSummary = card.skills.map((s) => s.name).join(' • ');
  ctx.fillText(skillSummary, CARD_W / 2, CARD_H * 0.895);

  return canvas;
}

function buildProceduralFrameTexture(card: CardDefinition): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  const isTane = card.traits.includes('TANE_MAHUTA');
  const outer = isTane ? '#3a2b1c' : '#1b1424';
  const trim =
    card.rarity >= 5
      ? '#f5cf6e'
      : card.rarity === 4
      ? isTane
        ? '#45e598'
        : '#c175ff'
      : isTane
      ? '#2ea06a'
      : '#8243b8';

  ctx.clearRect(0, 0, CARD_W, CARD_H);

  // Outer carved border frame (transparent center cutout)
  ctx.strokeStyle = outer;
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, CARD_W - 34, CARD_H - 34);

  // Inner metallic/pounamu inlay line
  ctx.strokeStyle = trim;
  ctx.lineWidth = 6;
  ctx.strokeRect(30, 30, CARD_W - 60, CARD_H - 60);

  // Carved whakairo corner inlays
  const cornerSize = 48;
  const corners = [
    [34, 34, 1, 1],
    [CARD_W - 34, 34, -1, 1],
    [34, CARD_H - 34, 1, -1],
    [CARD_W - 34, CARD_H - 34, -1, -1],
  ];
  ctx.strokeStyle = trim;
  ctx.lineWidth = 4;
  for (const [x, y, sx, sy] of corners) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, sy);
    ctx.beginPath();
    ctx.moveTo(0, cornerSize);
    ctx.lineTo(0, 0);
    ctx.lineTo(cornerSize, 0);
    ctx.stroke();
    drawKoru(ctx, 20, 20, 14, trim, 3);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildProceduralMokoMaskTexture(card: CardDefinition): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(CARD_W, CARD_H);
  // Black background = 0.0 mask density
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // White carved koru/puhoro geometric lines = 1.0 in R channel
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  drawKoru(ctx, CARD_W * 0.22, CARD_H * 0.22, 48, '#ffffff', 7, 1);
  drawKoru(ctx, CARD_W * 0.78, CARD_H * 0.22, 48, '#ffffff', 7, -1);
  drawKoru(ctx, CARD_W * 0.5, CARD_H * 0.44, 88, '#ffffff', 8, card.traits.includes('TANE_MAHUTA') ? 1 : -1);
  drawKoru(ctx, CARD_W * 0.22, CARD_H * 0.62, 42, '#ffffff', 6, -1);
  drawKoru(ctx, CARD_W * 0.78, CARD_H * 0.62, 42, '#ffffff', 6, 1);

  // Side puhoro lines
  for (let i = 0; i < 6; i++) {
    const y = 140 + i * 74;
    ctx.beginPath();
    ctx.moveTo(26, y);
    ctx.quadraticCurveTo(72, y + 18, 42, y + 36);
    ctx.moveTo(CARD_W - 26, y);
    ctx.quadraticCurveTo(CARD_W - 72, y + 18, CARD_W - 42, y + 36);
    ctx.stroke();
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
  // 1. Portrait (dynamic assetIds resolution -> procedural fallback if absent)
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

  // 2. Frame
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

  // 3. Tā Moko Mask
  const maskFile = card.assetIds.mokoMask ?? '';
  const mKey = `moko:${maskFile || card.id}`;
  let mokoMask = textureCache.get(mKey);
  if (!mokoMask) {
    if (maskFile && AVAILABLE_ASSETS.cards.includes(maskFile)) {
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
  ctx.clearRect(0, 0, CARD_W, CARD_H);

  // Top-left Wait indicator badge (0 = Ready)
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
    ctx.strokeStyle = card.traits.includes('TANE_MAHUTA') ? '#4be89a' : '#b86dff';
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

  // Active status pills along right edge
  const statusPills: Array<{ label: string; bg: string; fg: string }> = [];
  for (const st of unit.activeStatuses) {
    if (st.type === 'MAKUTU_BACKLASH') {
      statusPills.push({ label: `BACKLASH ${st.value ?? ''}`.trim(), bg: '#5a176e', fg: '#f8c8ff' });
    } else if (st.type === 'MAKUTU_SEAL') {
      statusPills.push({ label: 'SILENCE', bg: '#451257', fg: '#e7aaff' });
    } else if (st.type === 'BLIGHT') {
      statusPills.push({ label: `BLIGHT ${st.value ?? ''}`.trim(), bg: '#3e2910', fg: '#d6ff70' });
    } else if (st.type === 'PARALYZE') {
      statusPills.push({ label: 'PARALYZE', bg: '#223859', fg: '#9fd0ff' });
    } else if (st.type === 'FREEZE') {
      statusPills.push({ label: 'FREEZE', bg: '#13445a', fg: '#9af2ff' });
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
 * Generates procedural terrain textures with high-contrast engraved Atua glyphs for colorblind readability.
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

    // Subtle moss stipple
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(98, 224, 146, 0.14)' : 'rgba(12, 34, 20, 0.25)';
      ctx.beginPath();
      ctx.arc((i * 73) % 256, (i * 129) % 384, 3 + (i % 6), 0, Math.PI * 2);
      ctx.fill();
    }

    // Engraved high-contrast Tāne-mahuta glyph (vertical growth + twin koru)
    ctx.strokeStyle = 'rgba(165, 255, 204, 0.58)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(128, 300);
    ctx.lineTo(128, 120);
    ctx.stroke();
    drawKoru(ctx, 100, 185, 34, 'rgba(165, 255, 204, 0.62)', 6, 1);
    drawKoru(ctx, 156, 185, 34, 'rgba(165, 255, 204, 0.62)', 6, -1);
  } else if (terrain === 'WHIRO') {
    const grad = ctx.createLinearGradient(0, 0, 0, 384);
    grad.addColorStop(0, '#170c26');
    grad.addColorStop(0.5, '#2c1447');
    grad.addColorStop(1, '#11071c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 384);

    // Cracked obsidian fissure lines
    ctx.strokeStyle = 'rgba(186, 104, 255, 0.28)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(20 + i * 38, 0);
      ctx.lineTo(40 + ((i * 59) % 180), 192);
      ctx.lineTo(15 + ((i * 83) % 210), 384);
      ctx.stroke();
    }

    // Engraved high-contrast Whiro glyph (inverted chevron + void eye)
    ctx.strokeStyle = 'rgba(222, 165, 255, 0.62)';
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
    // Neutral carved basalt stone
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

  // Carved lane numeral (accessible marker)
  ctx.fillStyle = 'rgba(255, 244, 214, 0.22)';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${laneIndex + 1}`, 128, 342);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Woven Tukutuku lattice texture (Kaokao / Purapura Whetū pattern) for Wharenui frame rails.
 */
export function getTukutukuTexture(): THREE.Texture {
  const key = 'tukutuku:rail';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = createCanvas(256, 64);
  ctx.fillStyle = '#1b120d';
  ctx.fillRect(0, 0, 256, 64);

  // Horizontal laths
  ctx.fillStyle = '#3c291b';
  for (let y = 6; y < 64; y += 16) {
    ctx.fillRect(0, y, 256, 6);
  }

  // Kaokao diamond cross-stitches (ivory & ochre)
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
 * Subtle glowing carved "+ Deploy Drop Zone" tile shown during Player's Deploy phase.
 */
export function getDeployDropZoneTexture(): THREE.Texture {
  const key = 'ui:deploy-drop-zone';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = createCanvas(256, 384);
  ctx.clearRect(0, 0, 256, 384);

  // Soft pounamu glow fill
  const grad = ctx.createRadialGradient(128, 192, 18, 128, 192, 190);
  grad.addColorStop(0, 'rgba(60, 240, 152, 0.28)');
  grad.addColorStop(1, 'rgba(16, 62, 40, 0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(10, 10, 236, 364);

  // Dashed border frame
  ctx.strokeStyle = 'rgba(104, 245, 178, 0.85)';
  ctx.lineWidth = 5;
  ctx.setLineDash([16, 12]);
  ctx.strokeRect(14, 14, 228, 356);
  ctx.setLineDash([]);

  // Plus icon & label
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

const heroPortraitDataUrlCache = new Map<string, string>();

/**
 * Resolves a Hero portrait from public/assets/cards/{hero.assetIds.portrait}, falling back
 * to a cached procedural carved-border canvas portrait (zero 404 errors).
 */
export function getHeroPortraitDataUrl(hero: HeroDefinition): string {
  const filename = hero.assetIds?.portrait;
  if (filename && AVAILABLE_ASSETS.cards.includes(filename)) {
    return `./assets/cards/${filename}`;
  }
  const cached = heroPortraitDataUrlCache.get(hero.id);
  if (cached) return cached;

  const isTane = hero.faction === 'TANE_MAHUTA';
  const [canvas, ctx] = createCanvas(320, 400);

  // Rich radial backdrop
  const bg = ctx.createRadialGradient(160, 170, 24, 160, 200, 260);
  if (isTane) {
    bg.addColorStop(0, '#1e6b48');
    bg.addColorStop(0.55, '#0f3626');
    bg.addColorStop(1, '#081811');
  } else {
    bg.addColorStop(0, '#5a2191');
    bg.addColorStop(0.55, '#291046');
    bg.addColorStop(1, '#10071c');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 320, 400);

  // Subtle geometric tukutuku / ray lines
  ctx.strokeStyle = isTane ? 'rgba(94, 245, 168, 0.16)' : 'rgba(196, 120, 255, 0.16)';
  ctx.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(160, 185);
    ctx.lineTo(160 + i * 70, 0);
    ctx.stroke();
  }

  // Carved emblem silhouette
  const accent = isTane ? '#54f0a4' : '#c77dff';
  const gold = '#f1c96b';
  ctx.fillStyle = isTane ? '#0c261b' : '#120820';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(160, 178, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (isTane) {
    drawKoru(ctx, 160, 178, 62, accent, 8, 1);
    drawKoru(ctx, 160, 178, 36, gold, 4, -1);
  } else {
    drawKoru(ctx, 160, 178, 62, accent, 8, -1);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(116, 134);
    ctx.lineTo(204, 222);
    ctx.moveTo(204, 134);
    ctx.lineTo(116, 222);
    ctx.stroke();
  }

  // Carved border frame
  ctx.strokeStyle = gold;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 300, 380);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 284, 364);

  // Title banner
  ctx.fillStyle = 'rgba(8, 10, 16, 0.8)';
  ctx.fillRect(18, 306, 284, 76);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff6dc';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(hero.name, 160, 340);
  ctx.fillStyle = accent;
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillText(hero.reoTitle, 160, 366);

  const dataUrl = canvas.toDataURL('image/png');
  heroPortraitDataUrlCache.set(hero.id, dataUrl);
  return dataUrl;
}

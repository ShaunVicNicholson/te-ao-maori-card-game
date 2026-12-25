import * as THREE from 'three';
import type { AtuaFaction, CardDefinition, LaneUnit } from '../engine/types';

/**
 * Exact Section 3 Tā Moko Emissive Mask Shader (Three.js r152+ color management).
 */
const TA_MOKO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TA_MOKO_FRAGMENT = /* glsl */ `
  uniform sampler2D uBaseTexture;
  uniform sampler2D uMokoMask;
  uniform vec3 uAtuaColor;
  uniform vec3 uSecondaryAtuaColor;
  uniform vec3 uSectorColors[5];
  uniform float uIgnitionProgress;  // 0.0 = Base Ink, 1.0 = Fully Ignited (primary)
  uniform float uSecondaryIgnition; // 0.0 = Stone-Grey/Ink, 1.0 = Fully Ignited (secondary)
  uniform float uHasMoko;           // 0.0 = NONE (hide tattoo lines), 1.0 = Engraved/Preview
  uniform float uIsMultiTrait;      // 1.0 = 2-Trait Split shader (R=primary, G=secondary)
  uniform float uIsSectorMulti;     // 1.0 = 3/4/5-Trait Split shader (R=mask, G=sector 0..4)
  uniform float uActiveSectorBits;  // Bitmask of active Atua sectors (1, 2, 4, 8, 16)
  uniform float uPrimaryActive;     // 0.0 = Dormant stone-grey, 1.0 = Active color
  uniform float uSecondaryActive;   // 0.0 = Dormant stone-grey, 1.0 = Active color
  uniform float uIsMythic5;         // 1.0 = 5★ Mythic live aura, motes & pāua foil sweep
  uniform float uClipHalfW;         // World-X clipping half-width (999.0 = unclipped)
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    if (abs(vWorldPos.x) > uClipHalfW) discard;
    vec4 baseColor = texture2D(uBaseTexture, vUv);
    vec4 mokoData = texture2D(uMokoMask, vUv);

    // Base State: Natural Traditional Ink / Dormant Faded Stone-Grey
    vec3 inkColor = vec3(0.05, 0.05, 0.07);
    vec3 stoneGrey = vec3(0.45, 0.47, 0.50);

    // Ignited State: Animated energy wave passing through carved lines
    float pulse = sin(uTime * 3.5 + (vUv.y * 10.0)) * 0.5 + 0.5;
    float pulseAlt = sin(uTime * 3.0 - (vUv.x * 9.0)) * 0.5 + 0.5;

    vec3 finalOutput = baseColor.rgb;

    if (uIsSectorMulti >= 0.5) {
      // 3/4/5-Trait Split Tā Moko Shader: R = line opacity, G = Atua sector 0..4
      float sector = clamp(floor(mokoData.g * 5.0), 0.0, 4.0);
      float bitDiv = sector < 0.5 ? 1.0 : sector < 1.5 ? 2.0 : sector < 2.5 ? 4.0 : sector < 3.5 ? 8.0 : 16.0;
      float isActive = step(0.5, mod(floor(uActiveSectorBits / bitDiv), 2.0));
      vec3 secCol = uSectorColors[0];
      if (sector >= 0.5 && sector < 1.5) secCol = uSectorColors[1];
      else if (sector >= 1.5 && sector < 2.5) secCol = uSectorColors[2];
      else if (sector >= 2.5 && sector < 3.5) secCol = uSectorColors[3];
      else if (sector >= 3.5) secCol = uSectorColors[4];
      vec3 activeGlow = mix(inkColor, secCol * (1.55 + pulse), uIgnitionProgress);
      vec3 mokoCol = mix(stoneGrey, activeGlow, isActive);
      finalOutput = mix(finalOutput, mokoCol, mokoData.r * uHasMoko);
    } else if (uIsMultiTrait >= 0.5) {
      // Multi-Trait 2-Trait Split Tā Moko Shader (e.g. Te Pouākai, Hinenuitepō, Te Hoata)
      vec3 primaryCol = mix(
        stoneGrey,
        mix(inkColor, uAtuaColor * (1.45 + pulse), uIgnitionProgress),
        uPrimaryActive
      );
      vec3 secondaryCol = mix(
        stoneGrey,
        mix(inkColor, uSecondaryAtuaColor * (1.45 + pulseAlt), uSecondaryIgnition),
        uSecondaryActive
      );
      finalOutput = mix(finalOutput, primaryCol, mokoData.r * uHasMoko);
      finalOutput = mix(finalOutput, secondaryCol, mokoData.g * uHasMoko);
    } else {
      vec3 glowingMoko = mix(inkColor, uAtuaColor * (1.5 + pulse), uIgnitionProgress);
      float effectiveMask = mokoData.r * uHasMoko;
      finalOutput = mix(finalOutput, glowingMoko, effectiveMask);
    }

    if (uIsMythic5 >= 0.5) {
      // Flowing Atua elemental aura wave
      float auraWave = sin(uTime * 1.65 + vUv.y * 5.2 + sin(vUv.x * 4.2 + uTime * 1.1)) * 0.5 + 0.5;
      float edgeGlow = pow(max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0, 2.2);
      vec3 auraTint = mix(uAtuaColor, uSecondaryAtuaColor, vUv.x);
      finalOutput += auraTint * auraWave * (0.09 + edgeGlow * 0.22);

      // Rising luminous elemental motes in UV space
      float mGridX = floor(vUv.x * 9.0);
      float seed = fract(sin(mGridX * 127.1 + 311.7) * 43758.5453);
      float speed = 0.16 + seed * 0.16;
      float moteY = fract(vUv.y - uTime * speed + seed);
      float moteX = fract(vUv.x * 9.0) - (0.28 + seed * 0.44);
      float moteDist = length(vec2(moteX * 0.8, (moteY - 0.5) * 3.2));
      float moteSpark = smoothstep(0.24, 0.0, moteDist) * smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
      finalOutput += mix(auraTint, vec3(1.0, 0.94, 0.76), 0.45) * moteSpark * 0.42;

      // Slow diagonal iridescent pāua holographic foil sweep
      float diag = vUv.x * 0.85 + vUv.y * 0.55;
      float sweepPos = fract(uTime * 0.18);
      float foilBand = smoothstep(0.18, 0.0, abs(diag - sweepPos * 1.8 + 0.25));
      vec3 pauaTeal = vec3(0.08, 0.86, 0.78);
      vec3 pauaViolet = vec3(0.62, 0.34, 0.96);
      vec3 pauaGold = vec3(0.98, 0.82, 0.36);
      float fShift = fract(diag * 1.7 + uTime * 0.15);
      vec3 foilColor = mix(pauaTeal, pauaViolet, smoothstep(0.0, 0.5, fShift));
      foilColor = mix(foilColor, pauaGold, smoothstep(0.55, 0.95, fShift));
      finalOutput += foilColor * foilBand * 0.26;
    }

    gl_FragColor = vec4(finalOutput, baseColor.a);

    // Three.js standard color management chunks (r152+ sRGB & tone mapping)
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function getAtuaShaderColor(faction: AtuaFaction): THREE.Color {
  switch (faction) {
    case 'TANE_MAHUTA':
      return new THREE.Color(0.09, 0.88, 0.49); // Pounamu emerald-green
    case 'WHIRO':
      return new THREE.Color(0.68, 0.24, 1.0); // Abyss void purple
    case 'TANGAROA':
      return new THREE.Color(0.12, 0.84, 0.94); // Translucent Moana turquoise
    case 'TAWHIRIMATEA':
      return new THREE.Color(0.28, 0.66, 1.0); // Storm electric-blue
    case 'TUMATAUENGA':
      return new THREE.Color(0.92, 0.28, 0.16); // Kōkōwai crimson-ochre
  }
}

export const ATUA_SECTOR_ORDER: readonly AtuaFaction[] = [
  'TANE_MAHUTA',
  'TANGAROA',
  'TAWHIRIMATEA',
  'TUMATAUENGA',
  'WHIRO',
];

export function computeActiveSectorBits(activeTraits: readonly AtuaFaction[]): number {
  let bits = 0;
  for (const t of activeTraits) {
    const idx = ATUA_SECTOR_ORDER.indexOf(t);
    if (idx >= 0) bits |= 1 << idx;
  }
  return bits;
}

export function createTaMokoMaterial(params: {
  baseTexture: THREE.Texture;
  mokoMask: THREE.Texture;
  faction: AtuaFaction;
  secondaryFaction?: AtuaFaction;
  isMultiTrait?: boolean;
  isSectorMulti?: boolean;
  activeSectorBits?: number;
  primaryActive?: boolean;
  secondaryActive?: boolean;
  hasMoko: boolean;
  ignitionProgress: number;
  secondaryIgnition?: number;
  isMythic5?: boolean;
}): THREE.ShaderMaterial {
  const secFaction = params.secondaryFaction ?? params.faction;
  return new THREE.ShaderMaterial({
    vertexShader: TA_MOKO_VERTEX,
    fragmentShader: TA_MOKO_FRAGMENT,
    uniforms: {
      uBaseTexture: { value: params.baseTexture },
      uMokoMask: { value: params.mokoMask },
      uAtuaColor: { value: getAtuaShaderColor(params.faction) },
      uSecondaryAtuaColor: { value: getAtuaShaderColor(secFaction) },
      uSectorColors: {
        value: ATUA_SECTOR_ORDER.map((f) => getAtuaShaderColor(f)),
      },
      uIgnitionProgress: { value: params.ignitionProgress },
      uSecondaryIgnition: { value: params.secondaryIgnition ?? (params.secondaryActive ? params.ignitionProgress : 0.0) },
      uHasMoko: { value: params.hasMoko ? 1.0 : 0.0 },
      uIsMultiTrait: { value: params.isMultiTrait ? 1.0 : 0.0 },
      uIsSectorMulti: { value: params.isSectorMulti ? 1.0 : 0.0 },
      uActiveSectorBits: { value: params.activeSectorBits ?? 1.0 },
      uPrimaryActive: { value: params.primaryActive === false ? 0.0 : 1.0 },
      uSecondaryActive: { value: params.secondaryActive ? 1.0 : 0.0 },
      uIsMythic5: { value: params.isMythic5 ? 1.0 : 0.0 },
      uClipHalfW: { value: 999.0 },
      uTime: { value: 0 },
    },
    toneMapped: true,
  });
}

/**
 * View-angle Fresnel pāua shell iridescence shader for the 0.05-unit card bevels.
 */
const PAUA_VERTEX = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PAUA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uBaseWood;
  uniform vec3 uAccent;
  uniform float uRarityBoost;
  uniform float uClipHalfW;
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    if (abs(vWorldPos.x) > uClipHalfW) discard;
    float ndotv = clamp(abs(dot(normalize(vNormalWorld), normalize(vViewDir))), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.2);

    // Pāua shell iridescent spectrum: teal -> ocean violet -> warm gold
    float shift = vUv.x * 2.5 + vUv.y * 1.8 + sin(uTime * 1.2) * 0.35 + fresnel * 1.4;
    vec3 pauaTeal = vec3(0.06, 0.78, 0.72);
    vec3 pauaViolet = vec3(0.45, 0.22, 0.88);
    vec3 pauaGold = vec3(0.95, 0.76, 0.32);

    float band = fract(shift * 0.5);
    vec3 iri = mix(pauaTeal, pauaViolet, smoothstep(0.0, 0.5, band));
    iri = mix(iri, pauaGold, smoothstep(0.55, 0.95, band));

    vec3 color = mix(uBaseWood, mix(iri, uAccent, 0.25), fresnel * (0.72 + uRarityBoost * 0.28));
    // Subtle carved glint along edge ridge
    float edgeSpark = pow(fresnel, 4.0) * (0.6 + 0.4 * sin(uTime * 2.5 + vUv.y * 16.0));
    color += iri * edgeSpark * (0.45 + uRarityBoost * 0.35);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createPauaFresnelMaterial(card: CardDefinition): THREE.ShaderMaterial {
  const baseHex: Record<AtuaFaction, string> = {
    TANE_MAHUTA: '#2c2218',
    TANGAROA: '#132a33',
    TAWHIRIMATEA: '#1d2433',
    TUMATAUENGA: '#361a14',
    WHIRO: '#191321',
  };
  return new THREE.ShaderMaterial({
    vertexShader: PAUA_VERTEX,
    fragmentShader: PAUA_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uBaseWood: {
        value: new THREE.Color(baseHex[card.traits[0]]),
      },
      uAccent: { value: getAtuaShaderColor(card.traits[0]) },
      uRarityBoost: { value: Math.max(0, (card.rarity - 2) / 3) },
      uClipHalfW: { value: 999.0 },
    },
    toneMapped: true,
  });
}

/**
 * Animated glowing kōwhaiwhai center-line divider shader.
 */
const KOWHAI_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const KOWHAI_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uLaneColors[10];
  uniform float uVisibleLanes;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    float seg = clamp(vUv.x * uVisibleLanes, 0.0, max(0.0, uVisibleLanes - 0.001));
    int idx = int(floor(seg));
    vec3 col = uLaneColors[0];
    if (idx == 1) col = uLaneColors[1];
    else if (idx == 2) col = uLaneColors[2];
    else if (idx == 3) col = uLaneColors[3];
    else if (idx == 4) col = uLaneColors[4];
    else if (idx == 5) col = uLaneColors[5];
    else if (idx == 6) col = uLaneColors[6];
    else if (idx == 7) col = uLaneColors[7];
    else if (idx == 8) col = uLaneColors[8];
    else if (idx == 9) col = uLaneColors[9];

    // Scrolling kōwhaiwhai wave motif scaled across visible lanes
    float wave = sin(vUv.x * (7.6 * uVisibleLanes) - uTime * 2.2) * 0.5 + 0.5;
    float curl = sin((vUv.y - 0.5) * 18.0 + wave * 3.14159);
    float centerGlow = smoothstep(0.5, 0.0, abs(vUv.y - 0.5));
    float scrollLine = smoothstep(0.45, 0.92, abs(curl)) * centerGlow;

    vec3 base = vec3(0.08, 0.06, 0.05);
    vec3 outCol = mix(base, col * (1.2 + uIntensity * 0.6), clamp(centerGlow * 0.45 + scrollLine * 0.95, 0.0, 1.0));
    gl_FragColor = vec4(outCol, 0.92);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createKowhaiwhaiDividerMaterial(): THREE.ShaderMaterial {
  const neutral = new THREE.Color('#c8a45e');
  return new THREE.ShaderMaterial({
    vertexShader: KOWHAI_VERTEX,
    fragmentShader: KOWHAI_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uLaneColors: {
        value: Array.from({ length: 10 }, () => neutral.clone()),
      },
      uVisibleLanes: { value: 5.0 },
      uIntensity: { value: 0.25 },
    },
    transparent: true,
    toneMapped: true,
  });
}

/**
 * Expanding shatter shockwave ring for Instant Lane Terrain Override (TERRAIN_OVERRIDDEN).
 */
const SHOCKWAVE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOCKWAVE_FRAGMENT = /* glsl */ `
  uniform float uProgress; // 0..1
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 centered = vUv - vec2(0.5);
    float dist = length(centered) * 2.0;
    float radius = mix(0.08, 0.98, uProgress);
    float angle = atan(centered.y, centered.x);
    float shards = 0.06 * sin(angle * 10.0 + uProgress * 6.0);
    float ring = smoothstep(0.14, 0.0, abs(dist - (radius + shards)));
    float innerFlash = smoothstep(radius, 0.0, dist) * (1.0 - uProgress) * 0.45;
    float alpha = (ring + innerFlash) * (1.0 - uProgress);
    if (alpha < 0.01) discard;
    vec3 col = mix(uColor, vec3(0.98, 0.92, 0.65), ring * 0.7);
    gl_FragColor = vec4(col * 1.45, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createOverrideShockwaveMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SHOCKWAVE_VERTEX,
    fragmentShader: SHOCKWAVE_FRAGMENT,
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: color.clone() },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });
}

/**
 * Per-lane, per-half animated kōwhaiwhai divider strip shader.
 * Lights strictly in the occupying card's Atua faction color with zero cross-center bleed.
 */
const HALF_DIVIDER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uClipHalfW;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    if (abs(vWorldPos.x) > uClipHalfW) discard;
    float edgeFadeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    float edgeFadeY = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
    float wave = sin(vUv.x * 12.0 - uTime * 2.8) * 0.5 + 0.5;
    float pulse = 0.72 + 0.28 * wave;
    vec3 outCol = uColor * (1.15 * pulse + 0.35 * pow(edgeFadeY, 2.0));
    float alpha = clamp(edgeFadeX * (0.55 + 0.45 * edgeFadeY), 0.0, 1.0);
    gl_FragColor = vec4(outCol, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createHalfDividerStripMaterial(faction: AtuaFaction): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: WORLD_SPACE_VERTEX,
    fragmentShader: HALF_DIVIDER_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: getAtuaShaderColor(faction) },
      uClipHalfW: { value: 999.0 },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: true,
  });
}

export function shouldShowMoko(card: CardDefinition, unit?: LaneUnit, previewEnabled = false): boolean {
  if (previewEnabled) return true;
  if (card.mokoTier !== 'NONE') return true;
  if (unit && (unit.level ?? 1) >= 10 && card.rarity >= 4) return false; // Respect uHasMoko = 0.0 when NONE
  return false;
}

/**
 * Shared world-space vertex shader passing both local UVs and world-space coordinates
 * so Whakapapa-matched land tiles flow seamlessly into the Hero's Full-Half Living Realm.
 */
const WORLD_SPACE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATUA_WORLD_FLOW_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  vec3 sampleAtuaWorldFlow(vec2 worldXZ, float factionId, float t, vec3 accent, vec3 secondary, float centerFade) {
    vec2 w = worldXZ * 0.12;
    vec3 realmAdd = vec3(0.0);

    if (factionId < 0.5) {
      // Tāne-mahuta: Emerald Ngahere canopy twilight with gentle sway & drifting spores
      float sway = sin(w.x * 4.5 + t * 0.55 + sin(w.y * 3.0 + t * 0.35)) * 0.5 + 0.5;
      float canopy = noise(w * vec2(5.2, 4.4) + vec2(t * 0.06, -t * 0.04));
      float spores = smoothstep(0.83, 0.96, noise(w * vec2(15.0, 13.0) + vec2(sin(t * 0.4), -t * 0.22)));
      realmAdd += accent * (0.09 * sway * canopy + 0.24 * spores * centerFade);
      realmAdd += secondary * (0.08 * spores * centerFade);
    } else if (factionId < 1.5) {
      // Tangaroa: Abyssal turquoise Moana tide with slow dual-sine underwater caustics
      float w1 = sin(w.x * 9.5 + t * 0.9 + sin(w.y * 6.5 - t * 0.6));
      float w2 = cos(w.y * 8.5 - t * 0.75 + sin(w.x * 7.0 + t * 0.5));
      float caustic = pow(clamp((w1 * w2) * 0.5 + 0.5, 0.0, 1.0), 3.0);
      float swell = sin(w.y * 4.2 - t * 0.65) * 0.5 + 0.5;
      realmAdd += accent * (0.09 * swell + 0.21 * caustic) * centerFade;
      realmAdd += secondary * (0.09 * caustic) * centerFade;
    } else if (factionId < 2.5) {
      // Tāwhirimātea: Storm-lit Hau-Rangi clouds, wind streaks & faint static currents
      float cloud = noise(w * vec2(3.6, 3.2) + vec2(t * 0.16, t * 0.05));
      float wind = smoothstep(0.75, 0.94, sin((w.x * 11.5 + w.y * 5.2) - t * 3.4));
      float staticFlicker = smoothstep(0.88, 0.99, noise(vec2(w.x * 8.0, w.y * 5.5 + t * 5.0)));
      realmAdd += accent * (0.12 * cloud + 0.14 * wind * cloud) * centerFade;
      realmAdd += secondary * (0.20 * staticFlicker * cloud) * centerFade;
    } else if (factionId < 3.5) {
      // Tūmatauenga: Dark obsidian & kōkōwai war-earth heat shimmer & earth fissures (NO lava)
      float shimmer = sin(w.y * 10.5 - t * 1.1 + noise(w * 5.5) * 3.0) * 0.5 + 0.5;
      float crackNoise = abs(noise(w * vec2(6.5, 5.5)) - 0.5);
      float fissures = smoothstep(0.058, 0.0, crackNoise);
      float dust = smoothstep(0.82, 0.96, noise(w * vec2(13.5, 10.5) + vec2(t * 0.08, -t * 0.18)));
      realmAdd += accent * (0.07 * shimmer + 0.18 * fissures) * centerFade;
      realmAdd += secondary * (0.13 * dust) * centerFade;
    } else {
      // Whiro: Deep Rarohenga subterranean abyss with creeping shadow wisps & violet rune motes
      float wisp = noise(w * vec2(4.2, 3.8) + vec2(-t * 0.09, t * 0.07));
      float wisp2 = noise(w * vec2(7.0, 6.2) + vec2(t * 0.06, -t * 0.05));
      float motes = smoothstep(0.85, 0.98, noise(w * vec2(14.0, 12.0) + vec2(-t * 0.05, -t * 0.16)));
      realmAdd += accent * (0.13 * wisp * wisp2 + 0.25 * motes) * centerFade;
      realmAdd += secondary * (0.07 * smoothstep(0.58, 0.95, wisp2)) * centerFade;
    }

    return realmAdd;
  }
`;

/**
 * Living Animated Full-Half Hero Realm GLSL Shader (Three.js r152+ color management).
 * Moody, high-contrast breathing atmosphere during normal turns + reactive elemental light
 * wave sweeping across the Hero's entire half on WHAKAPAPA_TRIGGERED / HERO_SKILL_FIRED.
 * Shares exact world-space flow coordinates with Whakapapa-matched land tiles.
 */
const HERO_REALM_FRAGMENT = /* glsl */ `
  uniform sampler2D uBaseMap;
  uniform vec3 uAccentColor;
  uniform vec3 uSecondaryColor;
  uniform float uFactionId;       // 0=TANE, 1=TANGAROA, 2=TAWHIRIMATEA, 3=TUMATAUENGA, 4=WHIRO
  uniform float uSideSign;        // 1.0 = PLAYER (bottom), -1.0 = ENEMY (top)
  uniform float uTime;
  uniform float uWhakapapaTier;   // 0..10
  uniform float uSurgeProgress;   // 0..1 (1.0 when idle)
  uniform float uSurgeIntensity;  // 0..1 scaled by tier (Tier 2..10 / 100-Mana)
  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${ATUA_WORLD_FLOW_GLSL}

  void main() {
    vec2 uv = vUv;
    float tierNorm = clamp(uWhakapapaTier / 10.0, 0.0, 1.0);
    // Keep base moody & dark during idle so 2.5D cards & badges stay razor-sharp
    vec3 base = texture2D(uBaseMap, uv).rgb * (0.46 + tierNorm * 0.14);

    // Distance from center kōwhaiwhai horizon line (uv.y == 1.0 sits at z = 0 for both rotated halves)
    float horizonDist = clamp(1.0 - uv.y, 0.0, 1.0);
    float centerFade = smoothstep(0.0, 0.16, horizonDist);

    vec3 realmAdd = sampleAtuaWorldFlow(vWorldPos.xz, uFactionId, uTime, uAccentColor, uSecondaryColor, centerFade);

    // Left-flank Hero-side X coordinate (uv.x flipped on Enemy half because of Z=PI rotation)
    float heroX = uSideSign > 0.0 ? uv.x : (1.0 - uv.x);

    // Subtle constant flank breathing from Hero side (left edge heroX -> 0)
    float flankGlow = pow(1.0 - clamp(heroX * 1.45, 0.0, 1.0), 2.4) * (0.08 + tierNorm * 0.22);
    vec3 outCol = base + realmAdd * (0.9 + tierNorm * 0.65) + uAccentColor * flankGlow * centerFade;

    // Reactive Whakapapa / 100-Mana Surge Light Wave sweeping from Left Hero flank across full half
    float surgeActive = 1.0 - step(0.995, uSurgeProgress);
    if (surgeActive > 0.5 && uSurgeIntensity > 0.01) {
      float fade = (1.0 - uSurgeProgress) * uSurgeIntensity;
      float frontPos = mix(-0.1, 1.25, uSurgeProgress);
      float waveBand = exp(-pow((heroX - frontPos) * 5.2, 2.0));
      float wideGlow = smoothstep(frontPos + 0.15, frontPos - 0.35, heroX) * (1.0 - uSurgeProgress);
      outCol += mix(uAccentColor, uSecondaryColor, waveBand * 0.55) * (waveBand * 0.65 + wideGlow * 0.24) * fade * centerFade;
    }

    // Clean blending taper into center dark kōwhaiwhai horizon
    outCol *= mix(0.55, 1.0, smoothstep(0.0, 0.12, horizonDist));

    gl_FragColor = vec4(outCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Seamless Whakapapa-Connected Living Land Tile Shader.
 * Feathers outer borders organically into the Hero's Full-Half Living Background Realm,
 * sharing exact world-space flow coordinates & surge wave phase with zero floating lines.
 */
const WHAKAPAPA_LAND_FRAGMENT = /* glsl */ `
  uniform sampler2D uTerrainMap;
  uniform vec3 uAccentColor;
  uniform vec3 uSecondaryColor;
  uniform float uFactionId;
  uniform float uSideSign;        // 1.0 = PLAYER (+Z), -1.0 = ENEMY (-Z)
  uniform float uTime;
  uniform float uWhakapapaTier;   // 0..10
  uniform float uMergeLeft;       // 1.0 if adjacent lane-half left is also Whakapapa
  uniform float uMergeRight;      // 1.0 if adjacent lane-half right is also Whakapapa
  uniform float uSurgeProgress;   // 0..1 (1.0 when idle)
  uniform float uSurgeIntensity;  // 0..1
  uniform float uClipHalfW;       // Soft X-edge fade matching 5-lane sliding window (999.0 = unclipped)
  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${ATUA_WORLD_FLOW_GLSL}

  void main() {
    float tierNorm = clamp(uWhakapapaTier / 10.0, 0.0, 1.0);

    // Hard world-space clamp ensuring zero bleed across the center kōwhaiwhai horizon (z = 0)
    float zFromHorizon = vWorldPos.z * uSideSign;
    float horizonMask = smoothstep(0.18, 0.42, zFromHorizon);

    // Organic feathered edge noise so land spills smoothly into the Hero's full-half realm
    float edgeJitter = (noise(vWorldPos.xz * 1.45 + vec2(uTime * 0.08, -uTime * 0.06)) - 0.5) * 0.18;

    // Back edge (away from center) always feathers out softly into the Hero's half-screen backdrop
    float distBack = uSideSign > 0.0 ? (1.0 - vUv.y) : vUv.y;
    float backMask = smoothstep(0.0, 0.34, vUv.y + edgeJitter * (1.0 - distBack));
    if (uSideSign < 0.0) {
      backMask = smoothstep(0.0, 0.34, (1.0 - vUv.y) + edgeJitter * (1.0 - distBack));
    }

    // Left/Right side edges feather softly when unmerged, or stay fully open when merging with neighbor
    float leftFade = uMergeLeft > 0.5 ? 1.0 : smoothstep(0.0, 0.28, vUv.x + edgeJitter * 0.8);
    float rightFade = uMergeRight > 0.5 ? 1.0 : smoothstep(0.0, 0.28, (1.0 - vUv.x) + edgeJitter * 0.8);
    float clipFade = smoothstep(uClipHalfW + 0.14, uClipHalfW - 0.52, abs(vWorldPos.x));

    float alphaMask = horizonMask * backMask * leftFade * rightFade * clipFade;
    if (alphaMask < 0.01) discard;

    // Inner lane-tile core preserves the engraved colorblind Atua glyph from uTerrainMap
    vec2 coreUv = (vUv - 0.5) * 1.38 + 0.5;
    float inCoreX = smoothstep(0.0, 0.16, coreUv.x) * smoothstep(0.0, 0.16, 1.0 - coreUv.x);
    float inCoreY = smoothstep(0.0, 0.16, coreUv.y) * smoothstep(0.0, 0.16, 1.0 - coreUv.y);
    float coreMask = inCoreX * inCoreY;

    vec3 terrainTex = texture2D(uTerrainMap, clamp(coreUv, 0.0, 1.0)).rgb;

    // Continuous world-space Atua elemental flow matching HeroDomainHalf verbatim
    vec3 flowAdd = sampleAtuaWorldFlow(vWorldPos.xz, uFactionId, uTime, uAccentColor, uSecondaryColor, horizonMask);

    // Living tile pulse slightly brighter than backdrop so occupied land reads unmistakably alive
    float breath = 0.88 + 0.14 * sin(uTime * 1.8 + vWorldPos.x * 0.45);
    vec3 col = mix(uAccentColor * 0.18, terrainTex * (0.76 + tierNorm * 0.24), coreMask * 0.86);
    col += flowAdd * (1.28 + tierNorm * 0.72) * breath;

    // Faint glowing border-free outward radiance radiating from center of Whakapapa square
    float rad = length((vUv - 0.5) * vec2(1.0, 1.1));
    float spillGlow = smoothstep(0.68, 0.12, rad) * (0.14 + tierNorm * 0.22);
    col += uAccentColor * spillGlow;

    // Synchronized world-space surge wave matching HeroDomainHalf sweep across the battlefield
    float surgeActive = 1.0 - step(0.995, uSurgeProgress);
    if (surgeActive > 0.5 && uSurgeIntensity > 0.01) {
      float fade = (1.0 - uSurgeProgress) * uSurgeIntensity;
      float normX = clamp((vWorldPos.x + 14.0) / 28.0, 0.0, 1.0);
      float frontPos = mix(-0.1, 1.25, uSurgeProgress);
      float waveBand = exp(-pow((normX - frontPos) * 5.2, 2.0));
      col += mix(uAccentColor, uSecondaryColor, waveBand * 0.6) * waveBand * 0.9 * fade;
    }

    float finalAlpha = clamp(alphaMask * mix(0.62, 0.96, coreMask), 0.0, 0.97);
    gl_FragColor = vec4(col, finalAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const REALM_FACTION_INDEX: Record<AtuaFaction, number> = {
  TANE_MAHUTA: 0,
  TANGAROA: 1,
  TAWHIRIMATEA: 2,
  TUMATAUENGA: 3,
  WHIRO: 4,
};

const REALM_SECONDARY_HEX: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '#f2d479',
  TANGAROA: '#b8f9ff',
  TAWHIRIMATEA: '#dff1ff',
  TUMATAUENGA: '#f5be67',
  WHIRO: '#e5bcff',
};

export function createHeroRealmMaterial(params: {
  baseTexture: THREE.Texture;
  faction: AtuaFaction;
  sideSign: 1 | -1;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: WORLD_SPACE_VERTEX,
    fragmentShader: HERO_REALM_FRAGMENT,
    uniforms: {
      uBaseMap: { value: params.baseTexture },
      uAccentColor: { value: getAtuaShaderColor(params.faction) },
      uSecondaryColor: { value: new THREE.Color(REALM_SECONDARY_HEX[params.faction]) },
      uFactionId: { value: REALM_FACTION_INDEX[params.faction] },
      uSideSign: { value: params.sideSign },
      uTime: { value: 0 },
      uWhakapapaTier: { value: 0 },
      uSurgeProgress: { value: 1 },
      uSurgeIntensity: { value: 0 },
      uClipHalfW: { value: 999.0 },
    },
    toneMapped: true,
  });
}

export function createWhakapapaLandMaterial(params: {
  terrainTexture: THREE.Texture;
  faction: AtuaFaction;
  sideSign: 1 | -1;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: WORLD_SPACE_VERTEX,
    fragmentShader: WHAKAPAPA_LAND_FRAGMENT,
    uniforms: {
      uTerrainMap: { value: params.terrainTexture },
      uAccentColor: { value: getAtuaShaderColor(params.faction) },
      uSecondaryColor: { value: new THREE.Color(REALM_SECONDARY_HEX[params.faction]) },
      uFactionId: { value: REALM_FACTION_INDEX[params.faction] },
      uSideSign: { value: params.sideSign },
      uTime: { value: 0 },
      uWhakapapaTier: { value: 0 },
      uMergeLeft: { value: 0 },
      uMergeRight: { value: 0 },
      uSurgeProgress: { value: 1 },
      uSurgeIntensity: { value: 0 },
      uClipHalfW: { value: 999.0 },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: true,
  });
}

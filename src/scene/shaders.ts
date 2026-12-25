import * as THREE from 'three';
import type { AtuaFaction, CardDefinition, LaneUnit } from '../engine/types';

/**
 * Exact Section 3 Tā Moko Emissive Mask Shader (Three.js r152+ color management).
 */
const TA_MOKO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
  uniform float uTime;
  varying vec2 vUv;

  void main() {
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

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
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
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec2 vUv;

  void main() {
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
  varying vec2 vUv;

  void main() {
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
    vertexShader: KOWHAI_VERTEX,
    fragmentShader: HALF_DIVIDER_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: getAtuaShaderColor(faction) },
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

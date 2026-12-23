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
  uniform float uIgnitionProgress; // 0.0 = Base Ink, 1.0 = Fully Ignited
  uniform float uHasMoko;          // 0.0 = NONE (hide tattoo lines), 1.0 = Engraved/Preview
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec4 baseColor = texture2D(uBaseTexture, vUv);
    vec4 mokoData = texture2D(uMokoMask, vUv); // R channel holds moko line density

    // Base State: Natural Traditional Ink
    vec3 inkColor = vec3(0.05, 0.05, 0.07);

    // Ignited State: Animated energy noise passing through the pattern
    float pulse = sin(uTime * 3.5 + (vUv.y * 10.0)) * 0.5 + 0.5;
    vec3 glowingMoko = mix(inkColor, uAtuaColor * (1.5 + pulse), uIgnitionProgress);

    // Gated composite: only apply moko when uHasMoko > 0.0 (prevents tattoo lines on un-upgraded Level 1 cards)
    float effectiveMask = mokoData.r * uHasMoko;
    vec3 finalOutput = mix(baseColor.rgb, glowingMoko, effectiveMask);

    gl_FragColor = vec4(finalOutput, baseColor.a);

    // Three.js standard color management chunks (r152+ sRGB & tone mapping)
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function getAtuaShaderColor(faction: AtuaFaction): THREE.Color {
  switch (faction) {
    case 'TANE_MAHUTA':
      return new THREE.Color(0.09, 0.88, 0.49); // Pounamu green
    case 'WHIRO':
      return new THREE.Color(0.68, 0.24, 1.0); // Abyss void purple
    case 'TANGAROA':
      return new THREE.Color(0.12, 0.78, 0.92);
    case 'TAWHIRIMATEA':
      return new THREE.Color(0.32, 0.62, 1.0);
    case 'TUMATAUENGA':
      return new THREE.Color(0.92, 0.26, 0.18);
  }
}

export function createTaMokoMaterial(params: {
  baseTexture: THREE.Texture;
  mokoMask: THREE.Texture;
  faction: AtuaFaction;
  hasMoko: boolean;
  ignitionProgress: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: TA_MOKO_VERTEX,
    fragmentShader: TA_MOKO_FRAGMENT,
    uniforms: {
      uBaseTexture: { value: params.baseTexture },
      uMokoMask: { value: params.mokoMask },
      uAtuaColor: { value: getAtuaShaderColor(params.faction) },
      uIgnitionProgress: { value: params.ignitionProgress },
      uHasMoko: { value: params.hasMoko ? 1.0 : 0.0 },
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
  const isTane = card.traits.includes('TANE_MAHUTA');
  return new THREE.ShaderMaterial({
    vertexShader: PAUA_VERTEX,
    fragmentShader: PAUA_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uBaseWood: {
        value: isTane ? new THREE.Color('#2c2218') : new THREE.Color('#191321'),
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

export function shouldShowMoko(card: CardDefinition, unit?: LaneUnit, previewEnabled = false): boolean {
  if (previewEnabled) return true;
  if (card.mokoTier !== 'NONE') return true;
  if (unit && (unit.level ?? 1) >= 10 && card.rarity >= 4) return false; // Respect uHasMoko = 0.0 when NONE
  return false;
}

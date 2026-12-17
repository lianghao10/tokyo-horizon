import * as THREE from 'three';

export const SHARED_ROAD_WETNESS = { value: 0.14 };

function cloneRepeated(tex, rx, ry) {
  if (!tex) return null;
  const c = tex.clone();
  c.repeat.set(rx, ry);
  c.wrapS = THREE.RepeatWrapping;
  c.wrapT = THREE.RepeatWrapping;
  c.needsUpdate = true;
  return c;
}

function patchAsphaltMacroWetness(mat, wetnessUniform = SHARED_ROAD_WETNESS) {
  mat.customProgramCacheKey = () => 'tokyo-macro-wet-asphalt-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadWetness = wetnessUniform;
    shader.vertexShader = `varying vec3 vRoadWorldPos;\n${shader.vertexShader}`.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>\nvRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
    );
    shader.fragmentShader = `
uniform float uRoadWetness;
varying vec3 vRoadWorldPos;
float roadHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float roadVNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(roadHash21(i), roadHash21(i + vec2(1.0, 0.0)), u.x),
    mix(roadHash21(i + vec2(0.0, 1.0)), roadHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float roadFbm(vec2 p) {
  float s = roadVNoise(p) * 0.62;
  s += roadVNoise(p * 2.13 + vec2(5.2, 1.7)) * 0.26;
  s += roadVNoise(p * 4.41 - vec2(2.8, 7.1)) * 0.12;
  return s;
}
${shader.fragmentShader}`
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float _roadMacro = roadFbm(vRoadWorldPos.xz * 0.032);
        float _roadMicro = roadFbm(vRoadWorldPos.xz * 0.14);
        float _puddleRaw = roadFbm(vRoadWorldPos.xz * 0.072 + vec2(3.7, -2.1));
        float _wetPatch = smoothstep(0.42, 0.72, _puddleRaw) * clamp(uRoadWetness, 0.0, 1.0);
        diffuseColor.rgb *= mix(0.84, 1.13, _roadMacro * 0.72 + _roadMicro * 0.28);
        diffuseColor.rgb *= mix(1.0, 0.56, _wetPatch);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float _wearBand = 0.88 + 0.24 * roadVNoise(vRoadWorldPos.xz * vec2(0.24, 0.04));
        roughnessFactor = clamp(mix(roughnessFactor * _wearBand, 0.10, _wetPatch * 0.90), 0.07, 0.96);`
      );
  };
  return mat;
}

/**
 * Ground network asphalt using Poly Haven scanned PBR maps with world-space macro
 * variation and dynamic moisture puddle reflections.
 */
export function createRoadAsphaltMaterial(textures, repeatX = 110, repeatY = 110) {
  return patchAsphaltMacroWetness(
    new THREE.MeshStandardMaterial({
      map: cloneRepeated(textures.asphaltAlbedo, repeatX, repeatY),
      normalMap: cloneRepeated(textures.asphaltNormal, repeatX, repeatY),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: cloneRepeated(textures.asphaltRoughness, repeatX, repeatY),
      color: new THREE.Color(0x525760),
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.72,
    })
  );
}

/**
 * Continuous ribbon asphalt for swept bridges and ramps (maps U across width, V along arc length).
 */
export function createRibbonAsphaltMaterial(textures) {
  return patchAsphaltMacroWetness(
    new THREE.MeshStandardMaterial({
      map: cloneRepeated(textures.asphaltAlbedo, 1.5, 1.0),
      normalMap: cloneRepeated(textures.asphaltNormal, 1.5, 1.0),
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: cloneRepeated(textures.asphaltRoughness, 1.5, 1.0),
      color: new THREE.Color(0x565c66),
      roughness: 0.74,
      metalness: 0.04,
      envMapIntensity: 0.72,
    })
  );
}

/**
 * Architectural concrete material for sidewalks, box girders, bridge piers, and Jersey barriers.
 */
export function createConcreteMaterial(textures, repeatX = 18, repeatY = 18, tint = 0x737b86) {
  return new THREE.MeshStandardMaterial({
    map: cloneRepeated(textures.concreteAlbedo, repeatX, repeatY),
    normalMap: cloneRepeated(textures.concreteNormal, repeatX, repeatY),
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: cloneRepeated(textures.concreteRoughness, repeatX, repeatY),
    color: new THREE.Color(tint),
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.55,
  });
}

export function createSidewalkPaverMaterial(textures, repeatX = 10, repeatY = 10) {
  const albedo = textures.sidewalkPaverAlbedo || textures.concreteAlbedo;
  const normal = textures.sidewalkPaverNormal || textures.concreteNormal;
  const rough = textures.sidewalkPaverRoughness || textures.concreteRoughness;
  return new THREE.MeshStandardMaterial({
    map: cloneRepeated(albedo, repeatX, repeatY),
    normalMap: cloneRepeated(normal, repeatX, repeatY),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: cloneRepeated(rough, repeatX, repeatY),
    color: new THREE.Color(0x989ca4),
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.45,
  });
}

const WATER_VERT = `
uniform float uTime;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveHeight;
varying float vCrestFactor;
varying float vShoreDist;
varying float vFogDepth;

float sdBox2D(vec2 p, vec2 c, vec2 b) {
  vec2 q = abs(p - c) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

float calcShoreDistVert(vec2 p) {
  float dWall = p.y - 425.8;
  float dOdaiba = length(p - vec2(0.0, 750.0)) - 60.2;
  float dFerris = length(p - vec2(74.0, 774.0)) - 20.4;
  vec2 mir = vec2(abs(p.x), p.y);
  float dTow1 = sdBox2D(mir, vec2(10.6, 485.0), vec2(2.6, 3.1));
  float dTow2 = sdBox2D(mir, vec2(10.6, 605.0), vec2(2.6, 3.1));
  float dAnc1 = sdBox2D(mir, vec2(10.6, 443.0), vec2(2.0, 3.9));
  float dAnc2 = sdBox2D(mir, vec2(10.6, 647.0), vec2(2.0, 3.9));
  float dFarPort = sdBox2D(mir, vec2(1180.0, 1490.0), vec2(600.0, 350.0));
  return min(min(dWall, dOdaiba), min(dFerris, min(min(dTow1, dTow2), min(min(dAnc1, dAnc2), dFarPort))));
}

void addGerstnerWave(
  vec2 p, float t, vec2 dir, float wavelength, float amp, float steepness,
  inout vec3 offset, inout vec3 tangentX, inout vec3 tangentZ, inout float crestAccum
) {
  vec2 d = normalize(dir);
  float k = 6.2831853 / wavelength;
  float c = sqrt(9.81 / k);
  float phase = k * dot(d, p) - k * c * t;
  float s = sin(phase);
  float co = cos(phase);
  float Q = steepness / max(k * amp * 4.0, 0.001);
  float qa = Q * amp;

  offset.x += d.x * qa * co;
  offset.z += d.y * qa * co;
  offset.y += amp * s;
  crestAccum += max(0.0, s) * amp;

  float kA = k * amp;
  float qkA = Q * kA;
  tangentX += vec3(-d.x * d.x * qkA * s, d.x * kA * co, -d.x * d.y * qkA * s);
  tangentZ += vec3(-d.x * d.y * qkA * s, d.y * kA * co, -d.y * d.y * qkA * s);
}

void main() {
  vec4 wpBase = modelMatrix * vec4(position, 1.0);
  vec2 xz = wpBase.xz;

  float shoreDist = calcShoreDistVert(xz);
  float coastDamp = mix(0.26, 1.0, smoothstep(0.0, 14.0, shoreDist));
  float farDamp = 1.0 - smoothstep(1050.0, 2100.0, length(xz - vec2(0.0, 620.0)));
  float ampMul = coastDamp * mix(0.22, 1.0, farDamp);

  vec3 offset = vec3(0.0);
  vec3 tangentX = vec3(1.0, 0.0, 0.0);
  vec3 tangentZ = vec3(0.0, 0.0, 1.0);
  float crest = 0.0;

  addGerstnerWave(xz, uTime * 1.05, vec2(0.76, -0.65), 46.0, 0.165 * ampMul, 0.36, offset, tangentX, tangentZ, crest);
  addGerstnerWave(xz, uTime * 1.10, vec2(-0.52, -0.85), 28.5, 0.115 * ampMul, 0.32, offset, tangentX, tangentZ, crest);
  addGerstnerWave(xz, uTime * 1.15, vec2(0.32, 0.94), 17.5, 0.075 * ampMul, 0.28, offset, tangentX, tangentZ, crest);
  addGerstnerWave(xz, uTime * 1.22, vec2(-0.88, 0.47), 11.2, 0.048 * ampMul, 0.24, offset, tangentX, tangentZ, crest);
  addGerstnerWave(xz, uTime * 1.28, vec2(0.18, -0.98), 7.4, 0.028 * ampMul, 0.20, offset, tangentX, tangentZ, crest);

  vec3 finalWorld = wpBase.xyz + offset;
  vWorldPos = finalWorld;
  vWaveNormal = normalize(cross(tangentZ, tangentX));
  if (vWaveNormal.y < 0.0) vWaveNormal = -vWaveNormal;
  vWaveHeight = offset.y;
  vCrestFactor = clamp(crest * 2.6, 0.0, 1.0);
  vShoreDist = shoreDist;

  vec4 mvPos = viewMatrix * vec4(finalWorld, 1.0);
  vFogDepth = -mvPos.z;
  gl_Position = projectionMatrix * mvPos;
}
`;

const WATER_FRAG = `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNightFactor;
uniform sampler2D uNormalMap;
uniform sampler2D uFoamMap;
uniform float uHasMaps;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveHeight;
varying float vCrestFactor;
varying float vShoreDist;
varying float vFogDepth;

float sdBox2DFrag(vec2 p, vec2 c, vec2 b) {
  vec2 q = abs(p - c) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

float calcShoreDistFrag(vec2 p) {
  float dWall = p.y - 425.8;
  float dOdaiba = length(p - vec2(0.0, 750.0)) - 60.2;
  float dFerris = length(p - vec2(74.0, 774.0)) - 20.4;
  vec2 mir = vec2(abs(p.x), p.y);
  float dTow1 = sdBox2DFrag(mir, vec2(10.6, 485.0), vec2(2.6, 3.1));
  float dTow2 = sdBox2DFrag(mir, vec2(10.6, 605.0), vec2(2.6, 3.1));
  float dAnc1 = sdBox2DFrag(mir, vec2(10.6, 443.0), vec2(2.0, 3.9));
  float dAnc2 = sdBox2DFrag(mir, vec2(10.6, 647.0), vec2(2.0, 3.9));
  float dFarPort = sdBox2DFrag(mir, vec2(1180.0, 1490.0), vec2(600.0, 350.0));
  return min(min(dWall, dOdaiba), min(dFerris, min(min(dTow1, dTow2), min(min(dAnc1, dAnc2), dFarPort))));
}

vec2 sampleNormalSlope(vec2 uv) {
  vec3 t = texture2D(uNormalMap, uv).xyz * 2.0 - 1.0;
  return t.xy;
}

float ggxD(float NdotH, float alpha) {
  float a2 = alpha * alpha;
  float d = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 1e-4);
}

void main() {
  vec2 p = vWorldPos.xz;
  float camDist = length(cameraPosition - vWorldPos);
  float shoreDist = max(0.0, calcShoreDistFrag(p));

  // 1. Multi-scale scrolling HD ocean normals blended onto 3D Gerstner geometry normal
  vec3 N = normalize(vWaveNormal);
  if (uHasMaps > 0.5) {
    vec2 slope1 = sampleNormalSlope(p * 0.017 + vec2(uTime * 0.022, -uTime * 0.015));
    vec2 slope2 = sampleNormalSlope(p * vec2(0.044, 0.052) + vec2(-uTime * 0.038, uTime * 0.029));
    vec2 slope3 = sampleNormalSlope(p * 0.145 + vec2(uTime * 0.054, uTime * 0.068));

    float chopFade = smoothstep(1050.0, 120.0, camDist);
    float capillaryFade = smoothstep(380.0, 36.0, camDist);
    vec2 detailSlope = slope1 * 0.38 + slope2 * (0.34 * chopFade) + slope3 * (0.24 * capillaryFade);

    N = normalize(vec3(N.x + detailSlope.x, N.y, N.z + detailSlope.y));
  }

  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(dot(N, V), 0.02);

  // 2. Schlick Fresnel + realistic coastal-to-Pacific depth absorption
  float F0 = 0.024;
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);

  float dayWeight = 1.0 - clamp(uNightFactor, 0.0, 1.0);
  vec3 shallowCol = mix(vec3(0.016, 0.062, 0.098), vec3(0.028, 0.255, 0.285), dayWeight);
  vec3 midBayCol = mix(vec3(0.010, 0.042, 0.082), vec3(0.014, 0.130, 0.215), dayWeight);
  vec3 deepOceanCol = mix(vec3(0.006, 0.022, 0.056), vec3(0.008, 0.068, 0.145), dayWeight);

  float coastalZone = exp(-shoreDist * 0.042);
  float midZone = exp(-shoreDist * 0.012);
  vec3 waterBody = mix(deepOceanCol, midBayCol, midZone);
  waterBody = mix(waterBody, shallowCol, coastalZone * 0.85);

  // 3. Subsurface wave-crest scatter (translucent emerald-jade waves backlit by sun)
  vec3 L = normalize(uSunDir);
  vec3 sssHalf = normalize(-L + N * 0.55);
  float sss = pow(clamp(dot(V, sssHalf), 0.0, 1.0), 3.6);
  float waveThick = smoothstep(-0.04, 0.26, vWaveHeight) + vCrestFactor * 0.45;
  vec3 sssColor = mix(vec3(0.03, 0.18, 0.22), vec3(0.08, 0.48, 0.46), dayWeight);
  waterBody += sssColor * (sss * waveThick * 0.48);

  // 4. Physical Sky / Sunset / City-Glow Reflections
  vec3 R = reflect(-V, N);
  float skyElev = clamp(R.y, 0.0, 1.0);
  vec3 reflSky = mix(uSkyHorizon * 0.85, uSkyZenith * 0.92, pow(skyElev, 0.58));

  // Warm sunset / twilight waterfront bounce along northern bay skyline (z = 425) & Odaiba Ferris glow
  float sunAlign = pow(max(dot(normalize(vec3(R.x, 0.0, R.z + 1e-4)), normalize(vec3(L.x, 0.0, L.z + 1e-4))), 0.0), 4.0);
  reflSky += uSunColor * (sunAlign * (1.0 - skyElev) * 0.24 * (1.0 - uNightFactor * 0.5));
  float cityBounce = exp(-max(0.0, p.y - 425.0) * 0.008) * (0.25 + 0.75 * uNightFactor);
  vec3 cityGlow = mix(vec3(0.18, 0.24, 0.36), vec3(0.42, 0.32, 0.28), 0.5 + 0.5 * sin(p.x * 0.04 + N.x * 5.0));
  reflSky += cityGlow * (cityBounce * 0.30 * (1.0 - skyElev));

  vec3 col = mix(waterBody, reflSky, clamp(fresnel * 0.78, 0.0, 0.74));

  // 5. Dual-lobe GGX Sun Specular Sparkle Path (crisp highlights capped safely for AgX)
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float NdotL = max(dot(N, L), 0.0);
  float specTight = ggxD(NdotH, 0.045) * 0.022;
  float specBroad = ggxD(NdotH, 0.22) * 0.085;
  float specVis = (0.35 + 0.65 * fresnel) * smoothstep(0.0, 0.12, L.y + 0.08);
  vec3 sunSpec = uSunColor * min(1.85, (specTight + specBroad) * NdotL * specVis);
  col += sunSpec;

  // 6. Animated Seawall, Bridge Caisson, Odaiba Shoreline & Whitecap Foam
  if (uHasMaps > 0.5) {
    vec3 fTex1 = texture2D(uFoamMap, p * 0.068 + vec2(uTime * 0.018, -uTime * 0.024)).rgb;
    vec3 fTex2 = texture2D(uFoamMap, p * 0.175 - vec2(uTime * 0.028, uTime * 0.016)).rgb;
    float lacyWeb = mix(fTex1.r, fTex2.r, 0.45);
    float surfFroth = mix(fTex1.g, fTex2.g, 0.5);

    // Surging shoreline wave bands lapping gently against concrete walls & islands
    float wavePulse = 0.5 + 0.5 * sin(shoreDist * 1.15 - uTime * 2.15 + fTex1.b * 3.8);
    float contactBand = exp(-shoreDist * 0.55) * (0.65 + 0.35 * surfFroth);
    float surfBands = exp(-shoreDist * 0.16) * smoothstep(0.45, 0.92, wavePulse) * surfFroth * 0.85;
    float openWhitecap = smoothstep(0.24, 0.68, vCrestFactor) * smoothstep(0.45, 0.88, lacyWeb) * 0.28;

    float foamAmt = clamp(contactBand + surfBands + openWhitecap, 0.0, 0.88);
    foamAmt *= smoothstep(650.0, 45.0, camDist);

    vec3 foamLit = mix(vec3(0.42, 0.50, 0.62), vec3(0.88, 0.92, 0.95), dayWeight) * (0.62 + 0.38 * NdotL);
    foamLit += uSunColor * (0.18 * NdotL);
    col = mix(col, foamLit, foamAmt);
  }

  // 7. Match scene FogExp2 cleanly toward horizon
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createCoastalWaterMaterial(atmosphere, textures = null) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: atmosphere.sunDir },
      uSunColor: { value: atmosphere.sunColor },
      uSkyHorizon: { value: atmosphere.skyUniforms.uHorizon.value },
      uSkyZenith: { value: atmosphere.skyUniforms.uSkyZenith.value },
      uFogColor: { value: atmosphere.fog.color },
      uFogDensity: { value: atmosphere.fog.density },
      uNightFactor: { value: atmosphere.nightFactor },
      uNormalMap: { value: textures?.waterNormal || null },
      uFoamMap: { value: textures?.waterFoam || null },
      uHasMaps: { value: textures?.waterNormal && textures?.waterFoam ? 1.0 : 0.0 },
    },
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    fog: false,
  });
}

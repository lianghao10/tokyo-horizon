import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { Sky } from 'three/addons/objects/Sky.js';

export const ATMOSPHERE_PRESETS = {
  golden_sunset: {
    key: 'golden_sunset',
    label: '落日黄金海岸',
    jp: 'GOLDEN COAST SUNSET',
    hdri: './assets/hdri/evening_road_01_puresky_2k.hdr',
    envIntensity: 0.46,
    nightFactor: 0.18,
    wetness: 0.14,
    horizon: 0xe68456,
    sunColor: 0xff984e,
    sunDir: [-0.56, 0.24, -0.79], // ~13.9 deg low golden sun casting deep Tokyo street shadows
    skySunDir: [-0.62, 0.068, -0.78], // Low horizon sun scattering for dramatic sunset sky & rim clouds
    sunIntensity: 3.35,
    hemiSky: 0x5272b8,
    hemiGround: 0x16131c,
    hemiIntensity: 0.26,
    turbidity: 4.5,
    rayleigh: 2.1,
    mieCoefficient: 0.0018,
    mieDirectionalG: 0.74,
    cloudCoverage: 0.44,
    cloudDensity: 0.42,
    cloudElevation: 0.50,
    showSunDisc: 1.0,
    fogColor: 0xc2836a,
    fogDensity: 0.00044,
    bloomStrength: 0.05,
    bloomThreshold: 2.25,
    exposure: 0.96,
  },
  coastal_day: {
    key: 'coastal_day',
    label: '晴空海湾',
    jp: 'CRISP COASTAL DAY',
    hdri: './assets/hdri/kloofendal_48d_partly_cloudy_puresky_2k.hdr',
    envIntensity: 0.50,
    nightFactor: 0.0,
    wetness: 0.04,
    horizon: 0xa6d2f0,
    sunColor: 0xfff4e0,
    sunDir: [0.44, 0.60, -0.66],
    skySunDir: [0.44, 0.56, -0.70],
    sunIntensity: 3.45,
    hemiSky: 0x7cb4f0,
    hemiGround: 0x1b2028,
    hemiIntensity: 0.28,
    turbidity: 1.6,
    rayleigh: 1.45,
    mieCoefficient: 0.0011,
    mieDirectionalG: 0.66,
    cloudCoverage: 0.34,
    cloudDensity: 0.38,
    cloudElevation: 0.55,
    showSunDisc: 1.0,
    fogColor: 0x8cbce0,
    fogDensity: 0.00022,
    bloomStrength: 0.04,
    bloomThreshold: 2.35,
    exposure: 0.93,
  },
  blue_twilight: {
    key: 'blue_twilight',
    label: '蓝调暮夜',
    jp: 'BLUE HOUR TWILIGHT',
    hdri: './assets/hdri/shanghai_bund_2k.hdr',
    envIntensity: 0.40,
    nightFactor: 0.88,
    wetness: 0.62,
    horizon: 0x1e2c52,
    sunColor: 0x729ee8,
    sunDir: [0.35, 0.34, -0.87], // High-altitude cool twilight rim light casting soft blue-hour shadows
    skySunDir: [-0.45, -0.032, -0.89], // Deep twilight solar angle for clean royal cobalt blue hour
    sunIntensity: 1.25,
    hemiSky: 0x203872,
    hemiGround: 0x0c101a,
    hemiIntensity: 0.24,
    turbidity: 2.6,
    rayleigh: 2.4,
    mieCoefficient: 0.0035,
    mieDirectionalG: 0.76,
    cloudCoverage: 0.32,
    cloudDensity: 0.34,
    cloudElevation: 0.52,
    showSunDisc: 0.0,
    fogColor: 0x101c38,
    fogDensity: 0.00062,
    bloomStrength: 0.13,
    bloomThreshold: 1.55,
    exposure: 1.04,
  },
};

export const ATMOSPHERE_ORDER = ['golden_sunset', 'coastal_day', 'blue_twilight'];

export class AtmosphereSystem {
  constructor(scene, camera, gameRenderer) {
    this.scene = scene;
    this.camera = camera;
    this.gameRenderer = gameRenderer;
    this.gameRenderer?.setAtmosphere?.(this);

    this.currentKey = 'golden_sunset';
    this.targetKey = 'golden_sunset';
    this.blend = 1.0;

    const initial = ATMOSPHERE_PRESETS.golden_sunset;
    this.nightFactor = initial.nightFactor;
    this.wetness = initial.wetness;
    this.sunDir = new THREE.Vector3(...initial.sunDir).normalize();
    this.skySunDir = new THREE.Vector3(...initial.skySunDir).normalize();
    this.sunColor = new THREE.Color(initial.sunColor);

    // Compatible uniform references consumed by RoadWaterMaterials ocean shader
    this.skyUniforms = {
      uHorizon: { value: new THREE.Color(initial.horizon) },
      uSkyZenith: { value: new THREE.Color(initial.hemiSky) },
    };

    // Physical Preetham Rayleigh/Mie scattering Sky + volumetric clouds
    this.sky = new Sky();
    // Restrain extreme solar-disc HDR radiance (which otherwise hits 60,800 linear and triggers UnrealBloomPass explosion)
    let skyFrag = this.sky.material.fragmentShader;
    skyFrag = skyFrag
      .replace(
        /float sundisc = clamp\( \( cosTheta - sunAngularDiameterCos \) \* 50000\.0, 0\.0, 1\.0 \) \* showSunDisc;\s*vec3 sundiscColor = \( 760\.0 \* sundisc \) \* min\( vSunE \* Fex, 80\.0 \);/,
        `float sundisc = smoothstep( 0.99974, 0.99993, cosTheta ) * showSunDisc;
			float sunCorona = pow( max( cosTheta, 0.0 ), 220.0 ) * 0.24 * showSunDisc;
			vec3 sunTint = clamp( Fex * 1.45, vec3( 0.35, 0.22, 0.12 ), vec3( 1.0 ) );
			vec3 sundiscColor = ( sundisc * 2.1 + sunCorona ) * sunTint;`
      )
      .replace(
        'gl_FragColor = vec4( texColor, 1.0 );',
        `float twilightAmt = smoothstep( 0.035, -0.015, vSunDirection.y );
			if ( twilightAmt > 0.001 ) {
				float hElev = clamp( direction.y, 0.0, 1.0 );
				vec3 nightZenith = vec3( 0.016, 0.038, 0.105 );
				vec3 nightHorizon = vec3( 0.068, 0.118, 0.235 );
				texColor += mix( nightHorizon, nightZenith, pow( hElev, 0.55 ) ) * twilightAmt;
			}
			texColor = min( texColor, vec3( 2.35 ) );
			gl_FragColor = vec4( texColor, 1.0 );`
      );
    this.sky.material.fragmentShader = skyFrag;
    this.sky.material.needsUpdate = true;
    this.sky.scale.setScalar(2200);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.userData.skipGTAO = true;
    this.scene.add(this.sky);

    // 2-Cascade Shadow Maps (CSM) for crisp foreground + skyline shadows without D3D11 FXC stall
    this.csm = new CSM({
      camera: this.camera,
      parent: this.scene,
      cascades: 2,
      maxFar: 175,
      mode: 'practical',
      shadowMapSize: 1536,
      lightDirection: this.sunDir.clone().negate(),
      lightIntensity: initial.sunIntensity,
      lightNear: 1,
      lightFar: 480,
      lightMargin: 120,
      shadowBias: -0.00025,
    });
    this.csm.fade = false;

    const normalBiases = [0.016, 0.048];
    const biases = [-0.00014, -0.00032];
    this.csm.lights.forEach((l, i) => {
      l.shadow.normalBias = normalBiases[i] ?? 0.04;
      l.shadow.bias = biases[i] ?? -0.00025;
      l.shadow.radius = 1.5;
    });
    this._lastCsmFov = this.camera.fov;

    this.hemiLight = new THREE.HemisphereLight(initial.hemiSky, initial.hemiGround, initial.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2(initial.fogColor, initial.fogDensity);
    this.scene.fog = this.fog;

    this.hdrLoader = new HDRLoader();
    this.hdriCache = new Map();
    this.envCache = new Map();
    this.pmremGenerator = null;

    this._tmpColA = new THREE.Color();
    this._tmpColB = new THREE.Color();
    this._skyVec = new THREE.Vector3();
  }

  registerSceneForCSM(scene) {
    if (!this.csm) return;
    const seen = new Set();
    scene.traverse((obj) => {
      if (!obj.isMesh && !obj.isInstancedMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || seen.has(mat) || mat.userData?._csmRegistered) continue;
        seen.add(mat);
        if (
          mat.isMeshStandardMaterial ||
          mat.isMeshPhysicalMaterial ||
          mat.isMeshPhongMaterial ||
          mat.isMeshLambertMaterial
        ) {
          const prevOBC = mat.onBeforeCompile;
          const prevKey = mat.customProgramCacheKey;
          this.csm.setupMaterial(mat);
          const csmOBC = mat.onBeforeCompile;
          if (prevOBC) {
            mat.customProgramCacheKey = () => `${prevKey ? prevKey.call(mat) : ''}|csm-${this.csm.cascades}`;
            mat.onBeforeCompile = (shader, renderer) => {
              prevOBC.call(mat, shader, renderer);
              csmOBC.call(mat, shader, renderer);
            };
          } else if (prevKey) {
            mat.customProgramCacheKey = () => `${prevKey.call(mat)}|csm-${this.csm.cascades}`;
          }
          mat.userData._csmRegistered = true;
          mat.needsUpdate = true;
        }
      }
    });
  }

  onResize() {
    if (this.csm) {
      this.csm.updateFrustums();
    }
  }

  setShadowQuality(preset) {
    if (!this.csm || !preset?.shadowSize) return;
    const sz = preset.shadowSize;
    if (this.csm.shadowMapSize === sz) return;
    this.csm.shadowMapSize = sz;
    for (const l of this.csm.lights) {
      l.shadow.mapSize.set(sz, sz);
      l.shadow.map?.dispose();
      l.shadow.map = null;
    }
    this.csm.updateFrustums();
  }

  initEnvironment(renderer) {
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this._applyPresetImmediate(ATMOSPHERE_PRESETS[this.currentKey]);
    this._applyEnvironmentMap(this.currentKey);
  }

  _buildFallbackEnv(preset) {
    if (this.envCache.has(preset.key)) return this.envCache.get(preset.key);
    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 20, 12),
      new THREE.MeshBasicMaterial({ color: preset.hemiSky, side: THREE.BackSide })
    );
    envScene.add(dome);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 18, 7, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: preset.horizon, side: THREE.BackSide })
    );
    band.position.y = 2.0;
    envScene.add(band);
    const gnd = new THREE.Mesh(
      new THREE.CircleGeometry(18, 20),
      new THREE.MeshBasicMaterial({ color: preset.hemiGround, side: THREE.DoubleSide })
    );
    gnd.rotation.x = -Math.PI / 2;
    gnd.position.y = -0.5;
    envScene.add(gnd);
    const rt = this.pmremGenerator.fromScene(envScene, 0.04);
    this.envCache.set(preset.key, rt.texture);
    return rt.texture;
  }

  _applyEnvironmentMap(key) {
    if (!this.pmremGenerator) return;
    const preset = ATMOSPHERE_PRESETS[key];
    if (!this.hdriCache.has(preset.hdri)) {
      this.scene.environment = this._buildFallbackEnv(preset);
      this.scene.environmentIntensity = preset.envIntensity;
      this.hdrLoader
        .loadAsync(preset.hdri)
        .then((hdrTex) => {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const rt = this.pmremGenerator.fromEquirectangular(hdrTex);
          hdrTex.dispose();
          this.hdriCache.set(preset.hdri, rt.texture);
          if (this.targetKey === key) {
            this.scene.environment = rt.texture;
            this.scene.environmentIntensity = ATMOSPHERE_PRESETS[key].envIntensity;
          }
        })
        .catch(() => {});
    } else {
      this.scene.environment = this.hdriCache.get(preset.hdri);
      this.scene.environmentIntensity = preset.envIntensity;
    }
  }

  transitionTo(key) {
    if (!ATMOSPHERE_PRESETS[key] || key === this.targetKey) return;
    this.currentKey = this.targetKey;
    this.targetKey = key;
    this.blend = 0.0;
    this._applyEnvironmentMap(key);
  }

  setPresetImmediate(key) {
    if (!ATMOSPHERE_PRESETS[key]) return;
    this.currentKey = key;
    this.targetKey = key;
    this.blend = 1.0;
    this._applyPresetImmediate(ATMOSPHERE_PRESETS[key]);
    this._applyEnvironmentMap(key);
  }

  cyclePreset() {
    const idx = ATMOSPHERE_ORDER.indexOf(this.targetKey);
    const next = ATMOSPHERE_ORDER[(idx + 1) % ATMOSPHERE_ORDER.length];
    this.transitionTo(next);
    return ATMOSPHERE_PRESETS[next];
  }

  _syncCsmLight(colorObj, intensity) {
    if (!this.csm) return;
    this.csm.lightDirection.copy(this.sunDir).negate();
    this.csm.lightIntensity = intensity;
    for (const l of this.csm.lights) {
      l.color.copy(colorObj);
      l.intensity = intensity;
    }
  }

  _applyPresetImmediate(p) {
    this.nightFactor = p.nightFactor;
    this.wetness = p.wetness;
    this.sunDir.set(...p.sunDir).normalize();
    this.skySunDir.set(...p.skySunDir).normalize();
    this.sunColor.setHex(p.sunColor);

    this.skyUniforms.uHorizon.value.setHex(p.horizon);
    this.skyUniforms.uSkyZenith.value.setHex(p.hemiSky);

    const su = this.sky.material.uniforms;
    su.turbidity.value = p.turbidity;
    su.rayleigh.value = p.rayleigh;
    su.mieCoefficient.value = p.mieCoefficient;
    su.mieDirectionalG.value = p.mieDirectionalG;
    su.cloudCoverage.value = p.cloudCoverage;
    su.cloudDensity.value = p.cloudDensity;
    su.cloudElevation.value = p.cloudElevation;
    su.showSunDisc.value = p.showSunDisc;
    su.sunPosition.value.copy(this.skySunDir).multiplyScalar(400000);

    this._syncCsmLight(this.sunColor, p.sunIntensity);

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.fog.color.setHex(p.fogColor);
    this.fog.density = p.fogDensity;

    this.gameRenderer.setBloom(p.bloomStrength, p.bloomThreshold);
    this.gameRenderer.setExposure(p.exposure);
  }

  update(dt, cameraPos) {
    const su = this.sky.material.uniforms;
    su.time.value += dt;

    if (this.blend < 1.0) {
      this.blend = Math.min(1.0, this.blend + dt * 0.65);
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      const A = ATMOSPHERE_PRESETS[this.currentKey];
      const B = ATMOSPHERE_PRESETS[this.targetKey];
      const mixN = (a, b) => a + (b - a) * t;
      const mixCol = (target, ha, hb) => {
        this._tmpColA.setHex(ha);
        this._tmpColB.setHex(hb);
        target.copy(this._tmpColA).lerp(this._tmpColB, t);
      };

      this.nightFactor = mixN(A.nightFactor, B.nightFactor);
      this.wetness = mixN(A.wetness, B.wetness);

      mixCol(this.skyUniforms.uHorizon.value, A.horizon, B.horizon);
      mixCol(this.skyUniforms.uSkyZenith.value, A.hemiSky, B.hemiSky);
      mixCol(this.sunColor, A.sunColor, B.sunColor);

      this.sunDir
        .set(
          mixN(A.sunDir[0], B.sunDir[0]),
          mixN(A.sunDir[1], B.sunDir[1]),
          mixN(A.sunDir[2], B.sunDir[2])
        )
        .normalize();
      this.skySunDir
        .set(
          mixN(A.skySunDir[0], B.skySunDir[0]),
          mixN(A.skySunDir[1], B.skySunDir[1]),
          mixN(A.skySunDir[2], B.skySunDir[2])
        )
        .normalize();

      su.turbidity.value = mixN(A.turbidity, B.turbidity);
      su.rayleigh.value = mixN(A.rayleigh, B.rayleigh);
      su.mieCoefficient.value = mixN(A.mieCoefficient, B.mieCoefficient);
      su.mieDirectionalG.value = mixN(A.mieDirectionalG, B.mieDirectionalG);
      su.cloudCoverage.value = mixN(A.cloudCoverage, B.cloudCoverage);
      su.cloudDensity.value = mixN(A.cloudDensity, B.cloudDensity);
      su.cloudElevation.value = mixN(A.cloudElevation, B.cloudElevation);
      su.showSunDisc.value = mixN(A.showSunDisc, B.showSunDisc);
      su.sunPosition.value.copy(this._skyVec.copy(this.skySunDir).multiplyScalar(400000));

      this._syncCsmLight(this.sunColor, mixN(A.sunIntensity, B.sunIntensity));

      mixCol(this.hemiLight.color, A.hemiSky, B.hemiSky);
      mixCol(this.hemiLight.groundColor, A.hemiGround, B.hemiGround);
      this.hemiLight.intensity = mixN(A.hemiIntensity, B.hemiIntensity);

      mixCol(this.fog.color, A.fogColor, B.fogColor);
      this.fog.density = mixN(A.fogDensity, B.fogDensity);
      this.scene.environmentIntensity = mixN(A.envIntensity, B.envIntensity);

      this.gameRenderer.setBloom(
        mixN(A.bloomStrength, B.bloomStrength),
        mixN(A.bloomThreshold, B.bloomThreshold)
      );
      this.gameRenderer.setExposure(mixN(A.exposure, B.exposure));
    }

    if (cameraPos) {
      this.sky.position.copy(cameraPos);
    }

    if (this.csm) {
      if (Math.abs(this.camera.fov - this._lastCsmFov) > 0.35) {
        this._lastCsmFov = this.camera.fov;
        this.csm.updateFrustums();
      }
      this.csm.update();
    }
  }
}

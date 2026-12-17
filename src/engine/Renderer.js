import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY_PRESETS = {
  ultra: {
    label: '极致画质',
    dprCap: 1.5,
    samples: 4,
    shadowSize: 2048,
    bloomMul: 0.9,
    gtao: true,
    gtaoScale: 0.5,
    gtaoSamples: 10,
    gtaoPdSamples: 8,
  },
  high: {
    label: '高画质',
    dprCap: 1.25,
    samples: 2,
    shadowSize: 1536,
    bloomMul: 0.85,
    gtao: true,
    gtaoScale: 0.5,
    gtaoSamples: 8,
    gtaoPdSamples: 6,
  },
  performance: {
    label: '流畅性能',
    dprCap: 1.0,
    samples: 0,
    shadowSize: 1024,
    bloomMul: 0.55,
    gtao: false,
    gtaoScale: 0.5,
    gtaoSamples: 0,
    gtaoPdSamples: 0,
  },
};

export class GameRenderer {
  constructor(container) {
    this.container = container;
    this.qualityKey = 'high';
    this.renderer = null;
    this.composer = null;
    this.renderPass = null;
    this.gtaoPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.backendName = 'WebGL2';
    this.gpuName = '';
    this._baseBloomStrength = 0.10;
    this._baseBloomThreshold = 1.45;
    this._dirLight = null;
    this._atmosphere = null;
    this._scene = null;
    this._gtaoScale = QUALITY_PRESETS[this.qualityKey].gtaoScale || 0.5;
  }

  getMaxAnisotropy() {
    return this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 8;
  }

  async init(scene, camera) {
    this._scene = scene;
    const preset = QUALITY_PRESETS[this.qualityKey];

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const raw = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      this.gpuName = String(raw || '').trim();
      const m = this.gpuName.match(/RTX \d+\w*|GTX \d+\w*|RX \d+\w*|Arc \w+|Radeon[^,)(]*|GeForce[^,)(]*|Intel[^,)(]*/i);
      const shortGpu = m ? m[0].trim() : '';
      this.backendName = shortGpu ? `WebGL2 · ${shortGpu}` : 'WebGL2';
    } catch {
      this.gpuName = '';
      this.backendName = 'WebGL2';
    }
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.outline = 'none';
    this.container.appendChild(this.renderer.domElement);

    const rtWidth = Math.max(1, Math.floor(window.innerWidth * dpr));
    const rtHeight = Math.max(1, Math.floor(window.innerHeight * dpr));
    const hdrTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      type: THREE.HalfFloatType,
      samples: preset.samples,
    });

    this.composer = new EffectComposer(this.renderer, hdrTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(scene, camera);

    const gtaoScale = preset.gtaoScale || 0.5;
    this._gtaoScale = gtaoScale;
    this.gtaoPass = new GTAOPass(
      scene,
      camera,
      Math.max(1, Math.floor(rtWidth * gtaoScale)),
      Math.max(1, Math.floor(rtHeight * gtaoScale))
    );
    const origGtaoSetSize = this.gtaoPass.setSize.bind(this.gtaoPass);
    this.gtaoPass.setSize = (w, h) => {
      const s = this._gtaoScale || 0.5;
      origGtaoSetSize(Math.max(1, Math.floor(w * s)), Math.max(1, Math.floor(h * s)));
    };
    const origRenderOverride = this.gtaoPass._renderOverride.bind(this.gtaoPass);
    this.gtaoPass._renderOverride = (renderer, overrideMaterial, renderTarget, clearColor, clearAlpha) => {
      const prevShadow = renderer.shadowMap.enabled;
      renderer.shadowMap.enabled = false;
      try {
        origRenderOverride(renderer, overrideMaterial, renderTarget, clearColor, clearAlpha);
      } finally {
        renderer.shadowMap.enabled = prevShadow;
      }
    };
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.78;
    this.gtaoPass.updateGtaoMaterial({
      radius: 1.55,
      distanceExponent: 1.8,
      thickness: 1.45,
      scale: 1.2,
      samples: preset.gtaoSamples || 8,
      distanceFallOff: 0.9,
    });
    this.gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4,
      radiusExponent: 1,
      rings: 2,
      samples: preset.gtaoPdSamples || 6,
    });
    // Fast branch-skipping GTAO traversal (skips hidden vehicles, AI cars, trees & small props in O(1))
    const gtaoRef = this.gtaoPass;
    const visitVisibleForGTAO = (obj, cache) => {
      if (!obj.visible) return;
      if (obj.isPoints || obj.isLine || obj.isLine2 || obj.userData?.skipGTAO) {
        obj.visible = false;
        cache.push(obj);
        return;
      }
      const children = obj.children;
      for (let i = 0; i < children.length; i++) {
        visitVisibleForGTAO(children[i], cache);
      }
    };
    gtaoRef._overrideVisibility = function () {
      const cache = gtaoRef._visibilityCache;
      visitVisibleForGTAO(scene, cache);
    };
    this.gtaoPass.enabled = preset.gtao;

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      this._baseBloomStrength * preset.bloomMul,
      0.22,
      this._baseBloomThreshold
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.gtaoPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.lastRenderInfo = { calls: 0, triangles: 0 };
  }

  setShadowLight(dirLight) {
    this._dirLight = dirLight;
  }

  setAtmosphere(atmosphere) {
    this._atmosphere = atmosphere;
  }

  setQuality(qualityKey) {
    if (!QUALITY_PRESETS[qualityKey]) return;
    this.qualityKey = qualityKey;
    const preset = QUALITY_PRESETS[qualityKey];
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dprCap);

    if (this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
    this._gtaoScale = preset.gtaoScale || 0.5;
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
    if (this.gtaoPass) {
      this.gtaoPass.enabled = preset.gtao;
      if (preset.gtao) {
        this.gtaoPass.updateGtaoMaterial({ samples: preset.gtaoSamples });
        this.gtaoPass.updatePdMaterial({ samples: preset.gtaoPdSamples || 6 });
      }
      this.gtaoPass.setSize(
        Math.max(1, Math.floor(window.innerWidth * dpr)),
        Math.max(1, Math.floor(window.innerHeight * dpr))
      );
    }
    if (this.bloomPass) {
      this.bloomPass.strength = this._baseBloomStrength * preset.bloomMul;
    }
    if (this._atmosphere?.setShadowQuality) {
      this._atmosphere.setShadowQuality(preset);
    } else if (this._dirLight && this._dirLight.shadow.mapSize.x !== preset.shadowSize) {
      this._dirLight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
      this._dirLight.shadow.map?.dispose();
      this._dirLight.shadow.map = null;
    }
  }

  setBloom(strength, threshold = 1.45, radius = 0.22) {
    this._baseBloomStrength = strength;
    this._baseBloomThreshold = threshold;
    if (!this.bloomPass) return;
    const preset = QUALITY_PRESETS[this.qualityKey];
    this.bloomPass.strength = strength * preset.bloomMul;
    this.bloomPass.threshold = threshold;
    this.bloomPass.radius = radius;
  }

  setExposure(val) {
    if (this.renderer) {
      this.renderer.toneMappingExposure = val;
    }
  }

  resize() {
    if (!this.renderer || !this.composer) return;
    const preset = QUALITY_PRESETS[this.qualityKey];
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    if (this.gtaoPass) {
      this.gtaoPass.setSize(
        Math.max(1, Math.floor(window.innerWidth * dpr)),
        Math.max(1, Math.floor(window.innerHeight * dpr))
      );
    }
  }

  render() {
    if (this.composer && this.renderer) {
      const info = this.renderer.info;
      info.autoReset = false;
      info.reset();
      this.composer.render();
      this.lastRenderInfo.calls = info.render.calls;
      this.lastRenderInfo.triangles = info.render.triangles;
    }
  }

  dispose() {
    this.composer?.dispose();
    this.renderer?.dispose();
  }
}

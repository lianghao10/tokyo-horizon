import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createCarPaintMaterial, PAINT_PRESETS } from '../shaders/CarPaintMaterial.js';

const TEXTURE_FILES = {
  asphaltAlbedo: './assets/textures/asphalt_pbr_diff.jpg',
  asphaltNormal: './assets/textures/asphalt_pbr_nor.jpg',
  asphaltRoughness: './assets/textures/asphalt_pbr_rough.jpg',
  concreteAlbedo: './assets/textures/concrete_pbr_diff.jpg',
  concreteNormal: './assets/textures/concrete_pbr_nor.jpg',
  concreteRoughness: './assets/textures/concrete_pbr_rough.jpg',
  sidewalkPaverAlbedo: './assets/textures/sidewalk_paver_diff.jpg',
  sidewalkPaverNormal: './assets/textures/sidewalk_paver_nor.jpg',
  sidewalkPaverRoughness: './assets/textures/sidewalk_paver_rough.jpg',
  archConcreteAlbedo: './assets/textures/arch_concrete_diff.jpg',
  archConcreteNormal: './assets/textures/arch_concrete_nor.jpg',
  archConcreteRoughness: './assets/textures/arch_concrete_rough.jpg',
  archBrickAlbedo: './assets/textures/arch_brick_diff.jpg',
  archBrickNormal: './assets/textures/arch_brick_nor.jpg',
  archBrickRoughness: './assets/textures/arch_brick_rough.jpg',
  archStoneAlbedo: './assets/textures/arch_stone_diff.jpg',
  archStoneNormal: './assets/textures/arch_stone_nor.jpg',
  archStoneRoughness: './assets/textures/arch_stone_rough.jpg',
  archPlasterAlbedo: './assets/textures/arch_plaster_diff.jpg',
  archPlasterNormal: './assets/textures/arch_plaster_nor.jpg',
  archPlasterRoughness: './assets/textures/arch_plaster_rough.jpg',
  archMetalAlbedo: './assets/textures/arch_metal_diff.jpg',
  archMetalNormal: './assets/textures/arch_metal_nor.jpg',
  archMetalRoughness: './assets/textures/arch_metal_rough.jpg',
  curtainAlbedo: './assets/textures/facade_curtain_diff.png',
  curtainNormal: './assets/textures/facade_curtain_nor.png',
  curtainRoughness: './assets/textures/facade_curtain_rough.png',
  curtainEmissive: './assets/textures/facade_curtain_emissive.png',
  officeAlbedo: './assets/textures/facade_office_diff.png',
  officeNormal: './assets/textures/facade_office_nor.png',
  officeRoughness: './assets/textures/facade_office_rough.png',
  officeEmissive: './assets/textures/facade_office_emissive.png',
  highwaySigns: './assets/textures/highway_signs_atlas.png',
  japanNeonAlbedo: './assets/textures/japan_neon_atlas.png',
  japanNeonEmissive: './assets/textures/japan_neon_emissive.png',
  lampPool: './assets/textures/lamp_pool.png',
  carAO: './assets/textures/car_ao.png',
  smokePuff: './assets/textures/smoke_puff.png',
  flareGlow: './assets/textures/flare_glow.png',
  waterNormal: './assets/textures/water_normal_hd.png',
  waterFoam: './assets/textures/water_foam_hd.png',
};

export class AssetLoader {
  constructor() {
    this.texLoader = new THREE.TextureLoader();
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('./assets/draco/');
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.textures = {};
    this.models = {};
    this.manifest = null;
    this.sharedCarPaint = null;
    this.archMaterialCache = {};
  }

  async loadAll(onProgress = () => {}, maxAnisotropy = 16) {
    this.sharedCarPaint = createCarPaintMaterial(PAINT_PRESETS[0]);
    this.archMaterialCache = {};

    const manifestResp = await fetch('./assets/assets_manifest.json');
    if (!manifestResp.ok) {
      throw new Error(`无法加载资产清单: ${manifestResp.status}`);
    }
    this.manifest = await manifestResp.json();

    const modelFiles = {};
    for (const group of ['heroCars', 'traffic', 'trafficLod', 'buildings', 'trees', 'props']) {
      const section = this.manifest[group] || {};
      for (const key of Object.keys(section)) {
        modelFiles[key] = `./assets/models/${key}.glb`;
      }
    }

    const texEntries = Object.entries(TEXTURE_FILES);
    const modEntries = Object.entries(modelFiles);
    const total = texEntries.length + modEntries.length;
    let done = 0;

    const bump = (label) => {
      done += 1;
      onProgress(done / total, label);
    };

    const clampedAniso = Math.max(4, Math.min(16, maxAnisotropy || 16));

    await Promise.all(
      texEntries.map(async ([key, url]) => {
        const tex = await this.texLoader.loadAsync(url);
        const isData = key.includes('Normal') || key.includes('Roughness') || key.includes('Foam');
        tex.colorSpace = isData ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        const isGLBTex =
          key.startsWith('arch') ||
          key.startsWith('curtain') ||
          key.startsWith('office') ||
          key === 'highwaySigns' ||
          key.startsWith('japanNeon');
        if (isGLBTex) {
          tex.flipY = false;
        }
        const isClamp =
          key === 'smokePuff' ||
          key === 'flareGlow' ||
          key === 'carAO' ||
          key === 'lampPool' ||
          key === 'highwaySigns' ||
          key.startsWith('japanNeon');
        tex.wrapS = isClamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        tex.wrapT = isClamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        tex.anisotropy = clampedAniso;
        tex.needsUpdate = true;
        this.textures[key] = tex;
        bump(`贴图: ${key}`);
      })
    );

    this._buildArchMaterialCache();

    await Promise.all(
      modEntries.map(async ([key, url]) => {
        const gltf = await this.gltfLoader.loadAsync(url);
        this._upgradeMaterials(key, gltf.scene);
        this.models[key] = gltf;
        bump(`模型: ${key}`);
      })
    );

    return {
      manifest: this.manifest,
      textures: this.textures,
      models: this.models,
      sharedCarPaint: this.sharedCarPaint,
      createContactShadow: (w, l, y) => this.createContactShadow(w, l, y),
      setPlayerPaint: (preset) => this.setPlayerPaint(preset),
    };
  }

  _buildArchMaterialCache() {
    const t = this.textures;
    const makeWall = (name, prefix, colorHex, roughness, metalness, normalScale, envIntensity) =>
      new THREE.MeshStandardMaterial({
        name,
        map: t[`${prefix}Albedo`] || null,
        normalMap: t[`${prefix}Normal`] || null,
        normalScale: new THREE.Vector2(normalScale, normalScale),
        roughnessMap: t[`${prefix}Roughness`] || null,
        color: new THREE.Color(colorHex),
        roughness,
        metalness,
        envMapIntensity: envIntensity,
        vertexColors: true,
      });

    this.archMaterialCache = {
      WallConcrete: makeWall('WallConcrete', 'archConcrete', 0xc2c8d0, 0.90, 0.04, 0.90, 0.36),
      WallConcreteDark: makeWall('WallConcreteDark', 'archConcrete', 0x626a76, 0.86, 0.06, 0.85, 0.40),
      WallBrick: makeWall('WallBrick', 'archBrick', 0xc49c8e, 0.85, 0.03, 0.95, 0.34),
      WallStone: makeWall('WallStone', 'archStone', 0xc8c0b4, 0.82, 0.04, 0.85, 0.38),
      WallPlaster: makeWall('WallPlaster', 'archPlaster', 0xcfc5b6, 0.88, 0.02, 0.65, 0.34),
      WallMetal: makeWall('WallMetal', 'archMetal', 0x8f98a4, 0.50, 0.64, 0.90, 0.95),
      GlassCurtain: new THREE.MeshPhysicalMaterial({
        name: 'GlassCurtain',
        map: t.curtainAlbedo,
        normalMap: t.curtainNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: t.curtainRoughness,
        roughness: 0.95,
        metalness: 0.28,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        emissiveMap: t.curtainEmissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.40,
        envMapIntensity: 1.75,
        vertexColors: true,
      }),
      GlassOffice: new THREE.MeshPhysicalMaterial({
        name: 'GlassOffice',
        map: t.officeAlbedo,
        normalMap: t.officeNormal,
        normalScale: new THREE.Vector2(0.90, 0.90),
        roughnessMap: t.officeRoughness,
        roughness: 0.95,
        metalness: 0.22,
        clearcoat: 0.9,
        clearcoatRoughness: 0.05,
        emissiveMap: t.officeEmissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.40,
        envMapIntensity: 1.60,
        vertexColors: true,
      }),
      GlassLobby: new THREE.MeshPhysicalMaterial({
        name: 'GlassLobby',
        map: t.officeAlbedo,
        normalMap: t.officeNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        color: new THREE.Color(0x887462),
        roughness: 0.14,
        metalness: 0.25,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        emissiveMap: t.officeEmissive,
        emissive: new THREE.Color(0xffc988),
        emissiveIntensity: 0.36,
        envMapIntensity: 1.50,
      }),
      SignageTokyo: new THREE.MeshStandardMaterial({
        name: 'SignageTokyo',
        map: t.japanNeonAlbedo,
        emissiveMap: t.japanNeonEmissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.55,
        roughness: 0.36,
        metalness: 0.06,
        envMapIntensity: 0.65,
      }),
      HighwaySignGreen: new THREE.MeshStandardMaterial({
        name: 'HighwaySignGreen',
        map: t.highwaySigns,
        emissiveMap: t.highwaySigns,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.48,
        roughness: 0.38,
        metalness: 0.08,
        envMapIntensity: 0.55,
      }),
      BusStopGlass: new THREE.MeshPhysicalMaterial({
        name: 'BusStopGlass',
        color: new THREE.Color(0x8bb6d0),
        roughness: 0.06,
        metalness: 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transparent: true,
        opacity: 0.45,
        envMapIntensity: 1.6,
      }),
      VendingBlue: new THREE.MeshStandardMaterial({
        name: 'VendingBlue',
        color: new THREE.Color(0x1f4b99),
        roughness: 0.32,
        metalness: 0.38,
        envMapIntensity: 0.9,
      }),
      VendingRed: new THREE.MeshStandardMaterial({
        name: 'VendingRed',
        color: new THREE.Color(0xc41a1a),
        roughness: 0.32,
        metalness: 0.38,
        envMapIntensity: 0.9,
      }),
      TrashGreen: new THREE.MeshStandardMaterial({
        name: 'TrashGreen',
        color: new THREE.Color(0x1b7a42),
        roughness: 0.42,
        metalness: 0.24,
        envMapIntensity: 0.65,
      }),
      PostboxRed: new THREE.MeshStandardMaterial({
        name: 'PostboxRed',
        color: new THREE.Color(0xd61414),
        roughness: 0.28,
        metalness: 0.44,
        envMapIntensity: 0.95,
      }),
      TrussRed: new THREE.MeshStandardMaterial({
        name: 'TrussRed',
        color: new THREE.Color(0xd82816),
        roughness: 0.36,
        metalness: 0.40,
        envMapIntensity: 0.85,
      }),
      TrussWhite: new THREE.MeshStandardMaterial({
        name: 'TrussWhite',
        color: new THREE.Color(0xe0e4eb),
        roughness: 0.40,
        metalness: 0.28,
        envMapIntensity: 0.75,
      }),
      TowerGlow: new THREE.MeshStandardMaterial({
        name: 'TowerGlow',
        color: new THREE.Color(0xff9c3e),
        emissive: new THREE.Color(0xff7a22),
        emissiveIntensity: 0.95,
        roughness: 0.25,
      }),
      HazardYellow: new THREE.MeshStandardMaterial({
        name: 'HazardYellow',
        color: new THREE.Color(0xebaa14),
        roughness: 0.42,
        metalness: 0.12,
      }),
      SignalRed: new THREE.MeshStandardMaterial({
        name: 'SignalRed',
        color: new THREE.Color(0xff1c16),
        emissive: new THREE.Color(0xff2018),
        emissiveIntensity: 0.15,
        roughness: 0.25,
      }),
      SignalYellow: new THREE.MeshStandardMaterial({
        name: 'SignalYellow',
        color: new THREE.Color(0xffb814),
        emissive: new THREE.Color(0xffb814),
        emissiveIntensity: 0.15,
        roughness: 0.25,
      }),
      SignalGreen: new THREE.MeshStandardMaterial({
        name: 'SignalGreen',
        color: new THREE.Color(0x10e870),
        emissive: new THREE.Color(0x12ef78),
        emissiveIntensity: 2.6,
        roughness: 0.25,
      }),
    };
  }

  _upgradeMaterials(key, root) {
    const isHero = key.startsWith('hero_');
    const isTraffic = key.startsWith('traffic_');
    const isBuildingOrProp = key.startsWith('bld_') || key.startsWith('prop_');
    const isTree = key.startsWith('tree_');

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const hasColorAttr = !!obj.geometry?.attributes?.color;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const upgraded = mats.map((m) => {
        if (!m) return m;
        const name = m.name || '';
        const low = name.toLowerCase();

        if (isHero && name === 'CarPaint') {
          return this.sharedCarPaint;
        }
        const upgradeFoliageCutout = () => {
          m.transparent = false;
          m.alphaTest = Math.max(m.alphaTest || 0, 0.40);
          m.side = THREE.DoubleSide;
          m.depthWrite = true;
          m.roughness = 0.72;
          m.metalness = 0.0;
          m.envMapIntensity = 0.65;
          m.vertexColors = hasColorAttr;
          m.needsUpdate = true;
          return m;
        };

        const isFoliageMat =
          m.alphaTest > 0 ||
          low.includes('foliage') ||
          low.includes('leaf') ||
          low.includes('leaves') ||
          low.includes('frond');

        if (isBuildingOrProp) {
          if (isFoliageMat) {
            return upgradeFoliageCutout();
          }
          for (const [archKey, archMat] of Object.entries(this.archMaterialCache)) {
            if (name === archKey || name.startsWith(`${archKey}.`)) {
              return archMat;
            }
          }
          if (hasColorAttr) m.vertexColors = true;
          return m;
        }
        if (isTree) {
          if (isFoliageMat) {
            return upgradeFoliageCutout();
          }
          for (const [archKey, archMat] of Object.entries(this.archMaterialCache)) {
            if (name === archKey || name.startsWith(`${archKey}.`)) {
              if (hasColorAttr) archMat.vertexColors = true;
              return archMat;
            }
          }
          m.roughness = 0.88;
          m.metalness = 0.02;
          m.envMapIntensity = 0.45;
          if (hasColorAttr) m.vertexColors = true;
          return m;
        }

        const isGlassMat =
          name.includes('GlassTint') ||
          name.includes('TrafficGlass') ||
          low.includes('glass') ||
          low.includes('windscreen') ||
          low.includes('windshield');
        const isPaintMat = name.includes('TrafficPaint') || low.includes('paint') || low.includes('carpaint');

        // Downgrade secondary interior/trim MeshPhysicalMaterials on traffic cars to fast MeshStandardMaterial
        if (isTraffic && m.isMeshPhysicalMaterial && !isGlassMat && !isPaintMat) {
          const std = new THREE.MeshStandardMaterial({
            name: m.name,
            color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
            map: m.map || null,
            normalMap: m.normalMap || null,
            roughnessMap: m.roughnessMap || null,
            metalnessMap: m.metalnessMap || null,
            roughness: m.roughness ?? 0.65,
            metalness: m.metalness ?? 0.1,
            emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
            emissiveMap: m.emissiveMap || null,
            emissiveIntensity: m.emissiveIntensity ?? 1.0,
            transparent: !!m.transparent,
            opacity: m.opacity ?? 1.0,
            side: m.side ?? THREE.FrontSide,
            vertexColors: hasColorAttr && !!m.vertexColors,
            envMapIntensity: 0.9,
          });
          m = std;
        }

        if (isGlassMat) {
          m.transparent = true;
          m.opacity = key.endsWith('_lod') ? 0.78 : 0.70;
          m.roughness = 0.06;
          m.metalness = 0.16;
          m.envMapIntensity = 1.4;
        } else if (name.includes('Headlight')) {
          m.emissive = new THREE.Color(0xf2f7ff);
          m.emissiveIntensity = 1.6;
        } else if ((name.includes('Taillight') && !name.includes('Lens')) || name.includes('BrakeLight')) {
          m.emissive = new THREE.Color(0xff1c24);
          m.emissiveIntensity = 1.4;
        }
        return m;
      });

      obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
    });
  }

  createContactShadow(width = 2.45, length = 5.05, y = 0.026) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.carAO,
      transparent: true,
      opacity: 0.80,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    if (!this._contactAOGeo) {
      this._contactAOGeo = new THREE.PlaneGeometry(1, 1);
      this._contactAOGeo.rotateX(-Math.PI / 2);
    }
    const mesh = new THREE.Mesh(this._contactAOGeo, mat);
    mesh.scale.set(width, 1, length);
    mesh.position.y = y;
    mesh.renderOrder = 2;
    return mesh;
  }

  setPlayerPaint(preset) {
    if (!this.sharedCarPaint) return;
    this.sharedCarPaint.color.setHex(preset.hex);
  }
}

import * as THREE from 'three';

const EXHAUST_LAYOUTS = {
  hero_ferrari: [
    { x: -0.105, y: 0.275, z: 2.25, radius: 0.052 },
    { x: 0.0, y: 0.275, z: 2.26, radius: 0.056 },
    { x: 0.105, y: 0.275, z: 2.25, radius: 0.052 },
  ],
  hero_concept: [
    { x: -0.49, y: 0.27, z: 2.27, radius: 0.068 },
    { x: 0.49, y: 0.27, z: 2.27, radius: 0.068 },
  ],
  hero_gt: [
    { x: -0.15, y: 0.30, z: 2.31, radius: 0.048 },
    { x: -0.05, y: 0.30, z: 2.32, radius: 0.048 },
    { x: 0.05, y: 0.30, z: 2.32, radius: 0.048 },
    { x: 0.15, y: 0.30, z: 2.31, radius: 0.048 },
  ],
  traffic_porsche: [
    { x: -0.20, y: 0.56, z: 2.22, radius: 0.052 },
    { x: 0.20, y: 0.56, z: 2.22, radius: 0.052 },
  ],
  traffic_su7_ultra: [
    { x: -0.58, y: 0.24, z: 2.46, radius: 0.052 },
    { x: -0.44, y: 0.24, z: 2.47, radius: 0.050 },
    { x: 0.44, y: 0.24, z: 2.47, radius: 0.050 },
    { x: 0.58, y: 0.24, z: 2.46, radius: 0.052 },
  ],
  traffic_su7: [
    { x: -0.54, y: 0.24, z: 2.42, radius: 0.056 },
    { x: 0.54, y: 0.24, z: 2.42, radius: 0.056 },
  ],
  traffic_yu7: [
    { x: -0.58, y: 0.29, z: 2.43, radius: 0.056 },
    { x: 0.58, y: 0.29, z: 2.43, radius: 0.056 },
  ],
  traffic_sedan: [
    { x: -0.52, y: 0.25, z: 2.29, radius: 0.048 },
    { x: -0.38, y: 0.25, z: 2.30, radius: 0.048 },
    { x: 0.38, y: 0.25, z: 2.30, radius: 0.048 },
    { x: 0.52, y: 0.25, z: 2.29, radius: 0.048 },
  ],
  traffic_g63: [
    { x: -0.62, y: 0.32, z: 2.34, radius: 0.055 },
    { x: 0.62, y: 0.32, z: 2.34, radius: 0.055 },
  ],
  traffic_wrangler: [
    { x: -0.55, y: 0.35, z: 2.26, radius: 0.055 },
    { x: 0.55, y: 0.35, z: 2.26, radius: 0.055 },
  ],
  traffic_m4: [
    { x: -0.52, y: 0.25, z: 2.34, radius: 0.048 },
    { x: -0.38, y: 0.25, z: 2.35, radius: 0.048 },
    { x: 0.38, y: 0.25, z: 2.35, radius: 0.048 },
    { x: 0.52, y: 0.25, z: 2.34, radius: 0.048 },
  ],
};

const PLUME_VERT = `
uniform float uTime;
uniform float uIntensity;
uniform float uTurbulence;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vUv = uv;
  vec3 pos = position;
  float along = clamp(pos.z, 0.0, 1.0);
  float flutter = (vnoise(vec2(along * 5.0 - uTime * 28.0, pos.x * 8.0 + uTime * 9.0)) - 0.5);
  float sway = (vnoise(vec2(along * 3.5 - uTime * 22.0, uTime * 11.0)) - 0.5);
  pos.x += (flutter + sway * 0.6) * along * uTurbulence * 0.24;
  pos.y += (sway - flutter * 0.5) * along * uTurbulence * 0.20;

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  vViewPos = -mvPos.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const PLUME_FRAG = `
uniform float uTime;
uniform float uIntensity;
uniform float uIsCore;
uniform vec3 uColorHot;
uniform vec3 uColorMid;
uniform vec3 uColorTail;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  // vUv.y runs from nozzle (1.0 or 0.0 depending on cylinder flip; cylinder top is y=1 -> rotated to z=0)
  float axial = clamp(1.0 - vUv.y, 0.0, 1.0);
  float n1 = vnoise(vec2(vUv.x * 6.0, axial * 5.5 - uTime * 34.0));
  float n2 = vnoise(vec2(vUv.x * 11.0 + 3.1, axial * 10.0 - uTime * 52.0));
  float turb = n1 * 0.65 + n2 * 0.35;

  // Standing supersonic Mach-diamond shock nodes along exhaust plume
  float shockWave = 0.5 + 0.5 * cos((axial * 4.2 - uTime * 2.5) * 6.28318);
  float machDiamonds = pow(shockWave, 2.2) * smoothstep(0.02, 0.14, axial) * (1.0 - smoothstep(0.55, 0.96, axial));

  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewPos);
  float fresnel = pow(abs(dot(N, V)), uIsCore > 0.5 ? 1.15 : 1.55);

  float tailFade = (1.0 - smoothstep(0.35, 1.0, axial + (turb - 0.5) * 0.25));
  float headFade = smoothstep(0.0, 0.05, axial);
  float alpha = headFade * tailFade * fresnel * uIntensity * (0.65 + 0.65 * machDiamonds + 0.35 * turb);
  if (uIsCore > 0.5) {
    alpha *= (1.1 - axial * 0.55);
  }

  vec3 col = mix(uColorHot, uColorMid, smoothstep(0.08, 0.48, axial));
  col = mix(col, uColorTail, smoothstep(0.45, 0.92, axial));
  col += uColorHot * machDiamonds * (uIsCore > 0.5 ? 1.35 : 0.75);

  gl_FragColor = vec4(col * (1.15 + uIsCore * 0.85), clamp(alpha, 0.0, 1.0));
}
`;

export class NitroVFX {
  constructor(scene, carRoot, assets) {
    this.scene = scene;
    this.carRoot = carRoot;
    this.assets = assets;

    this.nozzlesGroup = new THREE.Group();
    this.carRoot.add(this.nozzlesGroup);

    this.outerGeo = this._createUnitJetGeometry(1.0, 0.38, 16, 8);
    this.coreGeo = this._createUnitJetGeometry(0.62, 0.14, 12, 6);

    this.uniformsOuter = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uTurbulence: { value: 1.0 },
      uIsCore: { value: 0.0 },
      uColorHot: { value: new THREE.Color(0xcffaff) },
      uColorMid: { value: new THREE.Color(0x1cbcff) },
      uColorTail: { value: new THREE.Color(0x1848e8) },
    };
    this.uniformsCore = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uTurbulence: { value: 0.45 },
      uIsCore: { value: 1.0 },
      uColorHot: { value: new THREE.Color(0xffffff) },
      uColorMid: { value: new THREE.Color(0x88eeff) },
      uColorTail: { value: new THREE.Color(0x2890ff) },
    };

    this.outerMat = new THREE.ShaderMaterial({
      uniforms: this.uniformsOuter,
      vertexShader: PLUME_VERT,
      fragmentShader: PLUME_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.coreMat = new THREE.ShaderMaterial({
      uniforms: this.uniformsCore,
      vertexShader: PLUME_VERT,
      fragmentShader: PLUME_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.nozzleMeshes = [];
    this.activeLayout = EXHAUST_LAYOUTS.hero_ferrari;

    // Ground & rear diffuser reflected glow
    this.exhaustLight = new THREE.PointLight(0x28b8ff, 0, 9.5, 1.8);
    this.exhaustLight.position.set(0, 0.42, 2.55);
    this.carRoot.add(this.exhaustLight);

    const glowGeo = new THREE.PlaneGeometry(1.85, 2.65);
    glowGeo.rotateX(-Math.PI / 2);
    this.groundGlowMat = new THREE.MeshBasicMaterial({
      map: this.assets?.textures?.flareGlow || null,
      color: 0x22b8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.groundGlow = new THREE.Mesh(glowGeo, this.groundGlowMat);
    this.groundGlow.position.set(0, 0.045, 2.95);
    this.groundGlow.userData.skipGTAO = true;
    this.carRoot.add(this.groundGlow);

    // Exhaust plasma ember streak particles
    const emberGeo = new THREE.PlaneGeometry(0.055, 0.36);
    emberGeo.rotateX(Math.PI / 2);
    this.emberMat = new THREE.MeshBasicMaterial({
      map: this.assets?.textures?.flareGlow || null,
      color: 0x70e8ff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.emberPoolSize = 48;
    this.emberMesh = new THREE.InstancedMesh(emberGeo, this.emberMat, this.emberPoolSize);
    this.emberMesh.frustumCulled = false;
    this.emberMesh.userData.skipGTAO = true;
    this.scene.add(this.emberMesh);

    this.embers = [];
    this.emberIdx = 0;
    this.dummy = new THREE.Object3D();
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.emberPoolSize; i++) {
      this.emberMesh.setMatrixAt(i, this.dummy.matrix);
      this.embers.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.25,
        heading: 0,
        scale: 1,
      });
    }
    this.emberMesh.instanceMatrix.needsUpdate = true;

    this.flameTimer = 0;
    this.nitroEnvelope = 0;
    this.emberAccum = 0;
    this.setCar('hero_ferrari');
  }

  _createUnitJetGeometry(rBase, rTip, radialSegs, heightSegs) {
    // Open-ended tapered frustum oriented along +Z from z=0 (nozzle) to z=1 (plume tip)
    const geo = new THREE.CylinderGeometry(rBase, rTip, 1.0, radialSegs, heightSegs, true);
    geo.translate(0, -0.5, 0);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  setCar(carId) {
    while (this.nozzlesGroup.children.length > 0) {
      this.nozzlesGroup.remove(this.nozzlesGroup.children[0]);
    }
    this.nozzleMeshes.length = 0;
    this.activeLayout = EXHAUST_LAYOUTS[carId] || EXHAUST_LAYOUTS.hero_ferrari;

    for (const sock of this.activeLayout) {
      const holder = new THREE.Group();
      holder.position.set(sock.x, sock.y, sock.z);

      const outer = new THREE.Mesh(this.outerGeo, this.outerMat);
      outer.userData.skipGTAO = true;
      const core = new THREE.Mesh(this.coreGeo, this.coreMat);
      core.userData.skipGTAO = true;

      holder.add(outer, core);
      this.nozzlesGroup.add(holder);
      this.nozzleMeshes.push({ holder, outer, core, radius: sock.radius, socket: sock });
    }
  }

  _spawnEmber(p, sock, isNitro) {
    const e = this.embers[this.emberIdx];
    this.emberIdx = (this.emberIdx + 1) % this.emberPoolSize;

    const fx = -Math.sin(p.heading);
    const fz = -Math.cos(p.heading);
    const rx = Math.cos(p.heading);
    const rz = -Math.sin(p.heading);

    e.active = true;
    e.x = p.x + rx * sock.x - fx * sock.z + (Math.random() - 0.5) * 0.08;
    e.y = p.y + sock.y + p.chassisHeave + (Math.random() - 0.5) * 0.06;
    e.z = p.z + rz * sock.x - fz * sock.z + (Math.random() - 0.5) * 0.08;

    const jetSpeed = isNitro ? 18 + Math.random() * 14 : 9 + Math.random() * 6;
    const spread = isNitro ? 2.2 : 1.4;
    e.vx = -fx * jetSpeed + p.vx * 0.45 + (Math.random() - 0.5) * spread;
    e.vy = (Math.random() - 0.3) * spread;
    e.vz = -fz * jetSpeed + p.vz * 0.45 + (Math.random() - 0.5) * spread;
    e.heading = p.heading;
    e.life = 0;
    e.maxLife = isNitro ? 0.16 + Math.random() * 0.14 : 0.12 + Math.random() * 0.10;
    e.scale = isNitro ? 0.85 + Math.random() * 0.75 : 0.65 + Math.random() * 0.45;
  }

  update(dt, physics, nightFactor) {
    this.uniformsOuter.uTime.value += dt;
    this.uniformsCore.uTime.value += dt;

    if (physics.justShifted || physics.throttleLiftTurbo) {
      this.flameTimer = Math.max(this.flameTimer, 0.13);
      for (const sock of this.activeLayout) {
        for (let k = 0; k < 2; k++) this._spawnEmber(physics, sock, false);
      }
    }

    const wantNitro = physics.nitroActive ? 1.0 : 0.0;
    const rate = wantNitro > this.nitroEnvelope ? 16.0 : 10.0;
    this.nitroEnvelope += (wantNitro - this.nitroEnvelope) * Math.min(1, dt * rate);

    const hasBackfire = this.flameTimer > 0;
    if (this.flameTimer > 0) this.flameTimer = Math.max(0, this.flameTimer - dt);

    const activeStrength = Math.max(this.nitroEnvelope, hasBackfire ? 0.78 : 0.0);

    if (activeStrength > 0.015) {
      this.nozzlesGroup.visible = true;
      const isNitro = this.nitroEnvelope >= 0.25;

      if (isNitro) {
        this.uniformsOuter.uColorHot.value.setHex(0xd4faff);
        this.uniformsOuter.uColorMid.value.setHex(0x16b8ff);
        this.uniformsOuter.uColorTail.value.setHex(0x1e44ff);
        this.uniformsCore.uColorHot.value.setHex(0xffffff);
        this.uniformsCore.uColorMid.value.setHex(0x9cf2ff);
        this.uniformsCore.uColorTail.value.setHex(0x2888ff);
        this.exhaustLight.color.setHex(0x28b8ff);
        this.groundGlowMat.color.setHex(0x28b8ff);
        this.emberMat.color.setHex(0x7ae8ff);
      } else {
        this.uniformsOuter.uColorHot.value.setHex(0xffe8b0);
        this.uniformsOuter.uColorMid.value.setHex(0xff7818);
        this.uniformsOuter.uColorTail.value.setHex(0xc82208);
        this.uniformsCore.uColorHot.value.setHex(0xffffff);
        this.uniformsCore.uColorMid.value.setHex(0xffbb44);
        this.uniformsCore.uColorTail.value.setHex(0xff4400);
        this.exhaustLight.color.setHex(0xff7722);
        this.groundGlowMat.color.setHex(0xff6618);
        this.emberMat.color.setHex(0xffa040);
      }

      const t = this.uniformsOuter.uTime.value;
      const pulse = 0.88 + 0.16 * Math.sin(t * 58.0) * Math.cos(t * 23.0);
      const lengthMul = (isNitro ? 1.15 + this.nitroEnvelope * 0.68 : 0.62) * pulse;
      const radMul = isNitro ? 1.26 : 0.98;

      this.uniformsOuter.uIntensity.value = activeStrength * (isNitro ? 1.36 : 0.95);
      this.uniformsCore.uIntensity.value = activeStrength * (isNitro ? 1.55 : 1.10);

      for (const n of this.nozzleMeshes) {
        const rx = n.radius * radMul;
        const len = lengthMul * (isNitro ? 1.32 : 0.76);
        n.outer.scale.set(rx, rx, len);
        n.core.scale.set(rx * 0.92, rx * 0.92, len * 0.78);
      }

      const nightBoost = 1.0 + nightFactor * 0.9;
      this.exhaustLight.intensity = activeStrength * (isNitro ? 4.2 : 2.6) * nightBoost * pulse;
      this.groundGlowMat.opacity = activeStrength * (isNitro ? 0.42 : 0.25) * (0.7 + nightFactor * 0.45);
      this.groundGlow.scale.set(0.95 + activeStrength * 0.35, 1, 0.85 + lengthMul * 0.38);

      if (isNitro) {
        this.emberAccum += dt * 78;
        while (this.emberAccum >= 1.0) {
          this.emberAccum -= 1.0;
          const sock = this.activeLayout[Math.floor(Math.random() * this.activeLayout.length)];
          this._spawnEmber(physics, sock, true);
        }
      }
    } else {
      this.nozzlesGroup.visible = false;
      this.exhaustLight.intensity = 0;
      this.groundGlowMat.opacity = 0;
    }

    let dirty = false;
    for (let i = 0; i < this.emberPoolSize; i++) {
      const e = this.embers[i];
      if (!e.active) continue;
      dirty = true;
      e.life += dt;
      const u = e.life / e.maxLife;
      if (u >= 1.0) {
        e.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.emberMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      e.vy += 0.8 * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.z += e.vz * dt;
      const sc = e.scale * (1.0 - u);
      this.dummy.position.set(e.x, e.y, e.z);
      this.dummy.rotation.set(0, e.heading, 0);
      this.dummy.scale.set(sc * 0.9, sc * 0.9, sc * (1.2 + u * 0.8));
      this.dummy.updateMatrix();
      this.emberMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirty) {
      this.emberMesh.instanceMatrix.needsUpdate = true;
    }
  }
}

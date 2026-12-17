import * as THREE from 'three';
import { PAINT_PRESETS } from '../shaders/CarPaintMaterial.js';
import { NitroVFX } from './NitroVFX.js';

export class VehicleController {
  constructor(scene, assets, physics) {
    this.scene = scene;
    this.assets = assets;
    this.physics = physics;

    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.scene.add(this.root);

    this.activeCarId = 'hero_ferrari';
    this.activePaintIndex = 0;
    this.carModels = new Map();
    this.currentRig = null;

    // Restrained headlight beam (active only in twilight)
    this.headlight = this._createHeadlight();
    this.root.add(this.headlight, this.headlight.target);

    // World-grounded contact AO shadow (stays anchored on road under car during jumps!)
    this.contactShadow = this.assets.createContactShadow(2.45, 5.05, 0.03);
    this.contactShadow.userData.skipGTAO = true;
    this.scene.add(this.contactShadow);

    this.taillightBounce = new THREE.PointLight(0xff2228, 0, 6.5, 2.0);
    this.taillightBounce.position.set(0, 0.45, 2.45);
    this.root.add(this.taillightBounce);

    this.nitroVfx = null;

    this.smokePool = [];
    this.smokeIdx = 0;
    this.sparkPool = [];
    this.sparkIdx = 0;
    this.skidMesh = null;
    this.skidIdx = 0;
    this.skidMax = 420;
    this.skidTimer = 0;
    this.dummy = new THREE.Object3D();

    this._prepareCars();
    this._initParticles();
    this.selectCar('hero_ferrari');
  }

  _createHeadlight() {
    const spot = new THREE.SpotLight(0xeef6ff, 0, 88, Math.PI * 0.24, 0.78, 1.5);
    spot.position.set(0, 0.65, -2.05);
    spot.target.position.set(0, 0.08, -32);
    spot.castShadow = false;
    return spot;
  }

  _prepareCars() {
    const PLAYABLE_CAR_IDS = [
      'hero_ferrari',
      'hero_concept',
      'hero_gt',
      'traffic_porsche',
      'traffic_su7_ultra',
      'traffic_su7',
      'traffic_yu7',
      'traffic_sedan',
      'traffic_g63',
      'traffic_wrangler',
      'traffic_m4',
    ];
    for (const id of PLAYABLE_CAR_IDS) {
      const gltf = this.assets.models[id];
      if (!gltf) continue;
      const model = gltf.scene.clone(true);
      model.visible = false;
      this.root.add(model);

      if (id.startsWith('traffic_') && this.assets.sharedCarPaint) {
        model.traverse((obj) => {
          if (!obj.isMesh || !obj.material) return;
          const swap = (m) => (m && !m.map && (m.name || '').includes('TrafficPaint') ? this.assets.sharedCarPaint : m);
          obj.material = Array.isArray(obj.material) ? obj.material.map(swap) : swap(obj.material);
        });
      }

      for (const code of ['FL', 'FR', 'RL', 'RR']) {
        if (!model.getObjectByName(`Hub_${code}`)) {
          const wheelObj = model.getObjectByName(`Wheel_${code}`);
          if (wheelObj && wheelObj.parent) {
            const hub = new THREE.Group();
            hub.name = `Hub_${code}`;
            hub.position.copy(wheelObj.position);
            wheelObj.parent.add(hub);
            wheelObj.position.set(0, 0, 0);
            hub.add(wheelObj);
          }
        }
      }

      const hubs = {
        fl: model.getObjectByName('Hub_FL'),
        fr: model.getObjectByName('Hub_FR'),
        rl: model.getObjectByName('Hub_RL'),
        rr: model.getObjectByName('Hub_RR'),
      };

      const rig = {
        model,
        chassis: model.getObjectByName('Chassis'),
        hubs,
        wheels: {
          fl: model.getObjectByName('Wheel_FL'),
          fr: model.getObjectByName('Wheel_FR'),
          rl: model.getObjectByName('Wheel_RL'),
          rr: model.getObjectByName('Wheel_RR'),
        },
        hubBaseY: {
          fl: hubs.fl?.position.y ?? 0.35,
          fr: hubs.fr?.position.y ?? 0.35,
          rl: hubs.rl?.position.y ?? 0.35,
          rr: hubs.rr?.position.y ?? 0.35,
        },
        brakeMats: [],
        headMats: [],
      };

      model.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          const n = m.name || '';
          if (n.includes('Taillight') || n.includes('BrakeLight')) rig.brakeMats.push(m);
          if (n.includes('Headlight')) rig.headMats.push(m);
        }
      });

      this.carModels.set(id, rig);
    }

    this.nitroVfx = new NitroVFX(this.scene, this.root, this.assets);
  }

  _initParticles() {
    const quadGeo = new THREE.PlaneGeometry(1, 1);

    const smokeMat = new THREE.MeshBasicMaterial({
      map: this.assets.textures.smokePuff,
      color: 0xe6ecf2,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.smokeMesh = new THREE.InstancedMesh(quadGeo, smokeMat, 64);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.userData.skipGTAO = true;
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < 64; i++) {
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
      this.smokePool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        startScale: 0.6,
      });
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.smokeMesh);

    const sparkMat = new THREE.MeshBasicMaterial({
      map: this.assets.textures.flareGlow,
      color: 0xffaa38,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sparkMesh = new THREE.InstancedMesh(quadGeo, sparkMat, 28);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.userData.skipGTAO = true;
    for (let i = 0; i < 28; i++) {
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      this.sparkPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
      });
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.sparkMesh);

    const skidGeo = new THREE.PlaneGeometry(0.28, 0.95);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x0a0b0e,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.skidMax);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.userData.skipGTAO = true;
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.skidMax; i++) {
      this.skidMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);
  }

  selectCar(carId) {
    if (!this.carModels.has(carId)) return;
    this.activeCarId = carId;
    this.physics.setSpec(carId);
    const dims = this.assets?.manifest?.heroCars?.[carId] || this.assets?.manifest?.traffic?.[carId];
    this.activeShadowW = dims?.width ? dims.width + 0.36 : 2.45;
    this.activeShadowL = dims?.length ? dims.length + 0.42 : 5.05;
    for (const [id, rig] of this.carModels.entries()) {
      rig.model.visible = id === carId;
      if (id === carId) this.currentRig = rig;
    }
    this.nitroVfx?.setCar(carId);
  }

  cycleCar() {
    const order = [...this.carModels.keys()];
    if (!order.length) return this.activeCarId;
    const next = order[(order.indexOf(this.activeCarId) + 1) % order.length];
    this.selectCar(next);
    return next;
  }

  setPaint(idx) {
    this.activePaintIndex = ((idx % PAINT_PRESETS.length) + PAINT_PRESETS.length) % PAINT_PRESETS.length;
    const preset = PAINT_PRESETS[this.activePaintIndex];
    this.assets.setPlayerPaint(preset);
    return preset;
  }

  cyclePaint() {
    return this.setPaint(this.activePaintIndex + 1);
  }

  _spawnSmoke(x, y, z, vx, vy, vz) {
    const p = this.smokePool[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokePool.length;
    p.active = true;
    p.x = x;
    p.y = y + 0.16;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = 0.65;
    p.startScale = 0.55;
  }

  _spawnSparks(x, y, z, count = 10) {
    for (let i = 0; i < count; i++) {
      const s = this.sparkPool[this.sparkIdx];
      this.sparkIdx = (this.sparkIdx + 1) % this.sparkPool.length;
      s.active = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = (Math.random() - 0.5) * 12;
      s.vy = 2.2 + Math.random() * 5.2;
      s.vz = (Math.random() - 0.5) * 12;
      s.life = 0;
      s.maxLife = 0.24 + Math.random() * 0.22;
    }
  }

  _stampSkidmark(x, y, z, heading) {
    this.dummy.position.set(x, y + 0.025, z);
    this.dummy.rotation.set(0, heading, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidIdx, this.dummy.matrix);
    this.skidIdx = (this.skidIdx + 1) % this.skidMax;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, nightFactor, cameraQuaternion = null) {
    const p = this.physics;

    // 1. Sync full car root (Chassis + Hubs + Wheels rotate together on slopes & jumps!)
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.set(p.bodyPitch, p.heading, p.bodyRoll);

    // 2. Anchor Contact Shadow cleanly on ground directly under car even mid-jump
    const alt = Math.max(0, p.y - p.groundY);
    this.contactShadow.position.set(p.x, p.groundY + 0.028, p.z);
    this.contactShadow.rotation.set(0, p.heading, 0);
    this.contactShadow.scale.set((this.activeShadowW || 2.45) + alt * 0.14, 1, (this.activeShadowL || 5.05) + alt * 0.18);
    this.contactShadow.material.opacity = 0.80 * Math.exp(-alt * 0.45);

    if (this.currentRig) {
      const rig = this.currentRig;
      if (rig.chassis) {
        // Strictly clamped spring heave/pitch/roll -> chassis NEVER separates from wheels!
        rig.chassis.position.y = p.chassisHeave;
        rig.chassis.rotation.x = p.accelPitch;
        rig.chassis.rotation.z = p.cornerRoll;
      }

      const keys = ['fl', 'fr', 'rl', 'rr'];
      for (let i = 0; i < 4; i++) {
        const k = keys[i];
        const hub = rig.hubs[k];
        const wheel = rig.wheels[k];
        if (hub) {
          hub.position.y = rig.hubBaseY[k] + p.wheelTravel[i];
          if (i < 2) hub.rotation.y = p.steerAngle;
        }
        if (wheel) {
          wheel.rotation.x = p.wheelSpin;
        }
      }

      // Restrained emissive intensity (zero blowout!)
      const brakeGlow = p.braking || p.reversing ? 2.6 : 0.8 + nightFactor * 0.7;
      for (const bm of rig.brakeMats) {
        bm.emissiveIntensity = brakeGlow;
      }
      this.taillightBounce.intensity =
        (p.braking || p.reversing ? 2.2 : 0.8) * Math.max(0, (nightFactor - 0.25) / 0.75);

      const headOn = nightFactor > 0.35;
      this.headlight.intensity = headOn ? 24 * Math.min(1, (nightFactor - 0.35) / 0.5) : 0;
      for (const hm of rig.headMats) {
        hm.emissiveIntensity = headOn ? 2.4 : 0.9;
      }
    }

    // 3. Volumetric Mach-diamond afterburner Nitro & exhaust backfire VFX
    this.nitroVfx?.update(dt, p, nightFactor);

    // 4. Drift Smoke, Skidmarks & Sparks
    const fx = -Math.sin(p.heading);
    const fz = -Math.cos(p.heading);
    const rx = Math.cos(p.heading);
    const rz = -Math.sin(p.heading);
    const rearOffset = p.spec.wheelbase * 0.5;
    const track = p.spec.trackHalf;
    const rlX = p.x - fx * rearOffset - rx * track;
    const rlZ = p.z - fz * rearOffset - rz * track;
    const rrX = p.x - fx * rearOffset + rx * track;
    const rrZ = p.z - fz * rearOffset + rz * track;

    if (!p.isAirborne && (p.isDrifting || p.tireSlip > 0.45) && p.speed > 5) {
      if (Math.random() < 0.7) {
        this._spawnSmoke(rlX, p.y, rlZ, -p.vx * 0.14 + (Math.random() - 0.5) * 1.4, 1.3, -p.vz * 0.14 + (Math.random() - 0.5) * 1.4);
        this._spawnSmoke(rrX, p.y, rrZ, -p.vx * 0.14 + (Math.random() - 0.5) * 1.4, 1.3, -p.vz * 0.14 + (Math.random() - 0.5) * 1.4);
      }
      this.skidTimer += dt;
      if (this.skidTimer > 0.035) {
        this.skidTimer = 0;
        this._stampSkidmark(rlX, p.groundY, rlZ, p.heading);
        this._stampSkidmark(rrX, p.groundY, rrZ, p.heading);
      }
    }

    if (p.lastImpact) {
      this._spawnSparks(p.lastImpact.x, p.lastImpact.y, p.lastImpact.z, 12);
    }
    if (p.lastLanding && p.lastLanding.impactVy > 5.0) {
      this._spawnSmoke(rlX, p.groundY, rlZ, (Math.random() - 0.5) * 3, 1.8, (Math.random() - 0.5) * 3);
      this._spawnSmoke(rrX, p.groundY, rrZ, (Math.random() - 0.5) * 3, 1.8, (Math.random() - 0.5) * 3);
      if (p.lastLanding.impactVy > 9.5) {
        this._spawnSparks(p.x, p.groundY + 0.15, p.z, 8);
      }
    }

    let smokeDirty = false;
    for (let i = 0; i < this.smokePool.length; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      smokeDirty = true;
      s.life += dt;
      const t = s.life / s.maxLife;
      if (t >= 1) {
        s.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const sc = (s.startScale + t * 2.0) * Math.sin(t * Math.PI);
      this.dummy.position.set(s.x, s.y, s.z);
      if (cameraQuaternion) this.dummy.quaternion.copy(cameraQuaternion);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (smokeDirty) this.smokeMesh.instanceMatrix.needsUpdate = true;

    let sparkDirty = false;
    for (let i = 0; i < this.sparkPool.length; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      sparkDirty = true;
      sp.life += dt;
      const t = sp.life / sp.maxLife;
      if (t >= 1) {
        sp.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      sp.vy -= 18 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      const sc = 0.32 * (1 - t);
      this.dummy.position.set(sp.x, sp.y, sp.z);
      if (cameraQuaternion) this.dummy.quaternion.copy(cameraQuaternion);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (sparkDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;
  }
}

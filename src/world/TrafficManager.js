import * as THREE from 'three';
import { AVENUE_COORDS } from './WorldLayout.js';

const STREET_PAINT_HEXES = [
  0xe4e8ef, 0x1c222e, 0x454e5d, 0x15428a, 0x8f1a24,
  0x245448, 0x7a6e60, 0x9aa4b2, 0xc27c24, 0x2c3442,
];

export class TrafficManager {
  constructor(scene, assets, layout) {
    this.scene = scene;
    this.assets = assets;
    this.layout = layout;
    this.vehicles = [];
    this.signalTimer = 0;
    this.signalPhase = 'NS_GREEN';
    this.headBeamMesh = null;
    this.tailGlowMesh = null;
    this._dummy = new THREE.Object3D();
    this._paintPool = STREET_PAINT_HEXES.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          color: hex,
          metalness: 0.68,
          roughness: 0.22,
          envMapIntensity: 1.15,
        })
    );
    this._buildTraffic();
    this._initLightPools();
  }

  _initLightPools() {
    const count = this.vehicles.length;
    if (!count || !this.assets?.textures?.lampPool) return;

    const beamGeo = new THREE.PlaneGeometry(3.8, 12.5);
    beamGeo.rotateX(-Math.PI / 2);
    beamGeo.translate(0, 0, -7.8);
    this.headBeamMat = new THREE.MeshBasicMaterial({
      map: this.assets.textures.lampPool,
      color: 0xdceeff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.headBeamMesh = new THREE.InstancedMesh(beamGeo, this.headBeamMat, count);
    this.headBeamMesh.frustumCulled = false;
    this.headBeamMesh.userData.skipGTAO = true;
    this.scene.add(this.headBeamMesh);

    const tailGeo = new THREE.PlaneGeometry(3.2, 4.6);
    tailGeo.rotateX(-Math.PI / 2);
    tailGeo.translate(0, 0, 3.6);
    this.tailGlowMat = new THREE.MeshBasicMaterial({
      map: this.assets.textures.flareGlow || this.assets.textures.lampPool,
      color: 0xff2228,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.tailGlowMesh = new THREE.InstancedMesh(tailGeo, this.tailGlowMat, count);
    this.tailGlowMesh.frustumCulled = false;
    this.tailGlowMesh.userData.skipGTAO = true;
    this.scene.add(this.tailGlowMesh);
  }

  _buildTraffic() {
    const types = Object.keys(this.assets.manifest.traffic || {}).filter((k) => this.assets.models[k]);
    if (!types.length) return;
    const routes = this.layout.trafficRoutes;

    let vehicleId = 0;
    for (let rIdx = 0; rIdx < routes.length; rIdx++) {
      const route = routes[rIdx];
      const perRoute = route.isHighway ? 6 : 4;
      const segCount = route.pts.length;

      for (let k = 0; k < perRoute; k++) {
        const typeKey = types[vehicleId % types.length];
        const dims = this.assets.manifest.traffic[typeKey] || { width: 2.0, length: 4.7 };
        const paintMat = this._paintPool[vehicleId % this._paintPool.length];
        vehicleId++;
        const template = this.assets.models[`${typeKey}_lod`] || this.assets.models[typeKey];
        if (!template) continue;

        const mesh = template.scene.clone(true);
        mesh.userData.skipGTAO = true;
        const wheels = [];
        const headMats = [];
        const tailMats = [];
        const shadowMeshes = [];

        mesh.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = false;
            o.receiveShadow = true;
            shadowMeshes.push(o);
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            const outMats = mats.map((m) => {
              if (!m) return m;
              const n = m.name || '';
              if (n.includes('TrafficPaint') && !m.map) {
                return paintMat;
              }
              if (n.includes('Headlight')) {
                const hm = m.clone();
                headMats.push(hm);
                return hm;
              }
              if (n.includes('Taillight') || n.includes('BrakeLight')) {
                const tm = m.clone();
                tailMats.push(tm);
                return tm;
              }
              return m;
            });
            o.material = Array.isArray(o.material) ? outMats : outMats[0];
          }
        });

        mesh.updateMatrixWorld(true);
        const box = new THREE.Box3();
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        for (const wn of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
          const wObj = mesh.getObjectByName(wn);
          if (!wObj) continue;
          box.setFromObject(wObj);
          box.getSize(size);
          box.getCenter(center);
          const localDy = Math.abs(center.y - wObj.position.y);
          const localDz = Math.abs(center.z - wObj.position.z);
          if (
            size.y >= 0.45 &&
            size.y <= 1.05 &&
            Math.abs(size.y - size.z) <= 0.12 &&
            size.x <= 0.52 &&
            localDy <= 0.06 &&
            localDz <= 0.06
          ) {
            wheels.push(wObj);
          }
        }

        const segIdx = Math.floor((k / perRoute) * segCount) % segCount;
        const p0 = route.pts[segIdx];
        const p1 = route.pts[(segIdx + 1) % segCount];
        const heading = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));

        mesh.position.set(p0.x, route.y, p0.z);
        mesh.rotation.y = heading;
        const aoLen = (dims.length || 4.7) * 1.05;
        const aoW = (dims.width || 2.1) * 1.12;
        const shadow = this.assets.createContactShadow(aoW, aoLen, 0.025);
        shadow.userData.skipGTAO = true;
        mesh.add(shadow);
        this.scene.add(mesh);

        this.vehicles.push({
          mesh,
          wheels,
          shadowMeshes,
          castsShadow: false,
          headMats,
          tailMats,
          route,
          segIdx,
          t: (k / perRoute) % 0.85,
          x: p0.x,
          y: route.y,
          z: p0.z,
          heading,
          speed: route.speed * (0.88 + (vehicleId % 4) * 0.06),
          maxSpeed: route.speed * (0.88 + (vehicleId % 4) * 0.06),
          wheelAngle: 0,
          knockVx: 0,
          knockVz: 0,
          halfW: Math.min(1.22, (dims.width || 2.1) * 0.48),
          halfL: Math.min(2.6, (dims.length || 4.7) * 0.48),
          wheelRadius: Math.max(0.32, dims.wheelRadius || 0.36),
        });
      }
    }
  }

  _shouldStopForSignal(v, p0, p1) {
    if (v.route.isHighway) return false;
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const movingNS = Math.abs(dz) > Math.abs(dx);
    const phase = this.signalPhase;

    const redForMe = movingNS
      ? phase === 'EW_GREEN' || phase === 'EW_YELLOW' || phase === 'NS_YELLOW'
      : phase === 'NS_GREEN' || phase === 'NS_YELLOW' || phase === 'EW_YELLOW';
    if (!redForMe) return false;

    const dirX = Math.sign(dx);
    const dirZ = Math.sign(dz);
    for (const inter of AVENUE_COORDS) {
      if (Math.abs(inter) > 180) continue;
      if (movingNS) {
        const dist = (inter - v.z) * dirZ;
        if (dist > 14 && dist < 24) return true;
      } else {
        const dist = (inter - v.x) * dirX;
        if (dist > 14 && dist < 24) return true;
      }
    }
    return false;
  }

  update(dt, playerState, nightFactor = 0.2) {
    this.signalTimer = (this.signalTimer + dt) % 18.0;
    if (this.signalTimer < 7.5) this.signalPhase = 'NS_GREEN';
    else if (this.signalTimer < 9.0) this.signalPhase = 'NS_YELLOW';
    else if (this.signalTimer < 16.5) this.signalPhase = 'EW_GREEN';
    else this.signalPhase = 'EW_YELLOW';

    const fwdX = (h) => -Math.sin(h);
    const fwdZ = (h) => -Math.cos(h);

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const pts = v.route.pts;
      const p0 = pts[v.segIdx];
      const p1 = pts[(v.segIdx + 1) % pts.length];
      const segDx = p1.x - p0.x;
      const segDz = p1.z - p0.z;
      const segLen = Math.hypot(segDx, segDz) || 1;

      let desiredSpeed = v.maxSpeed;
      let forceStop = this._shouldStopForSignal(v, p0, p1);
      const fx = fwdX(v.heading);
      const fz = fwdZ(v.heading);

      if (playerState && Math.abs(playerState.y - v.y) < 3.0) {
        const pdx = playerState.x - v.x;
        const pdz = playerState.z - v.z;
        const fwdDist = pdx * fx + pdz * fz;
        const latDist = Math.abs(pdx * fz - pdz * fx);
        if (fwdDist > 0 && fwdDist < 14.5 && latDist < 3.1) {
          forceStop = true;
        }
      }

      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const o = this.vehicles[j];
        if (Math.abs(o.y - v.y) > 2.5) continue;
        const odx = o.x - v.x;
        const odz = o.z - v.z;
        const fwdDist = odx * fx + odz * fz;
        const latDist = Math.abs(odx * fz - odz * fx);
        if (fwdDist > -1.0 && fwdDist < 13.5 && latDist < 4.8) {
          const ofx = fwdX(o.heading);
          const ofz = fwdZ(o.heading);
          const alignment = fx * ofx + fz * ofz;
          // Cross-traffic intersection guard + same-lane minimum tail-to-nose clearance
          if (alignment < 0.35 && fwdDist > 0 && fwdDist < 13.5 && latDist < 4.6) {
            forceStop = true;
            break;
          }
          if (alignment >= 0.35 && latDist < 2.6) {
            if (fwdDist < 9.5) {
              forceStop = true;
              break;
            }
            if (fwdDist < 24.0) {
              desiredSpeed = Math.min(desiredSpeed, o.speed * ((fwdDist - 8.0) / 16.0));
            }
          }
        }
      }

      const targetSpeed = forceStop ? 0 : Math.max(0, desiredSpeed);
      const accel = forceStop ? 28.0 : targetSpeed < v.speed ? 16.0 : 6.5;
      v.speed += Math.sign(targetSpeed - v.speed) * Math.min(Math.abs(targetSpeed - v.speed), accel * dt);

      let remDist = Math.max(0, v.speed * dt);
      for (let hop = 0; hop < pts.length && remDist > 1e-4; hop++) {
        const aP = pts[v.segIdx];
        const bP = pts[(v.segIdx + 1) % pts.length];
        const curLen = Math.max(0.25, Math.hypot(bP.x - aP.x, bP.z - aP.z));
        const distToEnd = Math.max(0, (1.0 - v.t) * curLen);
        if (remDist < distToEnd) {
          v.t += remDist / curLen;
          remDist = 0;
        } else {
          remDist -= distToEnd;
          v.t = 0;
          v.segIdx = (v.segIdx + 1) % pts.length;
        }
      }

      const curP0 = pts[v.segIdx];
      const curP1 = pts[(v.segIdx + 1) % pts.length];
      const tx = curP0.x + (curP1.x - curP0.x) * v.t;
      const tz = curP0.z + (curP1.z - curP0.z) * v.t;

      v.knockVx *= Math.pow(0.05, dt);
      v.knockVz *= Math.pow(0.05, dt);
      v.x = tx + v.knockVx * dt * 2.0;
      v.z = tz + v.knockVz * dt * 2.0;

      const targetHeading = Math.atan2(-(curP1.x - curP0.x), -(curP1.z - curP0.z));
      let dH = targetHeading - v.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      v.heading += dH * Math.min(1, dt * 6.0);

      v.mesh.position.set(v.x, v.y, v.z);
      v.mesh.rotation.y = v.heading;
      const dist2 = playerState ? (v.x - playerState.x) ** 2 + (v.z - playerState.z) ** 2 : 0;
      const inRange = !playerState || dist2 < 210 * 210;
      v.mesh.visible = inRange;

      if (inRange) {
        const wantShadow = !playerState || dist2 < 72 * 72;
        if (wantShadow !== v.castsShadow) {
          v.castsShadow = wantShadow;
          for (let s = 0; s < v.shadowMeshes.length; s++) {
            v.shadowMeshes[s].castShadow = wantShadow;
          }
        }
        v.wheelAngle -= (v.speed * dt) / (v.wheelRadius || 0.36);
        for (const w of v.wheels) {
          w.rotation.x = v.wheelAngle;
        }

        const hGlow = nightFactor > 0.30 ? 0.5 + nightFactor * 1.4 : 0.25;
        const tGlow = nightFactor > 0.25 ? (forceStop ? 1.4 : 0.6) + nightFactor * 1.1 : forceStop ? 0.85 : 0.35;
        for (const hm of v.headMats) hm.emissiveIntensity = hGlow;
        for (const tm of v.tailMats) tm.emissiveIntensity = tGlow;
      }

      if (this.headBeamMesh && this.tailGlowMesh) {
        if (inRange) {
          this._dummy.position.set(v.x, v.y + 0.032, v.z);
          this._dummy.rotation.set(0, v.heading, 0);
          this._dummy.scale.set(1, 1, 1);
        } else {
          this._dummy.scale.set(0, 0, 0);
        }
        this._dummy.updateMatrix();
        this.headBeamMesh.setMatrixAt(i, this._dummy.matrix);
        this.tailGlowMesh.setMatrixAt(i, this._dummy.matrix);
      }
    }

    if (this.headBeamMat && this.tailGlowMat) {
      const nW = nightFactor > 0.28 ? Math.min(1, (nightFactor - 0.28) / 0.55) : 0;
      this.headBeamMat.opacity = nW * 0.26;
      this.tailGlowMat.opacity = nW * 0.22;
      if (this.headBeamMesh) this.headBeamMesh.instanceMatrix.needsUpdate = true;
      if (this.tailGlowMesh) this.tailGlowMesh.instanceMatrix.needsUpdate = true;
    }
  }

  resolveCarCollisions(carX, carY, carZ, carRadius = 1.15) {
    let outX = carX;
    let outZ = carZ;
    let hit = false;
    let nx = 0;
    let nz = 0;

    for (const v of this.vehicles) {
      if (Math.abs(carY - v.y) > 2.4) continue;
      const dx = outX - v.x;
      const dz = outZ - v.z;
      // Car heading -Z forward: fx = -sin(h), fz = -cos(h); rx = cos(h), rz = -sin(h)
      const fx = -Math.sin(v.heading);
      const fz = -Math.cos(v.heading);
      const rx = Math.cos(v.heading);
      const rz = -Math.sin(v.heading);

      const localX = dx * rx + dz * rz;
      const localZ = dx * fx + dz * fz;
      const extX = v.halfW + carRadius * 0.72;
      const extZ = v.halfL + carRadius * 0.85;

      if (Math.abs(localX) < extX && Math.abs(localZ) < extZ) {
        const penX = extX - Math.abs(localX);
        const penZ = extZ - Math.abs(localZ);
        let lnx = 0;
        let lnz = 0;
        let push = 0;
        if (penX < penZ) {
          lnx = localX >= 0 ? 1 : -1;
          push = penX;
        } else {
          lnz = localZ >= 0 ? 1 : -1;
          push = penZ;
        }
        nx = rx * lnx + fx * lnz;
        nz = rz * lnx + fz * lnz;
        outX += nx * push * 0.76;
        outZ += nz * push * 0.76;
        v.knockVx -= nx * 5.0;
        v.knockVz -= nz * 5.0;
        v.speed *= 0.35;
        hit = true;
      }
    }
    return { x: outX, z: outZ, hit, nx, nz };
  }
}

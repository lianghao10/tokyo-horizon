import * as THREE from 'three';
import { createCarPaintMaterial } from '../shaders/CarPaintMaterial.js';

const RIVAL_SPECS = [
  { name: '雷克萨斯 APEX', carId: 'hero_concept', paint: { hex: 0x1652b8 }, pace: 0.98 },
  { name: '蛮牛 V12', carId: 'hero_gt', paint: { hex: 0xc88a14 }, pace: 1.03 },
  { name: '跃马 458', carId: 'hero_ferrari', paint: { hex: 0xd8dde6 }, pace: 0.94 },
];

export class RaceAI {
  constructor(scene, assets, layout) {
    this.scene = scene;
    this.assets = assets;
    this.layout = layout;
    this.rivals = [];
    this.active = false;
    this.frozen = true;
    this.spline = null;
    this.isCircuit = true;
    this.totalLaps = 1;
    this._buildRivals();
  }

  _buildRivals() {
    for (let i = 0; i < RIVAL_SPECS.length; i++) {
      const spec = RIVAL_SPECS[i];
      const gltf = this.assets.models[spec.carId];
      if (!gltf) continue;

      const mesh = gltf.scene.clone(true);
      const paintMat = createCarPaintMaterial(spec.paint);
      const wheels = [];
      const frontHubs = [];
      let chassis = null;

      mesh.traverse((o) => {
        if (o.name === 'Chassis') chassis = o;
        if (o.name === 'Hub_FL' || o.name === 'Hub_FR') frontHubs.push(o);
        if (o.isMesh) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const replaced = mats.map((m) => (m?.name === 'CarPaint' ? paintMat : m));
          o.material = Array.isArray(o.material) ? replaced : replaced[0];
        }
      });
      for (const wn of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
        const wObj = mesh.getObjectByName(wn);
        if (wObj) wheels.push(wObj);
      }

      mesh.add(this.assets.createContactShadow(2.45, 5.05, 0.025));
      mesh.visible = false;
      this.scene.add(mesh);
      this.rivals.push({
        name: spec.name,
        mesh,
        chassis,
        wheels,
        frontHubs,
        pace: spec.pace,
        laneOffset: (i - 1) * 3.4,
        x: 0,
        y: 0,
        z: 0,
        heading: 0,
        speed: 0,
        wheelSpin: 0,
        splineT: 0,
        lap: 1,
        progress: 0,
        finished: false,
        finishTime: 0,
      });
    }
  }

  startEvent(event, startGrid) {
    const pts = event.checkpoints.map((c) => new THREE.Vector3(c.x, c.y, c.z));
    this.isCircuit = event.type === 'circuit';
    this.totalLaps = event.laps || 1;

    pts.unshift(new THREE.Vector3(event.gatePos.x, event.gatePos.y, event.gatePos.z));
    this.spline = new THREE.CatmullRomCurve3(pts, this.isCircuit, 'centripetal', 0.35);
    this.splineLen = this.spline.getLength();
    this.active = true;
    this.frozen = true;

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const slot = startGrid[i] || {
        x: event.gatePos.x,
        y: event.gatePos.y,
        z: event.gatePos.z,
        heading: event.gatePos.heading,
      };
      r.x = slot.x;
      r.y = slot.y;
      r.z = slot.z;
      r.heading = slot.heading;
      r.speed = 0;
      r.splineT = 0.004;
      r.lap = 1;
      r.progress = 0;
      r.finished = false;
      r.finishTime = 0;
      r.mesh.visible = true;
      r.mesh.position.set(r.x, r.y, r.z);
      r.mesh.rotation.y = r.heading;
    }
  }

  stopEvent() {
    this.active = false;
    for (const r of this.rivals) {
      r.mesh.visible = false;
    }
  }

  update(dt, playerProgress, elapsedRaceTime) {
    if (!this.active || !this.spline) return;

    const tmpPt = new THREE.Vector3();
    const tmpTan = new THREE.Vector3();
    const aheadTan = new THREE.Vector3();

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      if (this.frozen) continue;

      if (!r.finished) {
        const lookT = this.isCircuit ? (r.splineT + 0.035) % 1.0 : Math.min(1.0, r.splineT + 0.035);
        this.spline.getTangentAt(this.isCircuit ? r.splineT % 1 : Math.min(1, r.splineT), tmpTan);
        this.spline.getTangentAt(lookT, aheadTan);
        const turnDot = Math.max(-1, Math.min(1, tmpTan.dot(aheadTan)));
        const cornerAngle = Math.acos(turnDot);

        const baseTop = cornerAngle > 0.35 ? 28 : cornerAngle > 0.16 ? 46 : 74;
        const gap = playerProgress - r.progress;
        const rubberBand = Math.max(0.84, Math.min(1.16, 1.0 + gap * 1.4));
        const targetSpeed = baseTop * r.pace * rubberBand;

        const accel = targetSpeed > r.speed ? 14.0 : 22.0;
        r.speed += Math.sign(targetSpeed - r.speed) * Math.min(Math.abs(targetSpeed - r.speed), accel * dt);

        const dtSpline = (r.speed * dt) / Math.max(10, this.splineLen);
        r.splineT += dtSpline;

        if (this.isCircuit) {
          if (r.splineT >= 1.0) {
            r.splineT -= 1.0;
            r.lap += 1;
            if (r.lap > this.totalLaps) {
              r.finished = true;
              r.finishTime = elapsedRaceTime;
            }
          }
          r.progress = r.lap - 1 + r.splineT;
        } else {
          if (r.splineT >= 0.995) {
            r.splineT = 0.995;
            r.finished = true;
            r.finishTime = elapsedRaceTime;
          }
          r.progress = r.splineT;
        }

        const evalT = this.isCircuit ? r.splineT % 1 : Math.min(0.998, r.splineT);
        this.spline.getPointAt(evalT, tmpPt);
        this.spline.getTangentAt(evalT, tmpTan);

        const rightX = -tmpTan.z;
        const rightZ = tmpTan.x;
        const lenR = Math.hypot(rightX, rightZ) || 1;
        const targetX = tmpPt.x + (rightX / lenR) * r.laneOffset;
        const targetZ = tmpPt.z + (rightZ / lenR) * r.laneOffset;

        r.x += (targetX - r.x) * Math.min(1, dt * 8);
        r.z += (targetZ - r.z) * Math.min(1, dt * 8);
        const surf = this.layout.getSurfaceInfo(r.x, r.z, tmpPt.y);
        r.y += (surf.y - r.y) * Math.min(1, dt * 14);

        const targetHeading = Math.atan2(-tmpTan.x, -tmpTan.z);
        let dh = targetHeading - r.heading;
        while (dh > Math.PI) dh -= Math.PI * 2;
        while (dh < -Math.PI) dh += Math.PI * 2;
        r.heading += dh * Math.min(1, dt * 9);

        if (r.chassis) {
          r.chassis.rotation.z = Math.max(-0.04, Math.min(0.04, -dh * 0.45));
        }
        for (const fh of r.frontHubs) {
          fh.rotation.y = Math.max(-0.35, Math.min(0.35, dh * 0.8));
        }
      } else {
        r.speed *= Math.pow(0.25, dt);
      }

      r.wheelSpin -= (r.speed * dt) / 0.35;
      for (const w of r.wheels) w.rotation.x = r.wheelSpin;
      r.mesh.position.set(r.x, r.y, r.z);
      r.mesh.rotation.y = r.heading;
    }
  }

  resolveCollisions(carX, carY, carZ, radius = 1.2) {
    if (!this.active) return { x: carX, z: carZ, hit: false, nx: 0, nz: 0 };
    let outX = carX;
    let outZ = carZ;
    let hit = false;
    let nx = 0;
    let nz = 0;
    for (const r of this.rivals) {
      if (Math.abs(carY - r.y) > 2.5) continue;
      const dx = outX - r.x;
      const dz = outZ - r.z;
      const minD = radius + 1.2;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 1e-5) {
        const d = Math.sqrt(d2);
        nx = dx / d;
        nz = dz / d;
        outX += nx * (minD - d) * 0.65;
        outZ += nz * (minD - d) * 0.65;
        hit = true;
      }
    }
    return { x: outX, z: outZ, hit, nx, nz };
  }
}

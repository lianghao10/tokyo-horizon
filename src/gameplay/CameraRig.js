import * as THREE from 'three';

export const CAMERA_MODES = [
  { id: 'chase_close', label: '近距追尾视角', dist: 5.8, height: 2.12, lookAhead: 6.2, baseFov: 54 },
  { id: 'chase_far', label: '远距追尾视角', dist: 8.2, height: 2.85, lookAhead: 7.5, baseFov: 56 },
  { id: 'hood', label: '引擎盖视角', dist: -0.30, height: 1.16, lookAhead: 16.0, baseFov: 60 },
  { id: 'bumper', label: '前保险杠视角', dist: -2.18, height: 0.62, lookAhead: 20.0, baseFov: 64 },
  { id: 'orbit', label: '电影环绕视角', dist: 6.4, height: 1.95, lookAhead: 0.0, baseFov: 48 },
];

export class CameraRig {
  constructor(camera, layout) {
    this.camera = camera;
    this.layout = layout;
    this.modeIndex = 0;
    this.isTitleShowcase = true;

    this.pos = new THREE.Vector3(0, 3.2, 33);
    this.lookAt = new THREE.Vector3(0, 1.0, 20);
    this.orbitAngle = 0.56;
    this.shake = 0;
    this.shakePhase = 0;
    this.currentFov = 50;
    this.smoothedVelAngle = 0;
  }

  get activeMode() {
    return CAMERA_MODES[this.modeIndex];
  }

  setTitleShowcase(active) {
    this.isTitleShowcase = active;
    if (!active && this.modeIndex === 4) {
      this.modeIndex = 0;
    }
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return this.activeMode;
  }

  snapBehind(physics) {
    const fx = -Math.sin(physics.heading);
    const fz = -Math.cos(physics.heading);
    const m = this.activeMode;
    this.pos.set(
      physics.x - fx * m.dist,
      physics.y + m.height,
      physics.z - fz * m.dist
    );
    this.lookAt.set(
      physics.x + fx * m.lookAhead,
      physics.y + 0.9,
      physics.z + fz * m.lookAhead
    );
    this.smoothedVelAngle = physics.heading;
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookAt);
  }

  update(dt, physics) {
    if (physics.lastImpact) {
      this.shake = Math.min(0.24, this.shake + physics.lastImpact.speed * 0.009);
    }
    this.shake *= Math.exp(-9.0 * dt);
    if (this.shake > 0.002) {
      this.shakePhase += dt * 32;
    }

    if (this.isTitleShowcase || this.activeMode.id === 'orbit') {
      this.orbitAngle += dt * 0.22;
      const rad = 6.7;
      const ox = physics.x + Math.sin(this.orbitAngle) * rad;
      const oz = physics.z + Math.cos(this.orbitAngle) * rad;
      const oy = physics.y + 1.46 + Math.sin(this.orbitAngle * 1.6) * 0.22;

      const safe = this.layout.resolveWorldCollisions(ox, physics.y, oz, 0.7);
      this.pos.lerp(new THREE.Vector3(safe.x, oy, safe.z), Math.min(1, dt * 6));
      const camToCarX = physics.x - this.pos.x;
      const camToCarZ = physics.z - this.pos.z;
      const len = Math.hypot(camToCarX, camToCarZ) || 1;
      const leftX = camToCarZ / len;
      const leftZ = -camToCarX / len;
      const offsetShift = this.isTitleShowcase ? 1.85 : 0.0;
      this.lookAt.lerp(
        new THREE.Vector3(
          physics.x + leftX * offsetShift,
          physics.y + 0.72,
          physics.z + leftZ * offsetShift
        ),
        Math.min(1, dt * 8)
      );

      this.currentFov += (46 - this.currentFov) * Math.min(1, dt * 5);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.lookAt);
      return;
    }

    const mode = this.activeMode;
    const fx = -Math.sin(physics.heading);
    const fz = -Math.cos(physics.heading);

    if (mode.id === 'hood' || mode.id === 'bumper') {
      this.pos.set(
        physics.x + fx * (-mode.dist),
        physics.y + mode.height + physics.chassisHeave * 0.5,
        physics.z + fz * (-mode.dist)
      );
      this.lookAt.set(
        physics.x + fx * mode.lookAhead,
        physics.y + mode.height - 0.12 + Math.sin(physics.bodyPitch) * mode.lookAhead * 0.4,
        physics.z + fz * mode.lookAhead
      );
    } else {
      let targetAngle = physics.heading;
      if (physics.vFwd > 6.0 && physics.speed > 6.0) {
        const velHeading = Math.atan2(-physics.vx, -physics.vz);
        let diff = velHeading - physics.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        targetAngle = physics.heading + diff * 0.42;
      }

      let aDiff = targetAngle - this.smoothedVelAngle;
      while (aDiff > Math.PI) aDiff -= Math.PI * 2;
      while (aDiff < -Math.PI) aDiff += Math.PI * 2;
      this.smoothedVelAngle += aDiff * Math.min(1, dt * 6.8);

      const cfx = -Math.sin(this.smoothedVelAngle);
      const cfz = -Math.cos(this.smoothedVelAngle);
      const nitroPull = physics.nitroActive ? 0.36 : 0.0;

      let wantX = physics.x - cfx * (mode.dist + nitroPull);
      let wantY = Math.max(physics.groundY + 0.9, physics.y + mode.height);
      let wantZ = physics.z - cfz * (mode.dist + nitroPull);

      for (const t of [0.55, 0.85, 1.0]) {
        const tx = physics.x + (wantX - physics.x) * t;
        const tz = physics.z + (wantZ - physics.z) * t;
        const col = this.layout.resolveWorldCollisions(tx, physics.y, tz, 0.75);
        if (col.hit) {
          wantX = col.x;
          wantZ = col.z;
          wantY += 0.35;
          break;
        }
      }

      const posAlpha = 1 - Math.exp(-18.0 * dt);
      const yAlpha = 1 - Math.exp(-14.0 * dt);
      this.pos.x += (wantX - this.pos.x) * posAlpha;
      this.pos.y += (wantY - this.pos.y) * yAlpha;
      this.pos.z += (wantZ - this.pos.z) * posAlpha;

      const wantLookX = physics.x + fx * mode.lookAhead;
      const wantLookY = physics.y + 0.90;
      const wantLookZ = physics.z + fz * mode.lookAhead;
      const lookAlpha = 1 - Math.exp(-24.0 * dt);
      this.lookAt.x += (wantLookX - this.lookAt.x) * lookAlpha;
      this.lookAt.y += (wantLookY - this.lookAt.y) * lookAlpha;
      this.lookAt.z += (wantLookZ - this.lookAt.z) * lookAlpha;
    }

    const speedRatio = Math.min(1, physics.speed / 92);
    const targetFov = mode.baseFov + speedRatio * 6.0 + (physics.nitroActive ? 3.5 : 0);
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-7.5 * dt));
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();

    // Smooth low-frequency collision impact wave only (zero high-frequency random jitter / blur!)
    const jx = this.shake > 0.002 ? Math.sin(this.shakePhase) * this.shake * 0.28 : 0;
    const jy = this.shake > 0.002 ? Math.cos(this.shakePhase * 0.75) * this.shake * 0.20 : 0;
    this.camera.position.set(this.pos.x + jx, this.pos.y + jy, this.pos.z);
    this.camera.lookAt(this.lookAt);
  }
}

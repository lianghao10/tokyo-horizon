export const CAR_CATALOG = [
  {
    id: 'hero_ferrari',
    name: '法拉利 458 ITALIA',
    subtitle: '4.5L 自然吸气 V8 • 后轮驱动',
    drive: 'RWD',
    mass: 1485,
    power: 670,
    topSpeedMs: 92,
    grip: 1.18,
    driftSlipFactor: 1.08,
    redline: 9000,
    idleRpm: 1050,
    gearRatios: [3.55, 2.32, 1.66, 1.24, 0.96, 0.77],
    finalDrive: 3.7,
    wheelRadius: 0.358,
    wheelbase: 2.648,
    trackHalf: 0.829,
    audioProfile: 'v10',
  },
  {
    id: 'hero_concept',
    name: '极光 CONCEPT GT',
    subtitle: '双电机混动超跑 • 全时四驱',
    drive: 'AWD',
    mass: 1560,
    power: 760,
    topSpeedMs: 95,
    grip: 1.22,
    driftSlipFactor: 0.94,
    redline: 8200,
    idleRpm: 900,
    gearRatios: [3.60, 2.35, 1.64, 1.22, 0.95, 0.76],
    finalDrive: 3.6,
    wheelRadius: 0.406,
    wheelbase: 2.967,
    trackHalf: 1.035,
    audioProfile: 'v6tt',
  },
  {
    id: 'hero_gt',
    name: '兰博基尼 AVENTADOR',
    subtitle: '6.5L 自然吸气 V12 • 全时四驱',
    drive: 'AWD',
    mass: 1575,
    power: 820,
    topSpeedMs: 98,
    grip: 1.20,
    driftSlipFactor: 0.98,
    redline: 8500,
    idleRpm: 1000,
    gearRatios: [3.45, 2.24, 1.59, 1.19, 0.93, 0.74],
    finalDrive: 3.55,
    wheelRadius: 0.346,
    wheelbase: 2.712,
    trackHalf: 0.868,
    audioProfile: 'v10',
  },
];

export function applyCarManifest(manifest) {
  const specs = {
    ...(manifest?.traffic || {}),
    ...(manifest?.heroCars || {}),
  };
  for (const c of CAR_CATALOG) {
    const m = specs[c.id];
    if (!m) continue;
    c.wheelRadius = m.wheelRadius || c.wheelRadius;
    c.wheelbase = m.wheelbase || c.wheelbase;
    c.trackHalf = m.trackHalf || c.trackHalf;
  }
}

CAR_CATALOG.push(
  {
    id: 'traffic_porsche',
    name: '保时捷 918 SPYDER',
    subtitle: '4.6L V8 混动 • 全轮驱动',
    drive: 'AWD',
    mass: 1640,
    power: 760,
    topSpeedMs: 96,
    grip: 1.24,
    driftSlipFactor: 1.02,
    redline: 9150,
    idleRpm: 1000,
    gearRatios: [3.62, 2.38, 1.72, 1.3, 1.02, 0.82],
    finalDrive: 3.65,
    wheelRadius: 0.36,
    wheelbase: 2.73,
    trackHalf: 0.86,
    audioProfile: 'v10',
  },
  {
    id: 'traffic_su7_ultra',
    name: '小米 SU7 ULTRA',
    subtitle: '三电机 1548PS 赛道版 • 全轮驱动',
    drive: 'AWD',
    mass: 2180,
    power: 980,
    topSpeedMs: 99,
    grip: 1.21,
    driftSlipFactor: 1.04,
    redline: 9500,
    idleRpm: 800,
    gearRatios: [3.85, 2.45, 1.75, 1.32, 1.04, 0.84],
    finalDrive: 3.72,
    wheelRadius: 0.35,
    wheelbase: 3.0,
    trackHalf: 0.88,
    audioProfile: 'concept',
  },
  {
    id: 'traffic_su7',
    name: '小米 SU7 MAX',
    subtitle: '双电机四驱性能版 • 800V 平台',
    drive: 'AWD',
    mass: 2050,
    power: 635,
    topSpeedMs: 84,
    grip: 1.15,
    driftSlipFactor: 1.08,
    redline: 8200,
    idleRpm: 800,
    gearRatios: [3.55, 2.3, 1.66, 1.26, 0.99, 0.8],
    finalDrive: 3.65,
    wheelRadius: 0.36,
    wheelbase: 3.0,
    trackHalf: 0.87,
    audioProfile: 'concept',
  },
  {
    id: 'traffic_yu7',
    name: '小米 YU7 MAX',
    subtitle: '高性能纯电豪华 SUV • 全轮驱动',
    drive: 'AWD',
    mass: 2290,
    power: 620,
    topSpeedMs: 81,
    grip: 1.12,
    driftSlipFactor: 1.06,
    redline: 8000,
    idleRpm: 800,
    gearRatios: [3.48, 2.26, 1.64, 1.25, 0.98, 0.79],
    finalDrive: 3.75,
    wheelRadius: 0.38,
    wheelbase: 3.0,
    trackHalf: 0.87,
    audioProfile: 'concept',
  },
  {
    id: 'traffic_sedan',
    name: '宝马 M2 COUPE',
    subtitle: '3.0L 直列六缸双涡轮 • 后轮驱动',
    drive: 'RWD',
    mass: 1620,
    power: 510,
    topSpeedMs: 82,
    grip: 1.14,
    driftSlipFactor: 1.16,
    redline: 7600,
    idleRpm: 900,
    gearRatios: [3.68, 2.38, 1.7, 1.28, 1.0, 0.8],
    finalDrive: 3.55,
    wheelRadius: 0.35,
    wheelbase: 2.75,
    trackHalf: 0.85,
    audioProfile: 'v10',
  },
  {
    id: 'traffic_g63',
    name: '奔驰 AMG G63',
    subtitle: '4.0L V8 双涡轮 • 硬派全轮驱动',
    drive: 'AWD',
    mass: 2480,
    power: 585,
    topSpeedMs: 76,
    grip: 1.06,
    driftSlipFactor: 1.05,
    redline: 7000,
    idleRpm: 850,
    gearRatios: [3.95, 2.52, 1.78, 1.32, 1.02, 0.82],
    finalDrive: 4.1,
    wheelRadius: 0.39,
    wheelbase: 2.89,
    trackHalf: 0.88,
    audioProfile: 'gt',
  },
  {
    id: 'traffic_wrangler',
    name: 'JEEP 牧马人 392',
    subtitle: '6.4L HEMI V8 • 全地形四驱',
    drive: 'AWD',
    mass: 2310,
    power: 470,
    topSpeedMs: 70,
    grip: 1.03,
    driftSlipFactor: 1.04,
    redline: 6400,
    idleRpm: 820,
    gearRatios: [4.1, 2.6, 1.82, 1.34, 1.03, 0.83],
    finalDrive: 4.15,
    wheelRadius: 0.42,
    wheelbase: 3.0,
    trackHalf: 0.82,
    audioProfile: 'gt',
  },
  {
    id: 'traffic_m4',
    name: '宝马 M4 COMPETITION',
    subtitle: '3.0L 双涡轮直列六缸 • 后轮驱动',
    drive: 'RWD',
    mass: 1725,
    power: 550,
    topSpeedMs: 88,
    grip: 1.18,
    driftSlipFactor: 1.14,
    redline: 7400,
    idleRpm: 900,
    gearRatios: [3.68, 2.38, 1.7, 1.28, 1.0, 0.8],
    finalDrive: 3.46,
    wheelRadius: 0.36,
    wheelbase: 2.86,
    trackHalf: 0.85,
    audioProfile: 'v10',
  }
);

export class VehiclePhysics {
  constructor(layout) {
    this.layout = layout;
    this.spec = CAR_CATALOG[0];

    // World position & velocity (-Z forward at heading = 0)
    this.x = 0;
    this.y = 0;
    this.z = 26;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.heading = 0;
    this.yawRate = 0;

    // Ground & jump state
    this.groundY = 0;
    this.isAirborne = false;
    this._surfVy = 0;
    this._launchPos = null;
    this.lastLanding = null; // { impactVy, jumpDist }

    // Smoothed vehicle orientation on slopes & jumps
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.groundNormal = { x: 0, y: 1, z: 0 };

    // Strictly clamped local suspension springs (wheels NEVER detach from arches)
    this.wheelTravel = [0, 0, 0, 0];
    this.chassisHeave = 0;
    this.heaveVel = 0;
    this.accelPitch = 0;
    this.cornerRoll = 0;

    // Kinematics & telemetry
    this.speed = 0;
    this.speedKmh = 0;
    this.vFwd = 0;
    this.vRight = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.gear = 1;
    this.manualMode = false;
    this.rpm = 1050;
    this.nitro = 1.0;
    this.nitroActive = false;

    this.isDrifting = false;
    this.driftAngleDeg = 0;
    this.tireSlip = 0;
    this.braking = false;
    this.reversing = false;
    this.justShifted = false;
    this.throttleLiftTurbo = false;
    this.prevThrottle = 0;
    this.frozen = false;

    this.lastImpact = null;
    this.accumulator = 0;
  }

  setSpec(specId) {
    const found = CAR_CATALOG.find((c) => c.id === specId);
    if (found) this.spec = found;
  }

  reset(x, y, z, heading) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.groundY = y;
    this.heading = heading;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.isAirborne = false;
    this._surfVy = 0;
    this._launchPos = null;
    this.lastLanding = null;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.chassisHeave = 0;
    this.heaveVel = 0;
    this.accelPitch = 0;
    this.cornerRoll = 0;
    this.wheelTravel = [0, 0, 0, 0];
    this.speed = 0;
    this.speedKmh = 0;
    this.vFwd = 0;
    this.vRight = 0;
    this.steerAngle = 0;
    this.gear = 1;
    this.rpm = this.spec.idleRpm;
    this.isDrifting = false;
    this.driftAngleDeg = 0;
    this.tireSlip = 0;
  }

  shiftUp() {
    if (this.manualMode && this.gear < 6) {
      this.gear = Math.max(1, this.gear + 1);
      this.justShifted = true;
    }
  }

  shiftDown() {
    if (this.manualMode && this.gear > 0) {
      this.gear--;
      this.justShifted = true;
    }
  }

  step(frameDt, inputs, wetness = 0.14, trafficManager = null, raceAI = null) {
    const clampedDt = Math.max(0.0005, Math.min(0.05, frameDt));
    // Exact-frame adaptive substepping eliminates fixed-accumulator beat stutter & ghosting
    const steps = Math.max(1, Math.min(8, Math.ceil(clampedDt * 120)));
    const subDt = clampedDt / steps;

    this.lastImpact = null;
    this.lastLanding = null;
    this.justShifted = false;
    this.throttleLiftTurbo = false;

    for (let i = 0; i < steps; i++) {
      this._substep(subDt, inputs, wetness, trafficManager, raceAI);
    }
  }

  _substep(dt, inputs, wetness, trafficManager, raceAI) {
    const spec = this.spec;
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    if (this.frozen) {
      this.vx *= 0.85;
      this.vz *= 0.85;
      this.vFwd = this.vx * fx + this.vz * fz;
      this.speed = Math.hypot(this.vx, this.vz);
      this.speedKmh = this.speed * 3.6;
      const targetRpm = spec.idleRpm + inputs.throttle * (spec.redline - spec.idleRpm) * 0.72;
      this.rpm += (targetRpm - this.rpm) * dt * 10;
      return;
    }

    const vFwd = this.vx * fx + this.vz * fz;
    const vRight = this.vx * rx + this.vz * rz;
    const horizSpeed = Math.hypot(this.vx, this.vz);

    // Speed-sensitive steering
    const maxSteer = 0.54 / (1 + horizSpeed * 0.058);
    const targetSteer = inputs.steer * maxSteer;
    const steerSpeed = Math.abs(targetSteer) > Math.abs(this.steerAngle) ? 6.2 : 10.5;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerSpeed);

    // Nitro boost
    this.nitroActive = inputs.nitro && this.nitro > 0.03 && inputs.throttle > 0.1;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - dt * 0.24);
    } else {
      this.nitro = Math.min(1, this.nitro + dt * (this.isDrifting ? 0.16 : 0.07));
    }

    // Gearbox & Reverse
    const throttle = inputs.throttle;
    const brake = inputs.brake;
    let wantReverse = false;
    if (this.manualMode) {
      wantReverse = this.gear === 0;
    } else if (throttle > 0.1) {
      wantReverse = false;
      if (this.gear === 0) this.gear = 1;
    } else if (brake > 0.1 && vFwd < 1.2) {
      wantReverse = true;
    }

    this.reversing = wantReverse && brake > 0.1 && vFwd <= 1.5;
    this.braking = !wantReverse && brake > 0.1 && vFwd > 0.5;

    if (this.prevThrottle > 0.6 && throttle < 0.15 && this.rpm > spec.redline * 0.58) {
      this.throttleLiftTurbo = true;
    }
    this.prevThrottle = throttle;

    // Longitudinal drive (reduced in mid-air so car flies ballistically)
    const airMul = this.isAirborne ? 0.06 : 1.0;
    let driveForce = 0;
    const gearRatio = this.gear === 0 ? 3.5 : spec.gearRatios[Math.max(0, this.gear - 1)];
    const gearTorqueMul = 0.58 + (gearRatio / 3.6) * 0.72;

    if (wantReverse) {
      const revInput = this.manualMode ? throttle : brake;
      if (vFwd > -24) driveForce = -revInput * spec.power * 16.5 * airMul;
    } else {
      if (throttle > 0) {
        const speedLim = Math.max(0, 1 - Math.pow(Math.max(0, vFwd) / spec.topSpeedMs, 2.6));
        const nitroMul = this.nitroActive ? 1.45 : 1.0;
        driveForce += throttle * spec.power * 15.2 * gearTorqueMul * speedLim * nitroMul * airMul;
      }
      if (brake > 0) {
        driveForce -= brake * spec.mass * 19.0 * airMul;
      }
    }

    if (inputs.handbrake && !this.isAirborne) {
      driveForce -= Math.sign(vFwd) * spec.mass * 2.3;
    }

    const drag = 0.42 * vFwd * Math.abs(vFwd) + 26 * vFwd;
    const accelLong = (driveForce - drag) / spec.mass;

    // Lateral Grip & Controlled Drifting (suppressed cleanly in mid-air)
    const wetGripMul = 1.0 - wetness * 0.12;
    const baseGrip = spec.grip * wetGripMul;
    const rearGripMul = inputs.handbrake ? 0.44 : 1.0;
    const cornerStiffness = 9.6 * baseGrip * rearGripMul * airMul;
    const maxLatAccel = 14.8 * baseGrip * rearGripMul * airMul;

    let latAccel = -vRight * cornerStiffness;
    if (Math.abs(latAccel) > maxLatAccel) {
      latAccel = Math.sign(latAccel) * maxLatAccel;
    }

    const turnCurvature = Math.tan(this.steerAngle) / Math.max(spec.wheelbase, 2.2);
    const rawAckermanYaw = vFwd * turnCurvature;
    const maxCornerYaw = Math.min(
      inputs.handbrake ? 2.2 : 1.65,
      (14.8 * baseGrip * (inputs.handbrake ? 1.25 : 1.0)) / Math.max(Math.abs(vFwd), 6.5)
    );
    const clampedAckerman = Math.max(-maxCornerYaw, Math.min(maxCornerYaw, rawAckermanYaw));

    const speedFactor = Math.min(1, horizSpeed / 5.5);
    const driftKick = inputs.handbrake && !this.isAirborne ? inputs.steer * 0.52 * speedFactor : 0;
    const targetYaw = (clampedAckerman + driftKick) * (this.isAirborne ? 0.15 : 1.0);
    const yawResp = (7.8 * baseGrip) / (1 + horizSpeed * 0.012);
    this.yawRate += (targetYaw - this.yawRate) * Math.min(1, dt * yawResp);

    if (!this.isAirborne) {
      this.yawRate -= vRight * 0.25 * speedFactor * dt;
      if (Math.abs(inputs.steer) < 0.05 && !inputs.handbrake) {
        this.yawRate *= Math.pow(0.08, dt);
      }
    } else {
      this.yawRate *= Math.pow(0.35, dt);
    }
    this.yawRate = Math.max(-2.4, Math.min(2.4, this.yawRate));

    const newVFwd = vFwd + (accelLong - vRight * this.yawRate) * dt;
    const newVRight = vRight + (latAccel + vFwd * this.yawRate) * dt;

    this.heading += this.yawRate * dt;
    const nfx = -Math.sin(this.heading);
    const nfz = -Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = -Math.sin(this.heading);

    this.vx = nfx * newVFwd + nrx * newVRight;
    this.vz = nfz * newVFwd + nrz * newVRight;

    let nextX = this.x + this.vx * dt;
    let nextZ = this.z + this.vz * dt;

    // Collisions
    const worldCol = this.layout.resolveWorldCollisions(nextX, this.y, nextZ, 1.18);
    nextX = worldCol.x;
    nextZ = worldCol.z;

    let hitSomething = worldCol.hit;
    let boundaryOnly = !!worldCol.isBoundary;
    let hitNx = worldCol.nx;
    let hitNz = worldCol.nz;

    if (trafficManager) {
      const tc = trafficManager.resolveCarCollisions(nextX, this.y, nextZ, 1.18);
      if (tc.hit) {
        nextX = tc.x;
        nextZ = tc.z;
        hitSomething = true;
        boundaryOnly = false;
        hitNx = tc.nx;
        hitNz = tc.nz;
      }
    }
    if (raceAI) {
      const ac = raceAI.resolveCollisions(nextX, this.y, nextZ, 1.18);
      if (ac.hit) {
        nextX = ac.x;
        nextZ = ac.z;
        hitSomething = true;
        boundaryOnly = false;
        hitNx = ac.nx;
        hitNz = ac.nz;
      }
    }

    if (hitSomething) {
      const vn = this.vx * hitNx + this.vz * hitNz;
      if (vn < 0) {
        const impactSpeed = -vn;
        const bounce = boundaryOnly ? 1.05 : 1.25;
        const glideDamp = boundaryOnly ? 0.97 : 0.94;
        this.vx -= bounce * vn * hitNx;
        this.vz -= bounce * vn * hitNz;
        this.vx *= glideDamp;
        this.vz *= glideDamp;
        if (impactSpeed > (boundaryOnly ? 14.0 : 4.5)) {
          this.lastImpact = {
            speed: impactSpeed,
            x: nextX - hitNx * 1.1,
            y: this.y + 0.55,
            z: nextZ - hitNz * 1.1,
          };
        }
      }
    }

    this.x = nextX;
    this.z = nextZ;

    // 4-Wheel Surface Query & Anti-Detachment Suspension / Ballistic Jumps
    const halfW = spec.trackHalf;
    const halfL = spec.wheelbase * 0.5;
    const corners = [
      { lx: -halfW, lz: -halfL }, // FL
      { lx: halfW, lz: -halfL },  // FR
      { lx: -halfW, lz: halfL },  // RL
      { lx: halfW, lz: halfL },   // RR
    ];

    const centerSurf = this.layout.getSurfaceInfo(this.x, this.z, this.y);
    const cornerGrounds = [];
    let avgGroundY = 0;
    let avgNx = 0;
    let avgNy = 0;
    let avgNz = 0;

    for (let i = 0; i < 4; i++) {
      const wx = this.x + nrx * corners[i].lx - nfx * corners[i].lz;
      const wz = this.z + nrz * corners[i].lx - nfz * corners[i].lz;
      const surf = this.layout.getSurfaceInfo(wx, wz, this.y);
      cornerGrounds.push(surf.y);
      avgGroundY += surf.y;
      avgNx += surf.nx;
      avgNy += surf.ny;
      avgNz += surf.nz;
    }
    avgGroundY *= 0.25;
    const nLen = Math.hypot(avgNx, avgNy, avgNz) || 1;
    const gnx = avgNx / nLen;
    const gny = avgNy / nLen;
    const gnz = avgNz / nLen;
    this.groundNormal = { x: gnx, y: gny, z: gnz };
    this.groundY = Math.max(centerSurf.y, avgGroundY);

    // True ballistic jump detection & slope launch momentum
    const wasAirborne = this.isAirborne;
    const surfHeight = Math.max(avgGroundY, centerSurf.y);
    const currSurfVy = -(this.vx * gnx + this.vz * gnz) / Math.max(0.25, gny);

    if (this.y > surfHeight + 0.20) {
      if (!wasAirborne) {
        this.isAirborne = true;
        this.vy = Math.max(this.vy, this._surfVy);
        this._launchPos = { x: this.x, z: this.z };
      }
      this.vy -= 21.0 * dt;
      this.y += this.vy * dt;

      if (this.y <= surfHeight) {
        const impactVy = -this.vy;
        this.y = surfHeight;
        this.vy = Math.max(0, impactVy * 0.08);
        this.isAirborne = false;
        // Excite clamped chassis suspension compression on touchdown
        this.heaveVel -= Math.min(1.6, impactVy * 0.14);
        if (this._launchPos && impactVy > 3.2) {
          const jDist = Math.hypot(this.x - this._launchPos.x, this.z - this._launchPos.z);
          if (jDist > 4.0) {
            this.lastLanding = { impactVy, jumpDist: jDist };
          }
        }
        this._launchPos = null;
      }
    } else {
      this.isAirborne = false;
      this._surfVy = currSurfVy;
      // Smoothly conform chassis elevation to ramp / bridge deck without overshooting
      const disp = surfHeight - this.y;
      if (disp > 0.0) {
        this.y = surfHeight;
        this.vy = Math.max(0, currSurfVy);
      } else {
        this.vy -= 24.0 * dt;
        this.y += this.vy * dt;
        if (this.y <= surfHeight) {
          this.y = surfHeight;
          this.vy = currSurfVy;
        }
      }
    }

    // Body Pitch & Roll rotate the ENTIRE car root (Chassis + Hubs + Wheels together!)
    const slopePitch = Math.asin(Math.max(-0.45, Math.min(0.45, -(gnx * nfx + gnz * nfz))));
    const slopeRoll = Math.asin(Math.max(-0.35, Math.min(0.35, gnx * nrx + gnz * nrz)));

    let targetBodyPitch = slopePitch;
    let targetBodyRoll = slopeRoll;
    if (this.isAirborne) {
      targetBodyPitch = Math.max(-0.36, Math.min(0.36, Math.atan2(this.vy, Math.max(horizSpeed, 14)) * 0.65));
      targetBodyRoll = 0;
    }

    const pitchRate = this.isAirborne ? 5.2 : 12.0;
    this.bodyPitch += (targetBodyPitch - this.bodyPitch) * Math.min(1, dt * pitchRate);
    this.bodyRoll += (targetBodyRoll - this.bodyRoll) * Math.min(1, dt * 10.0);

    // Strictly clamped local suspension heave (NEVER unbound avgGroundY - y!)
    const heaveForce = -this.chassisHeave * 190 - this.heaveVel * 22;
    this.heaveVel += heaveForce * dt;
    this.chassisHeave = Math.max(-0.052, Math.min(0.052, this.chassisHeave + this.heaveVel * dt));

    const targetAccelPitch = this.isAirborne
      ? 0
      : Math.max(-0.032, Math.min(0.032, accelLong * 0.0020));
    const targetCornerRoll = this.isAirborne
      ? 0
      : Math.max(-0.042, Math.min(0.042, -newVRight * this.yawRate * 0.0024));
    this.accelPitch += (targetAccelPitch - this.accelPitch) * Math.min(1, dt * 9.5);
    this.cornerRoll += (targetCornerRoll - this.cornerRoll) * Math.min(1, dt * 9.5);

    // Strictly clamped individual wheel travel inside wheel arches [-0.048, +0.040]
    for (let i = 0; i < 4; i++) {
      let targetTravel = 0;
      if (this.isAirborne) {
        targetTravel = -0.045; // clean rebound droop while mid-air
      } else {
        const localDelta = (cornerGrounds[i] - avgGroundY) * 0.42 - this.chassisHeave * 0.6;
        targetTravel = Math.max(-0.048, Math.min(0.040, localDelta));
      }
      this.wheelTravel[i] += (targetTravel - this.wheelTravel[i]) * Math.min(1, dt * 16.0);
      this.wheelTravel[i] = Math.max(-0.048, Math.min(0.040, this.wheelTravel[i]));
    }

    // Telemetry & Auto Gearbox
    this.vFwd = this.vx * nfx + this.vz * nfz;
    this.vRight = this.vx * nrx + this.vz * nrz;
    this.speed = Math.hypot(this.vx, this.vz);
    this.speedKmh = this.speed * 3.6;
    if (!this.isAirborne) {
      this.wheelSpin -= (this.vFwd * dt) / Math.max(spec.wheelRadius, 0.25);
    } else {
      this.wheelSpin -= (throttle * 24.0 * dt);
    }

    const slipRad =
      !this.isAirborne && this.speed > 4.0
        ? Math.abs(Math.atan2(this.vRight, Math.abs(this.vFwd)))
        : 0;
    this.driftAngleDeg = (slipRad * 180) / Math.PI;
    this.tireSlip = this.isAirborne
      ? 0
      : Math.min(
          1,
          Math.abs(this.vRight) / 14.0 + (inputs.handbrake && this.speed > 4 ? 0.55 : 0)
        );
    this.isDrifting =
      !this.isAirborne &&
      this.speed > 8.5 &&
      this.driftAngleDeg > 11.0 &&
      this.driftAngleDeg < 82.0;

    if (this.reversing) {
      this.gear = 0;
    } else if (!this.manualMode && this.gear === 0 && this.vFwd > -0.5) {
      this.gear = 1;
    }

    if (this.gear === 0) {
      const revRpm =
        spec.idleRpm +
        (Math.abs(this.vFwd) / 22) * (spec.redline - spec.idleRpm) * 0.85;
      this.rpm += (revRpm - this.rpm) * dt * 12;
    } else {
      const gRatio = spec.gearRatios[this.gear - 1];
      const wheelRpm = (Math.abs(this.vFwd) / (2 * Math.PI * spec.wheelRadius)) * 60;
      const engineRpm = Math.max(
        spec.idleRpm,
        wheelRpm * gRatio * spec.finalDrive * (this.isAirborne ? 1.15 : 1.0)
      );
      const targetRpm = Math.min(spec.redline + 250, engineRpm + inputs.throttle * 380);
      this.rpm += (targetRpm - this.rpm) * dt * 14;

      if (!this.manualMode && !this.isAirborne) {
        if (this.rpm > spec.redline * 0.93 && this.gear < 6) {
          this.gear++;
          this.justShifted = true;
        } else if (this.rpm < spec.redline * 0.42 && this.gear > 1) {
          this.gear--;
        }
      }
    }
  }
}

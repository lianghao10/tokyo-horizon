import * as THREE from 'three';

export class RaceManager {
  constructor(scene, assets, layout, raceAI, audio) {
    this.scene = scene;
    this.assets = assets;
    this.layout = layout;
    this.raceAI = raceAI;
    this.audio = audio;

    this.mode = 'freeroam';
    this.activeEvent = null;
    this.countdownTimer = 0;
    this.lastCountBeep = 4;
    this.raceTime = 0;
    this.lap = 1;
    this.cpIndex = 0;
    this.playerProgress = 0;
    this.playerPosition = 1;
    this.finishSummary = null;

    this.totalSkillScore = 0;
    this.liveDriftScore = 0;
    this.driftCombo = 1;
    this.driftGraceTimer = 0;
    this.eventDriftScore = 0;
    this.bannerQueue = [];

    this.checkpointRing = null;
    this.gpsChevron = null;
    this.gateTriggers = [];
    this.trapCooldown = new Map();

    this._buildWorldEventVisuals();
  }

  _buildWorldEventVisuals() {
    // Clean minimal race gate arches & ground rings spanning sidewalk-to-sidewalk
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x262d38,
      metalness: 0.72,
      roughness: 0.34,
    });
    const basePlinthMat = new THREE.MeshStandardMaterial({
      color: 0x6c7480,
      roughness: 0.78,
      metalness: 0.08,
    });
    for (const ev of this.layout.raceEvents) {
      const accentHex = ev.type === 'drift' ? 0xff428e : 0x00d8f5;
      const halfSpan = ev.gateHalfSpan || 12.25;
      const baseY = ev.gatePos.y < 1.0 && halfSpan > 11.5 ? 0.16 : 0;
      const beamY = 5.4;
      const gateGrp = new THREE.Group();
      gateGrp.position.set(ev.gatePos.x, ev.gatePos.y, ev.gatePos.z);
      gateGrp.rotation.y = ev.gatePos.heading;

      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.45, beamY - baseY, 0.55), archMat);
      pL.position.set(-halfSpan, (beamY + baseY) * 0.5, 0);
      const fL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.95), basePlinthMat);
      fL.position.set(-halfSpan, baseY + 0.18, 0);
      gateGrp.add(pL, fL);
      if (!ev.cantileverLeft) {
        const pR = new THREE.Mesh(new THREE.BoxGeometry(0.45, beamY - baseY, 0.55), archMat);
        pR.position.set(halfSpan, (beamY + baseY) * 0.5, 0);
        const fR = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.95), basePlinthMat);
        fR.position.set(halfSpan, baseY + 0.18, 0);
        gateGrp.add(pR, fR);
      }
      const armOffset = ev.cantileverLeft ? -0.35 : 0;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 0.35, 0.65, 0.65), archMat);
      topBar.position.set(armOffset, beamY, 0);
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(halfSpan * 1.4, 0.16, 0.72),
        new THREE.MeshBasicMaterial({ color: accentHex })
      );
      strip.position.set(armOffset, beamY, 0);
      strip.userData.skipGTAO = true;
      gateGrp.add(topBar, strip);
      this.scene.add(gateGrp);

      const ringGeo = new THREE.RingGeometry(4.2, 5.0, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: accentHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.58,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(ev.gatePos.x, ev.gatePos.y + 0.05, ev.gatePos.z);
      ring.userData.skipGTAO = true;
      this.scene.add(ring);

      this.gateTriggers.push({ event: ev, ring, cooldown: 0 });
    }

    // Realistic Japanese Orbis Overhead Radar Speed Trap Gantries (seated cleanly outside lanes & barriers)
    const gantrySteelMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.78, roughness: 0.30 });
    const camHousingMat = new THREE.MeshStandardMaterial({ color: 0x202732, metalness: 0.65, roughness: 0.35 });
    const camLensMat = new THREE.MeshBasicMaterial({ color: 0xff9a28 });
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x28d8f5 });
    for (const trap of this.layout.speedTraps) {
      const hs = trap.halfSpan || 12.25;
      const baseY = trap.y < 1.0 ? 0.16 : 0.35;
      const topY = 5.65;
      const gGrp = new THREE.Group();
      gGrp.position.set(trap.x, trap.y, trap.z);
      gGrp.rotation.y = trap.heading || 0;

      for (const sx of [-hs, hs]) {
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 0.9), basePlinthMat);
        plinth.position.set(sx, baseY + 0.21, 0);
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, topY + 0.6 - baseY, 10), gantrySteelMat);
        col.position.set(sx, baseY + (topY + 0.6 - baseY) * 0.5, 0);
        gGrp.add(plinth, col);
      }

      const trussSpan = hs * 2 + 0.55;
      const botChord = new THREE.Mesh(new THREE.BoxGeometry(trussSpan, 0.20, 0.28), gantrySteelMat);
      botChord.position.set(0, topY - 0.35, 0);
      const topChord = new THREE.Mesh(new THREE.BoxGeometry(trussSpan, 0.20, 0.28), gantrySteelMat);
      topChord.position.set(0, topY + 0.45, 0);
      gGrp.add(botChord, topChord);

      const webCount = Math.max(4, Math.floor(hs));
      for (let wi = -webCount; wi <= webCount; wi += 2) {
        const wx = (wi / (webCount + 0.5)) * (hs - 0.5);
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.80, 0.16), gantrySteelMat);
        brace.position.set(wx, topY + 0.05, 0);
        gGrp.add(brace);
      }

      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(hs * 1.15, 0.14, 0.34), stripMat);
      ledStrip.position.set(0, topY - 0.48, 0);
      ledStrip.userData.skipGTAO = true;
      gGrp.add(ledStrip);

      // Overhead twin radar/ANPR camera pods
      for (const cx of [-3.4, 3.4]) {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.72), camHousingMat);
        pod.position.set(cx, topY - 0.72, 0);
        const lensF = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10), camLensMat);
        lensF.rotation.x = Math.PI / 2;
        lensF.position.set(cx, topY - 0.72, 0.37);
        lensF.userData.skipGTAO = true;
        const lensB = lensF.clone();
        lensB.position.set(cx, topY - 0.72, -0.37);
        lensB.userData.skipGTAO = true;
        gGrp.add(pod, lensF, lensB);
      }
      this.scene.add(gGrp);
    }

    // Checkpoint holographic cylinder & GPS arrow
    const cpGroup = new THREE.Group();
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(6.0, 6.0, 14, 28, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x00e0ff,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    cyl.position.y = 7;
    cyl.userData.skipGTAO = true;
    const baseRing = new THREE.Mesh(
      new THREE.RingGeometry(5.1, 6.3, 32),
      new THREE.MeshBasicMaterial({ color: 0x00eeff, side: THREE.DoubleSide })
    );
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.07;
    baseRing.userData.skipGTAO = true;
    cpGroup.add(cyl, baseRing);
    cpGroup.visible = false;
    this.scene.add(cpGroup);
    this.checkpointRing = cpGroup;

    const chevGeo = new THREE.ConeGeometry(0.26, 0.68, 4);
    chevGeo.rotateX(-Math.PI / 2);
    this.gpsChevron = new THREE.Mesh(
      chevGeo,
      new THREE.MeshBasicMaterial({ color: 0x00e8ff, transparent: true, opacity: 0.85 })
    );
    this.gpsChevron.visible = false;
    this.gpsChevron.userData.skipGTAO = true;
    this.scene.add(this.gpsChevron);
  }

  pushBanner(title, value, accent = 'cyan') {
    this.bannerQueue.push({ title, value, accent, ttl: 2.6 });
    if (this.bannerQueue.length > 3) this.bannerQueue.shift();
  }

  startEventById(eventId, playerPhysics) {
    const ev = this.layout.raceEvents.find((e) => e.id === eventId);
    if (!ev) return;

    this.activeEvent = ev;
    this.mode = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountBeep = 4;
    this.raceTime = 0;
    this.lap = 1;
    this.cpIndex = 0;
    this.playerProgress = 0;
    this.playerPosition = 1;
    this.eventDriftScore = 0;
    this.finishSummary = null;

    const h = ev.gatePos.heading;
    const fx = -Math.sin(h);
    const fz = -Math.cos(h);
    const rx = Math.cos(h);
    const rz = -Math.sin(h);

    playerPhysics.reset(
      ev.gatePos.x - fx * 6.5 + rx * 2.4,
      ev.gatePos.y,
      ev.gatePos.z - fz * 6.5 + rz * 2.4,
      h
    );
    playerPhysics.frozen = true;

    if (ev.type !== 'drift') {
      const grid = [
        { x: ev.gatePos.x - fx * 2.0 - rx * 2.4, y: ev.gatePos.y, z: ev.gatePos.z - fz * 2.0 - rz * 2.4, heading: h },
        { x: ev.gatePos.x - fx * 2.0 + rx * 2.4, y: ev.gatePos.y, z: ev.gatePos.z - fz * 2.0 + rz * 2.4, heading: h },
        { x: ev.gatePos.x - fx * 6.5 - rx * 2.4, y: ev.gatePos.y, z: ev.gatePos.z - fz * 6.5 - rz * 2.4, heading: h },
      ];
      this.raceAI.startEvent(ev, grid);
      this.raceAI.frozen = true;
    } else {
      this.raceAI.stopEvent();
    }

    this._updateActiveCheckpointVisual();
  }

  exitToFreeRoam(playerPhysics) {
    this.mode = 'freeroam';
    this.activeEvent = null;
    this.finishSummary = null;
    playerPhysics.frozen = false;
    this.raceAI.stopEvent();
    this.checkpointRing.visible = false;
    this.gpsChevron.visible = false;
  }

  _updateActiveCheckpointVisual() {
    if (!this.activeEvent) return;
    const cp = this.activeEvent.checkpoints[this.cpIndex];
    this.checkpointRing.visible = true;
    this.checkpointRing.position.set(cp.x, cp.y, cp.z);
    this.gpsChevron.visible = true;
  }

  update(dt, playerPhysics, timeSec) {
    for (let i = this.bannerQueue.length - 1; i >= 0; i--) {
      this.bannerQueue[i].ttl -= dt;
      if (this.bannerQueue[i].ttl <= 0) this.bannerQueue.splice(i, 1);
    }

    // Stunt Jump Landing Bonus
    if (playerPhysics.lastLanding && playerPhysics.lastLanding.jumpDist >= 6.0) {
      const distM = Math.round(playerPhysics.lastLanding.jumpDist);
      const pts = distM * 45;
      this.totalSkillScore += pts;
      this.pushBanner(`飞跃滞空 ${distM} 米`, `+${pts} 分`, 'gold');
      this.audio?.playBeep(820, 0.12);
    }

    // Live Drift Combo
    if (playerPhysics.isDrifting && this.mode !== 'countdown') {
      const rate = 280 + playerPhysics.speedKmh * 6.5 * (playerPhysics.driftAngleDeg / 35);
      const gained = rate * dt * this.driftCombo;
      this.liveDriftScore += gained;
      if (this.mode === 'racing' && this.activeEvent?.type === 'drift') {
        this.eventDriftScore += gained;
      }
      this.driftGraceTimer = 1.65;
      const newMult = Math.min(5, 1 + Math.floor(this.liveDriftScore / 1200));
      if (newMult > this.driftCombo) {
        this.driftCombo = newMult;
        this.audio?.playBeep(520 + newMult * 90, 0.10);
      }
    } else if (this.liveDriftScore > 0) {
      if (playerPhysics.lastImpact && playerPhysics.lastImpact.speed > 13.0) {
        this.pushBanner('连击中断', `${Math.round(this.liveDriftScore)} 分`, 'red');
        this.liveDriftScore = 0;
        this.driftCombo = 1;
        this.driftGraceTimer = 0;
      } else {
        this.driftGraceTimer -= dt;
        if (this.driftGraceTimer <= 0) {
          const banked = Math.round(this.liveDriftScore);
          this.totalSkillScore += banked;
          if (banked >= 500) {
            const label = banked >= 8000 ? '传奇漂移！' : banked >= 3000 ? '极光甩尾！' : '精彩漂移！';
            this.pushBanner(label, `+${banked.toLocaleString()} 分`, 'gold');
          }
          this.liveDriftScore = 0;
          this.driftCombo = 1;
        }
      }
    }

    // Speed Traps
    for (const trap of this.layout.speedTraps) {
      const cd = (this.trapCooldown.get(trap.id) || 0) - dt;
      this.trapCooldown.set(trap.id, Math.max(0, cd));
      if (cd <= 0 && Math.abs(playerPhysics.y - trap.y) < 3.5) {
        const d = Math.hypot(playerPhysics.x - trap.x, playerPhysics.z - trap.z);
        if (d < trap.radius && playerPhysics.speedKmh > 60) {
          const kmh = Math.round(playerPhysics.speedKmh);
          const isPb = kmh > trap.bestKmh;
          if (isPb) trap.bestKmh = kmh;
          this.trapCooldown.set(trap.id, 6.0);
          this.pushBanner(isPb ? `刷新纪录 // ${trap.name}` : trap.name, `${kmh} KM/H`, isPb ? 'gold' : 'cyan');
          this.audio?.playBeep(980, 0.14);
        }
      }
    }

    for (const gt of this.gateTriggers) {
      gt.ring.scale.setScalar(1.0 + Math.sin(timeSec * 3.0) * 0.05);
      gt.cooldown = Math.max(0, gt.cooldown - dt);
    }

    if (this.mode === 'countdown') {
      this.countdownTimer -= dt;
      const ceilVal = Math.ceil(this.countdownTimer);
      if (ceilVal < this.lastCountBeep && ceilVal >= 1 && ceilVal <= 3) {
        this.lastCountBeep = ceilVal;
        this.audio?.playBeep(520, 0.12);
      }
      if (this.countdownTimer <= 0) {
        this.mode = 'racing';
        playerPhysics.frozen = false;
        this.raceAI.frozen = false;
        this.audio?.playBeep(880, 0.25);
        this.pushBanner('比赛开始！', this.activeEvent.title, 'cyan');
      }
      return;
    }

    if (this.mode === 'racing' && this.activeEvent) {
      this.raceTime += dt;
      const ev = this.activeEvent;
      const cp = ev.checkpoints[this.cpIndex];

      this.gpsChevron.position.set(playerPhysics.x, playerPhysics.y + 3.05, playerPhysics.z);
      this.gpsChevron.lookAt(cp.x, cp.y + 2.4, cp.z);
      this.checkpointRing.rotation.y += dt * 1.4;

      const distCp = Math.hypot(playerPhysics.x - cp.x, playerPhysics.z - cp.z);
      const dyCp = Math.abs(playerPhysics.y - cp.y);
      if (distCp < 13.5 && dyCp < 5.5) {
        this.audio?.playBeep(740, 0.09);
        this.cpIndex++;
        if (this.cpIndex >= ev.checkpoints.length) {
          this.cpIndex = 0;
          if (ev.type === 'circuit') {
            this.lap++;
            if (this.lap > ev.laps) {
              this._finishRace(playerPhysics);
              return;
            }
            this.pushBanner(`第 ${this.lap} / ${ev.laps} 圈`, '全力冲刺！', 'cyan');
          } else if (ev.type === 'sprint') {
            this._finishRace(playerPhysics);
            return;
          }
        }
        this._updateActiveCheckpointVisual();
      }

      if (ev.type === 'drift' && this.raceTime >= ev.duration) {
        this._finishRace(playerPhysics);
        return;
      }

      if (ev.type !== 'drift') {
        const totalCps = ev.checkpoints.length;
        this.playerProgress = this.lap - 1 + this.cpIndex / totalCps;
        this.raceAI.update(dt, this.playerProgress, this.raceTime);

        let rank = 1;
        for (const r of this.raceAI.rivals) {
          if (r.progress > this.playerProgress) rank++;
        }
        this.playerPosition = rank;
      }
    }
  }

  _finishRace(playerPhysics) {
    this.mode = 'finished';
    playerPhysics.frozen = true;
    this.raceAI.frozen = true;
    this.checkpointRing.visible = false;
    this.gpsChevron.visible = false;
    this.audio?.playBeep(1040, 0.35);

    const ev = this.activeEvent;
    if (ev.type === 'drift') {
      const score = Math.round(this.eventDriftScore + this.liveDriftScore);
      const medal =
        score >= ev.targets.gold
          ? '金牌奖杯'
          : score >= ev.targets.silver
          ? '银牌奖杯'
          : score >= ev.targets.bronze
          ? '铜牌奖杯'
          : '挑战完成';
      this.finishSummary = {
        title: ev.title,
        headline: medal,
        metric: `${score.toLocaleString()} 漂移积分`,
        sub: `金牌目标：${ev.targets.gold.toLocaleString()} 分`,
      };
    } else {
      const posNames = ['第 1 名', '第 2 名', '第 3 名', '第 4 名'];
      this.finishSummary = {
        title: ev.title,
        headline: posNames[this.playerPosition - 1] || '完赛',
        metric: `${this.raceTime.toFixed(2)} 秒`,
        sub: this.playerPosition === 1 ? '海岸都市车神！' : '顺利完赛 — 下次向冠军发起冲击！',
      };
    }
  }

  getNearbyGate(playerPhysics) {
    if (this.mode !== 'freeroam') return null;
    for (const gt of this.gateTriggers) {
      const g = gt.event.gatePos;
      if (Math.abs(playerPhysics.y - g.y) > 3.5) continue;
      const d = Math.hypot(playerPhysics.x - g.x, playerPhysics.z - g.z);
      if (d < 15.0) return gt.event;
    }
    return null;
  }
}

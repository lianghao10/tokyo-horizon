import { CAR_CATALOG } from '../vehicle/VehiclePhysics.js';
import { PAINT_PRESETS } from '../shaders/CarPaintMaterial.js';
import { ATMOSPHERE_PRESETS, ATMOSPHERE_ORDER } from '../world/AtmosphereSystem.js';
import { QUALITY_PRESETS } from '../engine/Renderer.js';

export class HUD {
  constructor(callbacks) {
    this.cb = callbacks;
    this.el = {
      loadScreen: document.getElementById('loading-screen'),
      loadBar: document.getElementById('load-bar'),
      loadStatus: document.getElementById('load-status'),
      garageOverlay: document.getElementById('garage-overlay'),
      gameHud: document.getElementById('game-hud'),
      carCards: document.getElementById('car-cards'),
      paintSwatches: document.getElementById('paint-swatches'),
      weatherPills: document.getElementById('weather-pills'),
      qualityPills: document.getElementById('quality-pills'),
      btnDrive: document.getElementById('btn-drive'),
      hudBackend: document.getElementById('hud-backend'),
      hudFps: document.getElementById('hud-fps'),
      hudWeatherTag: document.getElementById('hud-weather-tag'),
      objTitle: document.getElementById('obj-title'),
      objDetail: document.getElementById('obj-detail'),
      raceCard: document.getElementById('race-card'),
      racePos: document.getElementById('race-pos'),
      raceLapLbl: document.getElementById('race-lap-lbl'),
      raceLap: document.getElementById('race-lap'),
      raceTime: document.getElementById('race-time'),
      driftBanner: document.getElementById('drift-banner'),
      driftPts: document.getElementById('drift-pts'),
      driftMult: document.getElementById('drift-mult'),
      popupStack: document.getElementById('popup-stack'),
      countdownText: document.getElementById('countdown-text'),
      gatePrompt: document.getElementById('gate-prompt'),
      gateName: document.getElementById('gate-name'),
      btnStartGate: document.getElementById('btn-start-gate'),
      districtLabel: document.getElementById('district-label'),
      tachoArc: document.getElementById('tacho-arc'),
      tachoRed: document.getElementById('tacho-red'),
      hudSpeed: document.getElementById('hud-speed'),
      hudGear: document.getElementById('hud-gear'),
      hudTrans: document.getElementById('hud-trans'),
      hudNitro: document.getElementById('hud-nitro'),
      eventsModal: document.getElementById('events-modal'),
      eventsList: document.getElementById('events-list'),
      finishModal: document.getElementById('finish-modal'),
      finTitle: document.getElementById('fin-title'),
      finHeadline: document.getElementById('fin-headline'),
      finMetric: document.getElementById('fin-metric'),
      finSub: document.getElementById('fin-sub'),
      inputDebug: document.getElementById('input-debug'),
      kcW: document.getElementById('kc-w'),
      kcA: document.getElementById('kc-a'),
      kcS: document.getElementById('kc-s'),
      kcD: document.getElementById('kc-d'),
      pedalTh: document.getElementById('pedal-th'),
      pedalBr: document.getElementById('pedal-br'),
    };

    this.lastPopupHash = '';
    this.eventsOpen = false;
    this.inputDebugOpen = false;
    this._buildGarageWidgets();
    this._bindButtons();
  }

  _buildGarageWidgets() {
    this.el.carCards.innerHTML = '';
    CAR_CATALOG.forEach((c) => {
      const btn = document.createElement('button');
      btn.className = 'car-card';
      btn.dataset.carId = c.id;
      btn.innerHTML = `<div class="car-card-title">${c.name}</div><div class="car-card-sub">${c.subtitle}</div>`;
      btn.addEventListener('click', () => this.cb.onSelectCar(c.id));
      this.el.carCards.appendChild(btn);
    });

    this.el.paintSwatches.innerHTML = '';
    PAINT_PRESETS.forEach((p, idx) => {
      const sw = document.createElement('button');
      sw.className = 'swatch';
      sw.title = p.name;
      sw.style.background = `#${p.hex.toString(16).padStart(6, '0')}`;
      sw.addEventListener('click', () => this.cb.onSelectPaint(idx));
      this.el.paintSwatches.appendChild(sw);
    });

    this.el.weatherPills.innerHTML = '';
    ATMOSPHERE_ORDER.forEach((key) => {
      const w = ATMOSPHERE_PRESETS[key];
      const pill = document.createElement('button');
      pill.className = 'pill';
      pill.dataset.weather = key;
      pill.textContent = w.label;
      pill.addEventListener('click', () => this.cb.onSelectWeather(key));
      this.el.weatherPills.appendChild(pill);
    });

    this.el.qualityPills.innerHTML = '';
    for (const [key, q] of Object.entries(QUALITY_PRESETS)) {
      const pill = document.createElement('button');
      pill.className = 'pill';
      pill.dataset.quality = key;
      pill.textContent = q.label;
      pill.addEventListener('click', () => this.cb.onSelectQuality(key));
      this.el.qualityPills.appendChild(pill);
    }
  }

  _bindButtons() {
    this.el.btnDrive.addEventListener('click', () => this.cb.onStartDrive());
    document.getElementById('btn-cam').addEventListener('click', () => this.cb.onCycleCam());
    document.getElementById('btn-weather').addEventListener('click', () => this.cb.onCycleWeather());
    document.getElementById('btn-car').addEventListener('click', () => this.cb.onCycleCar());
    document.getElementById('btn-paint').addEventListener('click', () => this.cb.onCyclePaint());
    document.getElementById('btn-events').addEventListener('click', () => this.toggleEventsModal());
    document.getElementById('btn-mute').addEventListener('click', (e) => {
      const muted = this.cb.onToggleMute();
      e.target.textContent = muted ? '已静音' : '音效';
      e.target.blur();
    });
    document.getElementById('btn-fullscreen')?.addEventListener('click', () => this.cb.onToggleFullscreen?.());
    document.getElementById('btn-quit-app')?.addEventListener('click', () => this.cb.onQuitApp?.());
    document.getElementById('btn-garage').addEventListener('click', () => this.cb.onOpenGarage());
    document.getElementById('btn-close-events').addEventListener('click', () => this.toggleEventsModal(false));
    document.getElementById('btn-freeroam').addEventListener('click', () => {
      this.toggleEventsModal(false);
      this.cb.onFreeRoam();
    });
    document.getElementById('btn-retry-event').addEventListener('click', () => this.cb.onRetryEvent());
    document.getElementById('btn-finish-roam').addEventListener('click', () => this.cb.onFreeRoam());
    this.el.btnStartGate.addEventListener('click', () => this.cb.onEnterGate());
  }

  setLoadingProgress(pct, label) {
    this.el.loadBar.style.width = `${Math.round(pct * 100)}%`;
    this.el.loadStatus.textContent = label;
  }

  hideLoading(backendName) {
    this.el.loadScreen.classList.add('hidden');
    this.el.hudBackend.textContent = backendName;
  }

  showGarage(show) {
    this.el.garageOverlay.classList.toggle('hidden', !show);
    this.el.gameHud.classList.toggle('hidden', show);
  }

  syncGarageSelection(carId, paintIdx, weatherKey, qualityKey) {
    this.el.carCards.querySelectorAll('.car-card').forEach((el) => {
      el.classList.toggle('active', el.dataset.carId === carId);
    });
    this.el.paintSwatches.querySelectorAll('.swatch').forEach((el, idx) => {
      el.classList.toggle('active', idx === paintIdx);
    });
    this.el.weatherPills.querySelectorAll('.pill').forEach((el) => {
      el.classList.toggle('active', el.dataset.weather === weatherKey);
    });
    this.el.qualityPills.querySelectorAll('.pill').forEach((el) => {
      el.classList.toggle('active', el.dataset.quality === qualityKey);
    });
    this.el.hudWeatherTag.textContent = ATMOSPHERE_PRESETS[weatherKey]?.label || '';
  }

  populateEvents(events) {
    this.el.eventsList.innerHTML = '';
    for (const ev of events) {
      const row = document.createElement('div');
      row.className = 'event-row';
      row.innerHTML = `
        <div>
          <strong>${ev.title}</strong>
          <span>${ev.subtitle}</span>
        </div>
        <button class="btn-mini">加入赛事</button>
      `;
      row.addEventListener('click', () => {
        this.toggleEventsModal(false);
        this.cb.onStartEvent(ev.id);
      });
      this.el.eventsList.appendChild(row);
    }
  }

  toggleEventsModal(force) {
    this.eventsOpen = force !== undefined ? force : !this.eventsOpen;
    this.el.eventsModal.classList.toggle('hidden', !this.eventsOpen);
  }

  toggleInputDebug() {
    this.inputDebugOpen = !this.inputDebugOpen;
    this.el.inputDebug?.classList.toggle('hidden', !this.inputDebugOpen);
  }

  _districtFor(x, z, y) {
    if (z > 395 && z < 692 && Math.abs(x) < 18) return '海湾跨海悬索大桥';
    if (z >= 692) return '台场海港摩天广场';
    if (y > 4.2) return 'C1 环线高架公路';
    if (z > 320) return '海滨棕榈长廊';
    if (x < -120 && z > 0) return '西岸海湾公园';
    if (x > 120) return '东岸工业港区';
    if (z < -120) return '中央金融摩天区';
    return '中央海岸大道';
  }

  update(realFps, physics, raceManager, weatherKey, driveInputs = null, debugState = null) {
    if (debugState && this.el.kcW) {
      this.el.kcW.classList.toggle('on', debugState.w);
      this.el.kcA.classList.toggle('on', debugState.a);
      this.el.kcS.classList.toggle('on', debugState.s);
      this.el.kcD.classList.toggle('on', debugState.d);
      if (this.inputDebugOpen && this.el.inputDebug) {
        this.el.inputDebug.textContent = `最近按键: ${debugState.lastCode} (${debugState.source}) | 挡位: ${physics.gear === 0 ? 'R' : physics.gear} | 纵向速度: ${physics.vFwd.toFixed(1)} m/s | 腾空: ${physics.isAirborne ? 'YES' : 'NO'}`;
      }
    }
    if (driveInputs && this.el.pedalTh) {
      this.el.pedalTh.style.width = `${Math.round(driveInputs.throttle * 100)}%`;
      this.el.pedalBr.style.width = `${Math.round(driveInputs.brake * 100)}%`;
    }
    if (realFps !== null) {
      this.el.hudFps.textContent = `${realFps} 帧`;
    }

    this.el.hudSpeed.textContent = Math.round(physics.speedKmh);
    this.el.hudGear.textContent = physics.gear === 0 ? 'R' : physics.gear;
    this.el.hudTrans.textContent = physics.manualMode ? '手动' : '自动';
    this.el.hudNitro.style.width = `${Math.round(physics.nitro * 100)}%`;

    const rpmRatio = Math.max(0, Math.min(1, physics.rpm / physics.spec.redline));
    const totalArc = 348;
    const activeLen = rpmRatio * totalArc;
    const redStart = totalArc * 0.82;
    this.el.tachoArc.style.strokeDasharray = `${Math.min(activeLen, redStart)} 465`;
    if (activeLen > redStart) {
      this.el.tachoRed.style.strokeDasharray = `${activeLen - redStart} 465`;
      this.el.tachoRed.style.strokeDashoffset = `-${redStart}`;
    } else {
      this.el.tachoRed.style.strokeDasharray = `0 465`;
    }

    this.el.districtLabel.textContent = this._districtFor(physics.x, physics.z, physics.y);
    this.el.hudWeatherTag.textContent = ATMOSPHERE_PRESETS[weatherKey]?.label || '';

    if (raceManager.mode === 'freeroam') {
      this.el.objTitle.textContent = `自由漫游 // ${physics.spec.name}`;
      this.el.objDetail.textContent = `技术累计分：${raceManager.totalSkillScore.toLocaleString()} 分`;
      this.el.raceCard.classList.add('hidden');
      this.el.countdownText.classList.add('hidden');
      this.el.finishModal.classList.add('hidden');

      const nearby = raceManager.getNearbyGate(physics);
      if (nearby) {
        this.el.gatePrompt.classList.remove('hidden');
        this.el.gateName.textContent = nearby.title;
      } else {
        this.el.gatePrompt.classList.add('hidden');
      }
    } else if (raceManager.mode === 'countdown' || raceManager.mode === 'racing') {
      this.el.gatePrompt.classList.add('hidden');
      this.el.finishModal.classList.add('hidden');
      this.el.objTitle.textContent = raceManager.activeEvent.title;
      this.el.raceCard.classList.remove('hidden');

      if (raceManager.activeEvent.type === 'drift') {
        const rem = Math.max(0, raceManager.activeEvent.duration - raceManager.raceTime);
        this.el.objDetail.textContent = `漂移积分：${Math.round(raceManager.eventDriftScore + raceManager.liveDriftScore).toLocaleString()} 分`;
        this.el.racePos.textContent = '漂移';
        this.el.raceLapLbl.textContent = '检查点';
        this.el.raceLap.textContent = `${raceManager.cpIndex + 1}/${raceManager.activeEvent.checkpoints.length}`;
        this.el.raceTime.textContent = `${rem.toFixed(1)}秒`;
      } else {
        this.el.objDetail.textContent = `检查点 ${raceManager.cpIndex + 1}/${raceManager.activeEvent.checkpoints.length}`;
        this.el.racePos.textContent = `${raceManager.playerPosition}/4`;
        this.el.raceLapLbl.textContent = '圈数';
        this.el.raceLap.textContent = `${raceManager.lap}/${raceManager.activeEvent.laps}`;
        this.el.raceTime.textContent = `${raceManager.raceTime.toFixed(1)}秒`;
      }

      if (raceManager.mode === 'countdown') {
        this.el.countdownText.classList.remove('hidden');
        this.el.countdownText.textContent = Math.max(1, Math.ceil(raceManager.countdownTimer));
      } else {
        this.el.countdownText.classList.add('hidden');
      }
    } else if (raceManager.mode === 'finished' && raceManager.finishSummary) {
      this.el.countdownText.classList.add('hidden');
      this.el.finishModal.classList.remove('hidden');
      const s = raceManager.finishSummary;
      this.el.finTitle.textContent = s.title;
      this.el.finHeadline.textContent = s.headline;
      this.el.finMetric.textContent = s.metric;
      this.el.finSub.textContent = s.sub;
    }

    if (raceManager.liveDriftScore > 25) {
      this.el.driftBanner.classList.remove('hidden');
      this.el.driftPts.textContent = Math.round(raceManager.liveDriftScore).toLocaleString();
      this.el.driftMult.textContent = `×${raceManager.driftCombo}`;
    } else {
      this.el.driftBanner.classList.add('hidden');
    }

    const hash = raceManager.bannerQueue.map((b) => `${b.title}:${b.value}`).join('|');
    if (hash !== this.lastPopupHash) {
      this.lastPopupHash = hash;
      this.el.popupStack.innerHTML = '';
      for (const b of raceManager.bannerQueue) {
        const div = document.createElement('div');
        div.className = `popup-item ${b.accent}`;
        div.textContent = `${b.title} — ${b.value}`;
        this.el.popupStack.appendChild(div);
      }
    }
  }
}

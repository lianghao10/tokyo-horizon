import './style.css';
import * as THREE from 'three';
import { GameRenderer } from './engine/Renderer.js';
import { AssetLoader } from './engine/AssetLoader.js';
import { InputManager } from './engine/InputManager.js';
import { AtmosphereSystem } from './world/AtmosphereSystem.js';
import { CityBuilder } from './world/CityBuilder.js';
import { TrafficManager } from './world/TrafficManager.js';
import { VehiclePhysics, applyCarManifest } from './vehicle/VehiclePhysics.js';
import { VehicleController } from './vehicle/VehicleController.js';
import { EngineAudio } from './vehicle/EngineAudio.js';
import { CameraRig } from './gameplay/CameraRig.js';
import { RaceAI } from './gameplay/RaceAI.js';
import { RaceManager } from './gameplay/RaceManager.js';
import { Minimap } from './gameplay/Minimap.js';
import { HUD } from './ui/HUD.js';

async function bootstrap() {
  if (window.desktopApp?.isDesktop) {
    document.body.classList.add('is-desktop');
  }
  const container = document.getElementById('canvas-container');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.28, 2600);

  const gameRenderer = new GameRenderer(container);
  await gameRenderer.init(scene, camera);

  const atmosphere = new AtmosphereSystem(scene, camera, gameRenderer);
  atmosphere.initEnvironment(gameRenderer.renderer);

  const assetLoader = new AssetLoader();
  let hud = null;

  const state = {
    carId: 'hero_ferrari',
    paintIdx: 0,
    weatherKey: 'golden_sunset',
    qualityKey: 'high',
    inGarage: true,
    debugNitro: false,
  };

  const callbacks = {
    onStartDrive: () => enterDriveMode(),
    onOpenGarage: () => openGarage(),
    onSelectCar: (id) => selectCar(id),
    onCycleCar: () => {
      const nextId = vehicleCtrl.cycleCar();
      selectCar(nextId);
      raceManager.pushBanner('车辆切换', physics.spec?.name || nextId, 'cyan');
    },
    onSelectPaint: (idx) => selectPaint(idx),
    onCyclePaint: () => {
      vehicleCtrl.cyclePaint();
      state.paintIdx = vehicleCtrl.activePaintIndex;
      hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
    },
    onSelectWeather: (key) => selectWeather(key),
    onCycleWeather: () => {
      const next = atmosphere.cyclePreset();
      state.weatherKey = next.key;
      hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
      raceManager.pushBanner('气氛切换', `${next.label} // ${next.jp}`, 'cyan');
    },
    onSelectQuality: (q) => selectQuality(q),
    onCycleCam: () => {
      const m = cameraRig.cycleMode();
      raceManager.pushBanner('视角切换', m.label, 'cyan');
    },
    onToggleMute: () => audio.toggleMute(),
    onToggleFullscreen: () => {
      if (window.desktopApp?.toggleFullscreen) {
        window.desktopApp.toggleFullscreen();
      } else if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
      } else {
        document.exitFullscreen?.();
      }
    },
    onQuitApp: () => window.desktopApp?.quitApp?.(),
    onStartEvent: (id) => {
      enterDriveMode();
      raceManager.startEventById(id, physics);
      cameraRig.snapBehind(physics);
    },
    onRetryEvent: () => {
      if (raceManager.activeEvent) {
        raceManager.startEventById(raceManager.activeEvent.id, physics);
        cameraRig.snapBehind(physics);
      }
    },
    onFreeRoam: () => {
      raceManager.exitToFreeRoam(physics);
    },
    onEnterGate: () => {
      const g = raceManager.getNearbyGate(physics);
      if (g) {
        raceManager.startEventById(g.id, physics);
        cameraRig.snapBehind(physics);
      }
    },
  };

  hud = new HUD(callbacks);

  const assets = await assetLoader.loadAll(
    (pct, label) => {
      hud.setLoadingProgress(pct, `正在加载 ${label}...`);
    },
    gameRenderer.getMaxAnisotropy()
  );
  applyCarManifest(assets.manifest);

  const cityBuilder = new CityBuilder(scene, assets, atmosphere);
  const { layout } = cityBuilder.build();

  const traffic = new TrafficManager(scene, assets, layout);
  const audio = new EngineAudio();

  const physics = new VehiclePhysics(layout);
  physics.reset(0, 0, 26, 0);

  const vehicleCtrl = new VehicleController(scene, assets, physics);
  const raceAI = new RaceAI(scene, assets, layout);
  const raceManager = new RaceManager(scene, assets, layout, raceAI, audio);
  const cameraRig = new CameraRig(camera, layout);
  const minimap = new Minimap(document.getElementById('minimap-canvas'), layout);
  const input = new InputManager();

  function selectCar(id) {
    state.carId = id;
    vehicleCtrl.selectCar(id);
    hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
  }
  function selectPaint(idx) {
    vehicleCtrl.setPaint(idx);
    state.paintIdx = vehicleCtrl.activePaintIndex;
    hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
  }
  function selectWeather(key) {
    state.weatherKey = key;
    atmosphere.transitionTo(key);
    hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
  }
  function selectQuality(q) {
    state.qualityKey = q;
    gameRenderer.setQuality(q);
    hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
  }
  function enterDriveMode() {
    audio.unlock();
    document.activeElement?.blur?.();
    window.focus();
    gameRenderer.renderer?.domElement?.focus?.();
    state.inGarage = false;
    cameraRig.setTitleShowcase(false);
    cameraRig.snapBehind(physics);
    hud.showGarage(false);
  }
  function openGarage() {
    state.inGarage = true;
    cameraRig.setTitleShowcase(true);
    hud.showGarage(true);
  }

  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button');
    if (btn) btn.blur();
  });

  const unlockOnAction = () => audio.unlock();
  window.addEventListener('pointerdown', unlockOnAction, { once: true });
  window.addEventListener('keydown', unlockOnAction, { once: true });

  input.onKey('KeyC', () => !state.inGarage && callbacks.onCycleCam());
  input.onKey('KeyT', () => callbacks.onCycleWeather());
  input.onKey('KeyV', () => callbacks.onCycleCar());
  input.onKey('KeyP', () => callbacks.onCyclePaint());
  input.onKey('KeyG', () => {
    if (state.inGarage) return;
    physics.manualMode = !physics.manualMode;
    raceManager.pushBanner('变速箱切换', physics.manualMode ? '手动挡 (Q/E 换挡)' : '自动挡', 'cyan');
  });
  input.onKey('KeyE', () => !state.inGarage && physics.shiftUp());
  input.onKey('KeyQ', () => !state.inGarage && physics.shiftDown());
  input.onKey('KeyR', () => {
    if (state.inGarage) return;
    const sp = layout.getNearestRoadSpawn(physics.x, physics.z, physics.y);
    physics.reset(sp.x, sp.y, sp.z, sp.heading);
    cameraRig.snapBehind(physics);
    raceManager.pushBanner('车辆复位', '已回到最近道路', 'cyan');
  });
  input.onKey('KeyM', () => {
    if (!state.inGarage) hud.toggleEventsModal();
  });
  input.onKey('F3', () => hud.toggleInputDebug());
  input.onKey('F11', () => {
    if (!window.desktopApp?.isDesktop) callbacks.onToggleFullscreen();
  });
  input.onKey('Enter', () => {
    if (state.inGarage) enterDriveMode();
    else if (raceManager.getNearbyGate(physics)) callbacks.onEnterGate();
  });
  input.onKey('Escape', () => {
    if (hud.eventsOpen) hud.toggleEventsModal(false);
    else if (state.inGarage) enterDriveMode();
    else openGarage();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    atmosphere.onResize();
    gameRenderer.resize();
  });

  atmosphere.registerSceneForCSM(scene);
  hud.setLoadingProgress(0.98, '正在预编译着色器与车辆贴图...');
  const uploadedTextures = new Set();
  for (const v of traffic.vehicles) {
    v.mesh.visible = true;
    v.mesh.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
          const tex = m[k];
          if (tex && !uploadedTextures.has(tex)) {
            uploadedTextures.add(tex);
            gameRenderer.renderer.initTexture(tex);
          }
        }
      }
    });
  }
  gameRenderer.renderer.compile(scene, camera);

  hud.populateEvents(layout.raceEvents);
  hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
  hud.hideLoading(gameRenderer.backendName);
  openGarage();

  let currentFps = 60;
  let lastFrameMs = 0;
  let lastRenderMs = 0;

  window.__TOKYO_DEBUG = {
    getState: () => ({
      backend: gameRenderer.backendName,
      gpu: gameRenderer.gpuName,
      fps: currentFps,
      lastFrameMs: +lastFrameMs.toFixed(2),
      lastRenderMs: +lastRenderMs.toFixed(2),
      programs: gameRenderer.renderer.info.programs?.length || 0,
      visibleTraffic: traffic.vehicles.filter((v) => v.mesh.visible).length,
      shadowTraffic: traffic.vehicles.filter((v) => v.mesh.visible && v.castsShadow).length,
      speedKmh: Math.round(physics.speedKmh),
      gear: physics.gear,
      x: +physics.x.toFixed(2),
      y: +physics.y.toFixed(2),
      groundY: +physics.groundY.toFixed(2),
      z: +physics.z.toFixed(2),
      isAirborne: physics.isAirborne,
      bodyPitch: +physics.bodyPitch.toFixed(3),
      chassisHeave: +physics.chassisHeave.toFixed(4),
      wheelTravel: physics.wheelTravel.map((v) => +v.toFixed(4)),
      inGarage: state.inGarage,
      carId: state.carId,
      weather: state.weatherKey,
      quality: state.qualityKey,
      drawCalls: gameRenderer.lastRenderInfo?.calls ?? gameRenderer.renderer.info.render.calls,
      triangles: gameRenderer.lastRenderInfo?.triangles ?? gameRenderer.renderer.info.render.triangles,
      trafficCount: traffic.vehicles.length,
    }),
    setCameraMode: (idx) => {
      cameraRig.modeIndex = idx;
    },
    setWeather: (k) => {
      state.weatherKey = k;
      atmosphere.setPresetImmediate(k);
      hud.syncGarageSelection(state.carId, state.paintIdx, state.weatherKey, state.qualityKey);
    },
    selectCar: (id) => selectCar(id),
    enterDrive: () => enterDriveMode(),
    openGarage: () => openGarage(),
    setNitro: (active) => {
      state.debugNitro = !!active;
    },
    getTrafficTypes: () => traffic.vehicles.map((v) => v.mesh?.name || 'traffic'),
    teleportBehindTraffic: (idx = 0, dist = 13) => {
      const groundCars = traffic.vehicles.filter((v) => !v.route.isHighway);
      const midCars = groundCars.filter((v) => Math.abs(v.x) < 300 && Math.abs(v.z) < 280);
      const pool = midCars.length ? midCars : groundCars;
      const v = pool[idx % pool.length] || traffic.vehicles[0];
      if (!v) return null;
      const x = v.mesh.position.x + Math.sin(v.heading) * dist;
      const z = v.mesh.position.z + Math.cos(v.heading) * dist;
      const vx = -Math.sin(v.heading) * v.speed;
      const vz = -Math.cos(v.heading) * v.speed;
      physics.reset(x, v.y || 0, z, v.heading);
      physics.vx = vx;
      physics.vz = vz;
      physics.speed = v.speed;
      physics.speedKmh = v.speed * 3.6;
      cameraRig.snapBehind(physics);
      return { x, y: v.y || 0, z, heading: v.heading };
    },
    teleport: (x, y, z, heading = 0, vx = 0, vy = 0, vz = 0) => {
      physics.reset(x, y, z, heading);
      physics.vx = vx;
      physics.vy = vy;
      physics.vz = vz;
      physics.speed = Math.hypot(vx, vz);
      physics.speedKmh = physics.speed * 3.6;
      cameraRig.snapBehind(physics);
    },
    measureFrames: (count = 40) =>
      new Promise((resolve) => {
        const frames = [];
        const renders = [];
        const programsStart = gameRenderer.renderer.info.programs?.length || 0;
        let prev = performance.now();
        const step = () => {
          const t = performance.now();
          frames.push(t - prev);
          renders.push(lastRenderMs);
          prev = t;
          if (frames.length >= count) {
            const sortedF = [...frames].sort((a, b) => a - b);
            const sumF = frames.reduce((a, b) => a + b, 0);
            const sumR = renders.reduce((a, b) => a + b, 0);
            resolve({
              count: frames.length,
              minMs: +sortedF[0].toFixed(2),
              medianMs: +sortedF[Math.floor(sortedF.length / 2)].toFixed(2),
              p95Ms: +sortedF[Math.min(sortedF.length - 1, Math.floor(sortedF.length * 0.95))].toFixed(2),
              maxMs: +sortedF[sortedF.length - 1].toFixed(2),
              avgFps: Math.round((frames.length * 1000) / Math.max(1, sumF)),
              avgRenderMs: +(sumR / renders.length).toFixed(2),
              programsStart,
              programsEnd: gameRenderer.renderer.info.programs?.length || 0,
              visibleTraffic: traffic.vehicles.filter((v) => v.mesh.visible).length,
              shadowTraffic: traffic.vehicles.filter((v) => v.mesh.visible && v.castsShadow).length,
            });
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(() => {
          prev = performance.now();
          requestAnimationFrame(step);
        });
      }),
  };

  let lastTime = performance.now();
  let elapsed = 0;
  let hudTick = 0;
  let fpsCount = 0;
  let fpsElapsed = 0;

  gameRenderer.renderer.setAnimationLoop(() => {
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - lastTime) / 1000);
    lastFrameMs = rawDt * 1000;
    const dt = Math.min(0.05, rawDt);
    lastTime = now;
    elapsed += dt;

    fpsCount++;
    fpsElapsed += rawDt;
    let pushFps = null;
    if (fpsElapsed >= 0.4) {
      currentFps = Math.round(fpsCount / fpsElapsed);
      pushFps = currentFps;
      fpsCount = 0;
      fpsElapsed = 0;
    }

    const driveInputs =
      state.inGarage || hud.eventsOpen
        ? { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false }
        : input.getDriveInputs();

    if (!state.inGarage && state.debugNitro) {
      physics.nitro = 100;
      driveInputs.nitro = true;
      driveInputs.throttle = 1;
    }

    physics.step(dt, driveInputs, atmosphere.wetness, traffic, raceAI);
    cameraRig.update(dt, physics);
    vehicleCtrl.update(dt, atmosphere.nightFactor, camera.quaternion);

    cityBuilder.update(dt, physics, elapsed, traffic.signalPhase);
    atmosphere.update(dt, camera.position, physics);
    traffic.update(dt, physics, atmosphere.nightFactor);
    raceManager.update(dt, physics, elapsed);
    audio.update(physics, driveInputs, atmosphere.wetness, 0);

    const r0 = performance.now();
    gameRenderer.render();
    lastRenderMs = performance.now() - r0;

    hudTick++;
    if (!state.inGarage) {
      if (hudTick % 2 === 0 || pushFps !== null) {
        hud.update(pushFps, physics, raceManager, state.weatherKey, driveInputs, input.debugState);
      }
      if (hudTick % 2 === 0) {
        minimap.render(physics, raceManager, raceAI);
      }
    }

    input.endFrame();
  });
}

bootstrap().catch((err) => {
  console.error('东京地平线 初始化异常:', err);
  const el = document.getElementById('load-status');
  if (el) el.textContent = `初始化失败: ${err.message}`;
});

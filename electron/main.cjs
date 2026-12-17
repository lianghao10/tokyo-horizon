const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const IS_SMOKE = process.env.TOKYO_SMOKE_TEST === '1';

app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.hdr': 'application/octet-stream',
  '.wasm': 'application/wasm',
};

function startDistServer(distRoot) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = decodeURIComponent((req.url || '/').split('?')[0]);
      const safeRel = reqUrl === '/' ? 'index.html' : reqUrl.replace(/^\/+/, '');
      let filePath = path.resolve(distRoot, safeRel);
      if (!filePath.startsWith(distRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distRoot, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

let mainWindow = null;
let staticServer = null;

async function createWindow() {
  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');
  mainWindow = new BrowserWindow({
    title: '东京地平线 — 海岸都市开放世界竞速',
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#040712',
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  mainWindow.webContents.setBackgroundThrottling(false);

  const smokeErrors = [];
  if (IS_SMOKE) {
    mainWindow.webContents.on('console-message', (ev) => {
      if (ev?.level === 3 || ev?.level === 'error') {
        smokeErrors.push(String(ev.message || ''));
      }
    });
    mainWindow.webContents.on('did-fail-load', (_ev, code, desc) => {
      smokeErrors.push(`did-fail-load(${code}): ${desc}`);
    });
    mainWindow.webContents.on('render-process-gone', (_ev, details) => {
      smokeErrors.push(`render-process-gone: ${details?.reason || 'unknown'}`);
    });
  }

  if (process.env.ELECTRON_DEV_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_DEV_URL);
  } else {
    const distRoot = path.join(__dirname, '..', 'dist');
    const started = await startDistServer(distRoot);
    staticServer = started.server;
    await mainWindow.loadURL(started.url);
  }

  if (IS_SMOKE) {
    const deadline = Date.now() + 28000;
    let ready = false;
    let state = null;
    let downtownState = null;
    let live04Diag = null;
    let live09Steady = null;
    let loadStatus = '';
    const screenshots = [];
    const smokeOutDir = process.env.TOKYO_SMOKE_DIR || '';
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
    const snap = async (filename) => {
      if (!smokeOutDir || !mainWindow || mainWindow.isDestroyed()) return;
      fs.mkdirSync(smokeOutDir, { recursive: true });
      const img = await mainWindow.webContents.capturePage();
      const outFp = path.join(smokeOutDir, filename);
      fs.writeFileSync(outFp, img.toPNG());
      screenshots.push(outFp);
    };

    while (Date.now() < deadline) {
      await waitMs(400);
      if (!mainWindow || mainWindow.isDestroyed()) break;
      try {
        const probe = await mainWindow.webContents.executeJavaScript(`(() => {
          const ls = document.getElementById('loading-screen');
          const st = document.getElementById('load-status');
          return {
            hidden: !!(ls && ls.classList.contains('hidden')),
            loadStatus: st ? st.textContent : '',
            hasDebug: !!window.__TOKYO_DEBUG,
            state: window.__TOKYO_DEBUG ? window.__TOKYO_DEBUG.getState() : null,
          };
        })()`);
        loadStatus = probe?.loadStatus || loadStatus;
        if (probe?.hidden && probe?.hasDebug) {
          ready = true;
          state = probe.state;
          break;
        }
        if (loadStatus && loadStatus.includes('初始化失败')) {
          smokeErrors.push(loadStatus);
          break;
        }
      } catch (err) {
        smokeErrors.push(`executeJavaScript failed: ${err?.message || err}`);
        break;
      }
    }

    const waitFrames = async (count = 5) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      await mainWindow.webContents.executeJavaScript(`new Promise((resolve) => {
        let n = 0;
        const tick = () => (++n >= ${count} ? resolve(true) : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      })`);
    };

    if (ready && smokeOutDir) {
      const failTimer = setTimeout(() => {
        console.error('SMOKE_TIMEOUT after 95s');
        process.exit(2);
      }, 95000);
      try {
        await waitFrames(8);
        await snap('live_01_garage.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.enterDrive();
          window.__TOKYO_DEBUG.setWeather('golden_sunset');
          window.__TOKYO_DEBUG.teleport(0, 0, -35, 0, 0, 0, -24);
        })()`);
        await waitMs(450);
        await waitFrames(6);
        await snap('live_02_sunset_street.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.teleport(180.5, 9.5, -52, Math.PI, 0, 0, 18);
        })()`);
        await waitMs(250);
        await waitFrames(6);
        await snap('live_03_c1_exit.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.teleport(-142, 0, -191.2, -Math.PI / 2, 16, 0, 0);
        })()`);
        await waitMs(220);
        await waitFrames(6);
        await snap('live_03b_ramp_climb.png');

        const t0 = Date.now();
        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setWeather('coastal_day');
        })()`);
        const tWeatherSetMs = Date.now() - t0;
        const tW = Date.now();
        await waitMs(1200);
        await waitFrames(18);
        const tFrames18Ms = Date.now() - tW;
        const tTp0 = Date.now();
        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.teleportBehindTraffic(1, 11.5);
        })()`);
        const tTeleportMs = Date.now() - tTp0;
        const t30_0 = Date.now();
        await waitMs(950);
        await waitFrames(30);
        const tFrames30Ms = Date.now() - t30_0;
        const steady40 = await mainWindow.webContents.executeJavaScript('window.__TOKYO_DEBUG.measureFrames(40)');
        downtownState = await mainWindow.webContents.executeJavaScript('window.__TOKYO_DEBUG.getState()');
        live04Diag = { tWeatherSetMs, tFrames18Ms, tTeleportMs, tFrames30Ms, steady40 };
        await snap('live_04_day_traffic.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setWeather('blue_twilight');
          window.__TOKYO_DEBUG.teleport(0, 0, 115, 0, 0, 0, -16);
        })()`);
        await waitMs(950);
        await waitFrames(8);
        await snap('live_05_twilight_city.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.teleport(0, 0, 40, 0, 0, 0, -45);
          window.__TOKYO_DEBUG.setNitro(true);
        })()`);
        await waitMs(220);
        await waitFrames(12);
        await snap('live_06_nitro_vfx.png');
        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setNitro(false);
          window.__TOKYO_DEBUG.setWeather('golden_sunset');
          window.__TOKYO_DEBUG.teleport(0, 14.3, 628, 0.25, 0, 0, 0);
        })()`);
        await waitMs(600);
        await waitFrames(8);
        await snap('live_07_tokyo_tower.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setWeather('blue_twilight');
          window.__TOKYO_DEBUG.teleport(-45, 0.5, 735, -1.89, 0, 0, 0);
        })()`);
        await waitMs(650);
        await waitFrames(8);
        await snap('live_08_ferris_odaiba.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.selectCar('traffic_su7_ultra');
          window.__TOKYO_DEBUG.setWeather('golden_sunset');
          window.__TOKYO_DEBUG.teleport(0, 0, -88, 0, 0, 0, -30);
          window.__TOKYO_DEBUG.setNitro(true);
        })()`);
        await waitMs(600);
        await waitFrames(10);
        live09Steady = await mainWindow.webContents.executeJavaScript('window.__TOKYO_DEBUG.measureFrames(55)');
        await snap('live_09_new_car_su7ultra.png');
        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setNitro(false);
        })()`);

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.selectCar('traffic_porsche');
          window.__TOKYO_DEBUG.setWeather('coastal_day');
          window.__TOKYO_DEBUG.teleport(0, 0, -52, 0, 0, 0, 0);
        })()`);
        await waitMs(750);
        await waitFrames(10);
        await snap('live_10_porsche_trees.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.selectCar('traffic_sedan');
          window.__TOKYO_DEBUG.setWeather('coastal_day');
          window.__TOKYO_DEBUG.teleport(0, 0, -120, 0, 0, 0, -22);
        })()`);
        await waitMs(700);
        await waitFrames(18);
        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.openGarage();
        })()`);
        await waitMs(350);
        await waitFrames(8);
        await snap('live_11_wheel_sedan.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.enterDrive();
          window.__TOKYO_DEBUG.setWeather('coastal_day');
          window.__TOKYO_DEBUG.teleport(0, 0, -448, 0, 0, 0, -14);
        })()`);
        await waitMs(500);
        await waitFrames(10);
        await snap('live_12_organic_boundary.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setWeather('coastal_day');
          window.__TOKYO_DEBUG.teleport(-55, 0, 412, -2.55, 0, 0, 0);
        })()`);
        await waitMs(550);
        await waitFrames(10);
        await snap('live_13_hd_ocean_day.png');

        await mainWindow.webContents.executeJavaScript(`(() => {
          window.__TOKYO_DEBUG.setWeather('golden_sunset');
          window.__TOKYO_DEBUG.teleport(-38, 0.5, 732, 0.55, 0, 0, 0);
        })()`);
        await waitMs(750);
        await waitFrames(10);
        await snap('live_14_hd_ocean_sunset.png');

        state = await mainWindow.webContents.executeJavaScript('window.__TOKYO_DEBUG.getState()');
      } catch (err) {
        smokeErrors.push(`smoke screenshot phase failed: ${err?.message || err}`);
      } finally {
        clearTimeout(failTimer);
      }
    }

    const ok = smokeErrors.length === 0 && ready;
    console.log('SMOKE_RESULT:', JSON.stringify({
      ok,
      ready,
      errors: smokeErrors,
      loadStatus,
      downtownState,
      live04Diag,
      live09Steady,
      state,
      screenshots,
    }));
    if (staticServer) {
      try {
        staticServer.close();
      } catch (_) {}
      staticServer = null;
    }
    app.exit(ok ? 0 : 1);
    return;
  }

  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow) return;
    mainWindow.focus();
    mainWindow.webContents.focus();
  });

  // OS-level raw keyboard hook before Windows IME or DOM focus can swallow/remap keys
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.code === 'F11' || input.key === 'F11')) {
      if (!input.isAutoRepeat && mainWindow) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      }
      event.preventDefault();
      return;
    }
    if (input.type === 'keyDown' || input.type === 'keyUp') {
      mainWindow?.webContents.send('native-key', {
        type: input.type,
        code: input.code || '',
        key: input.key || '',
        isAutoRepeat: !!input.isAutoRepeat,
      });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('app:toggle-fullscreen', () => {
  if (!mainWindow) return;
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
});

ipcMain.on('app:quit', () => {
  app.quit();
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (staticServer) {
    try {
      staticServer.close();
    } catch (_) {}
    staticServer = null;
  }
  app.quit();
});

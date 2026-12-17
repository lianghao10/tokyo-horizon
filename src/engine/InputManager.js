const KEYCODE_MAP = {
  87: 'KeyW',
  83: 'KeyS',
  65: 'KeyA',
  68: 'KeyD',
  38: 'ArrowUp',
  40: 'ArrowDown',
  37: 'ArrowLeft',
  39: 'ArrowRight',
  32: 'Space',
  16: 'ShiftLeft',
  13: 'Enter',
  27: 'Escape',
  67: 'KeyC',
  84: 'KeyT',
  86: 'KeyV',
  80: 'KeyP',
  71: 'KeyG',
  81: 'KeyQ',
  69: 'KeyE',
  82: 'KeyR',
  77: 'KeyM',
  114: 'F3',
  122: 'F11',
};

const CHAR_MAP = {
  w: 'KeyW',
  s: 'KeyS',
  a: 'KeyA',
  d: 'KeyD',
  ' ': 'Space',
  c: 'KeyC',
  t: 'KeyT',
  v: 'KeyV',
  p: 'KeyP',
  g: 'KeyG',
  q: 'KeyQ',
  e: 'KeyE',
  r: 'KeyR',
  m: 'KeyM',
};

export class InputManager {
  constructor() {
    this.keys = new Set();
    this.justPressed = new Set();
    this.listeners = new Map();
    this.gamepadIndex = null;
    this.prevPadButtons = [];
    this.padBaseline = null;
    this.padBaselineButtons = [];
    this.padActivated = false;

    this.debugState = {
      w: false,
      a: false,
      s: false,
      d: false,
      handbrake: false,
      nitro: false,
      lastCode: '无',
      source: '等待输入',
      gamepadActive: false,
    };

    // 1. OS-level native keyboard stream when running in Electron desktop wrapper
    this._unsubNative = window.desktopApp?.onNativeKey?.((ev) => {
      this._handleKey(ev.type === 'keyDown', ev.code, ev.key, 0, 'Electron原生');
    });

    // 2. Capture-phase DOM keyboard events for browser & Electron fallback
    window.addEventListener(
      'keydown',
      (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
          e.preventDefault();
        }
        this._handleKey(true, e.code, e.key, e.keyCode || e.which || 0, '浏览器');
      },
      { capture: true }
    );

    window.addEventListener(
      'keyup',
      (e) => {
        this._handleKey(false, e.code, e.key, e.keyCode || e.which || 0, '浏览器');
      },
      { capture: true }
    );

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
      this.padBaseline = {
        ax0: e.gamepad.axes[0] || 0,
        rt: e.gamepad.buttons[7]?.value || 0,
        lt: e.gamepad.buttons[6]?.value || 0,
      };
      this.padBaselineButtons = e.gamepad.buttons.map((b) => !!b.pressed);
      this.padActivated = false;
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.gamepadIndex === e.gamepad.index) {
        this.gamepadIndex = null;
        this.padBaseline = null;
        this.padBaselineButtons = [];
        this.padActivated = false;
      }
    });
  }

  _normalizeCode(code, key, keyCode) {
    if (code && (code.startsWith('Key') || code.startsWith('Arrow') || code === 'Space' || code.startsWith('Shift') || code === 'Enter' || code === 'Escape' || code.startsWith('F'))) {
      return code;
    }
    if (keyCode && KEYCODE_MAP[keyCode]) return KEYCODE_MAP[keyCode];
    if (key) {
      const low = key.toLowerCase();
      if (CHAR_MAP[low]) return CHAR_MAP[low];
      if (key.startsWith('Arrow') || key === 'Enter' || key === 'Escape' || key === 'Shift' || key.startsWith('F')) {
        return key === 'Shift' ? 'ShiftLeft' : key;
      }
    }
    return code || '';
  }

  _handleKey(isDown, code, key, keyCode, source) {
    const norm = this._normalizeCode(code, key, keyCode);
    if (!norm) return;
    if (isDown) {
      if (!this.keys.has(norm)) {
        this.justPressed.add(norm);
        this._emit(norm);
      }
      this.keys.add(norm);
      this.debugState.lastCode = norm;
      this.debugState.source = source;
    } else {
      this.keys.delete(norm);
      if (code) this.keys.delete(code);
    }
  }

  onKey(code, fn) {
    if (!this.listeners.has(code)) this.listeners.set(code, []);
    this.listeners.get(code).push(fn);
  }

  _emit(code) {
    const fns = this.listeners.get(code);
    if (fns) {
      for (const fn of fns) fn();
    }
  }

  wasPressed(code) {
    return this.justPressed.has(code);
  }

  endFrame() {
    this.justPressed.clear();
  }

  getDriveInputs() {
    const wDown = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const sDown = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const aDown = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const dDown = this.keys.has('KeyD') || this.keys.has('ArrowRight');

    let throttle = wDown ? 1 : 0;
    let brake = sDown ? 1 : 0;
    let steer = (aDown ? 1 : 0) - (dDown ? 1 : 0);
    let handbrake = this.keys.has('Space');
    let nitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Merge HTML5 Gamepad analog controls only after real deliberate delta from resting snapshot
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = this.gamepadIndex !== null ? pads[this.gamepadIndex] : pads[0];
    if (pad) {
      const rawAx0 = pad.axes[0] || 0;
      const rawRt = pad.buttons[7]?.value || 0;
      const rawLt = pad.buttons[6]?.value || 0;
      if (!this.padBaseline) {
        this.padBaseline = { ax0: rawAx0, rt: rawRt, lt: rawLt };
        this.padBaselineButtons = pad.buttons.map((b) => !!b.pressed);
      }
      if (!this.padActivated) {
        const btnDelta = pad.buttons.some((b, idx) => !!b.pressed && !this.padBaselineButtons[idx]);
        const delta =
          Math.abs(rawAx0 - this.padBaseline.ax0) > 0.30 ||
          Math.abs(rawRt - this.padBaseline.rt) > 0.20 ||
          Math.abs(rawLt - this.padBaseline.lt) > 0.20 ||
          btnDelta;
        if (delta) this.padActivated = true;
      }
      if (this.padActivated) {
        const axis = Math.abs(rawAx0) > 0.12 ? -rawAx0 : 0;
        if (Math.abs(axis) > Math.abs(steer)) steer = axis;
        const rt = this.padBaseline.rt > 0.85 ? 1 - rawRt : rawRt;
        const lt = this.padBaseline.lt > 0.85 ? 1 - rawLt : rawLt;
        throttle = Math.max(throttle, rt > 0.05 ? rt : 0);
        brake = Math.max(brake, lt > 0.05 ? lt : 0);
        if (pad.buttons[0]?.pressed || pad.buttons[1]?.pressed) handbrake = true;
        if (pad.buttons[2]?.pressed || pad.buttons[5]?.pressed) nitro = true;

        const checkBtn = (idx, code) => {
          const down = !!pad.buttons[idx]?.pressed;
          if (down && !this.prevPadButtons[idx]) {
            this.justPressed.add(code);
            this._emit(code);
          }
          this.prevPadButtons[idx] = down;
        };
        checkBtn(3, 'KeyC');
        checkBtn(9, 'Escape');
        checkBtn(4, 'KeyQ');
        checkBtn(8, 'KeyR');
      }
    }

    this.debugState.w = wDown;
    this.debugState.a = aDown;
    this.debugState.s = sDown;
    this.debugState.d = dDown;
    this.debugState.handbrake = handbrake;
    this.debugState.nitro = nitro;
    this.debugState.gamepadActive = this.padActivated;

    return {
      throttle: Math.min(1, Math.max(0, throttle)),
      brake: Math.min(1, Math.max(0, brake)),
      steer: Math.min(1, Math.max(-1, steer)),
      handbrake,
      nitro,
    };
  }
}

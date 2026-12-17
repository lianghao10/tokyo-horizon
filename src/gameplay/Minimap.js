import {
  AVENUE_COORDS,
  EXPRESSWAY_SIZE,
  EXPRESSWAY_R,
  EXPRESSWAY_RAMPS,
  RAINBOW_Z_START,
  RAINBOW_Z_END,
  ODAIBA_CENTER_Z,
  ODAIBA_RADIUS,
} from '../world/WorldLayout.js';

export class Minimap {
  constructor(canvas, layout) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.size = 192;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = this.size * dpr;
    canvas.height = this.size * dpr;
    this.ctx.scale(dpr, dpr);
  }

  render(physics, raceManager, raceAI) {
    const ctx = this.ctx;
    const s = this.size;
    const half = s * 0.5;
    const scale = 0.36;

    ctx.clearRect(0, 0, s, s);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 3, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = 'rgba(10, 14, 24, 0.84)';
    ctx.fillRect(0, 0, s, s);

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(physics.heading);
    ctx.translate(-physics.x * scale, -physics.z * scale);

    ctx.fillStyle = 'rgba(34, 44, 66, 0.58)';
    for (const b of this.layout.blocks) {
      ctx.fillRect(b.x0 * scale, b.z0 * scale, b.w * scale, b.d * scale);
    }

    ctx.fillStyle = 'rgba(0, 75, 125, 0.45)';
    ctx.fillRect(-520 * scale, 425 * scale, 1040 * scale, 480 * scale);

    ctx.fillStyle = 'rgba(54, 64, 84, 0.82)';
    ctx.beginPath();
    ctx.arc(0, ODAIBA_CENTER_Z * scale, ODAIBA_RADIUS * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(170, 210, 255, 0.85)';
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(0, RAINBOW_Z_START * scale);
    ctx.lineTo(0, RAINBOW_Z_END * scale);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(130, 155, 200, 0.65)';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    for (const a of AVENUE_COORDS) {
      ctx.moveTo(a * scale, -490 * scale);
      ctx.lineTo(a * scale, 425 * scale);
      if (a <= 360) {
        ctx.moveTo(-490 * scale, a * scale);
        ctx.lineTo(490 * scale, a * scale);
      }
    }
    ctx.stroke();

    const hs = EXPRESSWAY_SIZE * scale;
    const r = EXPRESSWAY_R * scale;
    ctx.strokeStyle = 'rgba(0, 215, 245, 0.72)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.roundRect(-hs, -hs, hs * 2, hs * 2, r);
    ctx.stroke();

    for (const rm of EXPRESSWAY_RAMPS) {
      ctx.strokeStyle = rm.type === 'off' ? 'rgba(255, 190, 46, 0.92)' : 'rgba(0, 232, 255, 0.85)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      if (rm.axis === 'x') {
        ctx.moveTo(rm.startCoord * scale, rm.fixedCoord * scale);
        ctx.lineTo(rm.endCoord * scale, rm.fixedCoord * scale);
      } else {
        ctx.moveTo(rm.fixedCoord * scale, rm.startCoord * scale);
        ctx.lineTo(rm.fixedCoord * scale, rm.endCoord * scale);
      }
      ctx.stroke();
    }

    if (raceManager.activeEvent) {
      const ev = raceManager.activeEvent;
      ctx.strokeStyle = 'rgba(255, 75, 165, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ev.checkpoints.forEach((cp, idx) => {
        if (idx === 0) ctx.moveTo(cp.x * scale, cp.z * scale);
        else ctx.lineTo(cp.x * scale, cp.z * scale);
      });
      if (ev.type === 'circuit') ctx.closePath();
      ctx.stroke();

      const nextCp = ev.checkpoints[raceManager.cpIndex];
      ctx.fillStyle = '#00f0ff';
      ctx.beginPath();
      ctx.arc(nextCp.x * scale, nextCp.z * scale, 5.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (const ev of this.layout.raceEvents) {
        ctx.fillStyle = ev.type === 'drift' ? '#ff3c90' : '#00d8f5';
        ctx.beginPath();
        ctx.arc(ev.gatePos.x * scale, ev.gatePos.z * scale, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const trap of this.layout.speedTraps) {
        ctx.fillStyle = '#ffd130';
        ctx.fillRect(trap.x * scale - 3, trap.z * scale - 3, 6, 6);
      }
    }

    if (raceAI.active) {
      for (const rival of raceAI.rivals) {
        ctx.fillStyle = '#ff9820';
        ctx.beginPath();
        ctx.arc(rival.x * scale, rival.z * scale, 4.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(half, half - 8);
    ctx.lineTo(half + 6, half + 6);
    ctx.lineTo(half, half + 3);
    ctx.lineTo(half - 6, half + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }
}

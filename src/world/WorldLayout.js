export const WORLD_HALF = 560;
export const AVENUE_COORDS = [-360, -180, 0, 180, 360];
export const ROAD_HALF_W = 11.5;
export const SIDEWALK_W = 5.0;
export const CORRIDOR_HALF_W = ROAD_HALF_W + SIDEWALK_W; // 16.5m
export const SIDEWALK_H = 0.16;

export const EXPRESSWAY_SIZE = 180;
export const EXPRESSWAY_R = 66;
export const EXPRESSWAY_Y = 9.5;
export const EXPRESSWAY_HALF_W = 7.6;

export const RAINBOW_HALF_W = 9.5;
export const RAINBOW_Z_START = 385;
export const RAINBOW_Z_SPAN_START = 455;
export const RAINBOW_Z_SPAN_END = 635;
export const RAINBOW_Z_END = 695;
export const ODAIBA_CENTER_Z = 750;
export const ODAIBA_RADIUS = 60;
export const ODAIBA_Y = 0.5;

export const STUNT_RAMPS = [
  {
    id: 'stunt_avenue',
    name: '中央大道飞跃跳台',
    startX: 5.6,
    startZ: -48,
    dirX: 0,
    dirZ: -1,
    length: 26,
    height: 3.2,
    halfW: 2.6,
    baseY: 0,
  },
  {
    id: 'stunt_harbor',
    name: '海湾广场飞跃跳台',
    startX: 52,
    startZ: 360,
    dirX: 1,
    dirZ: 0,
    length: 26,
    height: 3.2,
    halfW: 2.6,
    baseY: 0,
  },
];

export function evaluateStuntRamp(ramp, x, z) {
  const dx = x - ramp.startX;
  const dz = z - ramp.startZ;
  const along = dx * ramp.dirX + dz * ramp.dirZ;
  const lat = Math.abs(dx * -ramp.dirZ + dz * ramp.dirX);
  if (along < 0 || along > ramp.length || lat > ramp.halfW) return null;

  const t = along / ramp.length;
  const y = ramp.baseY + ramp.height * t * t;
  const slope = (2 * ramp.height * t) / ramp.length;
  const nx = -slope * ramp.dirX;
  const nz = -slope * ramp.dirZ;
  const inv = 1 / Math.hypot(nx, 1, nz);
  return { y, nx: nx * inv, ny: inv, nz: nz * inv, slopeSin: slope * inv };
}

export function evaluateRainbowBridge(x, z) {
  const dzOdaiba = z - ODAIBA_CENTER_Z;
  if (z >= RAINBOW_Z_END - 2 && Math.hypot(x, dzOdaiba) <= ODAIBA_RADIUS + 2) {
    return { y: ODAIBA_Y, nx: 0, ny: 1, nz: 0, zone: 'odaiba' };
  }
  if (z < RAINBOW_Z_START || z > RAINBOW_Z_END || Math.abs(x) > RAINBOW_HALF_W + 0.4) {
    return null;
  }

  let y = 0;
  let dhdz = 0;
  if (z < RAINBOW_Z_SPAN_START) {
    const len = RAINBOW_Z_SPAN_START - RAINBOW_Z_START;
    const t = (z - RAINBOW_Z_START) / len;
    y = 14.2 * 0.5 * (1 - Math.cos(Math.PI * t));
    dhdz = (14.2 * 0.5 * Math.PI * Math.sin(Math.PI * t)) / len;
    const inv = 1 / Math.hypot(1, dhdz);
    return { y, nx: 0, ny: inv, nz: -dhdz * inv, zone: 'rampN' };
  }
  if (z <= RAINBOW_Z_SPAN_END) {
    const len = RAINBOW_Z_SPAN_END - RAINBOW_Z_SPAN_START;
    const t = (z - RAINBOW_Z_SPAN_START) / len;
    y = 14.2 + 1.3 * Math.sin(Math.PI * t);
    dhdz = (1.3 * Math.PI * Math.cos(Math.PI * t)) / len;
    const inv = 1 / Math.hypot(1, dhdz);
    return { y, nx: 0, ny: inv, nz: -dhdz * inv, zone: 'span' };
  }
  const len = RAINBOW_Z_END - RAINBOW_Z_SPAN_END;
  const t = (z - RAINBOW_Z_SPAN_END) / len;
  y = ODAIBA_Y + (14.2 - ODAIBA_Y) * 0.5 * (1 + Math.cos(Math.PI * t));
  dhdz = -((14.2 - ODAIBA_Y) * 0.5 * Math.PI * Math.sin(Math.PI * t)) / len;
  const inv = 1 / Math.hypot(1, dhdz);
  return { y, nx: 0, ny: inv, nz: -dhdz * inv, zone: 'rampS' };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function queryExpresswayLoop(x, z) {
  const half = EXPRESSWAY_SIZE;
  const r = EXPRESSWAY_R;
  const inner = half - r;

  const ax = Math.abs(x);
  const az = Math.abs(z);

  let cx, cz;
  if (ax > inner && az > inner) {
    const sx = Math.sign(x) || 1;
    const sz = Math.sign(z) || 1;
    const ox = sx * inner;
    const oz = sz * inner;
    const dx = x - ox;
    const dz = z - oz;
    const len = Math.hypot(dx, dz) || 1;
    cx = ox + (dx / len) * r;
    cz = oz + (dz / len) * r;
  } else if (ax >= az) {
    cx = Math.sign(x || 1) * half;
    cz = Math.max(-inner, Math.min(inner, z));
  } else {
    cx = Math.max(-inner, Math.min(inner, x));
    cz = Math.sign(z || 1) * half;
  }

  const dist = Math.hypot(x - cx, z - cz);
  const isOutside =
    ax > inner && az > inner
      ? Math.hypot(ax - inner, az - inner) > r
      : Math.max(ax, az) > half;
  return { dist, signedOffset: isOutside ? dist : -dist, cx, cz };
}

export const EXPRESSWAY_RAMPS = [
  {
    id: 'ramp_north',
    type: 'on',
    name: '北环 C1 上桥匝道',
    axis: 'x',
    fixedCoord: -191.2,
    startCoord: -125,
    topCoord: -40,
    endCoord: 25,
    halfW: 4.6,
    dirSign: 1,
  },
  {
    id: 'ramp_east',
    type: 'off',
    name: '东岸 C1 下桥匝道',
    axis: 'z',
    fixedCoord: 191.2,
    startCoord: 125,
    topCoord: 40,
    endCoord: -25,
    halfW: 4.6,
    dirSign: -1,
  },
  {
    id: 'ramp_south',
    type: 'off',
    name: '海湾 C1 下桥匝道',
    axis: 'x',
    fixedCoord: 191.2,
    startCoord: -125,
    topCoord: -40,
    endCoord: 25,
    halfW: 4.6,
    dirSign: 1,
  },
  {
    id: 'ramp_west',
    type: 'on',
    name: '西岸 C1 上桥匝道',
    axis: 'z',
    fixedCoord: -191.2,
    startCoord: 125,
    topCoord: 40,
    endCoord: -25,
    halfW: 4.6,
    dirSign: -1,
  },
];

export function findExpresswayMergeRamp(x, z) {
  for (const r of EXPRESSWAY_RAMPS) {
    const along = r.axis === 'x' ? x : z;
    const perp = r.axis === 'x' ? z : x;
    const minM = Math.min(r.topCoord, r.endCoord);
    const maxM = Math.max(r.topCoord, r.endCoord);
    const edgeCoord = Math.sign(r.fixedCoord) * EXPRESSWAY_SIZE;
    if (along >= minM && along <= maxM && Math.abs(perp - edgeCoord) <= 18) {
      return r;
    }
  }
  return null;
}

export function getRampOuterOffset(ramp, along) {
  const fullOuter = Math.abs(ramp.fixedCoord) + ramp.halfW; // 195.8
  const c1Outer = EXPRESSWAY_SIZE + EXPRESSWAY_HALF_W;      // 187.6
  const minM = Math.min(ramp.topCoord, ramp.endCoord);
  const maxM = Math.max(ramp.topCoord, ramp.endCoord);
  if (along >= minM && along <= maxM) {
    const dFromEnd = Math.abs(along - ramp.endCoord);
    const taper = Math.min(1.0, dFromEnd / 12.0);
    return c1Outer + (fullOuter - c1Outer) * taper;
  }
  return fullOuter;
}

export function evaluateRampAt(ramp, x, z) {
  const along = ramp.axis === 'x' ? x : z;
  const lat = ramp.axis === 'x' ? z - ramp.fixedCoord : x - ramp.fixedCoord;
  const absLat = Math.abs(lat);
  const outwardDir = Math.sign(ramp.fixedCoord);
  const isOutward = lat * outwardDir > 0;
  const outerDist = getRampOuterOffset(ramp, along) - Math.abs(ramp.fixedCoord);
  const latLimit = isOutward ? outerDist : ramp.halfW;
  if (absLat > latLimit) return null;

  const s = ramp.startCoord;
  const top = ramp.topCoord;
  const end = ramp.endCoord;

  const dFromStart = (along - s) * ramp.dirSign;
  const lenClimb = (top - s) * ramp.dirSign;
  const lenTotal = (end - s) * ramp.dirSign;
  if (dFromStart < 0 || dFromStart > lenTotal) return null;

  if (dFromStart >= lenClimb) {
    return { y: EXPRESSWAY_Y, nx: 0, ny: 1, nz: 0, inMerge: true };
  }

  const t = dFromStart / lenClimb;
  const h = EXPRESSWAY_Y * 0.5 * (1 - Math.cos(Math.PI * t));
  const dhdt = (EXPRESSWAY_Y * 0.5 * Math.PI * Math.sin(Math.PI * t)) / lenClimb;
  const slope = dhdt * ramp.dirSign;

  const nx = ramp.axis === 'x' ? -slope : 0;
  const nz = ramp.axis === 'z' ? -slope : 0;
  const invLen = 1 / Math.hypot(nx, 1, nz);
  return { y: h, nx: nx * invLen, ny: invLen, nz: nz * invLen, inMerge: false };
}

export class WorldLayout {
  constructor(manifest) {
    this.manifest = manifest || { buildings: {}, trees: {}, props: {} };
    this.blocks = [];
    this.buildings = [];
    this.trees = [];
    this.lamps = [];
    this.awnings = [];
    this.streetProps = [];
    this.trafficSignals = [];
    this.pocketPlazas = [];
    this.occupiedProps = [];
    this.colliders = [];
    this.pierColliders = [];
    this.spatialGrid = new Map();
    this.cellSize = 40;

    this.speedTraps = [];
    this.raceEvents = [];
    this.trafficRoutes = [];
    this.intersections = [];

    this._buildLayout();
    this._buildSpatialIndex();
  }

  _addCollider(minX, maxX, minZ, maxZ, maxY = 50) {
    this.colliders.push({ minX, maxX, minZ, maxZ, maxY });
  }

  _buildLayout() {
    const rng = mulberry32(20261216);

    for (const ax of AVENUE_COORDS) {
      for (const az of AVENUE_COORDS) {
        if (az <= 360) this.intersections.push({ x: ax, z: az });
      }
    }

    const skyKeys = Object.keys(this.manifest.buildings).filter((k) => k.startsWith('bld_sky_'));
    const comKeys = Object.keys(this.manifest.buildings).filter((k) => k.startsWith('bld_com_'));
    const bayKeys = Object.keys(this.manifest.buildings).filter((k) => k.startsWith('bld_bay_'));
    const indKeys = Object.keys(this.manifest.buildings).filter((k) => k.startsWith('bld_ind_'));

    const parkTreePlacements = [];
    const blockEdgeMeta = [];
    const edges = [-510, -360, -180, 0, 180, 360, 510];
    for (let ix = 0; ix < edges.length - 1; ix++) {
      for (let iz = 0; iz < edges.length - 1; iz++) {
        if (iz === 5) continue; // South of z=376 is coastal bayfront water

        const x0 = edges[ix] + CORRIDOR_HALF_W;
        const x1 = edges[ix + 1] - CORRIDOR_HALF_W;
        const z0 = edges[iz] + CORRIDOR_HALF_W;
        const z1 = edges[iz + 1] - CORRIDOR_HALF_W;
        const cx = (x0 + x1) * 0.5;
        const cz = (z0 + z1) * 0.5;
        const w = x1 - x0;
        const d = z1 - z0;

        const isPark = (ix === 1 && iz === 3) || (ix === 2 && iz === 4);
        const trimNorth = iz === 4 && (ix === 2 || ix === 3);
        const trimSouth = iz === 1 && (ix === 2 || ix === 3);
        const trimWest = ix === 4 && (iz === 2 || iz === 3);
        const trimEast = ix === 1 && (iz === 2 || iz === 3);
        this.blocks.push({ x0, x1, z0, z1, cx, cz, w, d, ix, iz, isPark, trimNorth, trimSouth, trimWest, trimEast });
        blockEdgeMeta.push({ x0, x1, z0, z1, ix, iz, isPark, w, d, cx, cz });

        if (isPark) {
          if (ix === 2 && iz === 4 && this.manifest.buildings.bld_landmark_tower) {
            // Iconic 148m Red-and-White Hyperbolic Lattice Tokyo Tower centered in South Bay Park Plaza
            const tx = cx;
            const tz = cz + 10;
            const info = this.manifest.buildings.bld_landmark_tower;
            this.buildings.push({
              type: 'bld_landmark_tower',
              x: tx,
              y: SIDEWALK_H,
              z: tz,
              rotY: 0,
              sx: 1,
              sy: 1,
              sz: 1,
            });
            const hx = info.width * 0.48;
            const hz = info.depth * 0.48;
            this._addCollider(tx - hx, tx + hx, tz - hz, tz + hz, info.height);
            parkTreePlacements.push({ x0, x1, z0, z1, tower: { tx, tz } });
          } else {
            parkTreePlacements.push({ x0, x1, z0, z1, tower: null });
          }
          continue;
        }

        this._populateBuildingsInBlock(
          x0,
          x1,
          z0,
          z1,
          ix,
          iz,
          rng,
          skyKeys,
          comKeys,
          bayKeys,
          indKeys
        );
      }
    }

    // Reserve structural footprints BEFORE placing any sidewalk/plaza/park furniture
    this._generateExpresswayPiers();
    this._generateTrafficSignals();
    this._generateGameplayObjectives();
    this._reserveFixedInfrastructure();

    for (const b of blockEdgeMeta) {
      this._populatePerimeter(b.x0, b.x1, b.z0, b.z1, b.ix, b.iz, rng, b.isPark);
      if (!b.isPark) {
        this._populateBlockForecourt(b.x0, b.x1, b.z0, b.z1, b.ix, b.iz, rng);
      }
    }
    for (const pk of parkTreePlacements) {
      this._populateCoastalPark(pk.x0, pk.x1, pk.z0, pk.z1, rng, pk.tower);
    }
    this._populatePocketPlazas(rng);
    this._populateWaterfrontPromenade(rng);

    this._generateTrafficRoutes();
  }

  _isInRampZone(x, z, pad = 2.0) {
    for (const ramp of EXPRESSWAY_RAMPS) {
      const along = ramp.axis === 'x' ? x : z;
      const lat = ramp.axis === 'x' ? z - ramp.fixedCoord : x - ramp.fixedCoord;
      const mouthCoord = ramp.startCoord - ramp.dirSign * 28;
      const tailCoord = ramp.endCoord + ramp.dirSign * 8;
      const minA = Math.min(mouthCoord, tailCoord);
      const maxA = Math.max(mouthCoord, tailCoord);
      if (along >= minA && along <= maxA && Math.abs(lat) < ramp.halfW + 1.8 + pad) {
        return true;
      }
    }
    for (const sr of STUNT_RAMPS) {
      const dx = x - sr.startX;
      const dz = z - sr.startZ;
      const along = dx * sr.dirX + dz * sr.dirZ;
      const lat = Math.abs(dx * -sr.dirZ + dz * sr.dirX);
      if (along >= -4 && along <= sr.length + 4 && lat <= sr.halfW + 2.0 + pad) {
        return true;
      }
    }
    return false;
  }

  _isClearForProp(x, z, r = 0.8, { checkRoad = true } = {}) {
    if (Math.abs(x) > 488 || z < -488 || z > 423.2) return false;
    if (checkRoad) {
      for (const a of AVENUE_COORDS) {
        if (Math.abs(x - a) < ROAD_HALF_W + 0.25 || (a <= 360 && Math.abs(z - a) < ROAD_HALF_W + 0.25)) {
          return false;
        }
      }
    }
    if (this._isInRampZone(x, z, r)) return false;
    for (const p of this.pierColliders) {
      if (p.virtualOnly) continue;
      if (Math.hypot(x - p.x, z - p.z) < p.r + r + 0.9) return false;
    }
    for (const c of this.colliders) {
      if (x + r + 0.6 > c.minX && x - r - 0.6 < c.maxX && z + r + 0.6 > c.minZ && z - r - 0.6 < c.maxZ) {
        return false;
      }
    }
    for (const occ of this.occupiedProps) {
      if (Math.hypot(x - occ.x, z - occ.z) < occ.r + r) return false;
    }
    return true;
  }

  _tryPlace(targetList, item, r, opts) {
    if (!this._isClearForProp(item.x, item.z, r, opts)) return false;
    targetList.push(item);
    this.occupiedProps.push({ x: item.x, z: item.z, r });
    return true;
  }

  _reserveFixedInfrastructure() {
    for (const s of this.trafficSignals) {
      const poleX = s.x + -2.2 * Math.cos(s.rotY);
      const poleZ = s.z - -2.2 * Math.sin(s.rotY);
      this.occupiedProps.push({ x: poleX, z: poleZ, r: 1.2 });
    }
    for (const trap of this.speedTraps) {
      if (trap.y > 1.0) continue;
      const hs = trap.halfSpan || 12.25;
      const h = trap.heading || 0;
      for (const sx of [-hs, hs]) {
        this.occupiedProps.push({
          x: trap.x + sx * Math.cos(h),
          z: trap.z - sx * Math.sin(h),
          r: 1.9,
        });
      }
    }
    for (const ev of this.raceEvents) {
      const g = ev.gatePos;
      if (g.y > 1.0) continue;
      const hs = ev.gateHalfSpan || 12.25;
      const pillarOffsets = ev.cantileverLeft ? [-hs] : [-hs, hs];
      for (const sx of pillarOffsets) {
        this.occupiedProps.push({
          x: g.x + sx * Math.cos(g.heading),
          z: g.z - sx * Math.sin(g.heading),
          r: 1.9,
        });
      }
    }
    // Single-mast cantilevered ETC highway entry gantry footings on outer sidewalks
    this.occupiedProps.push({ x: -125, z: -196.35, r: 1.7 });
    this.occupiedProps.push({ x: -196.35, z: 125, r: 1.7 });
  }

  _generateTrafficSignals() {
    if (!this.manifest.props?.prop_traffic_signal) return;
    for (const ax of [-180, 0, 180]) {
      for (const az of [-180, 0, 180]) {
        // 4 sidewalk-corner cantilevered masts (pole strictly on ±13.4m sidewalk, arm over left-hand lane)
        this.trafficSignals.push({ axis: 'NS', x: ax - 11.05, y: SIDEWALK_H, z: az - 13.6, rotY: 0 });
        this.trafficSignals.push({ axis: 'NS', x: ax + 11.05, y: SIDEWALK_H, z: az + 13.6, rotY: Math.PI });
        this.trafficSignals.push({ axis: 'EW', x: ax - 13.6, y: SIDEWALK_H, z: az - 11.05, rotY: -Math.PI / 2 });
        this.trafficSignals.push({ axis: 'EW', x: ax + 13.6, y: SIDEWALK_H, z: az + 11.05, rotY: Math.PI / 2 });
      }
    }
  }

  _populatePerimeter(x0, x1, z0, z1, ix, iz, rng, isPark) {
    const isCore = ix >= 1 && ix <= 4 && iz >= 1 && iz <= 4;
    const hasProp = (k) => !!this.manifest.props?.[k];

    // 4 sidewalk edges adjacent to streets (avoid -493.5 perimeter barrier sides on ix=0/ix=5/iz=0)
    const edgesCfg = [];
    if (iz > 0) edgesCfg.push({ side: 'N', fixedBlock: z0, outSign: -1, rotFaceStreet: Math.PI, a0: x0, a1: x1, isHoriz: true });
    edgesCfg.push({ side: 'S', fixedBlock: z1, outSign: 1, rotFaceStreet: 0, a0: x0, a1: x1, isHoriz: true });
    if (ix > 0) edgesCfg.push({ side: 'W', fixedBlock: x0, outSign: -1, rotFaceStreet: -Math.PI / 2, a0: z0, a1: z1, isHoriz: false });
    if (ix < 5) edgesCfg.push({ side: 'E', fixedBlock: x1, outSign: 1, rotFaceStreet: Math.PI / 2, a0: z0, a1: z1, isHoriz: false });

    const mkPos = (e, along, distFromBlock) =>
      e.isHoriz
        ? { x: along, z: e.fixedBlock + e.outSign * distFromBlock }
        : { x: e.fixedBlock + e.outSign * distFromBlock, z: along };

    // 1. Streetlamps along avenues (pole centered cleanly on sidewalk, arm pointing OVER street!)
    const lampStep = isCore ? 48 : 72;
    for (const e of edgesCfg) {
      for (let along = e.a0 + 22; along <= e.a1 - 22; along += lampStep) {
        const p = mkPos(e, along, 2.0);
        this._tryPlace(this.lamps, { type: 'prop_lamp_single', x: p.x, y: SIDEWALK_H, z: p.z, rotY: e.rotFaceStreet }, 0.9);
      }
    }

    // 2. Street trees staggered mid-span between streetlamps (zero overlap with lamps or bus stops)
    const isCoastal = iz >= 3;
    const treeChoice = () =>
      isCoastal
        ? rng() < 0.60
          ? 'tree_palm_tall'
          : rng() < 0.85
          ? 'tree_palm_short'
          : 'tree_coastal'
        : rng() < 0.45
        ? 'tree_oak'
        : rng() < 0.78
        ? 'tree_coastal'
        : 'tree_pine';

    const treeStep = isCore ? 56 : 78;
    for (const e of edgesCfg) {
      for (let along = e.a0 + 44; along <= e.a1 - 36; along += treeStep) {
        if (rng() > (isCore ? 0.88 : 0.65)) continue;
        const p = mkPos(e, along, 2.5);
        this._tryPlace(
          this.trees,
          { type: treeChoice(), x: p.x, y: SIDEWALK_H, z: p.z, rotY: rng() * Math.PI * 2, scale: 0.92 + rng() * 0.25 },
          1.8
        );
      }
    }

    // 3. Tokyo sidewalk street furniture strictly inside [11.5m..16.5m] sidewalk apron, all non-overlapping
    for (const e of edgesCfg) {
      const midA = (e.a0 + e.a1) * 0.5;
      const tanSign = e.isHoriz ? 1 : -1;

      // Bus shelter + flanking bench & dual trash bin
      if (hasProp('prop_bus_shelter') && isCore && !isPark && (ix + iz) % 2 === 0 && (e.side === 'N' || e.side === 'S')) {
        const shift = e.side === 'N' ? -18 : 18;
        const p = mkPos(e, midA + shift, 1.45);
        if (this._tryPlace(this.streetProps, { type: 'prop_bus_shelter', x: p.x, y: SIDEWALK_H, z: p.z, rotY: e.rotFaceStreet }, 2.7)) {
          if (hasProp('prop_trash_bin')) {
            const tp = mkPos(e, midA + shift + 3.2, 1.4);
            this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: tp.x, y: SIDEWALK_H, z: tp.z, rotY: e.rotFaceStreet }, 0.75);
          }
        }
      }

      // Paired glowing vending machine (blue/red) + dual recycling trash bin near building line
      if (hasProp('prop_vending') && !isPark) {
        const offsets = isCore ? [-28, 16] : [0];
        for (const off of offsets) {
          const vp = mkPos(e, midA + off, 0.58);
          const vType = hasProp('prop_vending_red') && rng() < 0.45 ? 'prop_vending_red' : 'prop_vending';
          if (this._tryPlace(this.streetProps, { type: vType, x: vp.x, y: SIDEWALK_H, z: vp.z, rotY: e.rotFaceStreet }, 0.9)) {
            if (hasProp('prop_trash_bin')) {
              const tp = mkPos(e, midA + off + 1.25 * tanSign, 0.58);
              this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: tp.x, y: SIDEWALK_H, z: tp.z, rotY: e.rotFaceStreet }, 0.65);
            }
          }
        }
      }

      // Japanese tubular white pedestrian guardrails near curb
      if (hasProp('prop_guardrail_jp') && isCore && !isPark) {
        for (let along = e.a0 + 28; along <= e.a1 - 28; along += 38) {
          const gp = mkPos(e, along, 4.35);
          this._tryPlace(this.streetProps, { type: 'prop_guardrail_jp', x: gp.x, y: SIDEWALK_H, z: gp.z, rotY: e.rotFaceStreet }, 2.2);
        }
      }

      // Sidewalk planter hedges, benches, bicycle racks, postboxes, hydrants, electrical boxes
      if (isCore && !isPark) {
        if (hasProp('prop_planter')) {
          for (const along of [e.a0 + 18, e.a1 - 18]) {
            const pp = mkPos(e, along, 1.35);
            this._tryPlace(this.streetProps, { type: 'prop_planter', x: pp.x, y: SIDEWALK_H, z: pp.z, rotY: e.rotFaceStreet }, 1.45);
          }
        }
        if (hasProp('prop_bench')) {
          const bp = mkPos(e, midA - 8, 1.15);
          this._tryPlace(this.streetProps, { type: 'prop_bench', x: bp.x, y: SIDEWALK_H, z: bp.z, rotY: e.rotFaceStreet }, 1.2);
        }
        if (hasProp('prop_bike_rack') && rng() < 0.72) {
          const bkp = mkPos(e, midA + 34, 0.95);
          this._tryPlace(this.streetProps, { type: 'prop_bike_rack', x: bkp.x, y: SIDEWALK_H, z: bkp.z, rotY: e.rotFaceStreet }, 1.45);
        }
        if (hasProp('prop_postbox') && rng() < 0.55) {
          const pbp = mkPos(e, e.a0 + 8.5, 3.2);
          this._tryPlace(this.streetProps, { type: 'prop_postbox', x: pbp.x, y: SIDEWALK_H, z: pbp.z, rotY: e.rotFaceStreet }, 0.65);
        }
        if (hasProp('prop_utility_box') && rng() < 0.6) {
          const up = mkPos(e, e.a1 - 11.5, 0.65);
          this._tryPlace(this.streetProps, { type: 'prop_utility_box', x: up.x, y: SIDEWALK_H, z: up.z, rotY: e.rotFaceStreet }, 0.85);
        }
        if (hasProp('prop_hydrant') && rng() < 0.75) {
          const hp = mkPos(e, e.a0 + 12.0, 3.7);
          this._tryPlace(this.streetProps, { type: 'prop_hydrant', x: hp.x, y: SIDEWALK_H, z: hp.z, rotY: e.rotFaceStreet }, 0.65);
        }
      }

      if (hasProp('prop_bollard')) {
        for (const along of [e.a0 + 1.5, e.a0 + 3.4, e.a1 - 1.5, e.a1 - 3.4]) {
          const blp = mkPos(e, along, 3.9);
          this._tryPlace(this.streetProps, { type: 'prop_bollard', x: blp.x, y: SIDEWALK_H, z: blp.z, rotY: 0 }, 0.45);
        }
      }
    }
  }

  _populateBlockForecourt(x0, x1, z0, z1, ix, iz, rng) {
    const isCore = ix >= 1 && ix <= 4 && iz >= 1 && iz <= 4;
    if (!isCore) return;
    const hasProp = (k) => !!this.manifest.props?.[k];
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    // Fill the 8m building forecourt transition belt with urban micro-details
    for (const [fx, fz, rotY] of [
      [x0 + 3.2, cz - 24, -Math.PI / 2],
      [x1 - 3.2, cz + 24, Math.PI / 2],
      [cx - 24, z0 + 3.2, Math.PI],
      [cx + 24, z1 - 3.2, 0],
    ]) {
      if (hasProp('prop_vending') && rng() < 0.65) {
        const vt = hasProp('prop_vending_red') && rng() < 0.5 ? 'prop_vending_red' : 'prop_vending';
        if (this._tryPlace(this.streetProps, { type: vt, x: fx, y: SIDEWALK_H, z: fz, rotY }, 0.9)) {
          if (hasProp('prop_trash_bin')) {
            const ox = Math.cos(rotY) * 1.25;
            const oz = -Math.sin(rotY) * 1.25;
            this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: fx + ox, y: SIDEWALK_H, z: fz + oz, rotY }, 0.65);
          }
        }
      } else if (hasProp('prop_planter')) {
        this._tryPlace(this.streetProps, { type: 'prop_planter', x: fx, y: SIDEWALK_H, z: fz, rotY }, 1.45);
      }
    }
  }

  _populateCoastalPark(x0, x1, z0, z1, rng, towerInfo = null) {
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const hasProp = (k) => !!this.manifest.props?.[k];

    if (towerInfo) {
      // Architectural ceremonial ring around the 148m Tokyo Tower plaza (r = 21..25m, clear central apron)
      const { tx, tz } = towerInfo;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const px = tx + Math.cos(a) * 21.5;
        const pz = tz + Math.sin(a) * 21.5;
        if (hasProp('prop_lamp_plaza')) {
          this._tryPlace(this.streetProps, { type: 'prop_lamp_plaza', x: px, y: SIDEWALK_H + 0.05, z: pz, rotY: -a + Math.PI * 0.5 }, 1.0);
        }
      }
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        const bx = tx + Math.cos(a) * 23.0;
        const bz = tz + Math.sin(a) * 23.0;
        if (hasProp('prop_bench')) {
          this._tryPlace(this.streetProps, { type: 'prop_bench', x: bx, y: SIDEWALK_H + 0.05, z: bz, rotY: Math.atan2(tx - bx, tz - bz) }, 1.2);
        }
        const ax = tx + Math.cos(a + 0.38) * 23.5;
        const az = tz + Math.sin(a + 0.38) * 23.5;
        if (hasProp('prop_planter')) {
          this._tryPlace(this.streetProps, { type: 'prop_planter', x: ax, y: SIDEWALK_H + 0.05, z: az, rotY: a }, 1.4);
        }
      }
      for (const [vx, vz, rY] of [[tx - 24.5, tz - 18, 0], [tx + 24.5, tz + 18, Math.PI]]) {
        const vt = hasProp('prop_vending_red') ? 'prop_vending_red' : 'prop_vending';
        if (hasProp(vt) && this._tryPlace(this.streetProps, { type: vt, x: vx, y: SIDEWALK_H + 0.05, z: vz, rotY: rY }, 0.9)) {
          if (hasProp('prop_trash_bin')) {
            this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: vx + 1.25, y: SIDEWALK_H + 0.05, z: vz, rotY: rY }, 0.7);
          }
        }
      }
    } else {
      if (hasProp('prop_lamp_plaza')) {
        for (const lx of [cx - 26, cx + 26]) {
          for (const lz of [cz - 24, cz + 24]) {
            this._tryPlace(this.streetProps, { type: 'prop_lamp_plaza', x: lx, y: SIDEWALK_H + 0.05, z: lz, rotY: 0 }, 1.0);
          }
        }
      }
      if (this.manifest.buildings?.bld_bay_4 && Math.abs(cx) > 200) {
        const info = this.manifest.buildings.bld_bay_4;
        this.buildings.push({ type: 'bld_bay_4', x: cx, y: SIDEWALK_H + 0.05, z: cz, rotY: 0, sx: 1, sy: 1, sz: 1 });
        this._addCollider(cx - info.width * 0.48, cx + info.width * 0.48, cz - info.depth * 0.48, cz + info.depth * 0.48, info.height);
      }
      if (hasProp('prop_bench')) {
        for (const [bx, bz, rY] of [[cx - 12, cz + 18, Math.PI], [cx + 12, cz + 18, Math.PI], [cx - 18, cz - 14, 0], [cx + 18, cz - 14, 0]]) {
          this._tryPlace(this.streetProps, { type: 'prop_bench', x: bx, y: SIDEWALK_H + 0.05, z: bz, rotY: rY }, 1.2);
        }
      }
      if (hasProp('prop_trash_bin')) {
        this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: cx - 16, y: SIDEWALK_H + 0.05, z: cz + 18, rotY: Math.PI }, 0.7);
        this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: cx + 22, y: SIDEWALK_H + 0.05, z: cz - 14, rotY: 0 }, 0.7);
      }
    }

    for (let i = 0; i < 24; i++) {
      const tx = x0 + 14 + rng() * (w - 28);
      const tz = z0 + 14 + rng() * (d - 28);
      if (towerInfo && Math.hypot(tx - towerInfo.tx, tz - towerInfo.tz) < 27.5) continue;
      const tType = rng() < 0.50 ? 'tree_palm_tall' : rng() < 0.74 ? 'tree_palm_short' : rng() < 0.88 ? 'tree_coastal' : 'tree_oak';
      this._tryPlace(
        this.trees,
        { type: tType, x: tx, y: SIDEWALK_H, z: tz, rotY: rng() * Math.PI * 2, scale: 0.9 + rng() * 0.35 },
        2.1
      );
    }
  }

  _populatePocketPlazas(rng) {
    const hasProp = (k) => !!this.manifest.props?.[k];
    for (const pl of this.pocketPlazas) {
      const hw = pl.w * 0.38;
      const hd = pl.d * 0.38;
      this._tryPlace(
        this.trees,
        { type: pl.isWaterfront ? 'tree_palm_tall' : rng() < 0.5 ? 'tree_coastal' : 'tree_oak', x: pl.cx, y: SIDEWALK_H + 0.04, z: pl.cz, rotY: rng() * Math.PI * 2, scale: 1.08 },
        2.0
      );
      if (hasProp('prop_planter')) {
        for (const [px, pz, rY] of [
          [pl.cx - hw, pl.cz - hd, 0],
          [pl.cx + hw, pl.cz - hd, 0],
          [pl.cx - hw, pl.cz + hd, Math.PI],
          [pl.cx + hw, pl.cz + hd, Math.PI],
        ]) {
          this._tryPlace(this.streetProps, { type: 'prop_planter', x: px, y: SIDEWALK_H + 0.04, z: pz, rotY: rY }, 1.4);
        }
      }
      if (hasProp('prop_bench')) {
        this._tryPlace(this.streetProps, { type: 'prop_bench', x: pl.cx - 5.2, y: SIDEWALK_H + 0.04, z: pl.cz, rotY: Math.PI / 2 }, 1.2);
        this._tryPlace(this.streetProps, { type: 'prop_bench', x: pl.cx + 5.2, y: SIDEWALK_H + 0.04, z: pl.cz, rotY: -Math.PI / 2 }, 1.2);
      }
      if (hasProp('prop_lamp_plaza')) {
        this._tryPlace(this.streetProps, { type: 'prop_lamp_plaza', x: pl.cx - hw * 0.55, y: SIDEWALK_H + 0.04, z: pl.cz - 4.5, rotY: 0 }, 1.0);
        this._tryPlace(this.streetProps, { type: 'prop_lamp_plaza', x: pl.cx + hw * 0.55, y: SIDEWALK_H + 0.04, z: pl.cz + 4.5, rotY: Math.PI }, 1.0);
      }
      if (hasProp('prop_vending')) {
        const vt = hasProp('prop_vending_red') && rng() < 0.5 ? 'prop_vending_red' : 'prop_vending';
        if (this._tryPlace(this.streetProps, { type: vt, x: pl.cx - 2.0, y: SIDEWALK_H + 0.04, z: pl.cz + hd * 0.85, rotY: Math.PI }, 0.9)) {
          if (hasProp('prop_trash_bin')) {
            this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: pl.cx - 0.75, y: SIDEWALK_H + 0.04, z: pl.cz + hd * 0.85, rotY: Math.PI }, 0.7);
          }
        }
      }
      if (hasProp('prop_bike_rack')) {
        this._tryPlace(this.streetProps, { type: 'prop_bike_rack', x: pl.cx + 3.5, y: SIDEWALK_H + 0.04, z: pl.cz - hd * 0.85, rotY: 0 }, 1.4);
      }
    }
  }

  _populateWaterfrontPromenade(rng) {
    const hasProp = (k) => !!this.manifest.props?.[k];
    for (let x = -340; x <= 340; x += 28) {
      if (Math.abs(x) < RAINBOW_HALF_W + 12) continue;
      if (AVENUE_COORDS.some((a) => Math.abs(x - a) < ROAD_HALF_W + 1.5)) continue;
      if (hasProp('prop_lamp_plaza') && Math.abs(x) % 56 < 28) {
        this._tryPlace(this.streetProps, { type: 'prop_lamp_plaza', x, y: SIDEWALK_H, z: 421.2, rotY: Math.PI }, 1.0);
      } else {
        this._tryPlace(this.trees, { type: rng() < 0.7 ? 'tree_palm_tall' : 'tree_palm_short', x, y: SIDEWALK_H, z: 417.5, rotY: rng() * Math.PI * 2, scale: 1.0 }, 2.0);
      }
      if (hasProp('prop_bench')) {
        this._tryPlace(this.streetProps, { type: 'prop_bench', x: x + 6, y: SIDEWALK_H, z: 420.5, rotY: 0 }, 1.2);
      }
      if (hasProp('prop_planter') && Math.abs(x % 56) < 28) {
        this._tryPlace(this.streetProps, { type: 'prop_planter', x: x - 6, y: SIDEWALK_H, z: 374.2, rotY: 0 }, 1.4);
      }
      if (hasProp('prop_vending') && Math.abs(x) % 84 < 28) {
        const vt = hasProp('prop_vending_red') ? 'prop_vending_red' : 'prop_vending';
        if (this._tryPlace(this.streetProps, { type: vt, x: x + 2, y: SIDEWALK_H, z: 375.5, rotY: 0 }, 0.9) && hasProp('prop_trash_bin')) {
          this._tryPlace(this.streetProps, { type: 'prop_trash_bin', x: x + 3.25, y: SIDEWALK_H, z: 375.5, rotY: 0 }, 0.7);
        }
      }
    }
  }

  _populateBuildingsInBlock(x0, x1, z0, z1, ix, iz, rng, skyKeys, comKeys, bayKeys, indKeys) {
    // 8.0m forecourt setback leaves room for furnished forecourt planters, vending, bike racks & plazas
    const pad = 8.0;
    const bx0 = x0 + pad;
    const bx1 = x1 - pad;
    const bz0 = z0 + pad;
    const bz1 = z1 - pad;

    const isCore = ix >= 1 && ix <= 4 && iz >= 1 && iz <= 4;
    const isDowntown = ix >= 2 && ix <= 3 && iz >= 1 && iz <= 2;
    const isWaterfront = iz >= 3;
    const isEastHarbor = ix >= 4;

    const div = isCore ? 3 : 2;
    const cellW = (bx1 - bx0) / div;
    const cellD = (bz1 - bz0) / div;

    for (let gx = 0; gx < div; gx++) {
      for (let gz = 0; gz < div; gz++) {
        const onPerimeter = gx === 0 || gx === div - 1 || gz === 0 || gz === div - 1;
        if (isCore && !onPerimeter && rng() < 0.22) {
          this.pocketPlazas.push({
            cx: bx0 + (gx + 0.5) * cellW,
            cz: bz0 + (gz + 0.5) * cellD,
            w: cellW * 0.84,
            d: cellD * 0.84,
            isWaterfront,
          });
          continue;
        }

        const cx = bx0 + (gx + 0.5) * cellW;
        const cz = bz0 + (gz + 0.5) * cellD;
        const isCornerCell = (gx === 0 || gx === div - 1) && (gz === 0 || gz === div - 1);

        let pool = comKeys;
        let forcedType = null;
        if (isDowntown && isCornerCell && this.manifest.buildings.bld_com_6 && rng() < 0.45) {
          forcedType = 'bld_com_6';
        } else if (isDowntown && !onPerimeter && skyKeys.length) {
          pool = rng() < 0.85 ? skyKeys : comKeys;
        } else if (isDowntown && onPerimeter && skyKeys.length && rng() < 0.38) {
          pool = skyKeys;
        } else if (isEastHarbor && indKeys.length && rng() < 0.65) {
          pool = indKeys;
        } else if (isWaterfront && bayKeys.length) {
          pool = rng() < 0.60 ? bayKeys : comKeys;
        } else if (!isCore && bayKeys.length && rng() < 0.45) {
          pool = bayKeys;
        }

        if (!forcedType && !pool.length) continue;
        const type = forcedType || pool[Math.floor(rng() * pool.length)];
        const info = this.manifest.buildings[type];
        if (!info) continue;

        let rotY = 0;
        if (gz === 0) rotY = Math.PI;
        else if (gz === div - 1) rotY = 0;
        else if (gx === 0) rotY = -Math.PI / 2;
        else if (gx === div - 1) rotY = Math.PI / 2;
        else rotY = Math.floor(rng() * 4) * (Math.PI / 2);

        const maxFoot = Math.min(cellW, cellD) * 0.82;
        const baseFoot = Math.max(info.width, info.depth);
        const footprintScale = Math.min(1.18, Math.max(0.76, maxFoot / Math.max(baseFoot, 1)));
        const heightScale = footprintScale * (0.90 + rng() * 0.24);

        const rotated = Math.abs(Math.sin(rotY)) > 0.7;
        const halfX = ((rotated ? info.depth : info.width) * footprintScale) * 0.5;
        const halfZ = ((rotated ? info.width : info.depth) * footprintScale) * 0.5;

        this.buildings.push({
          type,
          x: cx,
          y: SIDEWALK_H,
          z: cz,
          rotY,
          sx: footprintScale,
          sy: heightScale,
          sz: footprintScale,
        });
        this._addCollider(cx - halfX, cx + halfX, cz - halfZ, cz + halfZ, info.height * heightScale);
      }
    }
  }

  _generateExpresswayPiers() {
    // Portal H-frame pier legs placed squarely on the SIDEWALKS (±13.0m), avoiding all ramp envelopes!
    const pierOffsets = [-135, -90, -45, 45, 90, 135];
    const legHalfOffset = 13.0;

    const findConflictingRamp = (axis, fixedCenter, along) => {
      for (const ramp of EXPRESSWAY_RAMPS) {
        if (ramp.axis === axis && Math.sign(ramp.fixedCoord) === Math.sign(fixedCenter)) {
          const minA = Math.min(ramp.startCoord - ramp.dirSign * 24, ramp.endCoord + ramp.dirSign * 4);
          const maxA = Math.max(ramp.startCoord - ramp.dirSign * 24, ramp.endCoord + ramp.dirSign * 4);
          if (along >= minA && along <= maxA) {
            const rEval = evaluateRampAt(
              ramp,
              axis === 'x' ? along : ramp.fixedCoord,
              axis === 'z' ? along : ramp.fixedCoord
            );
            return { ramp, rampY: rEval ? rEval.y : 0, active: !!rEval };
          }
        }
      }
      return null;
    };

    for (const s of [-EXPRESSWAY_SIZE, EXPRESSWAY_SIZE]) {
      const signS = Math.sign(s);
      for (const p of pierOffsets) {
        // Vertical Z-running sides (x = ±180, z = p) -> legs offset along X
        {
          const innerX = s - signS * legHalfOffset;
          const defaultOuterX = s + signS * legHalfOffset;
          const conflict = findConflictingRamp('z', s, p);
          this.pierColliders.push({ x: innerX, z: p, r: 0.9, maxY: EXPRESSWAY_Y });
          if (!conflict) {
            this.pierColliders.push({ x: defaultOuterX, z: p, r: 0.9, maxY: EXPRESSWAY_Y });
            this.pierColliders.push({
              x: innerX, z: p, r: 0.9, maxY: EXPRESSWAY_Y, virtualOnly: true,
              beamX0: Math.min(innerX, defaultOuterX) - 1.1,
              beamX1: Math.max(innerX, defaultOuterX) + 1.1,
              beamZ0: p - 1.05, beamZ1: p + 1.05,
            });
          } else if (conflict.active && conflict.rampY >= 7.8) {
            const outerClearX = signS * (Math.abs(conflict.ramp.fixedCoord) + conflict.ramp.halfW + 1.8);
            this.pierColliders.push({ x: outerClearX, z: p, r: 0.9, maxY: EXPRESSWAY_Y });
            this.pierColliders.push({
              x: innerX, z: p, r: 0.9, maxY: EXPRESSWAY_Y, virtualOnly: true,
              beamX0: Math.min(innerX, outerClearX) - 1.1,
              beamX1: Math.max(innerX, outerClearX) + 1.1,
              beamZ0: p - 1.05, beamZ1: p + 1.05,
            });
          } else {
            // Ramp climbs right through outer zone -> clean cantilevered cap from inner sidewalk leg only!
            this.pierColliders.push({
              x: innerX, z: p, r: 0.9, maxY: EXPRESSWAY_Y, virtualOnly: true,
              beamX0: signS > 0 ? innerX - 1.1 : s - 6.0,
              beamX1: signS > 0 ? s + 6.0 : innerX + 1.1,
              beamZ0: p - 1.05, beamZ1: p + 1.05,
            });
          }
        }

        // Horizontal X-running sides (z = ±180, x = p) -> legs offset along Z
        {
          const innerZ = s - signS * legHalfOffset;
          const defaultOuterZ = s + signS * legHalfOffset;
          const conflict = findConflictingRamp('x', s, p);
          this.pierColliders.push({ x: p, z: innerZ, r: 0.9, maxY: EXPRESSWAY_Y });
          if (!conflict) {
            this.pierColliders.push({ x: p, z: defaultOuterZ, r: 0.9, maxY: EXPRESSWAY_Y });
            this.pierColliders.push({
              x: p, z: innerZ, r: 0.9, maxY: EXPRESSWAY_Y, virtualOnly: true,
              beamX0: p - 1.05, beamX1: p + 1.05,
              beamZ0: Math.min(innerZ, defaultOuterZ) - 1.1,
              beamZ1: Math.max(innerZ, defaultOuterZ) + 1.1,
            });
          } else if (conflict.active && conflict.rampY >= 7.8) {
            const outerClearZ = signS * (Math.abs(conflict.ramp.fixedCoord) + conflict.ramp.halfW + 1.8);
            this.pierColliders.push({ x: p, z: outerClearZ, r: 0.9, maxY: EXPRESSWAY_Y });
            this.pierColliders.push({
              x: p, z: innerZ, r: 0.9, maxY: EXPRESSWAY_Y, virtualOnly: true,
              beamX0: p - 1.05, beamX1: p + 1.05,
              beamZ0: Math.min(innerZ, outerClearZ) - 1.1,
              beamZ1: Math.max(innerZ, outerClearZ) + 1.1,
            });
          } else {
            this.pierColliders.push({
              x: p, z: innerZ, r: 0.9, maxY: EXPRESSWAY_Y, virtualOnly: true,
              beamX0: p - 1.05, beamX1: p + 1.05,
              beamZ0: signS > 0 ? innerZ - 1.1 : s - 6.0,
              beamZ1: signS > 0 ? s + 6.0 : innerZ + 1.1,
            });
          }
        }
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const ang = Math.PI * 0.25;
        const px = sx * (EXPRESSWAY_SIZE - EXPRESSWAY_R + Math.cos(ang) * EXPRESSWAY_R);
        const pz = sz * (EXPRESSWAY_SIZE - EXPRESSWAY_R + Math.sin(ang) * EXPRESSWAY_R);
        this.pierColliders.push({ x: px, z: pz, r: 1.35, maxY: EXPRESSWAY_Y, single: true });
      }
    }
  }

  _generateTrafficRoutes() {
    const chamferLoop = (rawPts, radius = 12) => {
      const out = [];
      const n = rawPts.length;
      for (let i = 0; i < n; i++) {
        const prev = rawPts[(i - 1 + n) % n];
        const curr = rawPts[i];
        const next = rawPts[(i + 1) % n];
        const v1x = curr.x - prev.x;
        const v1z = curr.z - prev.z;
        const l1 = Math.hypot(v1x, v1z) || 1;
        const v2x = next.x - curr.x;
        const v2z = next.z - curr.z;
        const l2 = Math.hypot(v2x, v2z) || 1;
        const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
        if (Math.abs(dot) > 0.99) {
          out.push({ x: curr.x, z: curr.z });
          continue;
        }
        const r = Math.min(radius, l1 * 0.35, l2 * 0.35);
        const ax = curr.x - (v1x / l1) * r;
        const az = curr.z - (v1z / l1) * r;
        const bx = curr.x + (v2x / l2) * r;
        const bz = curr.z + (v2z / l2) * r;
        for (let s = 0; s <= 3; s++) {
          const t = s / 3;
          const u = 1 - t;
          const px = u * u * ax + 2 * u * t * curr.x + t * t * bx;
          const pz = u * u * az + 2 * u * t * curr.z + t * t * bz;
          const last = out[out.length - 1];
          if (!last || Math.hypot(px - last.x, pz - last.z) >= 0.5) {
            out.push({ x: px, z: pz });
          }
        }
      }
      if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) < 0.5) {
        out.pop();
      }
      return out;
    };

    const addLoop = (pts, y = 0, speed = 13.5, isHighway = false) => {
      this.trafficRoutes.push({
        pts: isHighway ? pts : chamferLoop(pts, 12.5),
        y,
        speed,
        isHighway,
      });
    };

    // Left-hand coastal urban loops (shifted slightly so central stunt ramp lane stays clean)
    addLoop(
      [
        { x: -5.2, z: 340 },
        { x: -5.2, z: -340 },
        { x: -174.5, z: -340 },
        { x: -174.5, z: 340 },
      ],
      0,
      13.5
    );
    addLoop(
      [
        { x: 174.5, z: -174.5 },
        { x: 174.5, z: 340 },
        { x: 5.5, z: 340 },
        { x: 5.5, z: -174.5 },
      ],
      0,
      13.0
    );
    addLoop(
      [
        { x: -340, z: 5.2 },
        { x: 340, z: 5.2 },
        { x: 340, z: 174.5 },
        { x: -340, z: 174.5 },
      ],
      0,
      13.0
    );
    addLoop(
      [
        { x: 340, z: -174.5 },
        { x: -340, z: -174.5 },
        { x: -340, z: -355 },
        { x: 340, z: -355 },
      ],
      0,
      13.5
    );

    // Elevated C1 Expressway Loop
    const c1Pts = [];
    const r = EXPRESSWAY_R - 3.6;
    const inner = EXPRESSWAY_SIZE - EXPRESSWAY_R;
    const corners = [
      { cx: inner, cz: -inner, a0: -Math.PI / 2, a1: 0 },
      { cx: inner, cz: inner, a0: 0, a1: Math.PI / 2 },
      { cx: -inner, cz: inner, a0: Math.PI / 2, a1: Math.PI },
      { cx: -inner, cz: -inner, a0: Math.PI, a1: Math.PI * 1.5 },
    ];
    for (const c of corners) {
      for (let k = 0; k <= 6; k++) {
        const a = c.a0 + ((c.a1 - c.a0) * k) / 6;
        c1Pts.push({ x: c.cx + Math.cos(a) * r, z: c.cz + Math.sin(a) * r });
      }
    }
    addLoop(c1Pts, EXPRESSWAY_Y, 22.0, true);
  }

  _generateGameplayObjectives() {
    this.speedTraps = [
      { id: 'trap_downtown', name: '金融区直道测速点', x: 0, y: 0, z: -120, heading: 0, halfSpan: 12.25, radius: 13, bestKmh: 0 },
      { id: 'trap_harbor', name: '海滨大道测速点', x: 180, y: 0, z: 255, heading: 0, halfSpan: 12.25, radius: 13, bestKmh: 0 },
      { id: 'trap_c1', name: 'C1 环线高架测速点', x: 0, y: EXPRESSWAY_Y, z: -EXPRESSWAY_SIZE, heading: Math.PI / 2, halfSpan: 8.15, radius: 12, bestKmh: 0 },
      { id: 'trap_bridge', name: '海湾跨海大桥测速点', x: 0, y: 15.5, z: 545, heading: 0, halfSpan: 9.75, radius: 12, bestKmh: 0 },
    ];

    this.raceEvents = [
      {
        id: 'coastal_circuit',
        title: '海岸天际线绕圈赛',
        subtitle: '2 圈落日都市大道高速绕圈赛',
        type: 'circuit',
        laps: 2,
        gateHalfSpan: 12.25,
        gatePos: { x: 0, y: 0, z: 54, heading: 0 },
        checkpoints: [
          { x: 0, y: 0, z: -95 },
          { x: 0, y: 0, z: -180 },
          { x: 100, y: 0, z: -180 },
          { x: 180, y: 0, z: -155 },
          { x: 180, y: 0, z: 0 },
          { x: 180, y: 0, z: 165 },
          { x: 85, y: 0, z: 180 },
          { x: -155, y: 0, z: 180 },
          { x: -180, y: 0, z: 85 },
          { x: -180, y: 0, z: -10 },
          { x: -90, y: 0, z: 0 },
          { x: 0, y: 0, z: 22 },
        ],
      },
      {
        id: 'c1_express_sprint',
        title: 'C1 高架极速冲刺',
        subtitle: '由北环匝道平滑登桥，经东岸与南环出口下高架冲刺海湾广场',
        type: 'sprint',
        laps: 1,
        gateHalfSpan: 5.5,
        cantileverLeft: true,
        gatePos: { x: -148, y: 0, z: -191.2, heading: -Math.PI / 2 },
        checkpoints: [
          { x: -120, y: 0, z: -191.2 },
          { x: -75, y: 5.5, z: -191.2 },
          { x: -15, y: EXPRESSWAY_Y, z: -182 },
          { x: 110, y: EXPRESSWAY_Y, z: -180 },
          { x: 170, y: EXPRESSWAY_Y, z: -150 },
          { x: 180, y: EXPRESSWAY_Y, z: -50 },
          { x: 180, y: EXPRESSWAY_Y, z: 55 },
          { x: 168, y: EXPRESSWAY_Y, z: 155 },
          { x: 95, y: EXPRESSWAY_Y, z: 180 },
          { x: -10, y: EXPRESSWAY_Y, z: 188 },
          { x: -75, y: 5.5, z: 191.2 },
          { x: -130, y: 0, z: 191.2 },
          { x: 0, y: 0, z: 340 },
        ],
      },
      {
        id: 'harbor_drift',
        title: '港区落日漂移挑战',
        subtitle: '90 秒限时港区大道甩尾积分赛',
        type: 'drift',
        duration: 90,
        targets: { bronze: 8000, silver: 18000, gold: 32000 },
        gateHalfSpan: 12.25,
        gatePos: { x: 180, y: 0, z: -68, heading: 0 },
        checkpoints: [
          { x: 180, y: 0, z: -165 },
          { x: 270, y: 0, z: -180 },
          { x: 360, y: 0, z: -90 },
          { x: 360, y: 0, z: 0 },
          { x: 270, y: 0, z: 0 },
          { x: 180, y: 0, z: 0 },
        ],
      },
      {
        id: 'bay_bridge_sprint',
        title: '跨海大桥折返竞速',
        subtitle: '飞驰横跨海湾悬索大桥至海港摩天轮岛并全速折返',
        type: 'sprint',
        laps: 1,
        gateHalfSpan: 12.25,
        gatePos: { x: 0, y: 0, z: 315, heading: Math.PI },
        checkpoints: [
          { x: 0, y: 7.1, z: 420 },
          { x: 0, y: 15.5, z: 545 },
          { x: 0, y: 6.5, z: 668 },
          { x: 32, y: ODAIBA_Y, z: 750 },
          { x: 0, y: ODAIBA_Y, z: 785 },
          { x: -32, y: ODAIBA_Y, z: 750 },
          { x: 0, y: 6.5, z: 668 },
          { x: 0, y: 15.5, z: 545 },
          { x: 0, y: 0, z: 220 },
          { x: 0, y: 0, z: 10 },
        ],
      },
    ];
  }

  _buildSpatialIndex() {
    const addBoxToGrid = (item) => {
      const cx0 = Math.floor(item.minX / this.cellSize);
      const cx1 = Math.floor(item.maxX / this.cellSize);
      const cz0 = Math.floor(item.minZ / this.cellSize);
      const cz1 = Math.floor(item.maxZ / this.cellSize);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const key = `${cx},${cz}`;
          if (!this.spatialGrid.has(key)) this.spatialGrid.set(key, []);
          this.spatialGrid.get(key).push(item);
        }
      }
    };
    for (const c of this.colliders) addBoxToGrid(c);
  }

  isSidewalk(x, z) {
    for (const ramp of EXPRESSWAY_RAMPS) {
      const along = ramp.axis === 'x' ? x : z;
      const lat = ramp.axis === 'x' ? z - ramp.fixedCoord : x - ramp.fixedCoord;
      const mouthCoord = ramp.startCoord - ramp.dirSign * 26;
      const tailCoord = ramp.endCoord + ramp.dirSign * 10;
      const minA = Math.min(mouthCoord, tailCoord);
      const maxA = Math.max(mouthCoord, tailCoord);
      if (along >= minA && along <= maxA && Math.abs(lat) <= ramp.halfW + 1.2) return false;
    }
    for (const a of AVENUE_COORDS) {
      if (Math.abs(x - a) < ROAD_HALF_W || (a <= 360 && Math.abs(z - a) < ROAD_HALF_W)) return false;
    }
    if (z >= 371.5 && z <= 424.5 && Math.abs(x) > RAINBOW_HALF_W + 2.0) return true;
    if (z > 376) return false;
    for (const a of AVENUE_COORDS) {
      if (Math.abs(x - a) < CORRIDOR_HALF_W || (a <= 360 && Math.abs(z - a) < CORRIDOR_HALF_W)) return true;
    }
    return false;
  }

  getSurfaceInfo(x, z, currentY = 0) {
    // 0. Smooth Parabolic Stunt Jump Ramps
    for (const sr of STUNT_RAMPS) {
      const sInfo = evaluateStuntRamp(sr, x, z);
      if (sInfo && currentY <= sInfo.y + 1.8) {
        return {
          y: sInfo.y,
          nx: sInfo.nx,
          ny: sInfo.ny,
          nz: sInfo.nz,
          isElevated: false,
          onRamp: true,
        };
      }
    }

    // 1. Bay Suspension Bridge & Harbor Island
    const bridgeInfo = evaluateRainbowBridge(x, z);
    if (bridgeInfo && (z >= 400 || Math.abs(currentY - bridgeInfo.y) < 3.6)) {
      return {
        y: bridgeInfo.y,
        nx: bridgeInfo.nx,
        ny: bridgeInfo.ny,
        nz: bridgeInfo.nz,
        isElevated: bridgeInfo.y > 4.2,
      };
    }

    // 2. Shuto C1 Smooth Sinusoidal Ramps (prevent side ground-popping)
    for (const ramp of EXPRESSWAY_RAMPS) {
      const rInfo = evaluateRampAt(ramp, x, z);
      if (rInfo && (rInfo.y <= 0.85 || Math.abs(currentY - rInfo.y) < 1.25)) {
        return { y: rInfo.y, nx: rInfo.nx, ny: rInfo.ny, nz: rInfo.nz, isElevated: rInfo.y > 4.2 };
      }
    }

    // 3. Elevated C1 Deck
    if (currentY > 4.2) {
      const loop = queryExpresswayLoop(x, z);
      if (loop.dist <= EXPRESSWAY_HALF_W + 0.8) {
        return { y: EXPRESSWAY_Y, nx: 0, ny: 1, nz: 0, isElevated: true };
      }
    }

    // 4. Ground street vs subtle raised sidewalk curb
    const y = this.isSidewalk(x, z) ? SIDEWALK_H : 0.0;
    return { y, nx: 0, ny: 1, nz: 0, isElevated: false };
  }

  resolveWorldCollisions(x, y, z, radius = 1.15) {
    let outX = x;
    let outZ = z;
    let hitNormalX = 0;
    let hitNormalZ = 0;
    let hit = false;

    const onBridgeApproach =
      z >= RAINBOW_Z_START - 4 && z <= RAINBOW_Z_END + 2 && Math.abs(outX) <= RAINBOW_HALF_W + 4;
    const inOdaibaZone = z > RAINBOW_Z_END - 2;

    if (inOdaibaZone) {
      const dxO = outX;
      const dzO = outZ - ODAIBA_CENTER_Z;
      const distO = Math.hypot(dxO, dzO);
      const maxO = ODAIBA_RADIUS - radius;
      if (distO > maxO && !(outZ < RAINBOW_Z_END + 6 && Math.abs(outX) <= RAINBOW_HALF_W - radius)) {
        const nx = -dxO / (distO || 1);
        const nz = -dzO / (distO || 1);
        outX = (dxO / (distO || 1)) * maxO;
        outZ = ODAIBA_CENTER_Z + (dzO / (distO || 1)) * maxO;
        hitNormalX = nx;
        hitNormalZ = nz;
        hit = true;
      }
      return { x: outX, z: outZ, hit, nx: hitNormalX, nz: hitNormalZ };
    }

    if (onBridgeApproach && (y > 0.25 || z > 420)) {
      const sideLimit = RAINBOW_HALF_W - 0.35 - radius;
      if (Math.abs(outX) > sideLimit) {
        hitNormalX = -Math.sign(outX);
        outX = Math.sign(outX) * sideLimit;
        hit = true;
      }
      return { x: outX, z: outZ, hit, nx: hitNormalX, nz: hitNormalZ };
    }

    if (y > 4.2) {
      const mergeRamp = findExpresswayMergeRamp(outX, outZ);
      const loop = queryExpresswayLoop(outX, outZ);
      const innerLimit = -(EXPRESSWAY_HALF_W - 0.45 - radius);
      const outerLimit = EXPRESSWAY_HALF_W - 0.45 - radius;

      if (mergeRamp) {
        // Inner C1 guardrail remains active; outer C1 wall is 100% OPEN into the ramp!
        if (loop.signedOffset < innerLimit) {
          const dx = outX - loop.cx;
          const dz = outZ - loop.cz;
          const len = Math.hypot(dx, dz) || 1;
          outX = loop.cx - (dx / len) * Math.abs(innerLimit);
          outZ = loop.cz - (dz / len) * Math.abs(innerLimit);
          hitNormalX = -dx / len;
          hitNormalZ = -dz / len;
          hit = true;
        }
        // Tapered outer ramp wall matches visible flared parapet
        const along = mergeRamp.axis === 'x' ? outX : outZ;
        const maxOutCoord = getRampOuterOffset(mergeRamp, along) - 0.45 - radius;
        const outwardSign = Math.sign(mergeRamp.fixedCoord);
        const curPerp = mergeRamp.axis === 'x' ? outZ : outX;
        if (curPerp * outwardSign > maxOutCoord) {
          if (mergeRamp.axis === 'x') {
            outZ = outwardSign * maxOutCoord;
            hitNormalZ = -outwardSign;
          } else {
            outX = outwardSign * maxOutCoord;
            hitNormalX = -outwardSign;
          }
          hit = true;
        }
      } else {
        // Check if on ramp climbing/descending slope (outside merge interval)
        let onRamp = false;
        for (const ramp of EXPRESSWAY_RAMPS) {
          const along = ramp.axis === 'x' ? outX : outZ;
          const lat = ramp.axis === 'x' ? outZ - ramp.fixedCoord : outX - ramp.fixedCoord;
          const minClimb = Math.min(ramp.startCoord, ramp.topCoord);
          const maxClimb = Math.max(ramp.startCoord, ramp.topCoord);
          const inClimb = along >= minClimb && along <= maxClimb;
          if (inClimb && Math.abs(lat) <= ramp.halfW + 1.4) {
            onRamp = true;
            const clampW = ramp.halfW - 0.40 - radius;
            if (Math.abs(lat) > clampW) {
              const sign = Math.sign(lat) || 1;
              if (ramp.axis === 'x') {
                outZ = ramp.fixedCoord + sign * clampW;
                hitNormalZ = -sign;
              } else {
                outX = ramp.fixedCoord + sign * clampW;
                hitNormalX = -sign;
              }
              hit = true;
            }
            break;
          }
        }
        if (!onRamp && loop.dist > outerLimit && loop.dist < EXPRESSWAY_HALF_W + 6.0) {
          const dx = outX - loop.cx;
          const dz = outZ - loop.cz;
          const len = Math.hypot(dx, dz) || 1;
          const nx = -dx / len;
          const nz = -dz / len;
          outX = loop.cx + (dx / len) * outerLimit;
          outZ = loop.cz + (dz / len) * outerLimit;
          hitNormalX = nx;
          hitNormalZ = nz;
          hit = true;
        }
      }
    } else {
      // Ground-level concrete ramp retaining wall collision (prevents driving through lower concrete abutments)
      for (const ramp of EXPRESSWAY_RAMPS) {
        const along = ramp.axis === 'x' ? outX : outZ;
        const minC = Math.min(ramp.startCoord, ramp.topCoord);
        const maxC = Math.max(ramp.startCoord, ramp.topCoord);
        if (along < minC || along > maxC) continue;
        const rCenter = evaluateRampAt(ramp, ramp.axis === 'x' ? along : ramp.fixedCoord, ramp.axis === 'z' ? along : ramp.fixedCoord);
        if (!rCenter || rCenter.y < 0.65 || rCenter.y > 4.5 || y >= rCenter.y - 1.0) continue;
        const lat = ramp.axis === 'x' ? outZ - ramp.fixedCoord : outX - ramp.fixedCoord;
        const blockHalf = ramp.halfW + 0.45 + radius;
        if (Math.abs(lat) < blockHalf) {
          const sign = Math.sign(lat) || Math.sign(ramp.fixedCoord);
          if (ramp.axis === 'x') {
            outZ = ramp.fixedCoord + sign * blockHalf;
            hitNormalZ = -sign;
          } else {
            outX = ramp.fixedCoord + sign * blockHalf;
            hitNormalX = -sign;
          }
          hit = true;
        }
      }

      const cx = Math.floor(outX / this.cellSize);
      const cz = Math.floor(outZ / this.cellSize);
      const checked = new Set();
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = this.spatialGrid.get(`${cx + ox},${cz + oz}`);
          if (!bucket) continue;
          for (const box of bucket) {
            if (checked.has(box)) continue;
            checked.add(box);
            const nearX = Math.max(box.minX, Math.min(outX, box.maxX));
            const nearZ = Math.max(box.minZ, Math.min(outZ, box.maxZ));
            const dx = outX - nearX;
            const dz = outZ - nearZ;
            const d2 = dx * dx + dz * dz;
            if (d2 < radius * radius) {
              if (d2 > 1e-6) {
                const d = Math.sqrt(d2);
                const push = radius - d;
                const nx = dx / d;
                const nz = dz / d;
                outX += nx * push;
                outZ += nz * push;
                hitNormalX = nx;
                hitNormalZ = nz;
              } else {
                const penL = Math.abs(outX - box.minX);
                const penR = Math.abs(box.maxX - outX);
                const penT = Math.abs(outZ - box.minZ);
                const penB = Math.abs(box.maxZ - outZ);
                const m = Math.min(penL, penR, penT, penB);
                if (m === penL) { outX = box.minX - radius; hitNormalX = -1; }
                else if (m === penR) { outX = box.maxX + radius; hitNormalX = 1; }
                else if (m === penT) { outZ = box.minZ - radius; hitNormalZ = -1; }
                else { outZ = box.maxZ + radius; hitNormalZ = 1; }
              }
              hit = true;
            }
          }
        }
      }

      for (const pier of this.pierColliders) {
        if (pier.virtualOnly) continue;
        const dx = outX - pier.x;
        const dz = outZ - pier.z;
        const minD = pier.r + radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const nz = dz / d;
          outX = pier.x + nx * minD;
          outZ = pier.z + nz * minD;
          hitNormalX = nx;
          hitNormalZ = nz;
          hit = true;
        }
      }
    }

    const hitInterior = hit;
    let isBoundary = false;
    const minB = -494.5;
    const maxB = 494.5;
    const bayLimit = 423.8;
    if (outX < minB + radius) { outX = minB + radius; hitNormalX = 1; hit = true; isBoundary = true; }
    if (outX > maxB - radius) { outX = maxB - radius; hitNormalX = -1; hit = true; isBoundary = true; }
    if (outZ < minB + radius) { outZ = minB + radius; hitNormalZ = 1; hit = true; isBoundary = true; }
    if (outZ > bayLimit - radius && Math.abs(outX) > RAINBOW_HALF_W - radius) {
      outZ = bayLimit - radius;
      hitNormalZ = -1;
      hit = true;
      isBoundary = true;
    }

    return { x: outX, z: outZ, hit, nx: hitNormalX, nz: hitNormalZ, isBoundary: isBoundary && !hitInterior };
  }

  getNearestRoadSpawn(x, z, y) {
    if (z >= RAINBOW_Z_END - 2) {
      return { x: 0, y: ODAIBA_Y, z: ODAIBA_CENTER_Z, heading: 0 };
    }
    if (z >= 400 && Math.abs(x) < 20) {
      const bi = evaluateRainbowBridge(0, z);
      return { x: 0, y: bi ? bi.y : 14.2, z, heading: Math.PI };
    }
    if (y > 4.2) {
      const loop = queryExpresswayLoop(x, z);
      const dx = loop.cx;
      const dz = loop.cz;
      const heading =
        Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? Math.PI : 0) : dz > 0 ? Math.PI / 2 : -Math.PI / 2;
      return { x: loop.cx, y: EXPRESSWAY_Y, z: loop.cz, heading };
    }
    let bestX = 0;
    let bestZ = 0;
    let bestDist = Infinity;
    for (const ax of AVENUE_COORDS) {
      const d = Math.abs(x - ax);
      if (d < bestDist) { bestDist = d; bestX = ax; }
    }
    let bestDistZ = Infinity;
    for (const az of AVENUE_COORDS) {
      if (az > 370) continue;
      const d = Math.abs(z - az);
      if (d < bestDistZ) { bestDistZ = d; bestZ = az; }
    }
    if (bestDist <= bestDistZ) {
      return { x: bestX, y: 0, z: Math.max(-460, Math.min(390, z)), heading: 0 };
    }
    return { x: Math.max(-460, Math.min(460, x)), y: 0, z: bestZ, heading: -Math.PI / 2 };
  }
}

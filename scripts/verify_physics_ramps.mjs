import fs from 'fs';
import path from 'path';
import assert from 'assert/strict';
import {
  WorldLayout,
  AVENUE_COORDS,
  ROAD_HALF_W,
  EXPRESSWAY_HALF_W,
  EXPRESSWAY_RAMPS,
  RAINBOW_HALF_W,
  STUNT_RAMPS,
} from '../src/world/WorldLayout.js';
import { CAR_CATALOG, VehiclePhysics } from '../src/vehicle/VehiclePhysics.js';

const manifestPath = path.resolve('tokyo-horizon/public/assets/assets_manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
const layout = new WorldLayout(manifest);

function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function driveAlongWaypoints(start, waypoints, maxSteps = 2400) {
  const phys = new VehiclePhysics(layout);
  phys.reset(start.x, start.y, start.z, start.heading);
  let wpIdx = 0;
  let hits = 0;

  for (let step = 0; step < maxSteps && wpIdx < waypoints.length; step++) {
    const wp = waypoints[wpIdx];
    const dx = wp.x - phys.x;
    const dz = wp.z - phys.z;
    const dist = Math.hypot(dx, dz);
    if (dist < (wp.tol || 5.0)) {
      wpIdx++;
      continue;
    }

    const desiredHeading = Math.atan2(-dx, -dz);
    const err = normAngle(desiredHeading - phys.heading);
    const steer = Math.max(-1, Math.min(1, err * 2.5));
    const speedLimit = wp.speed || 26;
    const throttle = phys.speed < speedLimit ? 0.72 : 0.0;
    const brake = phys.speed > speedLimit + 4 ? 0.45 : 0.0;

    phys.step(1 / 60, { throttle, brake, steer, handbrake: false, nitro: false }, 0.04, null, null);
    if (phys.lastImpact) {
      hits++;
      console.error(`  [IMPACT step=${step}] at (${phys.x.toFixed(2)}, ${phys.y.toFixed(2)}, ${phys.z.toFixed(2)}) speed=${phys.lastImpact.speed.toFixed(2)}`);
    }
  }

  return { phys, completed: wpIdx >= waypoints.length, hits };
}

console.log('1. Testing Clockwise ON-ramp (ramp_north: -125 -> 0, +X -> merge onto C1)...');
{
  const res = driveAlongWaypoints(
    { x: -128, y: 0, z: -191.2, heading: -Math.PI / 2 },
    [
      { x: -80, z: -191.2, speed: 22 },
      { x: -35, z: -191.2, speed: 22 },
      { x: -5, z: -186.0, speed: 24 },
      { x: 25, z: -180.0, speed: 25 },
    ]
  );
  assert.equal(res.completed, true, 'ramp_north should reach C1 deck');
  assert.equal(res.hits, 0, 'ramp_north climb & merge must have 0 impacts');
  assert.ok(Math.abs(res.phys.y - 9.5) < 0.15, `Expected y=9.5 on C1, got ${res.phys.y}`);
  console.log(`   PASS: y=${res.phys.y.toFixed(2)}, hits=${res.hits}`);
}

console.log('2. Testing Clockwise OFF-ramp East (ramp_east: C1 180 -> 191.2 -> ground z=130)...');
{
  const res = driveAlongWaypoints(
    { x: 180, y: 9.5, z: -38, heading: Math.PI },
    [
      { x: 184, z: -10, speed: 20 },
      { x: 191.2, z: 22, speed: 20 },
      { x: 191.2, z: 55, speed: 22 },
      { x: 191.2, z: 100, speed: 22 },
      { x: 191.2, z: 132, speed: 22 },
    ]
  );
  assert.equal(res.completed, true, 'ramp_east exit should reach ground avenue');
  assert.equal(res.hits, 0, 'ramp_east diverge & descent must have 0 impacts');
  assert.ok(Math.abs(res.phys.y) < 0.25, `Expected ground y~0 after exit, got ${res.phys.y}`);
  console.log(`   PASS: y=${res.phys.y.toFixed(2)}, hits=${res.hits}`);
}

console.log('3. Testing Clockwise OFF-ramp South (ramp_south: C1 180 -> 191.2 -> ground x=-132)...');
{
  const res = driveAlongWaypoints(
    { x: 38, y: 9.5, z: 180, heading: Math.PI / 2 },
    [
      { x: 10, z: 184, speed: 20 },
      { x: -22, z: 191.2, speed: 20 },
      { x: -55, z: 191.2, speed: 22 },
      { x: -100, z: 191.2, speed: 22 },
      { x: -132, z: 191.2, speed: 22 },
    ]
  );
  assert.equal(res.completed, true, 'ramp_south exit should reach ground avenue');
  assert.equal(res.hits, 0, 'ramp_south diverge & descent must have 0 impacts');
  assert.ok(Math.abs(res.phys.y) < 0.25, `Expected ground y~0 after exit, got ${res.phys.y}`);
  console.log(`   PASS: y=${res.phys.y.toFixed(2)}, hits=${res.hits}`);
}

console.log('4. Testing Rainbow Bridge & Harbor Island Round Trip...');
{
  const fwd = driveAlongWaypoints(
    { x: 0, y: 0, z: 360, heading: Math.PI },
    [
      { x: 0, z: 450, speed: 28 },
      { x: 0, z: 545, speed: 30 },
      { x: 0, z: 685, speed: 26 },
      { x: 0, z: 735, speed: 22 },
    ]
  );
  assert.equal(fwd.completed, true, 'Outbound Rainbow Bridge should complete');
  assert.equal(fwd.hits, 0, 'Outbound Rainbow Bridge must have 0 hits');

  const ret = driveAlongWaypoints(
    { x: 0, y: 0.5, z: 730, heading: 0 },
    [
      { x: 0, z: 670, speed: 26 },
      { x: 0, z: 545, speed: 30 },
      { x: 0, z: 440, speed: 26 },
      { x: 0, z: 355, speed: 24 },
    ]
  );
  assert.equal(ret.completed, true, 'Return Rainbow Bridge should complete');
  assert.equal(ret.hits, 0, 'Return Rainbow Bridge must have 0 hits');
  console.log(`   PASS: outbound y=${fwd.phys.y.toFixed(2)}, return y=${ret.phys.y.toFixed(2)}, hits=0`);
}

console.log('5. Sweeping All 5 Ground Avenues (±8.0m lane clearance for center piers & spilled colliders)...');
{
  const isVisibleRampAbutment = (x, z) => {
    for (const ramp of EXPRESSWAY_RAMPS) {
      const along = ramp.axis === 'x' ? x : z;
      const perp = ramp.axis === 'x' ? z : x;
      const minA = Math.min(ramp.startCoord, ramp.topCoord);
      const maxA = Math.max(ramp.startCoord, ramp.topCoord);
      if (along < minA || along > maxA) continue;
      if (Math.abs(perp - ramp.fixedCoord) <= ramp.halfW + 0.45 + 1.18) {
        return true;
      }
    }
    return false;
  };

  let unexpectedHits = 0;
  let rampAbutmentHits = 0;
  for (const a of AVENUE_COORDS) {
    // North-South avenue sweep (z in [-470, 390])
    for (let z = -470; z <= 390; z += 4) {
      for (const lat of [-8.0, 0.0, 8.0]) {
        const x = a + lat;
        const col = layout.resolveWorldCollisions(x, 0, z, 1.18);
        if (col.hit) {
          if (isVisibleRampAbutment(x, z)) {
            rampAbutmentHits++;
          } else {
            unexpectedHits++;
            console.error(`  [AVENUE NS HIT] at (${x.toFixed(1)}, ${z})`);
          }
        }
      }
    }
    // East-West avenue sweep (a <= 360, x in [-470, 470])
    if (a <= 360) {
      for (let x = -470; x <= 470; x += 4) {
        for (const lat of [-8.0, 0.0, 8.0]) {
          const z = a + lat;
          const col = layout.resolveWorldCollisions(x, 0, z, 1.18);
          if (col.hit) {
            if (isVisibleRampAbutment(x, z)) {
              rampAbutmentHits++;
            } else {
              unexpectedHits++;
              console.error(`  [AVENUE EW HIT] at (${x}, ${z.toFixed(1)})`);
            }
          }
        }
      }
    }
  }
  assert.equal(unexpectedHits, 0, `Expected 0 unexpected lane obstructions across all avenues, found ${unexpectedHits}`);
  assert.ok(rampAbutmentHits > 0, 'Expected concrete ramp abutments to block lateral clipping at y=0');
  console.log(`   PASS: All 5 avenues clear (0 unexpected obstructions; ${rampAbutmentHits} expected solid ramp abutment blocks)`);
}

console.log('6. Auditing Spatial Non-Clipping, Gantries, Signals, Props & GLB Wheel Integrity...');
{
  const physItems = [];
  for (const l of layout.lamps) physItems.push({ kind: 'lamp', type: l.type, x: l.x, z: l.z, r: 0.45 });
  for (const t of layout.trees) physItems.push({ kind: 'tree', type: t.type, x: t.x, z: t.z, r: 1.15 });
  const propRadii = {
    prop_bus_shelter: 2.35,
    prop_guardrail_jp: 2.05,
    prop_planter: 1.18,
    prop_bike_rack: 1.22,
    prop_bench: 0.98,
    prop_utility_box: 0.60,
    prop_vending: 0.60,
    prop_vending_red: 0.60,
    prop_trash_bin: 0.50,
    prop_lamp_plaza: 0.45,
    prop_postbox: 0.35,
    prop_hydrant: 0.35,
    prop_bollard: 0.22,
  };
  for (const p of layout.streetProps) {
    physItems.push({ kind: 'prop', type: p.type, x: p.x, z: p.z, r: propRadii[p.type] ?? 0.45 });
  }

  let signalRoadHits = 0;
  for (const s of layout.trafficSignals) {
    const px = s.x + -2.2 * Math.cos(s.rotY);
    const pz = s.z - -2.2 * Math.sin(s.rotY);
    const inRoad = AVENUE_COORDS.some((a) => Math.abs(px - a) < ROAD_HALF_W || (a <= 360 && Math.abs(pz - a) < ROAD_HALF_W));
    if (inRoad) signalRoadHits++;
  }
  assert.equal(signalRoadHits, 0, `Traffic signal poles inside motor lanes: ${signalRoadHits}`);

  let rampClips = 0;
  let pierClips = 0;
  let bldClips = 0;
  for (const it of physItems) {
    for (const r of EXPRESSWAY_RAMPS) {
      const along = r.axis === 'x' ? it.x : it.z;
      const lat = r.axis === 'x' ? it.z - r.fixedCoord : it.x - r.fixedCoord;
      const mouthCoord = r.startCoord - r.dirSign * 24;
      const tailCoord = r.endCoord + r.dirSign * 4;
      const minA = Math.min(mouthCoord, tailCoord);
      const maxA = Math.max(mouthCoord, tailCoord);
      if (along >= minA && along <= maxA && Math.abs(lat) < r.halfW + 1.0 + it.r) {
        rampClips++;
        console.error(`  [RAMP CLIP] ${it.type} at (${it.x.toFixed(1)}, ${it.z.toFixed(1)}) vs ${r.id}`);
      }
    }
    for (const sr of STUNT_RAMPS) {
      const dx = it.x - sr.startX;
      const dz = it.z - sr.startZ;
      const along = dx * sr.dirX + dz * sr.dirZ;
      const lat = Math.abs(dx * -sr.dirZ + dz * sr.dirX);
      if (along >= -2 && along <= sr.length + 2 && lat <= sr.halfW + 1.2 + it.r) {
        rampClips++;
        console.error(`  [STUNT CLIP] ${it.type} at (${it.x.toFixed(1)}, ${it.z.toFixed(1)})`);
      }
    }
    for (const p of layout.pierColliders) {
      if (p.virtualOnly) continue;
      if (Math.hypot(it.x - p.x, it.z - p.z) < it.r + p.r + 0.35) {
        pierClips++;
        console.error(`  [PIER CLIP] ${it.type} at (${it.x.toFixed(1)}, ${it.z.toFixed(1)}) vs pier (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
      }
    }
    for (const c of layout.colliders) {
      if (it.x + it.r > c.minX && it.x - it.r < c.maxX && it.z + it.r > c.minZ && it.z - it.r < c.maxZ) {
        bldClips++;
        console.error(`  [BLD CLIP] ${it.type} at (${it.x.toFixed(1)}, ${it.z.toFixed(1)})`);
      }
    }
  }
  assert.equal(rampClips, 0, `Props/lamps/trees clipping ramps: ${rampClips}`);
  assert.equal(pierClips, 0, `Props/lamps/trees clipping C1 piers: ${pierClips}`);
  assert.equal(bldClips, 0, `Props/lamps/trees clipping buildings: ${bldClips}`);

  let pairClips = 0;
  for (let i = 0; i < physItems.length; i++) {
    for (let j = i + 1; j < physItems.length; j++) {
      if (Math.hypot(physItems[i].x - physItems[j].x, physItems[i].z - physItems[j].z) < physItems[i].r + physItems[j].r) {
        pairClips++;
        if (pairClips <= 10) {
          console.error(`  [PAIR CLIP] ${physItems[i].type}(${physItems[i].x.toFixed(1)},${physItems[i].z.toFixed(1)}) <-> ${physItems[j].type}(${physItems[j].x.toFixed(1)},${physItems[j].z.toFixed(1)})`);
        }
      }
    }
  }
  assert.equal(pairClips, 0, `Pairwise overlapping props/trees/lamps: ${pairClips}`);

  // Verify speedTraps & raceEvents gantry pillars are strictly outside roadways/piers/ramps
  for (const trap of layout.speedTraps) {
    const hs = trap.halfSpan || 12.25;
    if (trap.y > 1.0) {
      const minExpect = trap.id === 'trap_c1' ? EXPRESSWAY_HALF_W : RAINBOW_HALF_W;
      assert.ok(hs > minExpect, `Elevated ${trap.id} halfSpan (${hs}) must clear deck (${minExpect})`);
      continue;
    }
    const h = trap.heading || 0;
    for (const sx of [-hs, hs]) {
      const px = trap.x + sx * Math.cos(h);
      const pz = trap.z - sx * Math.sin(h);
      const inRoad = AVENUE_COORDS.some((a) => Math.abs(px - a) < ROAD_HALF_W || (a <= 360 && Math.abs(pz - a) < ROAD_HALF_W));
      assert.equal(inRoad, false, `${trap.id} pillar (${px.toFixed(1)},${pz.toFixed(1)}) inside motor lane`);
      for (const r of EXPRESSWAY_RAMPS) {
        const along = r.axis === 'x' ? px : pz;
        const lat = r.axis === 'x' ? pz - r.fixedCoord : px - r.fixedCoord;
        assert.ok(
          !(along >= Math.min(r.startCoord, r.endCoord) - 2 && along <= Math.max(r.startCoord, r.endCoord) + 2 && Math.abs(lat) < r.halfW + 0.9),
          `${trap.id} pillar clips ${r.id}`
        );
      }
    }
  }
  for (const ev of layout.raceEvents) {
    const g = ev.gatePos;
    const hs = ev.gateHalfSpan || 12.25;
    const pillarOffsets = ev.cantileverLeft ? [-hs] : [-hs, hs];
    for (const sx of pillarOffsets) {
      const px = g.x + sx * Math.cos(g.heading);
      const pz = g.z - sx * Math.sin(g.heading);
      const inRoad = AVENUE_COORDS.some((a) => Math.abs(px - a) < ROAD_HALF_W || (a <= 360 && Math.abs(pz - a) < ROAD_HALF_W));
      assert.equal(inRoad, false, `${ev.id} gate pillar (${px.toFixed(1)},${pz.toFixed(1)}) inside motor lane`);
    }
  }

  // Verify binary GLB Wheel_* integrity, circularity, pivot centering & caliper isolation across all 11 playable cars
  const modelsDir = path.resolve('tokyo-horizon/public/assets/models');
  const texDir = path.resolve('tokyo-horizon/public/assets/textures');
  const carGlbs = fs
    .readdirSync(modelsDir)
    .filter((f) => (f.startsWith('traffic_') || f.startsWith('hero_')) && !f.endsWith('_lod.glb') && f.endsWith('.glb'));
  const lodGlbs = fs
    .readdirSync(modelsDir)
    .filter((f) => f.startsWith('traffic_') && f.endsWith('_lod.glb'));
  assert.ok(carGlbs.length >= 11, `Expected >=11 playable car GLBs, found ${carGlbs.length}`);
  assert.ok(lodGlbs.length >= 8, `Expected >=8 traffic LOD GLBs, found ${lodGlbs.length}`);

  const nodeWorldBbox = (gltf) => {
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const n of gltf.nodes || []) {
      if (n.mesh == null) continue;
      const t = n.translation || [0, 0, 0];
      const prims = gltf.meshes?.[n.mesh]?.primitives || [];
      for (const pr of prims) {
        const matName = pr.material != null ? gltf.materials?.[pr.material]?.name || '' : '';
        if (matName === 'diff_wheel.0') continue;
        const acc = gltf.accessors?.[pr.attributes?.POSITION];
        if (!acc?.min || !acc?.max) continue;
        minX = Math.min(minX, acc.min[0] + t[0]); maxX = Math.max(maxX, acc.max[0] + t[0]);
        minY = Math.min(minY, acc.min[1] + t[1]); maxY = Math.max(maxY, acc.max[1] + t[1]);
        minZ = Math.min(minZ, acc.min[2] + t[2]); maxZ = Math.max(maxZ, acc.max[2] + t[2]);
      }
    }
    return { dx: maxX - minX, dy: maxY - minY, dz: maxZ - minZ, minX, maxX, minY, maxY, minZ, maxZ };
  };

  for (const fname of lodGlbs) {
    const buf = fs.readFileSync(path.join(modelsDir, fname));
    const chunkLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf8'));
    const nodes = gltf.nodes || [];
    const wheelNodes = nodes.filter((n) => /^Wheel_(FL|FR|RL|RR)$/.test(n.name || ''));
    assert.equal(wheelNodes.length, 4, `${fname} must have 4 Wheel_* nodes, got ${wheelNodes.length}`);
    let primCount = 0;
    let triCount = 0;
    for (const m of gltf.meshes || []) {
      for (const pr of m.primitives || []) {
        primCount++;
        const acc = gltf.accessors[pr.indices != null ? pr.indices : pr.attributes.POSITION];
        triCount += Math.floor((acc?.count || 0) / 3);
      }
    }
    assert.ok(primCount <= 28, `${fname} primCount=${primCount} exceeds LOD budget 28`);
    assert.ok(triCount <= 300000, `${fname} triCount=${triCount} exceeds LOD budget 300000`);
    const mats = (gltf.materials || []).map((m) => m.name || '');
    assert.ok(mats.some((n) => n.includes('TrafficPaint')), `${fname} missing TrafficPaint material slot`);

    // Bounding-box completeness check against lossless source GLB
    const srcFname = fname.replace('_lod.glb', '.glb');
    const srcBuf = fs.readFileSync(path.join(modelsDir, srcFname));
    const srcGltf = JSON.parse(srcBuf.subarray(20, 20 + srcBuf.readUInt32LE(12)).toString('utf8'));
    const lodBox = nodeWorldBbox(gltf);
    const srcBox = nodeWorldBbox(srcGltf);
    assert.ok(
      Math.abs(lodBox.dx - srcBox.dx) <= 0.05 &&
      Math.abs(lodBox.dy - srcBox.dy) <= 0.05 &&
      Math.abs(lodBox.dz - srcBox.dz) <= 0.05 &&
      Math.abs(lodBox.minZ - srcBox.minZ) <= 0.05 &&
      Math.abs(lodBox.maxZ - srcBox.maxZ) <= 0.05,
      `${fname} bbox mismatch vs ${srcFname}: lod=(${lodBox.dx.toFixed(3)},${lodBox.dy.toFixed(3)},${lodBox.dz.toFixed(3)}) src=(${srcBox.dx.toFixed(3)},${srcBox.dy.toFixed(3)},${srcBox.dz.toFixed(3)})`
    );

    for (const wn of wheelNodes) {
      const prims = gltf.meshes?.[wn.mesh]?.primitives || [];
      let minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const pr of prims) {
        const acc = gltf.accessors[pr.attributes.POSITION];
        minY = Math.min(minY, acc.min[1]); maxY = Math.max(maxY, acc.max[1]);
        minZ = Math.min(minZ, acc.min[2]); maxZ = Math.max(maxZ, acc.max[2]);
      }
      const dy = maxY - minY;
      const dz = maxZ - minZ;
      const offY = Math.abs(0.5 * (minY + maxY));
      const offZ = Math.abs(0.5 * (minZ + maxZ));
      assert.ok(Math.abs(dy - dz) <= 0.035, `${fname} ${wn.name} non-circular |dy-dz|=${Math.abs(dy - dz).toFixed(4)}`);
      assert.ok(offY <= 0.02 && offZ <= 0.02, `${fname} ${wn.name} off-center pivot (${offY.toFixed(4)},${offZ.toFixed(4)})`);
    }
  }

  for (const fname of carGlbs) {
    const buf = fs.readFileSync(path.join(modelsDir, fname));
    const chunkLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf8'));
    const nodes = gltf.nodes || [];
    const wheelNodes = nodes.filter((n) => /^Wheel_(FL|FR|RL|RR)$/.test(n.name || ''));
    assert.equal(wheelNodes.length, 4, `${fname} must have 4 Wheel_* nodes, got ${wheelNodes.length}`);

    const cornerZ = {};
    for (const wn of wheelNodes) {
      const code = wn.name.slice(-2);
      const hubNode = nodes.find((n) => n.name === `Hub_${code}`);
      const posRef = hubNode?.translation || wn.translation || [0, 0, 0];
      cornerZ[code] = posRef[2] || 0;

      const prims = gltf.meshes?.[wn.mesh]?.primitives || [];
      assert.ok(prims.length > 0, `${fname} ${wn.name} missing mesh primitives`);
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const pr of prims) {
        const matName = pr.material != null ? gltf.materials?.[pr.material]?.name || '' : '';
        assert.ok(
          !/call?iper|kaqian|brakepad/i.test(matName),
          `${fname} ${wn.name} must not contain brake caliper material (${matName})`
        );
        const acc = gltf.accessors[pr.attributes.POSITION];
        minX = Math.min(minX, acc.min[0]); maxX = Math.max(maxX, acc.max[0]);
        minY = Math.min(minY, acc.min[1]); maxY = Math.max(maxY, acc.max[1]);
        minZ = Math.min(minZ, acc.min[2]); maxZ = Math.max(maxZ, acc.max[2]);
      }
      const dx = maxX - minX;
      const dy = maxY - minY;
      const dz = maxZ - minZ;
      const offY = Math.abs(0.5 * (minY + maxY));
      const offZ = Math.abs(0.5 * (minZ + maxZ));
      assert.ok(dx >= 0.15 && dx <= 0.35, `${fname} ${wn.name} width=${dx.toFixed(3)} out of [0.15, 0.35]`);
      assert.ok(dy >= 0.50 && dy <= 0.96 && dz >= 0.50 && dz <= 0.96, `${fname} ${wn.name} dia=(${dy.toFixed(3)},${dz.toFixed(3)}) out of bounds`);
      assert.ok(Math.abs(dy - dz) <= 0.025, `${fname} ${wn.name} non-circular |dy-dz|=${Math.abs(dy - dz).toFixed(4)}`);
      assert.ok(offY <= 0.015 && offZ <= 0.015, `${fname} ${wn.name} off-center pivot (${offY.toFixed(4)},${offZ.toFixed(4)})`);
    }
    assert.ok(Math.abs(cornerZ.FL - cornerZ.FR) <= 0.02, `${fname} asymmetric front axle Z: ${cornerZ.FL} vs ${cornerZ.FR}`);
    assert.ok(Math.abs(cornerZ.RL - cornerZ.RR) <= 0.02, `${fname} asymmetric rear axle Z: ${cornerZ.RL} vs ${cornerZ.RR}`);
  }

  for (const reqFile of [
    path.join(modelsDir, 'prop_tunnel_portal.glb'),
    path.join(modelsDir, 'prop_sound_wall.glb'),
    path.join(texDir, 'water_normal_hd.png'),
    path.join(texDir, 'water_foam_hd.png'),
  ]) {
    assert.ok(fs.existsSync(reqFile), `Missing upgraded boundary/water asset: ${reqFile}`);
  }
  for (const r of EXPRESSWAY_RAMPS) {
    for (const p of layout.pierColliders) {
      if (p.virtualOnly) continue;
      const along = r.axis === 'x' ? p.x : p.z;
      const lat = r.axis === 'x' ? p.z - r.fixedCoord : p.x - r.fixedCoord;
      const dAhead = (r.startCoord - along) * r.dirSign;
      if (dAhead >= -4 && dAhead <= 22 && Math.abs(lat) < r.halfW + p.r + 0.6) {
        assert.fail(`C1 pier at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) blocks approach (${dAhead.toFixed(1)}m ahead) of ${r.id}`);
      }
    }
  }

  assert.equal(CAR_CATALOG.length, 11, `Expected 11 playable vehicles in CAR_CATALOG, got ${CAR_CATALOG.length}`);
  for (const car of CAR_CATALOG) {
    const manifestEntry = manifest.heroCars?.[car.id] || manifest.traffic?.[car.id];
    assert.ok(manifestEntry, `Missing assets_manifest.json entry for playable car ${car.id}`);
    assert.ok(fs.existsSync(path.join(modelsDir, `${car.id}.glb`)), `Missing GLB file for playable car ${car.id}`);
  }
  console.log(`   PASS: 0 clipping across ${physItems.length} street props/lamps/trees, 36 signals, 8 gates/traps, 0 ramp-blocking piers, ${CAR_CATALOG.length} playable cars, ${carGlbs.length * 4} straight centered GLB wheels, and HD boundary/water assets!`);
}

console.log('\nALL 6 AUTOMATED PHYSICS, NON-CLIPPING & WHEEL INTEGRITY CHECKS PASSED!');

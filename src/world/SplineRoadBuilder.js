import * as THREE from 'three';

/**
 * Compute smooth orthonormal road frames along a list of sampled 3D points.
 * Each point { x, y, z, halfW?, leftWall?, rightWall? } produces:
 *   pos, tangent, normal (upward perpendicular to slope), right (= tangent x normal),
 *   halfW, leftWall, rightWall, arcLen.
 */
export function computeRoadFrames(samples, closed = false, defaultHalfW = 7.6) {
  const n = samples.length;
  const frames = [];
  let arcLen = 0;

  for (let i = 0; i < n; i++) {
    const curr = samples[i];
    const prev = closed ? samples[(i - 1 + n) % n] : samples[Math.max(0, i - 1)];
    const next = closed ? samples[(i + 1) % n] : samples[Math.min(n - 1, i + 1)];

    if (i > 0) {
      arcLen += Math.hypot(curr.x - samples[i - 1].x, curr.y - samples[i - 1].y, curr.z - samples[i - 1].z);
    }

    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tz = next.z - prev.z;
    const tangent = new THREE.Vector3(tx, ty, tz).normalize();

    const horizLen = Math.hypot(tangent.x, tangent.z) || 1;
    // Construct lateral right vector horizontally so road has zero unintended roll
    const right = new THREE.Vector3(-tangent.z / horizLen, 0, tangent.x / horizLen).normalize();
    // Road normal is perpendicular to both right and tangent (always points upward +Y)
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
    if (normal.y < 0) normal.negate();

    frames.push({
      pos: new THREE.Vector3(curr.x, curr.y, curr.z),
      tangent,
      normal,
      right,
      halfW: curr.halfW ?? defaultHalfW,
      leftWall: curr.leftWall ?? true,
      rightWall: curr.rightWall ?? true,
      arcLen,
    });
  }

  return frames;
}

/**
 * Extrude a closed or open polygonal 2D profile along road frames with crisp facet edges
 * and smooth longitudinal shading (zero stair-stepping!).
 *
 * Profile points: Array<[uRight, vNormal]> in clockwise order when looking along +tangent.
 */
function extrudeProfileAlongFrames(frames, profile, closed = false, uvScale = 0.08) {
  const fCount = frames.length;
  const segCount = closed ? fCount : fCount - 1;
  const pCount = profile.length;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < pCount; s++) {
    const p0 = profile[s];
    const p1 = profile[(s + 1) % pCount];
    const baseVert = positions.length / 3;

    for (let i = 0; i <= segCount; i++) {
      const f = frames[i % fCount];
      const arc = i === fCount && closed ? f.arcLen + f.pos.distanceTo(frames[0].pos) : f.arcLen;

      const vA = f.pos
        .clone()
        .addScaledVector(f.right, p0[0])
        .addScaledVector(f.normal, p0[1]);
      const vB = f.pos
        .clone()
        .addScaledVector(f.right, p1[0])
        .addScaledVector(f.normal, p1[1]);

      positions.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z);
      uvs.push(0, arc * uvScale, 1, arc * uvScale);

      if (i < segCount) {
        const b = baseVert + i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a swept road deck + continuous concrete trapezoidal box-girder + optional Jersey barriers,
 * steel top guardrails, and flush painted lane markings — 100% free of discrete stepped boxes.
 */
export function buildSweptRoadRibbon(frames, opts = {}) {
  const {
    closed = false,
    deckThickness = 0.92,
    overhang = 0.55,
    includeWalls = true,
    includeRails = true,
    includeStripes = true,
    roadMaterial,
    concreteMaterial,
    railMaterial,
    stripeMaterial,
    yellowMaterial,
    doubleCenterline = false,
  } = opts;

  const group = new THREE.Group();
  const fCount = frames.length;
  const segCount = closed ? fCount : fCount - 1;

  // 1. Continuous Smooth Swept Asphalt Deck (triangles have exact +Y upward winding)
  {
    const pos = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i <= segCount; i++) {
      const f = frames[i % fCount];
      const arc = i === fCount && closed ? f.arcLen + f.pos.distanceTo(frames[0].pos) : f.arcLen;
      const L = f.pos.clone().addScaledVector(f.right, -f.halfW).addScaledVector(f.normal, 0.015);
      const R = f.pos.clone().addScaledVector(f.right, f.halfW).addScaledVector(f.normal, 0.015);
      pos.push(L.x, L.y, L.z, R.x, R.y, R.z);
      uv.push(0, arc * 0.09, 1, arc * 0.09);
      if (i < segCount) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    deckGeo.setIndex(idx);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, roadMaterial);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);
  }

  // 2. Continuous Swept Trapezoidal Box-Girder Concrete Soffit (variable f.halfW, zero stairs!)
  if (concreteMaterial) {
    const pos = [];
    const uv = [];
    const idx = [];
    const ringPts = (f) => {
      const topW = f.halfW + overhang;
      const botW = Math.max(1.2, f.halfW * 0.68);
      return [
        [-topW, 0.0],
        [topW, 0.0],
        [topW, -0.30],
        [botW, -deckThickness],
        [-botW, -deckThickness],
        [-topW, -0.30],
      ];
    };
    const pCount = 6;
    for (let s = 0; s < pCount; s++) {
      const baseVert = pos.length / 3;
      for (let i = 0; i <= segCount; i++) {
        const f = frames[i % fCount];
        const arc = i === fCount && closed ? f.arcLen + f.pos.distanceTo(frames[0].pos) : f.arcLen;
        const prof = ringPts(f);
        const p0 = prof[s];
        const p1 = prof[(s + 1) % pCount];
        const vA = f.pos.clone().addScaledVector(f.right, p0[0]).addScaledVector(f.normal, p0[1]);
        const vB = f.pos.clone().addScaledVector(f.right, p1[0]).addScaledVector(f.normal, p1[1]);
        pos.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z);
        uv.push(0, arc * 0.14, 1, arc * 0.14);
        if (i < segCount) {
          const b = baseVert + i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
    }
    const soffitGeo = new THREE.BufferGeometry();
    soffitGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    soffitGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    soffitGeo.setIndex(idx);
    soffitGeo.computeVertexNormals();
    const soffitMesh = new THREE.Mesh(soffitGeo, concreteMaterial);
    soffitMesh.castShadow = true;
    soffitMesh.receiveShadow = true;
    group.add(soffitMesh);
  }

  // 3. Continuous Swept Jersey-Barrier Parapets & Steel Top Rails (supports tapering f.halfW!)
  if (includeWalls && concreteMaterial) {
    for (const side of [-1, 1]) {
      let run = [];
      const flushRun = () => {
        if (run.length < 2) {
          run = [];
          return;
        }
        const runClosed = closed && run.length === fCount;
        const runSegs = runClosed ? run.length : run.length - 1;
        const wallProf = (f) => {
          const hw = f.halfW;
          const inner = side * hw;
          const outer = side * (hw + overhang);
          const mid = side * (hw + 0.16);
          return side > 0
            ? [[inner, 0.0], [mid, 0.78], [outer, 0.78], [outer, -0.04]]
            : [[outer, -0.04], [outer, 0.78], [mid, 0.78], [inner, 0.0]];
        };
        const wPos = [];
        const wUv = [];
        const wIdx = [];
        for (let s = 0; s < 4; s++) {
          const baseVert = wPos.length / 3;
          for (let i = 0; i <= runSegs; i++) {
            const f = run[i % run.length];
            const arc = i === run.length && runClosed ? f.arcLen + f.pos.distanceTo(run[0].pos) : f.arcLen;
            const prof = wallProf(f);
            const p0 = prof[s];
            const p1 = prof[(s + 1) % 4];
            const vA = f.pos.clone().addScaledVector(f.right, p0[0]).addScaledVector(f.normal, p0[1]);
            const vB = f.pos.clone().addScaledVector(f.right, p1[0]).addScaledVector(f.normal, p1[1]);
            wPos.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z);
            wUv.push(0, arc * 0.18, 1, arc * 0.18);
            if (i < runSegs) {
              const b = baseVert + i * 2;
              wIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            }
          }
        }
        const wallGeo = new THREE.BufferGeometry();
        wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
        wallGeo.setIndex(wIdx);
        wallGeo.computeVertexNormals();
        const wallMesh = new THREE.Mesh(wallGeo, concreteMaterial);
        wallMesh.castShadow = true;
        wallMesh.receiveShadow = true;
        group.add(wallMesh);

        if (includeRails && railMaterial) {
          const rPos = [];
          const rIdx = [];
          const railProf = (f) => {
            const rx = side * (f.halfW + 0.30);
            return [[rx - 0.06, 0.96], [rx + 0.06, 0.96], [rx + 0.06, 0.84], [rx - 0.06, 0.84]];
          };
          for (let s = 0; s < 4; s++) {
            const baseVert = rPos.length / 3;
            for (let i = 0; i <= runSegs; i++) {
              const f = run[i % run.length];
              const prof = railProf(f);
              const p0 = prof[s];
              const p1 = prof[(s + 1) % 4];
              const vA = f.pos.clone().addScaledVector(f.right, p0[0]).addScaledVector(f.normal, p0[1]);
              const vB = f.pos.clone().addScaledVector(f.right, p1[0]).addScaledVector(f.normal, p1[1]);
              rPos.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z);
              if (i < runSegs) {
                const b = baseVert + i * 2;
                rIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
              }
            }
          }
          const railGeo = new THREE.BufferGeometry();
          railGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
          railGeo.setIndex(rIdx);
          railGeo.computeVertexNormals();
          const railMesh = new THREE.Mesh(railGeo, railMaterial);
          railMesh.castShadow = true;
          group.add(railMesh);
        }
        run = [];
      };

      for (let i = 0; i < fCount; i++) {
        const f = frames[i];
        const active = side < 0 ? f.leftWall : f.rightWall;
        if (active) {
          run.push(f);
        } else {
          flushRun();
        }
      }
      flushRun();
    }
  }

  // 4. Flush Continuous Road Edge & Centerline Stripes (follows every slope smoothly)
  if (includeStripes && stripeMaterial) {
    const buildStripe = (offsetRight, width, mat) => {
      const pos = [];
      const idx = [];
      const hw = width * 0.5;
      for (let i = 0; i <= segCount; i++) {
        const f = frames[i % fCount];
        const c = f.pos.clone().addScaledVector(f.right, offsetRight).addScaledVector(f.normal, 0.032);
        const L = c.clone().addScaledVector(f.right, -hw);
        const R = c.clone().addScaledVector(f.right, hw);
        pos.push(L.x, L.y, L.z, R.x, R.y, R.z);
        if (i < segCount) {
          const b = i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      group.add(m);
    };

    const hw = frames[0].halfW;
    buildStripe(-(hw - 0.45), 0.16, stripeMaterial);
    buildStripe(hw - 0.45, 0.16, stripeMaterial);
    if (doubleCenterline && yellowMaterial) {
      buildStripe(-0.16, 0.14, yellowMaterial);
      buildStripe(0.16, 0.14, yellowMaterial);
    }
  }

  return group;
}

/**
 * Build a smooth swept concrete stunt jump ramp with enclosed solid wedge sides,
 * flush asphalt launch surface, and restrained glowing chevron edge rails.
 */
export function buildSweptStuntRamp(ramp, roadMaterial, concreteMaterial, accentMaterial) {
  const group = new THREE.Group();
  const steps = 24;
  const hw = ramp.halfW;
  const samples = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const d = t * ramp.length;
    const h = ramp.height * t * t;
    const x = ramp.startX + ramp.dirX * d;
    const z = ramp.startZ + ramp.dirZ * d;
    samples.push({ x, y: ramp.baseY + h, z, halfW: hw, leftWall: false, rightWall: false });
  }

  const frames = computeRoadFrames(samples, false, hw);

  // Ramp asphalt surface
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const L = f.pos.clone().addScaledVector(f.right, -hw).addScaledVector(f.normal, 0.015);
    const R = f.pos.clone().addScaledVector(f.right, hw).addScaledVector(f.normal, 0.015);
    pos.push(L.x, L.y, L.z, R.x, R.y, R.z);
    uv.push(0, f.arcLen * 0.12, 1, f.arcLen * 0.12);
    if (i < frames.length - 1) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  deckGeo.setIndex(idx);
  deckGeo.computeVertexNormals();
  const deckMesh = new THREE.Mesh(deckGeo, roadMaterial);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  group.add(deckMesh);

  // Solid tapered concrete sides & launch back face grounded cleanly at baseY
  const sPos = [];
  const sIdx = [];
  for (const side of [-1, 1]) {
    const baseVert = sPos.length / 3;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const top = f.pos.clone().addScaledVector(f.right, side * (hw + 0.18));
      const bot = new THREE.Vector3(top.x, ramp.baseY, top.z);
      sPos.push(top.x, top.y, top.z, bot.x, bot.y, bot.z);
      if (i < frames.length - 1) {
        const b = baseVert + i * 2;
        if (side > 0) {
          sIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        } else {
          sIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
    }
  }
  // Back vertical face at launch lip
  {
    const last = frames[frames.length - 1];
    const tL = last.pos.clone().addScaledVector(last.right, -(hw + 0.18));
    const tR = last.pos.clone().addScaledVector(last.right, hw + 0.18);
    const bL = new THREE.Vector3(tL.x, ramp.baseY, tL.z);
    const bR = new THREE.Vector3(tR.x, ramp.baseY, tR.z);
    const b = sPos.length / 3;
    sPos.push(tL.x, tL.y, tL.z, tR.x, tR.y, tR.z, bL.x, bL.y, bL.z, bR.x, bR.y, bR.z);
    sIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const sideGeo = new THREE.BufferGeometry();
  sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  sideGeo.setIndex(sIdx);
  sideGeo.computeVertexNormals();
  const sideMesh = new THREE.Mesh(sideGeo, concreteMaterial);
  sideMesh.castShadow = true;
  sideMesh.receiveShadow = true;
  group.add(sideMesh);

  // Subtle amber edge marker strips along ramp curbs
  if (accentMaterial) {
    for (const side of [-1, 1]) {
      const stripProfile = [
        [side * (hw - 0.14), 0.03],
        [side * (hw + 0.14), 0.03],
        [side * (hw + 0.14), 0.09],
        [side * (hw - 0.14), 0.09],
      ];
      const sg = extrudeProfileAlongFrames(frames, stripProfile, false, 0.2);
      group.add(new THREE.Mesh(sg, accentMaterial));
    }
  }

  return group;
}

/**
 * Extrude a smooth continuous solid concrete retaining embankment strictly underneath
 * lower ramp deck soffits (never poking stairs through the sloped asphalt).
 */
export function buildSweptRampAbutment(frames, maxH = 4.6, concreteMaterial) {
  const lower = frames.filter((f) => f.pos.y >= 0.08 && f.pos.y <= maxH);
  if (lower.length < 2 || !concreteMaterial) return null;

  const pos = [];
  const uv = [];
  const idx = [];
  const thickness = 0.64;

  // Left & Right tapered concrete side walls grounded from y=0 up to deck soffit
  for (const side of [-1, 1]) {
    const baseVert = pos.length / 3;
    for (let i = 0; i < lower.length; i++) {
      const f = lower[i];
      const lat = side * Math.max(0.4, f.halfW + 0.14);
      const topY = Math.max(0.02, f.pos.y - thickness);
      const tx = f.pos.x + f.right.x * lat;
      const tz = f.pos.z + f.right.z * lat;
      pos.push(tx, topY, tz, tx, 0, tz);
      uv.push(f.arcLen * 0.16, topY * 0.25, f.arcLen * 0.16, 0);
      if (i < lower.length - 1) {
        const b = baseVert + i * 2;
        if (side > 0) {
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        } else {
          idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
    }
  }

  // Vertical end bulkhead wall at the elevated cutoff (where box girder transitions to open piers)
  const endF = lower[lower.length - 1];
  const endLat = Math.max(0.4, endF.halfW + 0.14);
  const endTopY = Math.max(0.02, endF.pos.y - thickness);
  const lX = endF.pos.x - endF.right.x * endLat;
  const lZ = endF.pos.z - endF.right.z * endLat;
  const rX = endF.pos.x + endF.right.x * endLat;
  const rZ = endF.pos.z + endF.right.z * endLat;
  const bEnd = pos.length / 3;
  pos.push(lX, endTopY, lZ, rX, endTopY, rZ, lX, 0, lZ, rX, 0, rZ);
  uv.push(0, endTopY * 0.25, 1, endTopY * 0.25, 0, 0, 1, 0);
  idx.push(bEnd, bEnd + 2, bEnd + 1, bEnd + 1, bEnd + 2, bEnd + 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, concreteMaterial);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  WorldLayout,
  AVENUE_COORDS,
  ROAD_HALF_W,
  SIDEWALK_W,
  SIDEWALK_H,
  EXPRESSWAY_SIZE,
  EXPRESSWAY_R,
  EXPRESSWAY_Y,
  EXPRESSWAY_HALF_W,
  EXPRESSWAY_RAMPS,
  evaluateRampAt,
  findExpresswayMergeRamp,
  getRampOuterOffset,
  RAINBOW_HALF_W,
  RAINBOW_Z_START,
  RAINBOW_Z_SPAN_START,
  RAINBOW_Z_SPAN_END,
  RAINBOW_Z_END,
  ODAIBA_CENTER_Z,
  ODAIBA_RADIUS,
  ODAIBA_Y,
  evaluateRainbowBridge,
  STUNT_RAMPS,
} from './WorldLayout.js';
import {
  createRoadAsphaltMaterial,
  createRibbonAsphaltMaterial,
  createConcreteMaterial,
  createSidewalkPaverMaterial,
  createCoastalWaterMaterial,
  SHARED_ROAD_WETNESS,
} from '../shaders/RoadWaterMaterials.js';
import {
  computeRoadFrames,
  buildSweptRoadRibbon,
  buildSweptStuntRamp,
  buildSweptRampAbutment,
} from './SplineRoadBuilder.js';

export class CityBuilder {
  constructor(scene, assets, atmosphere) {
    this.scene = scene;
    this.assets = assets;
    this.atmosphere = atmosphere;
    this.layout = new WorldLayout(assets.manifest);
    this.waterMat = null;
    this.ferrisWheelGroup = null;
    this.ferrisGondolas = [];
    this.streetPointLights = [];
    this.lightCandidates = [];
    this.lampPoolMat = null;
    this.viaductPoolMat = null;
    this.buildingEmissiveMats = [];
    this.signalAxes = {
      NS: { red: [], yellow: [], green: [] },
      EW: { red: [], yellow: [], green: [] },
    };
  }

  build() {
    this._buildGroundAndSidewalks();
    this._buildRoadMarkings();
    this._buildSweptExpresswayAndRamps();
    this._buildSweptBayBridgeAndHarbor();
    this._buildStuntRamps();
    this._buildCoastalHorizonHills();
    this._buildOrganicWorldPerimeter();
    this._buildInstancedCityModels();
    this._buildTrafficSignalsAndStreetProps();
    this._buildRestrainedTwilightLights();
    return { layout: this.layout };
  }

  _buildGroundAndSidewalks() {
    const roadMat = createRoadAsphaltMaterial(this.assets.textures, 120, 120);
    const groundGeo = new THREE.PlaneGeometry(1180, 960);
    groundGeo.rotateX(-Math.PI / 2);
    const roadMesh = new THREE.Mesh(groundGeo, roadMat);
    // Ends cleanly at z = 425 coastal seawall so it doesn't overlap ocean plane
    roadMesh.position.set(0, 0, -55);
    roadMesh.receiveShadow = true;
    this.scene.add(roadMesh);

    // Seamless outer metropolitan earth/asphalt apron extending to horizon (ends flush at z = 425 seawall)
    const outerGroundGeo = new THREE.PlaneGeometry(4800, 2625);
    outerGroundGeo.rotateX(-Math.PI / 2);
    const outerGroundMat = new THREE.MeshStandardMaterial({
      color: 0x222731,
      roughness: 0.94,
      metalness: 0.0,
    });
    const outerGroundMesh = new THREE.Mesh(outerGroundGeo, outerGroundMat);
    outerGroundMesh.position.set(0, -0.06, -887.5);
    outerGroundMesh.receiveShadow = false;
    this.scene.add(outerGroundMesh);

    const blocks = this.layout.blocks;
    const swMat = createSidewalkPaverMaterial(this.assets.textures, 16, 16);
    const curbMat = createConcreteMaterial(this.assets.textures, 12, 2, 0xb6bcc6);
    const courtyardMat = createConcreteMaterial(this.assets.textures, 12, 12, 0x646a74);
    const plazaMat = createConcreteMaterial(this.assets.textures, 8, 8, 0xb2a696);
    const parkMat = new THREE.MeshStandardMaterial({
      color: 0x2a4d30,
      roughness: 0.90,
      metalness: 0.0,
    });

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const swInst = new THREE.InstancedMesh(boxGeo, swMat, blocks.length);
    swInst.receiveShadow = true;
    const curbInst = new THREE.InstancedMesh(boxGeo, curbMat, blocks.length);
    curbInst.receiveShadow = true;
    const nonParkBlocks = blocks.filter((b) => !b.isPark);
    const courtInst = new THREE.InstancedMesh(boxGeo, courtyardMat, nonParkBlocks.length);
    courtInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    let courtIdx = 0;
    blocks.forEach((b, i) => {
      // Extend raised paver sidewalk across the full 5.0m apron right to the ±11.5m road curb,
      // trimming only edges where C1 ramps join ground level!
      const padW = b.ix === 0 ? 1.5 : b.trimWest ? 0.35 : SIDEWALK_W;
      const padE = b.ix === 5 ? 1.5 : b.trimEast ? 0.35 : SIDEWALK_W;
      const padN = b.iz === 0 ? 1.5 : b.trimNorth ? 0.35 : SIDEWALK_W;
      const padS = b.trimSouth ? 0.35 : SIDEWALK_W;
      const swX0 = b.x0 - padW;
      const swX1 = b.x1 + padE;
      const swZ0 = b.z0 - padN;
      const swZ1 = b.z1 + padS;
      const swW = swX1 - swX0;
      const swD = swZ1 - swZ0;
      const swCx = (swX0 + swX1) * 0.5;
      const swCz = (swZ0 + swZ1) * 0.5;

      // Crisp 0.175m raised light-granite curb border framing every block outer lip
      dummy.position.set(swCx, 0.0875, swCz);
      dummy.scale.set(swW + 0.18, 0.175, swD + 0.18);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      curbInst.setMatrixAt(i, dummy.matrix);

      // Raised light pedestrian sidewalk paver apron
      dummy.position.set(swCx, SIDEWALK_H * 0.5, swCz);
      dummy.scale.set(swW - 0.36, SIDEWALK_H, swD - 0.36);
      dummy.updateMatrix();
      swInst.setMatrixAt(i, dummy.matrix);

      if (!b.isPark) {
        // Darker slate-concrete building plot pad distinguishes forecourt from pedestrian walkway
        dummy.position.set(b.cx, SIDEWALK_H + 0.011, b.cz);
        dummy.scale.set(b.w, 0.022, b.d);
        dummy.updateMatrix();
        courtInst.setMatrixAt(courtIdx++, dummy.matrix);
      } else {
        const parkMesh = new THREE.Mesh(new THREE.BoxGeometry(b.w - 6, 0.05, b.d - 6), parkMat);
        parkMesh.position.set(b.cx, SIDEWALK_H + 0.025, b.cz);
        parkMesh.receiveShadow = true;
        this.scene.add(parkMesh);

        const isTowerPark = b.ix === 2 && b.iz === 4;
        const focusZ = isTowerPark ? b.cz + 10 : b.cz;
        const walkX = new THREE.Mesh(new THREE.BoxGeometry(b.w - 4, 0.075, 5.2), plazaMat);
        walkX.position.set(b.cx, SIDEWALK_H + 0.038, focusZ);
        walkX.receiveShadow = true;
        const walkZ = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.075, b.d - 4), plazaMat);
        walkZ.position.set(b.cx, SIDEWALK_H + 0.038, b.cz);
        walkZ.receiveShadow = true;
        const ringPad = new THREE.Mesh(
          new THREE.CylinderGeometry(isTowerPark ? 24.5 : 16, isTowerPark ? 25.5 : 16, 0.09, 40),
          plazaMat
        );
        ringPad.position.set(b.cx, SIDEWALK_H + 0.045, focusZ);
        ringPad.receiveShadow = true;
        this.scene.add(walkX, walkZ, ringPad);
      }
    });
    swInst.instanceMatrix.needsUpdate = true;
    curbInst.instanceMatrix.needsUpdate = true;
    courtInst.instanceMatrix.needsUpdate = true;
    this.scene.add(curbInst, swInst, courtInst);

    // Furnished Pocket Plazas in open city block cells
    if (this.layout.pocketPlazas.length) {
      const pocketGeos = [];
      for (const pl of this.layout.pocketPlazas) {
        const g = new THREE.BoxGeometry(pl.w, 0.08, pl.d);
        g.translate(pl.cx, SIDEWALK_H + 0.04, pl.cz);
        pocketGeos.push(g);
      }
      const pMesh = new THREE.Mesh(mergeGeometries(pocketGeos), plazaMat);
      pMesh.receiveShadow = true;
      this.scene.add(pMesh);
    }

    // South Bayfront Waterfront Promenade (z in [371.5..424.5] split around Rainbow Bridge)
    const promSideGeos = [];
    const promCurbGeos = [];
    for (const sx of [-1, 1]) {
      const spanW = 495 - (RAINBOW_HALF_W + 2.0);
      const midX = sx * ((RAINBOW_HALF_W + 2.0) + spanW * 0.5);
      const pg = new THREE.BoxGeometry(spanW - 0.36, SIDEWALK_H, 52.6);
      pg.translate(midX, SIDEWALK_H * 0.5, 398.0);
      promSideGeos.push(pg);
      const cg = new THREE.BoxGeometry(spanW, 0.175, 0.35);
      cg.translate(midX, 0.0875, 371.5);
      promCurbGeos.push(cg);
    }
    const promSw = new THREE.Mesh(mergeGeometries(promSideGeos), swMat);
    promSw.receiveShadow = true;
    const promCurb = new THREE.Mesh(mergeGeometries(promCurbGeos), curbMat);
    promCurb.receiveShadow = true;
    this.scene.add(promCurb, promSw);
  }

  _isInStuntRamp(x, z, pad = 0.6) {
    for (const sr of STUNT_RAMPS) {
      const dx = x - sr.startX;
      const dz = z - sr.startZ;
      const along = dx * sr.dirX + dz * sr.dirZ;
      const lat = Math.abs(dx * -sr.dirZ + dz * sr.dirX);
      if (along >= -2 && along <= sr.length + 2 && lat <= sr.halfW + pad) return true;
    }
    return false;
  }

  _isInC1RampFootprint(x, z) {
    for (const ramp of EXPRESSWAY_RAMPS) {
      const along = ramp.axis === 'x' ? x : z;
      const lat = ramp.axis === 'x' ? z - ramp.fixedCoord : x - ramp.fixedCoord;
      const mouthCoord = ramp.startCoord - ramp.dirSign * 26;
      const tailCoord = ramp.endCoord + ramp.dirSign * 10;
      const minA = Math.min(mouthCoord, tailCoord);
      const maxA = Math.max(mouthCoord, tailCoord);
      if (along >= minA && along <= maxA && Math.abs(lat) <= ramp.halfW + 1.5) return true;
    }
    return false;
  }

  _buildRoadMarkings() {
    const whiteGeos = [];
    const yellowGeos = [];
    const bikeBlueGeos = [];
    const gutterGeos = [];
    const ironGeos = [];
    const tactileGeos = [];
    const studGeos = [];

    const addStrip = (arr, x, z, w, l, rotY = 0, y = 0.022) => {
      const g = new THREE.PlaneGeometry(w, l);
      g.rotateX(-Math.PI / 2);
      if (rotY !== 0) g.rotateY(rotY);
      g.translate(x, y, z);
      arr.push(g);
    };

    const addArrow = (arr, x, z, headingRad) => {
      // Builds local-north (-Z) straight directional arrow and rotates around Y by headingRad
      const parts = [];
      const shaft = new THREE.PlaneGeometry(0.32, 3.0);
      shaft.rotateX(-Math.PI / 2);
      parts.push(shaft);
      const head = new THREE.CircleGeometry(0.75, 3);
      head.rotateX(-Math.PI / 2);
      head.rotateY(Math.PI / 2);
      head.scale(0.85, 1, 1.35);
      head.translate(0, 0, -1.75);
      parts.push(head);
      const merged = mergeGeometries(parts);
      if (headingRad !== 0) merged.rotateY(headingRad);
      merged.translate(x, 0.024, z);
      arr.push(merged);
    };

    const addDiamond = (arr, x, z, headingRad) => {
      // Japanese ◇ approaching-crosswalk pavement symbol
      const bars = [];
      for (const [ox, oz, rot] of [
        [-0.36, -0.82, -0.38],
        [0.36, -0.82, 0.38],
        [-0.36, 0.82, 0.38],
        [0.36, 0.82, -0.38],
      ]) {
        const b = new THREE.PlaneGeometry(0.18, 1.85);
        b.rotateX(-Math.PI / 2);
        b.rotateY(rot);
        b.translate(ox, 0, oz);
        bars.push(b);
      }
      const g = mergeGeometries(bars);
      if (headingRad !== 0) g.rotateY(headingRad);
      g.translate(x, 0.024, z);
      arr.push(g);
    };

    for (const a of AVENUE_COORDS) {
      // North-South avenues extend cleanly to tunnel portals (z=-498) and stop cleanly at Bayfront Ave (z=360 / bridge 390)
      const maxNsZ = a === 0 ? 390 : 350;
      for (let z = -498; z <= maxNsZ; z += 14) {
        if (AVENUE_COORDS.some((az) => Math.abs(z - az) < 16)) continue;
        // Double amber centerlines + raised cat-eye reflectors
        addStrip(yellowGeos, a - 0.20, z, 0.15, 13.8);
        addStrip(yellowGeos, a + 0.20, z, 0.15, 13.8);
        if (Math.abs(z) % 28 < 14 && !this._isInStuntRamp(a, z, 1.0)) {
          const st = new THREE.BoxGeometry(0.18, 0.028, 0.18);
          st.translate(a, 0.014, z);
          studGeos.push(st);
        }
        // Inner motor lane dashes (±3.85m) & outer carriageway solid edge lines (±7.60m)
        addStrip(whiteGeos, a - 3.85, z, 0.16, 5.5);
        addStrip(whiteGeos, a + 3.85, z, 0.16, 5.5);
        addStrip(whiteGeos, a - 7.60, z, 0.18, 14.0);
        addStrip(whiteGeos, a + 7.60, z, 0.18, 14.0);

        // Tokyo blue cycle lanes (±8.65m) & concrete drainage gutters (±10.52m) along core avenues
        if (Math.abs(a) <= 360 && z > -370 && z < 362) {
          for (const sx of [-1, 1]) {
            const bx = a + sx * 8.65;
            if (!this._isInC1RampFootprint(bx, z) && !this._isInStuntRamp(bx, z, 1.2)) {
              addStrip(bikeBlueGeos, bx, z, 1.72, 14.0, 0, 0.016);
              addStrip(whiteGeos, bx, z, 0.14, 2.2, 0, 0.023);
            }
            const gx = a + sx * 10.52;
            if (!this._isInC1RampFootprint(gx, z)) {
              addStrip(gutterGeos, gx, z, 1.76, 14.0, 0, 0.014);
              if (Math.abs(z) % 28 < 14) {
                addStrip(ironGeos, a + sx * 11.05, z, 0.50, 0.85, 0, 0.021);
              }
            }
          }
          if (Math.abs(z) % 42 < 14 && !this._isInStuntRamp(a + 2.2, z, 1.0)) {
            const mh = new THREE.CircleGeometry(0.42, 12);
            mh.rotateX(-Math.PI / 2);
            mh.translate(a + 2.2, 0.022, z);
            ironGeos.push(mh);
          }
        }
      }

      // Left-hand traffic lane arrows & Japanese ◇ symbols ahead of core NS intersections
      for (const az of [-360, -180, 0, 180, 360]) {
        if (az < 360) {
          // Northbound (-Z) approaching az from south (az + 24 / +36)
          if (!this._isInStuntRamp(a - 5.6, az + 25, 1.0)) {
            addArrow(whiteGeos, a - 5.6, az + 25, 0);
            addArrow(whiteGeos, a - 2.0, az + 25, 0);
          }
          if (!this._isInStuntRamp(a - 5.6, az + 36, 1.0)) {
            addDiamond(whiteGeos, a - 5.6, az + 36, 0);
            addDiamond(whiteGeos, a - 2.0, az + 36, 0);
          }
        }
        if (az > -360) {
          // Southbound (+Z) approaching az from north (az - 25 / -36)
          if (!this._isInStuntRamp(a + 5.6, az - 25, 1.0)) {
            addArrow(whiteGeos, a + 5.6, az - 25, Math.PI);
            addArrow(whiteGeos, a + 2.0, az - 25, Math.PI);
          }
          if (!this._isInStuntRamp(a + 5.6, az - 36, 1.0)) {
            addDiamond(whiteGeos, a + 5.6, az - 36, Math.PI);
            addDiamond(whiteGeos, a + 2.0, az - 36, Math.PI);
          }
        }
      }

      if (a > 370) continue;
      // East-West avenues extend cleanly into West & East tunnel portals
      for (let x = -498; x <= 498; x += 14) {
        if (AVENUE_COORDS.some((ax) => Math.abs(x - ax) < 16)) continue;
        addStrip(yellowGeos, x, a - 0.20, 13.8, 0.15);
        addStrip(yellowGeos, x, a + 0.20, 13.8, 0.15);
        if (Math.abs(x) % 28 < 14 && !this._isInStuntRamp(x, a, 1.0)) {
          const st = new THREE.BoxGeometry(0.18, 0.028, 0.18);
          st.translate(x, 0.014, a);
          studGeos.push(st);
        }
        addStrip(whiteGeos, x, a - 3.85, 5.5, 0.16);
        addStrip(whiteGeos, x, a + 3.85, 5.5, 0.16);
        addStrip(whiteGeos, x, a - 7.60, 14.0, 0.18);
        addStrip(whiteGeos, x, a + 7.60, 14.0, 0.18);

        if (Math.abs(a) <= 360 && x > -370 && x < 370) {
          for (const sz of [-1, 1]) {
            const bz = a + sz * 8.65;
            if (!this._isInC1RampFootprint(x, bz) && !this._isInStuntRamp(x, bz, 1.2)) {
              addStrip(bikeBlueGeos, x, bz, 14.0, 1.72, 0, 0.016);
              addStrip(whiteGeos, x, bz, 2.2, 0.14, 0, 0.023);
            }
            const gz = a + sz * 10.52;
            if (!this._isInC1RampFootprint(x, gz)) {
              addStrip(gutterGeos, x, gz, 14.0, 1.76, 0, 0.014);
              if (Math.abs(x) % 28 < 14) {
                addStrip(ironGeos, x, a + sz * 11.05, 0.85, 0.50, 0, 0.021);
              }
            }
          }
          if (Math.abs(x) % 42 < 14 && !this._isInStuntRamp(x, a - 2.2, 1.0)) {
            const mh = new THREE.CircleGeometry(0.42, 12);
            mh.rotateX(-Math.PI / 2);
            mh.translate(x, 0.022, a - 2.2);
            ironGeos.push(mh);
          }
        }
      }

      // Left-hand EW lane arrows & ◇ warnings
      for (const ax of [-360, -180, 0, 180, 360]) {
        if (ax > -360) {
          // Eastbound (+X) approaching ax from west (ax - 25 / -36)
          if (!this._isInStuntRamp(ax - 25, a + 5.6, 1.0)) {
            addArrow(whiteGeos, ax - 25, a + 5.6, -Math.PI / 2);
            addArrow(whiteGeos, ax - 25, a + 2.0, -Math.PI / 2);
          }
          if (!this._isInStuntRamp(ax - 36, a + 5.6, 1.0)) {
            addDiamond(whiteGeos, ax - 36, a + 5.6, -Math.PI / 2);
            addDiamond(whiteGeos, ax - 36, a + 2.0, -Math.PI / 2);
          }
        }
        if (ax < 360) {
          // Westbound (-X) approaching ax from east (ax + 25 / +36)
          if (!this._isInStuntRamp(ax + 25, a - 5.6, 1.0)) {
            addArrow(whiteGeos, ax + 25, a - 5.6, Math.PI / 2);
            addArrow(whiteGeos, ax + 25, a - 2.0, Math.PI / 2);
          }
          if (!this._isInStuntRamp(ax + 36, a - 5.6, 1.0)) {
            addDiamond(whiteGeos, ax + 36, a - 5.6, Math.PI / 2);
            addDiamond(whiteGeos, ax + 36, a - 2.0, Math.PI / 2);
          }
        }
      }
    }

    // Zebra crosswalks & left-hand stop bars at ALL 25 urban intersections
    for (const ax of AVENUE_COORDS) {
      for (const az of AVENUE_COORDS) {
        if (az > 370) continue;
        for (let s = -8.5; s <= 8.5; s += 1.7) {
          addStrip(whiteGeos, ax + s, az - 13.5, 0.72, 3.5);
          if (az < 360 || ax === 0) addStrip(whiteGeos, ax + s, az + 13.5, 0.72, 3.5);
          addStrip(whiteGeos, ax - 13.5, az + s, 3.5, 0.72);
          addStrip(whiteGeos, ax + 13.5, az + s, 3.5, 0.72);
        }
        if (az < 360 || ax === 0) addStrip(whiteGeos, ax - 5.2, az + 17.2, 8.8, 0.50);
        addStrip(whiteGeos, ax + 5.2, az - 17.2, 8.8, 0.50);
        addStrip(whiteGeos, ax - 17.2, az - 5.2, 0.50, 8.8);
        addStrip(whiteGeos, ax + 17.2, az + 5.2, 0.50, 8.8);
      }
    }

    // Raised Tokyo yellow tactile paving bands (点字ブロック) inset 1.0m from sidewalk curbs
    for (const b of this.layout.blocks) {
      if (b.ix < 1 || b.ix > 4 || b.iz < 1 || b.iz > 4) continue;
      const lenX = b.w + 2.0;
      const lenZ = b.d + 2.0;
      if (!b.trimNorth) addStrip(tactileGeos, b.cx, b.z0 - 3.9, lenX, 0.36, 0, SIDEWALK_H + 0.012);
      if (!b.trimSouth) addStrip(tactileGeos, b.cx, b.z1 + 3.9, lenX, 0.36, 0, SIDEWALK_H + 0.012);
      if (!b.trimWest) addStrip(tactileGeos, b.x0 - 3.9, b.cz, 0.36, lenZ, 0, SIDEWALK_H + 0.012);
      if (!b.trimEast) addStrip(tactileGeos, b.x1 + 3.9, b.cz, 0.36, lenZ, 0, SIDEWALK_H + 0.012);
    }

    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xcfd5dd,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xd1942c,
      roughness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const bikeBlueMat = new THREE.MeshStandardMaterial({
      color: 0x2c5c7c,
      roughness: 0.72,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const gutterMat = new THREE.MeshStandardMaterial({
      color: 0x868d96,
      roughness: 0.80,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.45,
      metalness: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const tactileMat = new THREE.MeshStandardMaterial({
      color: 0xd8ae22,
      roughness: 0.74,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const studMat = new THREE.MeshStandardMaterial({
      color: 0xdde4ee,
      roughness: 0.25,
      metalness: 0.75,
    });

    for (const [geos, mat] of [
      [gutterGeos, gutterMat],
      [bikeBlueGeos, bikeBlueMat],
      [whiteGeos, whiteMat],
      [yellowGeos, yellowMat],
      [ironGeos, ironMat],
      [tactileGeos, tactileMat],
      [studGeos, studMat],
    ]) {
      if (!geos.length) continue;
      const m = new THREE.Mesh(mergeGeometries(geos), mat);
      m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  _buildSweptExpresswayAndRamps() {
    const roadMat = createRibbonAsphaltMaterial(this.assets.textures);
    const concreteMat = createConcreteMaterial(this.assets.textures, 4, 1, 0x6f7680);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xb6c0cc, metalness: 0.68, roughness: 0.34 });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6de,
      roughness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xd89b2a,
      roughness: 0.60,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    // Dense closed Shuto C1 Expressway Loop (~1.5m sampling with unified merge openings)
    const inner = EXPRESSWAY_SIZE - EXPRESSWAY_R;
    const r = EXPRESSWAY_R;
    const samples = [];

    const pushLine = (x0, z0, x1, z1, steps) => {
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        samples.push({
          x,
          y: EXPRESSWAY_Y,
          z,
          halfW: EXPRESSWAY_HALF_W,
          leftWall: !findExpresswayMergeRamp(x, z),
          rightWall: true,
        });
      }
    };
    const pushArc = (cx, cz, a0, a1, steps) => {
      for (let i = 0; i < steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        samples.push({
          x: cx + Math.cos(a) * r,
          y: EXPRESSWAY_Y,
          z: cz + Math.sin(a) * r,
          halfW: EXPRESSWAY_HALF_W,
          leftWall: true,
          rightWall: true,
        });
      }
    };

    pushLine(-inner, -EXPRESSWAY_SIZE, inner, -EXPRESSWAY_SIZE, 144);
    pushArc(inner, -inner, -Math.PI / 2, 0, 36);
    pushLine(EXPRESSWAY_SIZE, -inner, EXPRESSWAY_SIZE, inner, 144);
    pushArc(inner, inner, 0, Math.PI / 2, 36);
    pushLine(inner, EXPRESSWAY_SIZE, -inner, EXPRESSWAY_SIZE, 144);
    pushArc(-inner, inner, Math.PI / 2, Math.PI, 36);
    pushLine(-EXPRESSWAY_SIZE, inner, -EXPRESSWAY_SIZE, -inner, 144);
    pushArc(-inner, -inner, Math.PI, Math.PI * 1.5, 36);

    const loopFrames = computeRoadFrames(samples, true, EXPRESSWAY_HALF_W);
    const loopRibbon = buildSweptRoadRibbon(loopFrames, {
      closed: true,
      deckThickness: 0.95,
      overhang: 0.55,
      includeWalls: true,
      includeRails: true,
      includeStripes: true,
      roadMaterial: roadMat,
      concreteMaterial: concreteMat,
      railMaterial: railMat,
      stripeMaterial: stripeMat,
      yellowMaterial: yellowMat,
      doubleCenterline: false,
    });
    this.scene.add(loopRibbon);

    // 4 Smooth Swept C2 Sinusoidal Ramps (2 ON-ramps, 2 OFF-ramps) with tapered outer flare & smooth retaining abutments
    const arrowGeos = [];
    const c1OuterEdge = EXPRESSWAY_SIZE + EXPRESSWAY_HALF_W; // 187.6

    for (const ramp of EXPRESSWAY_RAMPS) {
      const steps = 84;
      const rSamples = [];
      const outwardSign = Math.sign(ramp.fixedCoord);
      const tanVecX = ramp.axis === 'x' ? ramp.dirSign : 0;
      const tanVecZ = ramp.axis === 'z' ? ramp.dirSign : 0;
      const rightX = -tanVecZ;
      const rightZ = tanVecX;
      const outX = ramp.axis === 'z' ? outwardSign : 0;
      const outZ = ramp.axis === 'x' ? outwardSign : 0;
      const outerIsRight = rightX * outX + rightZ * outZ > 0;

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const along = ramp.startCoord + (ramp.endCoord - ramp.startCoord) * t;
        const rawX = ramp.axis === 'x' ? along : ramp.fixedCoord;
        const rawZ = ramp.axis === 'z' ? along : ramp.fixedCoord;
        const s = evaluateRampAt(ramp, rawX, rawZ);
        const h = s ? s.y : 0;
        const outEdge = getRampOuterOffset(ramp, along);
        const dPastTop = (along - ramp.topCoord) * ramp.dirSign;
        const mergeU = Math.max(0, Math.min(1, (dPastTop + 4.0) / 6.0));
        // Keep climbing inner Jersey wall strictly outside C1 outer edge (187.62), then blend flush into C1 at merge
        const inEdge = (c1OuterEdge + 0.44) + ((c1OuterEdge - 0.06) - (c1OuterEdge + 0.44)) * mergeU;
        const centerPerp = outwardSign * (0.5 * (inEdge + outEdge));
        const halfW = Math.max(0.18, 0.5 * (outEdge - inEdge));
        const x = ramp.axis === 'x' ? along : centerPerp;
        const z = ramp.axis === 'z' ? along : centerPerp;

        const keepOuterWall = t > 0.04;
        const keepInnerWall = t > 0.04 && dPastTop < -4.0;
        rSamples.push({
          x,
          y: h,
          z,
          halfW,
          leftWall: outerIsRight ? keepInnerWall : keepOuterWall,
          rightWall: outerIsRight ? keepOuterWall : keepInnerWall,
        });
      }

      const rFrames = computeRoadFrames(rSamples, false, ramp.halfW);
      const rRibbon = buildSweptRoadRibbon(rFrames, {
        closed: false,
        deckThickness: 0.72,
        overhang: 0.42,
        includeWalls: true,
        includeRails: true,
        includeStripes: false,
        roadMaterial: roadMat,
        concreteMaterial: concreteMat,
        railMaterial: railMat,
        stripeMaterial: stripeMat,
      });
      this.scene.add(rRibbon);

      const smoothAbut = buildSweptRampAbutment(rFrames, 4.6, concreteMat);
      if (smoothAbut) this.scene.add(smoothAbut);

      // Painted road chevron arrows strictly inside flat merge zone (topCoord -> endCoord)
      for (const offsetAlong of [14, 28, 42]) {
        const ax = ramp.axis === 'x' ? ramp.topCoord + offsetAlong * ramp.dirSign : 184.5 * outwardSign;
        const az = ramp.axis === 'z' ? ramp.topCoord + offsetAlong * ramp.dirSign : 184.5 * outwardSign;
        if (ramp.type === 'off') {
          const ag = new THREE.PlaneGeometry(2.2, 4.2);
          ag.rotateX(-Math.PI / 2);
          const yaw = ramp.axis === 'z' ? (ramp.dirSign < 0 ? Math.PI * 0.92 : -Math.PI * 0.08) : (ramp.dirSign > 0 ? Math.PI * 0.58 : -Math.PI * 0.42);
          ag.rotateY(yaw);
          ag.translate(ax, EXPRESSWAY_Y + 0.035, az);
          arrowGeos.push(ag);
        }
      }

      // Place overhead highway exit/entry gantries strictly outside lanes & parapets
      const gantryKey = ramp.type === 'off' ? 'prop_gantry_exit' : 'prop_gantry_entry';
      const gantryModel = this.assets.models[gantryKey];
      if (gantryModel) {
        const gMesh = gantryModel.scene.clone(true);
        if (ramp.type === 'off') {
          if (ramp.id === 'ramp_east') {
            gMesh.position.set(180.0, EXPRESSWAY_Y, -28);
            gMesh.rotation.y = 0;
          } else {
            gMesh.position.set(28, EXPRESSWAY_Y, 180.0);
            gMesh.rotation.y = -Math.PI / 2;
          }
        } else {
          // Single-mast cantilevered ETC entry gantry anchored strictly on outer sidewalk (±196.35)
          if (ramp.id === 'ramp_north') {
            gMesh.position.set(-125, 0, -191.2);
            gMesh.rotation.y = -Math.PI / 2;
          } else {
            gMesh.position.set(-191.2, 0, 125);
            gMesh.rotation.y = 0;
          }
        }
        this.scene.add(gMesh);
      }
    }

    if (arrowGeos.length) {
      const arrMesh = new THREE.Mesh(mergeGeometries(arrowGeos), yellowMat);
      arrMesh.receiveShadow = true;
      this.scene.add(arrMesh);
    }

    // Sidewalk Portal H-Frame Piers seated cleanly beneath the 8.55m box girder soffit
    const pierGeos = [];
    const hazardGeos = [];
    for (const p of this.layout.pierColliders) {
      if (p.virtualOnly) {
        const bw = p.beamX1 - p.beamX0;
        const bd = p.beamZ1 - p.beamZ0;
        const cxB = (p.beamX0 + p.beamX1) * 0.5;
        const czB = (p.beamZ0 + p.beamZ1) * 0.5;
        const beam = new THREE.BoxGeometry(bw, 0.95, bd);
        beam.translate(cxB, EXPRESSWAY_Y - 1.48, czB);
        pierGeos.push(beam);
        const capTrim = new THREE.BoxGeometry(bw + 0.25, 0.18, bd + 0.25);
        capTrim.translate(cxB, EXPRESSWAY_Y - 1.04, czB);
        pierGeos.push(capTrim);
        continue;
      }
      const col = new THREE.CylinderGeometry(0.75, 0.88, EXPRESSWAY_Y - 1.45, 16);
      col.translate(p.x, (EXPRESSWAY_Y - 1.45) * 0.5, p.z);
      pierGeos.push(col);
      // Tapered top haunch capital supporting transverse cap beam below 8.55m soffit
      const capHaunch = new THREE.CylinderGeometry(1.18, 0.76, 0.85, 16);
      capHaunch.translate(p.x, EXPRESSWAY_Y - 2.25, p.z);
      pierGeos.push(capHaunch);
      // Protective octagonal pedestal + high-visibility amber safety collar
      const foot = new THREE.BoxGeometry(2.2, 0.55, 2.2);
      foot.translate(p.x, 0.275, p.z);
      pierGeos.push(foot);
      const collar = new THREE.CylinderGeometry(0.92, 0.92, 0.28, 16);
      collar.translate(p.x, 1.05, p.z);
      hazardGeos.push(collar);
    }
    const piersMesh = new THREE.Mesh(mergeGeometries(pierGeos), concreteMat);
    piersMesh.castShadow = true;
    piersMesh.receiveShadow = true;
    this.scene.add(piersMesh);
    if (hazardGeos.length) {
      const hazMesh = new THREE.Mesh(mergeGeometries(hazardGeos), yellowMat);
      hazMesh.receiveShadow = true;
      this.scene.add(hazMesh);
    }
  }

  _buildSweptBayBridgeAndHarbor() {
    const roadMat = createRibbonAsphaltMaterial(this.assets.textures);
    const concreteMat = createConcreteMaterial(this.assets.textures, 4, 1, 0x7d8490);
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d8e2, metalness: 0.74, roughness: 0.28 });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6de,
      roughness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xd89b2a,
      roughness: 0.60,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    // 1. High-Definition Subdivided 3D Gerstner Ocean Mesh south of z = 425
    this._buildHighDefOceanMesh();

    // 2. Waterfront Seawall Concrete Wall split cleanly around Bridge Entrance & extended along bay coast
    const seawallGeos = [];
    for (const sx of [-1, 1]) {
      const spanLen = 1790;
      const cx = sx * (10.2 + spanLen * 0.5);
      const wall = new THREE.BoxGeometry(spanLen, 1.35, 1.6);
      wall.translate(cx, 0.1, 425.2);
      seawallGeos.push(wall);
    }
    const seawallMesh = new THREE.Mesh(mergeGeometries(seawallGeos), concreteMat);
    seawallMesh.castShadow = true;
    seawallMesh.receiveShadow = true;
    this.scene.add(seawallMesh);

    // 3. 100% Continuous Swept Bay Suspension Bridge (ZERO stair steps!)
    const bridgeSamples = [];
    const steps = 140;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const z = RAINBOW_Z_START + (RAINBOW_Z_END - RAINBOW_Z_START) * t;
      const bi = evaluateRainbowBridge(0, z);
      const y = bi ? bi.y : 0;
      bridgeSamples.push({
        x: 0,
        y,
        z,
        halfW: RAINBOW_HALF_W,
        leftWall: t > 0.02 && t < 0.98,
        rightWall: t > 0.02 && t < 0.98,
      });
    }
    const bridgeFrames = computeRoadFrames(bridgeSamples, false, RAINBOW_HALF_W);
    const bridgeRibbon = buildSweptRoadRibbon(bridgeFrames, {
      closed: false,
      deckThickness: 1.05,
      overhang: 0.65,
      includeWalls: true,
      includeRails: true,
      includeStripes: true,
      roadMaterial: roadMat,
      concreteMaterial: concreteMat,
      railMaterial: steelMat,
      stripeMaterial: stripeMat,
      yellowMaterial: yellowMat,
      doubleCenterline: true,
    });
    this.scene.add(bridgeRibbon);

    // 4. Twin High-Detail Suspension Bridge Towers, Concrete Cable Anchorages, Twin Hangers & Warren Under-Deck Truss
    for (const tz of [485, 605]) {
      const btModel = this.assets.models.prop_bridge_tower;
      if (btModel) {
        const towerMesh = btModel.scene.clone(true);
        towerMesh.position.set(0, 0, tz);
        towerMesh.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m?.name?.includes('TowerGlow')) {
              this.buildingEmissiveMats.push({ mat: m, day: 0.08, sunset: 0.95, night: 2.35 });
            }
          }
        });
        this.scene.add(towerMesh);
      }
    }

    // Concrete main-cable anchorage blocks at north & south cable ends + under-deck steel Warren box truss
    const bridgeAnchorGeos = [];
    for (const az of [443, 647]) {
      for (const sx of [-10.6, 10.6]) {
        const blk = new THREE.BoxGeometry(3.8, 16.5, 7.6);
        blk.translate(sx, 7.8, az);
        bridgeAnchorGeos.push(blk);
      }
    }
    const bridgeAnchorMesh = new THREE.Mesh(mergeGeometries(bridgeAnchorGeos), concreteMat);
    bridgeAnchorMesh.castShadow = true;
    bridgeAnchorMesh.receiveShadow = true;
    this.scene.add(bridgeAnchorMesh);

    const cableGeos = [];
    const cablePts = [];
    for (let i = 0; i <= 56; i++) {
      const z = RAINBOW_Z_SPAN_START + ((RAINBOW_Z_SPAN_END - RAINBOW_Z_SPAN_START) * i) / 56;
      const distTower = Math.min(Math.abs(z - 485), Math.abs(z - 605));
      let cy = 60.5;
      if (z >= 485 && z <= 605) {
        const u = (z - 545) / 60;
        cy = 23.5 + 37.0 * (u * u);
      } else {
        const tAnchor = Math.min(1, distTower / 45);
        cy = 60.5 - 42.0 * (tAnchor * tAnchor * 0.85);
      }
      cablePts.push({ z, cy });
    }
    for (const sx of [-10.6, 10.6]) {
      for (let i = 0; i < cablePts.length - 1; i++) {
        const a = cablePts[i];
        const b = cablePts[i + 1];
        const len = Math.hypot(b.cy - a.cy, b.z - a.z);
        const seg = new THREE.CylinderGeometry(0.32, 0.32, len + 0.12, 10);
        seg.rotateX(Math.PI / 2 - Math.atan2(b.cy - a.cy, b.z - a.z));
        seg.translate(sx, (a.cy + b.cy) * 0.5, (a.z + b.z) * 0.5);
        cableGeos.push(seg);
        if (i % 2 === 0 && a.cy > 17.5) {
          const deckB = evaluateRainbowBridge(0, a.z);
          const dy = deckB ? deckB.y : 14.5;
          const hLen = Math.max(1, a.cy - dy);
          // Paired twin vertical suspender ropes + upper cable clamp collar
          for (const dzOff of [-0.15, 0.15]) {
            const hanger = new THREE.CylinderGeometry(0.055, 0.055, hLen, 6);
            hanger.translate(sx, dy + hLen * 0.5, a.z + dzOff);
            cableGeos.push(hanger);
          }
          const clamp = new THREE.BoxGeometry(0.75, 0.72, 0.65);
          clamp.translate(sx, a.cy, a.z);
          cableGeos.push(clamp);
        }
      }
    }

    // Continuous Steel Warren Stiffening Under-Truss beneath Rainbow Bridge main span (z=446..644)
    for (const tx of [-8.8, 8.8]) {
      let prevBotZ = 446;
      const deck0 = evaluateRainbowBridge(0, 446);
      let prevBotY = (deck0 ? deck0.y : 14.2) - 2.6;
      for (let z = 452; z <= 644; z += 6) {
        const db = evaluateRainbowBridge(0, z);
        const topY = (db ? db.y : 14.2) - 0.85;
        const botY = topY - 1.75;
        const lChord = Math.hypot(z - prevBotZ, botY - prevBotY);
        const cSeg = new THREE.CylinderGeometry(0.14, 0.14, lChord + 0.05, 6);
        cSeg.rotateX(Math.PI / 2 - Math.atan2(botY - prevBotY, z - prevBotZ));
        cSeg.translate(tx, (botY + prevBotY) * 0.5, (z + prevBotZ) * 0.5);
        cableGeos.push(cSeg);

        const vert = new THREE.BoxGeometry(0.22, 1.75, 0.22);
        vert.translate(tx, (topY + botY) * 0.5, z);
        cableGeos.push(vert);

        const diagLen = Math.hypot(z - prevBotZ, topY - prevBotY);
        const diag = new THREE.CylinderGeometry(0.10, 0.10, diagLen, 5);
        diag.rotateX(Math.PI / 2 - Math.atan2(topY - prevBotY, z - prevBotZ));
        diag.translate(tx, (topY + prevBotY) * 0.5, (z + prevBotZ) * 0.5);
        cableGeos.push(diag);

        prevBotZ = z;
        prevBotY = botY;
      }
      for (let z = 452; z <= 644; z += 12) {
        const db = evaluateRainbowBridge(0, z);
        const botY = (db ? db.y : 14.2) - 2.6;
        if (tx < 0) {
          const crossBot = new THREE.BoxGeometry(17.6, 0.22, 0.22);
          crossBot.translate(0, botY, z);
          cableGeos.push(crossBot);
        }
      }
    }

    const bridgeSteelMesh = new THREE.Mesh(mergeGeometries(cableGeos), steelMat);
    bridgeSteelMesh.castShadow = true;
    bridgeSteelMesh.receiveShadow = true;
    this.scene.add(bridgeSteelMesh);

    // Rhythmic Bridge-Deck LED Streetlamps seated cleanly on bridge outer parapets (±9.95m)
    const bridgeLamps = [];
    for (let z = 418; z <= 674; z += 32) {
      if (Math.abs(z - 485) < 12 || Math.abs(z - 605) < 12 || Math.abs(z - 545) < 12) continue;
      const bi = evaluateRainbowBridge(0, z);
      const yDeck = bi ? bi.y + 0.72 : 14.5;
      bridgeLamps.push({ type: 'prop_lamp_single', x: -9.95, y: yDeck, z, rotY: Math.PI / 2 });
      bridgeLamps.push({ type: 'prop_lamp_single', x: 9.95, y: yDeck, z, rotY: -Math.PI / 2 });
    }
    this._instanceGLB('prop_lamp_single', bridgeLamps, false, true);

    // 5. Harborfront Drift Plaza Island
    const islandGeo = new THREE.CylinderGeometry(ODAIBA_RADIUS + 1.5, ODAIBA_RADIUS + 4.5, 2.2, 56);
    islandGeo.translate(0, ODAIBA_Y - 1.1, ODAIBA_CENTER_Z);
    const islandMesh = new THREE.Mesh(islandGeo, roadMat);
    islandMesh.receiveShadow = true;
    this.scene.add(islandMesh);

    // Concrete pedestrian causeway linking Harbor Island (0, 750) cleanly to Odaiba Ferris Pier (74, 774)
    const cwDx = 74;
    const cwDz = 24;
    const cwLen = Math.hypot(cwDx, cwDz) - ODAIBA_RADIUS + 10;
    const cwMesh = new THREE.Mesh(new THREE.BoxGeometry(11.0, 2.4, cwLen), concreteMat);
    cwMesh.position.set(54, ODAIBA_Y - 1.2, 767.5);
    cwMesh.rotation.y = Math.atan2(cwDx, cwDz);
    cwMesh.receiveShadow = true;
    this.scene.add(cwMesh);

    // Perimeter concrete seawall curb around Harbor Island
    const islandWallGeos = [];
    for (let s = 0; s < 48; s++) {
      const a = (s / 48) * Math.PI * 2;
      const rx = Math.sin(a) * ODAIBA_RADIUS;
      const rz = ODAIBA_CENTER_Z + Math.cos(a) * ODAIBA_RADIUS;
      if (rz < RAINBOW_Z_END + 4 && Math.abs(rx) < RAINBOW_HALF_W + 2) continue;
      const post = new THREE.BoxGeometry(8.2, 0.85, 0.55);
      post.rotateY(a);
      post.translate(rx, ODAIBA_Y + 0.42, rz);
      islandWallGeos.push(post);
    }
    const islandWallMesh = new THREE.Mesh(mergeGeometries(islandWallGeos), concreteMat);
    islandWallMesh.castShadow = true;
    islandWallMesh.receiveShadow = true;
    this.scene.add(islandWallMesh);

    // High-Detail Harborfront Odaiba Giant Ferris Wheel (A-Frame Truss + 58m Space-Frame Rotor + 24 Upright Gondolas)
    const fwAnchor = new THREE.Group();
    fwAnchor.position.set(74, ODAIBA_Y, 774);
    fwAnchor.rotation.y = -0.35;
    this.scene.add(fwAnchor);

    const ferrisBaseModel = this.assets.models.prop_ferris_base;
    if (ferrisBaseModel) {
      const baseMesh = ferrisBaseModel.scene.clone(true);
      baseMesh.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m?.name?.includes('GlassLobby') || m?.name?.includes('TowerGlow')) {
            this.buildingEmissiveMats.push({ mat: m, day: 0.12, sunset: 0.72, night: 1.85 });
          }
        }
      });
      fwAnchor.add(baseMesh);
    }

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 38.0, 0);
    fwAnchor.add(wheelGroup);
    this.ferrisWheelGroup = wheelGroup;
    this.ferrisGondolas = [];

    const ferrisWheelModel = this.assets.models.prop_ferris_wheel;
    if (ferrisWheelModel) {
      const wMesh = ferrisWheelModel.scene.clone(true);
      wMesh.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.userData.skipGTAO = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m?.name?.includes('TowerGlow') || m?.name?.includes('SignageTokyo')) {
            this.buildingEmissiveMats.push({ mat: m, day: 0.08, sunset: 0.85, night: 2.2 });
          }
        }
      });
      wheelGroup.add(wMesh);
    }

    const gondolaModel = this.assets.models.prop_ferris_gondola;
    if (gondolaModel) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const gMesh = gondolaModel.scene.clone(true);
        gMesh.position.set(Math.cos(a) * 29.0, Math.sin(a) * 29.0, 0);
        gMesh.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = false;
          o.receiveShadow = false;
          o.userData.skipGTAO = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m?.name?.includes('GlassLobby')) {
              this.buildingEmissiveMats.push({ mat: m, day: 0.15, sunset: 0.75, night: 1.75 });
            }
          }
        });
        wheelGroup.add(gMesh);
        this.ferrisGondolas.push(gMesh);
      }
    }
  }

  _buildStuntRamps() {
    const roadMat = createRibbonAsphaltMaterial(this.assets.textures);
    const concreteMat = createConcreteMaterial(this.assets.textures, 4, 2, 0x6a727e);
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xffaa38,
      emissive: 0xff8820,
      emissiveIntensity: 0.75,
      roughness: 0.35,
    });
    for (const ramp of STUNT_RAMPS) {
      this.scene.add(buildSweptStuntRamp(ramp, roadMat, concreteMat, accentMat));
    }
  }

  _buildHighDefOceanMesh() {
    this.waterMat = createCoastalWaterMaterial(this.atmosphere, this.assets.textures);
    const nx = 220;
    const nz = 150;
    const halfX = 2400;
    const zMin = 423.8;
    const zSpan = 2126.2; // extends seamlessly to z = 2550 horizon

    const vertCount = (nx + 1) * (nz + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);

    let pIdx = 0;
    let uIdx = 0;
    for (let iz = 0; iz <= nz; iz++) {
      const v = iz / nz;
      const z = zMin + zSpan * (0.28 * v + 0.72 * Math.pow(v, 3.0));
      for (let ix = 0; ix <= nx; ix++) {
        const u = (ix / nx) * 2.0 - 1.0;
        const absU = Math.abs(u);
        const x = halfX * Math.sign(u) * (0.24 * absU + 0.76 * Math.pow(absU, 2.35));
        positions[pIdx++] = x;
        positions[pIdx++] = -0.48;
        positions[pIdx++] = z;
        uvs[uIdx++] = ix / nx;
        uvs[uIdx++] = v;
      }
    }

    const indices = [];
    const row = nx + 1;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        // Upward (+Y) CCW winding in Three.js
        indices.push(a, c, b, c, d, b);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const water = new THREE.Mesh(geo, this.waterMat);
    water.frustumCulled = false;
    water.userData.skipGTAO = true;
    this.scene.add(water);
  }

  _buildCoastalHorizonHills() {
    // Distant Japanese coastal mountain ring & iconic snow-capped Mt. Fuji silhouette
    const innerR = 1160;
    const outerR = 2120;
    const segAng = 180;
    const segRad = 18;
    const pos = [];
    const cols = [];
    const idx = [];

    for (let ir = 0; ir <= segRad; ir++) {
      const u = ir / segRad;
      const r = innerR + (outerR - innerR) * u;
      for (let ia = 0; ia <= segAng; ia++) {
        const a = (ia / segAng) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        // Keep southern Tokyo Bay horizon open toward ocean while bracketing far port hills
        const southMask = Math.max(0, Math.min(1, (0.28 - Math.sin(a)) * 1.45));
        const ridgeEnv = Math.sin(u * Math.PI);
        const fujiDelta = Math.atan2(Math.sin(a + 2.35), Math.cos(a + 2.35));
        const fujiCone = Math.exp(-(fujiDelta * fujiDelta) / 0.042) * 265.0;
        const baseRidge =
          58 +
          Math.sin(a * 5 + 0.6) * 26 +
          Math.cos(a * 11 - 0.4) * 14 +
          Math.sin(a * 23) * 7 +
          Math.cos(a * 37) * 3;
        const h = southMask * ridgeEnv * (baseRidge + fujiCone);
        pos.push(x, h - 3.5, z);

        // Elevation-based alpine & volcanic snow-cap tint
        const snowMask = Math.max(0, Math.min(1, (h - 145) / 55)) * Math.exp(-(fujiDelta * fujiDelta) / 0.032);
        const rCol = 0.14 + 0.10 * Math.min(1, h / 110) + 0.68 * snowMask;
        const gCol = 0.20 + 0.11 * Math.min(1, h / 110) + 0.68 * snowMask;
        const bCol = 0.27 + 0.14 * Math.min(1, h / 110) + 0.66 * snowMask;
        cols.push(rCol, gCol, bCol);
      }
    }

    const row = segAng + 1;
    for (let ir = 0; ir < segRad; ir++) {
      for (let ia = 0; ia < segAng; ia++) {
        const a = ir * row + ia;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, c, b, c, d, b);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const mountainMesh = new THREE.Mesh(geo, mat);
    mountainMesh.userData.skipGTAO = true;
    this.scene.add(mountainMesh);
  }

  _buildOrganicWorldPerimeter() {
    // 1. Shuto Tunnel Portals framing all 15 city avenue exits (North, West, East)
    const portalTransforms = [];
    for (const ax of AVENUE_COORDS) {
      portalTransforms.push({ x: ax, y: 0, z: -496.5, rotY: 0, scale: 1 });
    }
    for (const az of AVENUE_COORDS) {
      portalTransforms.push({ x: -496.5, y: 0, z: az, rotY: Math.PI / 2, scale: 1 });
      portalTransforms.push({ x: 496.5, y: 0, z: az, rotY: -Math.PI / 2, scale: 1 });
    }
    this._instanceGLB('prop_tunnel_portal', portalTransforms, true, true);

    // 2. Modern Tokyo Acoustic Glass Sound Walls seamlessly bridging between tunnel wing-walls
    const wallTransforms = [];
    const nearAnyAvenue = (coord) => AVENUE_COORDS.some((a) => Math.abs(coord - a) < 19.5);
    for (let x = -492; x <= 492; x += 12) {
      if (!nearAnyAvenue(x)) {
        wallTransforms.push({ x, y: 0, z: -496.5, rotY: 0, scale: 1 });
      }
    }
    for (let z = -492; z <= 420; z += 12) {
      if (!nearAnyAvenue(z)) {
        wallTransforms.push({ x: -496.5, y: 0, z, rotY: Math.PI / 2, scale: 1 });
        wallTransforms.push({ x: 496.5, y: 0, z, rotY: -Math.PI / 2, scale: 1 });
      }
    }
    this._instanceGLB('prop_sound_wall', wallTransforms, false, true, null, true);

    // 3. Sculpted Landscaped Greenbelt Embankments covering tunnel bores & bracketing highway walls
    const evalBermHeight = (d, along, bayFade = 1.0) => {
      // Smooth rise behind acoustic wall (d=1..82m), keeping >= 10.6m clearance over tunnel roofs!
      const u = Math.max(0, Math.min(1, d / 82));
      const baseHill =
        Math.sin(Math.pow(u, 0.78) * Math.PI) *
        (8.6 + 2.4 * Math.sin(along * 0.025 + d * 0.04) + 1.2 * Math.cos(along * 0.07));
      let tunnelBridge = 0;
      for (const a of AVENUE_COORDS) {
        const distA = Math.abs(along - a);
        if (distA < 22 && d < 28) {
          const lateralEnv = Math.cos((distA / 22) * Math.PI * 0.5);
          const depthEnv = Math.sin(Math.min(1, Math.max(0, (d - 0.5) / 27.5)) * Math.PI);
          tunnelBridge = Math.max(tunnelBridge, (11.2 - baseHill) * Math.pow(lateralEnv, 0.7) * Math.pow(depthEnv, 0.35));
        }
      }
      return Math.max(0.4, (baseHill + Math.max(0, tunnelBridge)) * bayFade);
    };

    const bermPos = [];
    const bermCols = [];
    const bermIdx = [];
    const addBermStrip = (alongMin, alongMax, nAlong, nDist, pointFn, isWestOrEast = false) => {
      const baseVert = bermPos.length / 3;
      const dSamples = [1.5, 5.5, 11.5, 19.0, 28.0, 40.0, 54.0, 68.0, 82.0];
      for (let ia = 0; ia <= nAlong; ia++) {
        const t = ia / nAlong;
        const along = alongMin + (alongMax - alongMin) * t;
        const bayFade = isWestOrEast ? Math.max(0.08, Math.min(1, (423.5 - along) / 22.0)) : 1.0;
        for (let id = 0; id < dSamples.length; id++) {
          const d = dSamples[id];
          const h = evalBermHeight(d, along, bayFade);
          const p = pointFn(along, d, h);
          bermPos.push(p.x, p.y - 0.15, p.z);
          const shade = 0.74 + 0.26 * Math.min(1, h / 11.0);
          bermCols.push(0.11 * shade, 0.23 * shade, 0.13 * shade);
        }
      }
      const stride = dSamples.length;
      for (let ia = 0; ia < nAlong; ia++) {
        for (let id = 0; id < stride - 1; id++) {
          const a = baseVert + ia * stride + id;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          bermIdx.push(a, c, b, c, d, b);
        }
      }
    };

    addBermStrip(-578, 578, 128, 8, (along, d, h) => ({ x: along, y: h, z: -497.0 - d }), false);
    addBermStrip(-578, 423.5, 110, 8, (along, d, h) => ({ x: -497.0 - d, y: h, z: along }), true);
    addBermStrip(-578, 423.5, 110, 8, (along, d, h) => ({ x: 497.0 + d, y: h, z: along }), true);

    const bermGeo = new THREE.BufferGeometry();
    bermGeo.setAttribute('position', new THREE.Float32BufferAttribute(bermPos, 3));
    bermGeo.setAttribute('color', new THREE.Float32BufferAttribute(bermCols, 3));
    bermGeo.setIndex(bermIdx);
    bermGeo.computeVertexNormals();
    const bermMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const bermMesh = new THREE.Mesh(bermGeo, bermMat);
    bermMesh.userData.skipGTAO = true;
    this.scene.add(bermMesh);

    // 4. Dense High-Precision Perimeter Forest Belt seated strictly on embankments
    const treeBuckets = { tree_oak: [], tree_coastal: [], tree_pine: [], tree_palm_tall: [] };
    let tSeed = 7731;
    const tRand = () => {
      tSeed = (tSeed * 1664525 + 1013904223) >>> 0;
      return tSeed / 4294967296;
    };
    const pushBermTree = (x, z, d, along, bayFade = 1.0, coastalBias = false) => {
      // Keep tree trunks strictly behind portal headwalls & tunnel roofs
      if (d < 24 && AVENUE_COORDS.some((a) => Math.abs(along - a) < 17.5)) return;
      const y = evalBermHeight(d, along, bayFade) - 0.35;
      const r = tRand();
      const type = coastalBias
        ? r < 0.45 ? 'tree_palm_tall' : 'tree_coastal'
        : r < 0.44 ? 'tree_oak' : r < 0.78 ? 'tree_pine' : 'tree_coastal';
      if (!this.assets.models[type]) return;
      treeBuckets[type].push({
        x,
        y,
        z,
        rotY: tRand() * Math.PI * 2,
        scale: 0.95 + tRand() * 0.55,
      });
    };

    for (let i = 0; i < 84; i++) {
      const along = -548 + i * 13.0 + (tRand() - 0.5) * 6.0;
      const d = 10 + tRand() * 44;
      pushBermTree(along, -497.0 - d, d, along, 1.0, false);
    }
    for (let i = 0; i < 66; i++) {
      const along = -540 + i * 14.4 + (tRand() - 0.5) * 5.0;
      if (along > 406) continue;
      const bayFade = Math.max(0.15, Math.min(1, (423.5 - along) / 22.0));
      const dW = 10 + tRand() * 44;
      pushBermTree(-497.0 - dW, along, dW, along, bayFade, along > 260);
      const dE = 10 + tRand() * 44;
      pushBermTree(497.0 + dE, along, dE, along, bayFade, along > 260);
    }
    for (const [type, list] of Object.entries(treeBuckets)) {
      this._instanceGLB(type, list, false, false, null, true);
    }

    // 5. Distant Metropolitan Tokyo Skyline & Far-Shore Harbor Clusters (blends city to horizon)
    const towerPlacements = [];
    const midrisePlacements = [];
    const pushOuterBld = (x, z, w, d, h, isTower) => {
      const entry = { x, z, w, d, h, rotY: ((Math.floor(tRand() * 4)) * Math.PI) / 2 };
      if (isTower) towerPlacements.push(entry);
      else midrisePlacements.push(entry);
    };

    // North, West, East outer urban belt (610m..1380m)
    for (let gx = -1260; gx <= 1260; gx += 115) {
      for (let gz = -1260; gz <= 360; gz += 115) {
        if (Math.abs(gx) < 595 && gz > -595) continue;
        // Leave clear view lanes near central radial tunnel corridors for dramatic Mt. Fuji / skyline sightlines
        if (Math.abs(gx) < 48 && gz < -595) continue;
        const jx = gx + (tRand() - 0.5) * 52;
        const jz = gz + (tRand() - 0.5) * 52;
        const distOut = Math.hypot(jx, jz);
        if (distOut > 1380) continue;
        const w = 24 + tRand() * 28;
        const d = 24 + tRand() * 28;
        const isTower = tRand() < 0.42;
        const h = isTower ? 58 + tRand() * 96 : 22 + tRand() * 34;
        pushOuterBld(jx, jz, w, d, h, isTower);
      }
    }
    // Far-shore Yokohama / Chiba harbor port peninsulas & seawalled reclaimed islands (keeps central ocean wide open!)
    const harborLandGeos = [];
    const harborWallGeos = [];
    for (const sx of [-1, 1]) {
      const cx = sx * 1180;
      const cz = 1490;
      const slab = new THREE.BoxGeometry(1200, 2.8, 700);
      slab.translate(cx, -0.75, cz); // top deck sits cleanly at y = +0.65m above water
      harborLandGeos.push(slab);
      const frontWall = new THREE.BoxGeometry(1204, 2.2, 4.0);
      frontWall.translate(cx, 0.0, cz - 350);
      harborWallGeos.push(frontWall);
      const sideWall = new THREE.BoxGeometry(4.0, 2.2, 704);
      sideWall.translate(sx * 580, 0.0, cz);
      harborWallGeos.push(sideWall);
      for (let i = 0; i < 28; i++) {
        const px = sx * (660 + tRand() * 980);
        const pz = 1220 + tRand() * 480;
        pushOuterBld(px, pz, 28 + tRand() * 38, 28 + tRand() * 36, 26 + tRand() * 68, tRand() < 0.35);
      }
    }
    const harborLandMesh = new THREE.Mesh(
      mergeGeometries(harborLandGeos),
      new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.92, metalness: 0.0 })
    );
    harborLandMesh.userData.skipGTAO = true;
    this.scene.add(harborLandMesh);
    const harborWallMesh = new THREE.Mesh(
      mergeGeometries(harborWallGeos),
      new THREE.MeshStandardMaterial({ color: 0x5c6472, roughness: 0.86, metalness: 0.05 })
    );
    harborWallMesh.userData.skipGTAO = true;
    this.scene.add(harborWallMesh);

    const buildDistantBatch = (list, mat, dayE, sunsetE, nightE) => {
      if (!list.length) return;
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.userData.skipGTAO = true;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        dummy.position.set(b.x, b.h * 0.5 - 0.5, b.z);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.scene.add(inst);
      this.buildingEmissiveMats.push({ mat, day: dayE, sunset: sunsetE, night: nightE });
    };

    const prepDistantTex = (srcTex, rx, ry) => {
      if (!srcTex) return null;
      const t = srcTex.clone();
      t.flipY = true;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.needsUpdate = true;
      return t;
    };

    const distantCurtainMat = new THREE.MeshStandardMaterial({
      map: prepDistantTex(this.assets.textures.curtainAlbedo, 2, 5),
      emissiveMap: prepDistantTex(this.assets.textures.curtainEmissive, 2, 5),
      color: 0xa4b2c4,
      emissive: 0xffffff,
      emissiveIntensity: 0.32,
      roughness: 0.35,
      metalness: 0.25,
    });
    const distantOfficeMat = new THREE.MeshStandardMaterial({
      map: prepDistantTex(this.assets.textures.officeAlbedo, 2, 3),
      emissiveMap: prepDistantTex(this.assets.textures.officeEmissive, 2, 3),
      color: 0xaab4c0,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
      roughness: 0.50,
      metalness: 0.14,
    });
    buildDistantBatch(towerPlacements, distantCurtainMat, 0.01, 0.32, 0.95);
    buildDistantBatch(midrisePlacements, distantOfficeMat, 0.01, 0.25, 0.78);
  }

  _registerEmissiveMat(mat) {
    if (!mat) return;
    if (!this._registeredEmissiveMats) this._registeredEmissiveMats = new Set();
    if (this._registeredEmissiveMats.has(mat)) return;
    const mName = mat.name || '';
    if (mName.includes('GlassCurtain') || mName.includes('GlassOffice')) {
      this._registeredEmissiveMats.add(mat);
      this.buildingEmissiveMats.push({ mat, day: 0.02, sunset: 0.40, night: 1.35 });
    } else if (mName.includes('GlassLobby')) {
      this._registeredEmissiveMats.add(mat);
      this.buildingEmissiveMats.push({ mat, day: 0.12, sunset: 0.62, night: 1.45 });
    } else if (mName.includes('SignageTokyo') || mName.includes('HighwaySign')) {
      this._registeredEmissiveMats.add(mat);
      this.buildingEmissiveMats.push({ mat, day: 0.12, sunset: 0.55, night: 1.25 });
    } else if (mName.includes('TowerGlow')) {
      this._registeredEmissiveMats.add(mat);
      this.buildingEmissiveMats.push({ mat, day: 0.05, sunset: 0.95, night: 2.4 });
    }
  }

  _instanceGLB(modelKey, transforms, castShadow = true, receiveShadow = true, materialCloner = null, skipGTAO = false) {
    if (!transforms.length) return;
    const gltf = this.assets.models[modelKey];
    if (!gltf) return;
    const root = gltf.scene;
    root.updateMatrixWorld(true);

    const meshes = [];
    root.traverse((obj) => {
      if (obj.isMesh) meshes.push(obj);
    });

    const dummy = new THREE.Object3D();
    const mat4 = new THREE.Matrix4();

    for (const childMesh of meshes) {
      const geo = childMesh.geometry;
      const mat = materialCloner ? materialCloner(childMesh.material) : childMesh.material;
      const localMat = childMesh.matrixWorld;
      const inst = new THREE.InstancedMesh(geo, mat, transforms.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      if (skipGTAO) inst.userData.skipGTAO = true;

      for (let i = 0; i < transforms.length; i++) {
        const t = transforms[i];
        dummy.position.set(t.x, t.y || 0, t.z);
        dummy.rotation.set(0, t.rotY || 0, 0);
        dummy.scale.set(t.sx ?? t.scale ?? 1, t.sy ?? t.scale ?? 1, t.sz ?? t.scale ?? 1);
        dummy.updateMatrix();
        mat4.multiplyMatrices(dummy.matrix, localMat);
        inst.setMatrixAt(i, mat4);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.scene.add(inst);
      this._registerEmissiveMat(mat);
    }
  }

  _buildQuadrantBatchedGLBs(items, { castShadow = true, receiveShadow = true, skipGTAO = false } = {}) {
    if (!items.length) return;

    const SHARED_TRIM_MATS = new Set([
      'RoofTar',
      'TrimAluminum',
      'TrimDarkSteel',
      'WoodSoffit',
      'GlassBalcony',
      'BeaconRed',
    ]);
    const canonicalTrim = new Map();
    const buckets = new Map(); // `${quad}|${matKey}` -> { mat, geos: [] }
    const dummy = new THREE.Object3D();
    const mat4 = new THREE.Matrix4();

    const makeNormGeo = (srcGeo, needColor) => {
      const g = new THREE.BufferGeometry();
      const posAttr = srcGeo.attributes.position;
      const vCount = posAttr.count;
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(posAttr.array), 3));

      const normAttr = srcGeo.attributes.normal;
      if (normAttr && normAttr.count === vCount) {
        const nArr = new Float32Array(vCount * 3);
        for (let i = 0; i < vCount; i++) {
          nArr[i * 3] = normAttr.getX(i);
          nArr[i * 3 + 1] = normAttr.getY(i);
          nArr[i * 3 + 2] = normAttr.getZ(i);
        }
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nArr, 3));
      } else {
        g.computeVertexNormals();
      }

      const uvAttr = srcGeo.attributes.uv;
      const uvArr = new Float32Array(vCount * 2);
      if (uvAttr && uvAttr.count === vCount) {
        for (let i = 0; i < vCount; i++) {
          uvArr[i * 2] = uvAttr.getX(i);
          uvArr[i * 2 + 1] = uvAttr.getY(i);
        }
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));

      if (needColor) {
        const colAttr = srcGeo.attributes.color;
        const colArr = new Float32Array(vCount * 3);
        if (colAttr && colAttr.count === vCount) {
          for (let i = 0; i < vCount; i++) {
            colArr[i * 3] = colAttr.getX(i);
            colArr[i * 3 + 1] = colAttr.getY(i);
            colArr[i * 3 + 2] = colAttr.getZ(i);
          }
        } else {
          colArr.fill(1.0);
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
      }

      if (srcGeo.index) {
        const idxArr = new Uint32Array(srcGeo.index.count);
        for (let i = 0; i < srcGeo.index.count; i++) idxArr[i] = srcGeo.index.getX(i);
        g.setIndex(new THREE.BufferAttribute(idxArr, 1));
      } else {
        const idxArr = new Uint32Array(vCount);
        for (let i = 0; i < vCount; i++) idxArr[i] = i;
        g.setIndex(new THREE.BufferAttribute(idxArr, 1));
      }
      return g;
    };

    const byType = new Map();
    for (const it of items) {
      if (!byType.has(it.type)) byType.set(it.type, []);
      byType.get(it.type).push(it);
    }

    for (const [type, list] of byType.entries()) {
      const gltf = this.assets.models[type];
      if (!gltf) continue;
      const root = gltf.scene;
      root.updateMatrixWorld(true);

      const parts = [];
      root.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry || !obj.material || Array.isArray(obj.material)) return;
        const matRaw = obj.material;
        const needColor = !!matRaw.vertexColors;
        const baseName = (matRaw.name || '').split('.')[0];
        let mat = matRaw;
        let matKey = `${matRaw.uuid}|${needColor ? 1 : 0}`;
        if (SHARED_TRIM_MATS.has(baseName)) {
          const trimKey = `${baseName}|${needColor ? 1 : 0}`;
          if (!canonicalTrim.has(trimKey)) canonicalTrim.set(trimKey, matRaw);
          mat = canonicalTrim.get(trimKey);
          matKey = trimKey;
        }
        parts.push({
          normGeo: makeNormGeo(obj.geometry, needColor),
          localMat: obj.matrixWorld,
          mat,
          matKey,
        });
      });

      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        const quad = (t.x >= 0 ? 1 : 0) | (t.z >= 0 ? 2 : 0);
        dummy.position.set(t.x, t.y || 0, t.z);
        dummy.rotation.set(0, t.rotY || 0, 0);
        dummy.scale.set(t.sx ?? t.scale ?? 1, t.sy ?? t.scale ?? 1, t.sz ?? t.scale ?? 1);
        dummy.updateMatrix();

        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          const bKey = `${quad}|${part.matKey}`;
          if (!buckets.has(bKey)) buckets.set(bKey, { mat: part.mat, geos: [] });
          mat4.multiplyMatrices(dummy.matrix, part.localMat);
          const g = part.normGeo.clone();
          g.applyMatrix4(mat4);
          buckets.get(bKey).geos.push(g);
        }
      }

      for (const part of parts) part.normGeo.dispose();
    }

    for (const bucket of buckets.values()) {
      if (!bucket.geos.length) continue;
      const merged = bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
      if (bucket.geos.length > 1) {
        for (const g of bucket.geos) g.dispose();
      }
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      if (skipGTAO) mesh.userData.skipGTAO = true;
      this.scene.add(mesh);
      this._registerEmissiveMat(bucket.mat);
    }
  }

  _buildInstancedCityModels() {
    this._buildQuadrantBatchedGLBs(this.layout.buildings, {
      castShadow: true,
      receiveShadow: true,
      skipGTAO: false,
    });
    this._buildQuadrantBatchedGLBs(this.layout.lamps, {
      castShadow: false,
      receiveShadow: true,
      skipGTAO: true,
    });

    const treesByType = new Map();
    for (const t of this.layout.trees) {
      if (!treesByType.has(t.type)) treesByType.set(t.type, []);
      treesByType.get(t.type).push(t);
    }
    for (const [type, list] of treesByType.entries()) {
      // Disable alpha-tested foliage shadow & GTAO rasterization; ground contact AO decal provides soft canopy shade
      this._instanceGLB(type, list, false, true, null, true);
    }

    if (this.layout.trees.length > 0 && this.assets.textures.carAO) {
      const decalGeo = new THREE.PlaneGeometry(7.2, 7.2);
      decalGeo.rotateX(-Math.PI / 2);
      const decalMat = new THREE.MeshBasicMaterial({
        map: this.assets.textures.carAO,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const decalInst = new THREE.InstancedMesh(decalGeo, decalMat, this.layout.trees.length);
      decalInst.userData.skipGTAO = true;
      const dummy = new THREE.Object3D();
      this.layout.trees.forEach((t, idx) => {
        const sc = t.scale || 1.0;
        dummy.position.set(t.x, (t.y || 0) + 0.025, t.z);
        dummy.rotation.set(0, t.rotY || 0, 0);
        dummy.scale.set(sc, 1, sc);
        dummy.updateMatrix();
        decalInst.setMatrixAt(idx, dummy.matrix);
      });
      decalInst.instanceMatrix.needsUpdate = true;
      decalInst.computeBoundingSphere();
      this.scene.add(decalInst);
    }

    for (const lamp of this.layout.lamps) {
      this.lightCandidates.push({ x: lamp.x, y: 6.2, z: lamp.z, color: 0xffd2a0, intensity: 6.8 });
    }
  }

  _buildTrafficSignalsAndStreetProps() {
    const shadowCastingProps = new Set(['prop_bus_shelter', 'prop_vending', 'prop_vending_red']);
    const majorProps = [];
    const detailProps = [];
    for (const p of this.layout.streetProps) {
      if (shadowCastingProps.has(p.type)) majorProps.push(p);
      else detailProps.push(p);
    }
    this._buildQuadrantBatchedGLBs(majorProps, {
      castShadow: true,
      receiveShadow: true,
      skipGTAO: true,
    });
    this._buildQuadrantBatchedGLBs(detailProps, {
      castShadow: false,
      receiveShadow: true,
      skipGTAO: true,
    });

    const nsSignals = this.layout.trafficSignals.filter((s) => s.axis === 'NS');
    const ewSignals = this.layout.trafficSignals.filter((s) => s.axis === 'EW');
    const makeSignalCloner = (axis) => (mat) => {
      if (!mat) return mat;
      const n = mat.name || '';
      if (n.includes('SignalRed') || n.includes('SignalYellow') || n.includes('SignalGreen')) {
        const cloned = mat.clone();
        if (n.includes('SignalRed')) this.signalAxes[axis].red.push(cloned);
        else if (n.includes('SignalYellow')) this.signalAxes[axis].yellow.push(cloned);
        else this.signalAxes[axis].green.push(cloned);
        return cloned;
      }
      return mat;
    };
    if (nsSignals.length) this._instanceGLB('prop_traffic_signal', nsSignals, false, true, makeSignalCloner('NS'), true);
    if (ewSignals.length) this._instanceGLB('prop_traffic_signal', ewSignals, false, true, makeSignalCloner('EW'), true);
  }

  _buildRestrainedTwilightLights() {
    for (let i = 0; i < 8; i++) {
      const pt = new THREE.PointLight(0xffd2a0, 0, 34, 1.8);
      pt.castShadow = false;
      this.scene.add(pt);
      this.streetPointLights.push(pt);
    }

    const lamps = this.layout.lamps;
    if (lamps.length > 0 && this.assets.textures.lampPool) {
      const poolGeo = new THREE.PlaneGeometry(10.5, 10.5);
      poolGeo.rotateX(-Math.PI / 2);
      this.lampPoolMat = new THREE.MeshBasicMaterial({
        map: this.assets.textures.lampPool,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const poolInst = new THREE.InstancedMesh(poolGeo, this.lampPoolMat, lamps.length);
      poolInst.userData.skipGTAO = true;
      const dummy = new THREE.Object3D();
      lamps.forEach((l, idx) => {
        const overhang = 1.35;
        const rotY = l.rotY || 0;
        const ox = l.x + Math.sin(rotY) * overhang;
        const oz = l.z + Math.cos(rotY) * overhang;
        dummy.position.set(ox, 0.024, oz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        poolInst.setMatrixAt(idx, dummy.matrix);
      });
      poolInst.instanceMatrix.needsUpdate = true;
      poolInst.computeBoundingSphere();
      this.scene.add(poolInst);
    }

    // Subtle warm sodium under-deck pools beneath C1 Expressway loop
    if (this.assets.textures.lampPool) {
      const underSpots = [];
      for (const c of [-135, -90, -45, 0, 45, 90, 135]) {
        underSpots.push({ x: c, z: -EXPRESSWAY_SIZE }, { x: c, z: EXPRESSWAY_SIZE });
        underSpots.push({ x: -EXPRESSWAY_SIZE, z: c }, { x: EXPRESSWAY_SIZE, z: c });
      }
      const vGeo = new THREE.PlaneGeometry(14.5, 14.5);
      vGeo.rotateX(-Math.PI / 2);
      this.viaductPoolMat = new THREE.MeshBasicMaterial({
        map: this.assets.textures.lampPool,
        color: 0xffaa50,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const vInst = new THREE.InstancedMesh(vGeo, this.viaductPoolMat, underSpots.length);
      vInst.userData.skipGTAO = true;
      const dummy = new THREE.Object3D();
      underSpots.forEach((s, idx) => {
        dummy.position.set(s.x, 0.026, s.z);
        dummy.updateMatrix();
        vInst.setMatrixAt(idx, dummy.matrix);
      });
      vInst.instanceMatrix.needsUpdate = true;
      vInst.computeBoundingSphere();
      this.scene.add(vInst);
    }
  }

  update(dt, playerPos, elapsedTime = 0, signalPhase = 'NS_GREEN') {
    if (this.ferrisWheelGroup) {
      this.ferrisWheelGroup.rotation.z += dt * 0.08;
      for (const g of this.ferrisGondolas) {
        g.rotation.z = -this.ferrisWheelGroup.rotation.z;
      }
    }
    if (this.waterMat) {
      this.waterMat.uniforms.uTime.value = elapsedTime;
      this.waterMat.uniforms.uFogDensity.value = this.atmosphere.fog.density;
      this.waterMat.uniforms.uNightFactor.value = this.atmosphere.nightFactor;
    }
    SHARED_ROAD_WETNESS.value = this.atmosphere.wetness;

    // Live synchronized traffic signal emissives
    const applyAxis = (grp, state) => {
      for (const m of grp.red) m.emissiveIntensity = state === 'red' ? 3.2 : 0.08;
      for (const m of grp.yellow) m.emissiveIntensity = state === 'yellow' ? 3.0 : 0.08;
      for (const m of grp.green) m.emissiveIntensity = state === 'green' ? 3.2 : 0.08;
    };
    if (signalPhase === 'NS_GREEN') {
      applyAxis(this.signalAxes.NS, 'green');
      applyAxis(this.signalAxes.EW, 'red');
    } else if (signalPhase === 'NS_YELLOW') {
      applyAxis(this.signalAxes.NS, 'yellow');
      applyAxis(this.signalAxes.EW, 'red');
    } else if (signalPhase === 'EW_GREEN') {
      applyAxis(this.signalAxes.NS, 'red');
      applyAxis(this.signalAxes.EW, 'green');
    } else {
      applyAxis(this.signalAxes.NS, 'red');
      applyAxis(this.signalAxes.EW, 'yellow');
    }

    const night = this.atmosphere.nightFactor;
    for (const item of this.buildingEmissiveMats) {
      if (night <= 0.25) {
        const u = night / 0.25;
        item.mat.emissiveIntensity = item.day + (item.sunset - item.day) * u;
      } else {
        const u = Math.min(1, (night - 0.25) / 0.65);
        item.mat.emissiveIntensity = item.sunset + (item.night - item.sunset) * u;
      }
    }
    if (this.lampPoolMat) {
      this.lampPoolMat.opacity = night > 0.35 ? (night - 0.35) * 0.26 : 0.0;
    }
    if (this.viaductPoolMat) {
      this.viaductPoolMat.opacity = night > 0.30 ? (night - 0.30) * 0.22 : 0.0;
    }

    if (this.lightCandidates.length > 0 && playerPos) {
      if (night <= 0.35) {
        for (const pt of this.streetPointLights) pt.intensity = 0;
      } else {
        const best = [];
        for (let i = 0; i < this.lightCandidates.length; i++) {
          const c = this.lightCandidates[i];
          const dx = c.x - playerPos.x;
          const dz = c.z - playerPos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 <= 4200) best.push({ c, d2 });
        }
        best.sort((a, b) => a.d2 - b.d2);
        const weight = Math.min(1, (night - 0.35) / 0.55);
        for (let i = 0; i < this.streetPointLights.length; i++) {
          const pt = this.streetPointLights[i];
          if (i < best.length) {
            const { c } = best[i];
            pt.position.set(c.x, c.y, c.z);
            pt.color.setHex(c.color);
            pt.intensity = c.intensity * weight;
          } else {
            pt.intensity = 0;
          }
        }
      }
    }
  }
}

import * as THREE from 'three';
import { SKILL_WHEEL_TUNING as T, type SkillWheelId } from '@peak/game-config';
import { softPuffTexture } from '../feel/softSprites';
import type { DanceEvents } from './skillDance';
import { createDanceTips } from './skillDanceHint';

/**
 * The ritual's constellation, floating above the hero (billboard): a faint outline of the whole
 * shape, lit along its path one step at a time. Sparks, the broken ghost and the fire ring are
 * additive, in the main scene, so they go through bloom. Sizes are screen px: the root group
 * scales px to world at its own depth. Tunables: SKILL_WHEEL_TUNING.visual.
 * Allocation-free per frame.
 */

export type DanceVisualsOpts = {
  parent: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.Camera;
  composer: { setBloomPulse(source: 'dance', k: number): void };
  heroPosition: () => THREE.Vector3;
};

export type DanceVisuals = {
  events: DanceEvents;
  update(dt: number): void;
  dispose(): void;
};

const V = T.visual;
const R = V.radiusPx;
const TAU = Math.PI * 2;
/** Longest constellation and dance set the preallocated sizes. */
const MAX_NODES = Math.max(...T.order.map((id) => T.skills[id].nodes.length));
const MAX_STEPS = Math.max(...T.order.map((id) => T.skills[id].steps.length));
/** Stars: the shape's own nodes, then one bead per dance step along the path. */
const NODES = MAX_NODES + MAX_STEPS;
const MAX_SEGS = MAX_NODES - 1;
const SP = V.sparkMax;
const RING_SEGS = 48;
const SUB_DT = 1 / 120;
/** Beads are smaller than the constellation's own stars. */
const BEAD_SCALE = 0.55;

const { headHeightM: HEAD_M, sparkPx: SPARK_PX } = V;
const FIRE_RING_PX = R * 2;

/** The camera's occlusion raycast walks the scene and a sprite throws without a camera on the raycaster. The constellation is not clickable, so skip it. */
const NO_RAYCAST = (): void => {};

const GOLD = new THREE.Color(0xe7be6f);
const WHITE = new THREE.Color(0xfff8e8);
const EMBER = new THREE.Color(0xd9582b);

/** Clamp to [0, 1]. */
const unit = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createDanceVisuals(opts: DanceVisualsOpts): DanceVisuals {
  const { scene, camera, composer, heroPosition } = opts;
  const tips = createDanceTips(opts.parent);

  // Root: world anchor at the hand, billboarded to the camera, scaled px -> world.
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  // Sigil: outline, lit path, stars and head. Collapses on fire and shakes on fail. Local units are px.
  const sigil = new THREE.Group();
  root.add(sigil);

  // Lit links are thin quads, not GL lines: a 1 px line is lost against the bright sky.
  const barGeo = new THREE.PlaneGeometry(1, 1);
  const barMat = (color: THREE.Color): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
  const lineMat = barMat(GOLD);
  const ghostMat = barMat(EMBER);
  const makeBars = (mat: THREE.Material): THREE.Mesh[] =>
    Array.from({ length: MAX_SEGS }, () => {
      const bar = new THREE.Mesh(barGeo, mat);
      bar.raycast = NO_RAYCAST;
      bar.visible = false;
      sigil.add(bar);
      return bar;
    });
  const bars = makeBars(lineMat);

  // Outline: the whole shape, faint, so the player sees what is left to light.
  const outlinePos = new Float32Array(MAX_SEGS * 2 * 3);
  const outlineAttr = new THREE.BufferAttribute(outlinePos, 3);
  const outlineGeo = new THREE.BufferGeometry();
  outlineGeo.setAttribute('position', outlineAttr);
  outlineGeo.setDrawRange(0, 0);
  const outlineMat = new THREE.LineBasicMaterial({
    color: WHITE,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outline = new THREE.LineSegments(outlineGeo, outlineMat);
  outline.raycast = NO_RAYCAST;
  sigil.add(outline);

  // Ghost: the fractured path, copied at a miss and faded out while its embers fall.
  const ghost = makeBars(ghostMat);

  // Stars: one soft halo each. Indices < nodeCount are the shape's nodes, the rest are step beads.
  const pts = new Float32Array(NODES * 2);
  /** Path fraction (0..1) at which each star lights. */
  const at = new Float32Array(NODES);
  const nodeVal = new Float32Array(NODES);
  const nodeVel = new Float32Array(NODES);
  const nodeAge = new Float32Array(NODES);
  /** 1 once a star is lit this dance: its pulse runs from the moment it lights, not from the dance start. */
  const nodeOn = new Uint8Array(NODES);
  const nodeSprites: THREE.Sprite[] = [];
  const nodeMats: THREE.SpriteMaterial[] = [];
  for (let i = 0; i < NODES; i++) {
    const mat = new THREE.SpriteMaterial({
      map: softPuffTexture(),
      color: GOLD,
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.raycast = NO_RAYCAST;
    sprite.visible = false;
    sigil.add(sprite);
    nodeMats.push(mat);
    nodeSprites.push(sprite);
  }

  // Head: the bright point at the lit end of the path while it grows.
  const headMat = new THREE.SpriteMaterial({
    map: softPuffTexture(),
    color: WHITE,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const head = new THREE.Sprite(headMat);
  head.raycast = NO_RAYCAST;
  head.visible = false;
  sigil.add(head);

  // Fire ring: unit circle scaled to FIRE_RING_PX, expands from the hand.
  const ringPos = new Float32Array(RING_SEGS * 3);
  for (let i = 0; i < RING_SEGS; i++) {
    const a = (i / RING_SEGS) * TAU;
    ringPos[i * 3] = Math.cos(a);
    ringPos[i * 3 + 1] = Math.sin(a);
  }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
  const ringMat = new THREE.LineBasicMaterial({
    color: GOLD,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ring = new THREE.LineLoop(ringGeo, ringMat);
  ring.raycast = NO_RAYCAST;
  ring.visible = false;
  root.add(ring);

  // Step effects: per correct step, a shockwave ring off the rune just danced
  // off that rune. Pooled: a cursor reuses the oldest slot, so nothing is allocated per step.
  type StepFx = { t: number; ring: THREE.LineLoop; ringMat: THREE.LineBasicMaterial };
  const stepFx: StepFx[] = Array.from({ length: V.stepFxMax }, () => {
    const ringMat = new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.LineLoop(ringGeo, ringMat);
    ring.raycast = NO_RAYCAST;
    ring.visible = false;
    sigil.add(ring);
    return { t: -1, ring, ringMat };
  });
  let stepNext = 0;

  // Focus: a pulsing halo on the rune the player dances next. Hidden when no step is pending.
  const focusMat = new THREE.SpriteMaterial({
    map: softPuffTexture(),
    color: WHITE,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const focus = new THREE.Sprite(focusMat);
  focus.raycast = NO_RAYCAST;
  focus.visible = false;
  sigil.add(focus);
  const focusRingMat = new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const focusRing = new THREE.LineLoop(ringGeo, focusRingMat);
  focusRing.raycast = NO_RAYCAST;
  focusRing.visible = false;
  sigil.add(focusRing);
  /** Index of the step to dance next; -1 when none is pending. */
  let focusIdx = -1;

  // Particle pool: ring buffer of SP sparks, written compacted into the draw buffers each frame.
  const spX = new Float32Array(SP);
  const spY = new Float32Array(SP);
  const spVX = new Float32Array(SP);
  const spVY = new Float32Array(SP);
  const spLife = new Float32Array(SP);
  const spMax = new Float32Array(SP);
  const spR = new Float32Array(SP);
  const spG = new Float32Array(SP);
  const spB = new Float32Array(SP);
  const spPos = new Float32Array(SP * 3);
  const spCol = new Float32Array(SP * 3);
  const spPosAttr = new THREE.BufferAttribute(spPos, 3);
  const spColAttr = new THREE.BufferAttribute(spCol, 3);
  spPosAttr.setUsage(THREE.DynamicDrawUsage);
  spColAttr.setUsage(THREE.DynamicDrawUsage);
  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', spPosAttr);
  spGeo.setAttribute('color', spColAttr);
  spGeo.setDrawRange(0, 0);
  const spMat = new THREE.PointsMaterial({
    size: SPARK_PX,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparks = new THREE.Points(spGeo, spMat);
  sparks.raycast = NO_RAYCAST;
  sparks.frustumCulled = false;
  root.add(sparks);
  let spNext = 0;

  const emit = (x: number, y: number, count: number, c: THREE.Color): void => {
    for (let k = 0; k < count; k++) {
      const j = spNext;
      spNext = (spNext + 1) % SP;
      const a = Math.random() * TAU;
      const s = V.sparkSpeedPx * Math.random();
      spX[j] = x;
      spY[j] = y;
      spVX[j] = Math.cos(a) * s;
      spVY[j] = Math.sin(a) * s;
      spLife[j] = V.sparkLifeSec;
      spMax[j] = V.sparkLifeSec;
      spR[j] = c.r;
      spG[j] = c.g;
      spB[j] = c.b;
    }
  };

  // Hand light: the one light this module adds. Kept in the scene at zero intensity while idle,
  // so the scene's light count never changes mid-game (no shader recompile).
  const light = new THREE.PointLight(GOLD, 0, V.handLightDistM);
  scene.add(light);

  // Per-frame scratch (reused, never allocated in update).
  const anchor = new THREE.Vector3();
  const persp = camera instanceof THREE.PerspectiveCamera ? camera : null;

  // Dance state.
  let active = false;
  /** Sigil base scale (1 while dancing, collapsing or zero during the ring). Pulse multiplies on top. */
  let sigilBase = 1;
  let pulseT = 0;
  let skill: SkillWheelId | null = null;
  let nodeCount = 0;
  let count = 0;
  /** Lit path fraction: eases toward target (danced steps / all steps). */
  let lit = 0;
  let target = 0;
  let vis = 0;
  let time = 0;

  // Fire: collapse to the hand, then the ring.
  let fireOn = false;
  let fireT = 0;
  let fireRinging = false;

  // Fail: ghost fade and shake, both on failSec.
  let ghostT = 0;

  // Bloom / light flash: decays linearly from flashPeak over flashDur.
  let flashPeak = 0;
  let flashDur = 1;
  let flashT = 0;
  let lastBloom = 0;

  /** Pixel-to-world scale at the constellation's depth: radiusPx stays a constant screen size. */
  const pxScale = (): number => {
    if (!persp) return 1;
    const d = camera.position.distanceTo(anchor);
    const h = Math.max(1, window.innerHeight);
    return (2 * d * Math.tan(persp.fov * THREE.MathUtils.DEG2RAD * 0.5)) / h;
  };

  /** Cumulative segment lengths of the current shape, to walk the path by fraction. */
  const segEnd = new Float32Array(MAX_SEGS);
  let pathLen = 1;

  /** Point at path fraction k, written into pts[star]. */
  const placeOnPath = (star: number, k: number): void => {
    const d = k * pathLen;
    let s = 0;
    while (s < nodeCount - 2 && d > segEnd[s]) s++;
    const from = s === 0 ? 0 : segEnd[s - 1];
    const u = unit((d - from) / Math.max(1e-6, segEnd[s] - from));
    pts[star * 2] = pts[s * 2] + (pts[(s + 1) * 2] - pts[s * 2]) * u;
    pts[star * 2 + 1] = pts[s * 2 + 1] + (pts[(s + 1) * 2 + 1] - pts[s * 2 + 1]) * u;
  };

  const layout = (id: SkillWheelId): void => {
    const nodes: readonly (readonly [number, number])[] = T.skills[id].nodes;
    const steps = T.skills[id].steps.length;
    skill = id;
    nodeCount = nodes.length;
    count = nodeCount + steps;
    pathLen = 0;
    for (let i = 0; i < nodeCount; i++) {
      pts[i * 2] = nodes[i][0] * R;
      pts[i * 2 + 1] = -nodes[i][1] * R;
      if (i === 0) continue;
      pathLen += Math.hypot(pts[i * 2] - pts[(i - 1) * 2], pts[i * 2 + 1] - pts[(i - 1) * 2 + 1]);
      segEnd[i - 1] = pathLen;
    }
    at[0] = 0;
    for (let i = 1; i < nodeCount; i++) at[i] = segEnd[i - 1] / pathLen;
    for (let k = 0; k < steps; k++) {
      at[nodeCount + k] = (k + 1) / steps;
      placeOnPath(nodeCount + k, (k + 1) / steps);
    }
    for (let s = 0; s < nodeCount - 1; s++) {
      for (let e = 0; e < 2; e++) {
        outlinePos[(2 * s + e) * 3] = pts[(s + e) * 2];
        outlinePos[(2 * s + e) * 3 + 1] = pts[(s + e) * 2 + 1];
      }
    }
    outlineAttr.needsUpdate = true;
    outlineGeo.setDrawRange(0, 2 * (nodeCount - 1));
  };

  /** Draw the path up to fraction k and leave the head at its tip. */
  const writeLit = (k: number): void => {
    const d = k * pathLen;
    for (let s = 0; s < MAX_SEGS; s++) {
      const bar = bars[s];
      const from = s === 0 ? 0 : segEnd[s - 1];
      bar.visible = s < nodeCount - 1 && d > from;
      if (!bar.visible) continue;
      const u = unit((d - from) / Math.max(1e-6, segEnd[s] - from));
      const ax = pts[s * 2];
      const ay = pts[s * 2 + 1];
      const dx = (pts[(s + 1) * 2] - ax) * u;
      const dy = (pts[(s + 1) * 2 + 1] - ay) * u;
      bar.position.set(ax + dx / 2, ay + dy / 2, 0);
      bar.rotation.z = Math.atan2(dy, dx);
      bar.scale.set(Math.hypot(dx, dy), V.linePx, 1);
      head.position.set(ax + dx, ay + dy, 0);
    }
  };

  const resetPath = (): void => {
    for (const fx of stepFx) {
      fx.t = -1;
      fx.ring.visible = false;
    }
    focusIdx = -1;
    lit = 0;
    target = 0;
    nodeVal.fill(0);
    nodeVel.fill(0);
    nodeAge.fill(0);
    nodeOn.fill(0);
    for (const bar of bars) bar.visible = false;
  };

  const events: DanceEvents = {
    onStart: (id) => {
      active = true;
      fireOn = false;
      fireRinging = false;
      ring.visible = false;
      sigilBase = 1;
      layout(id);
      resetPath();
      focusIdx = 0;
      vis = 0;
      pulseT = 0;
      tips.start(id);
    },

    onStep: (_step, index) => {
      if (!active || !skill) return;
      target = (index + 1) / T.skills[skill].steps.length;
      const bead = nodeCount + index;
      emit(pts[bead * 2], pts[bead * 2 + 1], V.sparkBurstNode, GOLD);
      // Shockwave ring off the rune just danced; the focus moves to the next one.
      const fx = stepFx[stepNext];
      stepNext = (stepNext + 1) % stepFx.length;
      fx.t = 0;
      fx.ring.position.set(pts[bead * 2], pts[bead * 2 + 1], 0);
      fx.ring.visible = true;
      focusIdx = index + 1;
      flashPeak = V.stepBloom;
      flashDur = V.stepFlashSec;
      flashT = flashDur;
      pulseT = V.pulseSec;
      tips.step(index + 1);
    },

    onMiss: () => {
      // Fracture: the lit path becomes a fading ghost, its stars throw embers, and the dance starts over.
      for (let i = 0; i < count; i++) {
        if (lit > 0 && at[i] <= lit) emit(pts[i * 2], pts[i * 2 + 1], V.sparkBurstNode, EMBER);
      }
      ghost.forEach((g, i) => {
        g.visible = bars[i].visible;
        g.position.copy(bars[i].position);
        g.rotation.copy(bars[i].rotation);
        g.scale.copy(bars[i].scale);
      });
      ghostT = V.failSec;
      flashPeak = V.failBloom;
      flashDur = V.failSec;
      flashT = flashDur;
      resetPath();
      tips.miss();
    },

    onComplete: () => {
      active = false;
      target = 1;
      fireOn = true;
      fireT = 0;
      fireRinging = false;
      flashPeak = V.completeBloom;
      flashDur = V.fireRingSec;
      flashT = flashDur;
      focusIdx = -1;
      tips.end();
    },

    onCancel: () => {
      // Left, knocked down or blurred: fade out, no bang.
      active = false;
      focusIdx = -1;
      tips.end();
    },
  };

  const update = (dt: number): void => {
    time += dt;
    tips.update(dt);

    // Opacity: fades in on start, out on cancel or after the fire ring.
    const want = active || fireOn ? 1 : 0;
    const step = dt / V.segmentSec;
    vis = vis < want ? Math.min(want, vis + step) : Math.max(want, vis - step);

    // Fire: collapse toward the hand, then the ring and its burst.
    let lightFire = 0;
    if (fireOn) {
      fireT += dt;
      // The completed sigil holds lit and breathing for completeHoldSec; the skill has already fired.
      const hold = fireT - V.completeHoldSec;
      if (hold < 0) {
        sigilBase = 1;
        lightFire = 1;
      } else if (hold < V.fireCollapseSec) {
        const k = hold / V.fireCollapseSec;
        sigilBase = 1 - k;
        lightFire = 1 - k;
      } else {
        if (!fireRinging) {
          fireRinging = true;
          sigilBase = 0;
          emit(0, 0, V.sparkBurstFire, WHITE);
          ring.visible = true;
        }
        const rk = (hold - V.fireCollapseSec) / V.fireRingSec;
        if (rk >= 1) {
          fireOn = false;
          ring.visible = false;
        } else {
          ring.scale.setScalar(FIRE_RING_PX * rk);
          ringMat.opacity = 1 - rk;
        }
      }
    }

    // Pulse: each lit node kicks the sigil's scale for pulseSec, on top of the collapse base.
    if (pulseT > 0) pulseT = Math.max(0, pulseT - dt);
    sigil.scale.setScalar(sigilBase * (1 + V.pulseAmp * (pulseT / V.pulseSec)));

    // Fail: the ghost fades and the sigil shakes (sigil group only, not the camera).
    if (ghostT > 0) {
      ghostT = Math.max(0, ghostT - dt);
      if (ghostT === 0) for (const g of ghost) g.visible = false;
    }
    const shake = (ghostT / V.failSec) * V.failShakePx;
    sigil.position.set((Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake, 0);

    // The path grows toward the danced fraction, one step's worth per segmentSec.
    const growing = lit < target;
    if (growing && skill) {
      lit = Math.min(target, lit + dt / (V.segmentSec * T.skills[skill].steps.length));
      writeLit(lit);
    }
    head.visible = growing && vis > 0;
    head.scale.setScalar(2 * V.haloPx);
    headMat.opacity = vis;

    // Star springs, sub-stepped: a star overshoots as the path reaches it, then settles to 1.
    const breath = fireOn ? 1 + V.breatheAmp * Math.sin(TAU * V.breatheHz * time) : 1;
    for (let i = 0; i < NODES; i++) {
      const sprite = nodeSprites[i];
      sprite.visible = i < count && vis > 0;
      if (!sprite.visible) continue;
      const on = lit > 0 && at[i] <= lit + 1e-6;
      if (on) {
        // First frame lit: restart the age so the star overshoots as it lights.
        if (!nodeOn[i]) {
          nodeOn[i] = 1;
          nodeAge[i] = 0;
        }
        nodeAge[i] += dt;
        const goal = nodeAge[i] < V.segmentSec ? V.nodeOvershoot : 1;
        let left = dt;
        while (left > 0) {
          const h = Math.min(SUB_DT, left);
          nodeVel[i] += ((goal - nodeVal[i]) * V.nodeK - nodeVel[i] * V.nodeDamp) * h;
          nodeVal[i] += nodeVel[i] * h;
          left -= h;
        }
      }
      const size = V.haloPx * (i < nodeCount ? 1 : BEAD_SCALE);
      const v = Math.max(0, nodeVal[i]);
      sprite.position.set(pts[i * 2], pts[i * 2 + 1], 0);
      // Unlit: a small dim star, so the shape and the steps left are readable.
      const wave = 0.5 + 0.5 * Math.sin(TAU * V.futureShimmerHz * time + i * 1.7);
      // Unlit (future) runes breathe in size and brightness, out of step with each other.
      sprite.scale.setScalar(on ? 2 * size * v * breath : size * (1 + V.futureShimmerAmp * wave));
      nodeMats[i].opacity = (on ? unit(v) : V.ghostAlpha * (1 - V.futureShimmerAmp * (1 - wave))) * vis;
    }

    // Focus: pulse on the next rune to dance.
    const fi = nodeCount + focusIdx;
    const stepCount = skill ? T.skills[skill].steps.length : 0;
    focus.visible = focusRing.visible = focusIdx >= 0 && focusIdx < stepCount && vis > 0;
    if (focus.visible) {
      const fx = pts[fi * 2];
      const fy = pts[fi * 2 + 1];
      const pulse = 0.5 + 0.5 * Math.sin(TAU * V.focusPulseHz * time);
      focus.position.set(fx, fy, 0);
      focus.scale.setScalar(V.focusHaloPx * (1 + V.focusPulseAmp * pulse));
      focusMat.opacity = vis * (0.5 + 0.5 * pulse);
      focusRing.position.set(fx, fy, 0);
      focusRing.scale.setScalar(V.focusRingPx * (1 + 0.5 * V.focusPulseAmp * pulse));
      focusRingMat.opacity = vis * (1 - 0.5 * pulse);
    }
    outlineMat.opacity = V.ghostAlpha * vis;
    lineMat.opacity = vis;
    ghostMat.opacity = ghostT > 0 ? ghostT / V.failSec : 0;

    // Step effects: the shockwave ring grows and fades.
    for (const fx of stepFx) {
      if (fx.t < 0) continue;
      fx.t += dt;
      const rk = fx.t / V.stepRingSec;
      if (rk >= 1) {
        fx.t = -1;
        fx.ring.visible = false;
        continue;
      }
      fx.ring.visible = true;
      fx.ringMat.opacity = (1 - rk) * vis;
      fx.ring.scale.setScalar(V.stepRingPx * (1 - (1 - rk) ** 3));
    }

    // Sparks: integrate, drop the dead, write the rest compacted into the draw buffers.
    let cnt = 0;
    for (let j = 0; j < SP; j++) {
      if (spLife[j] <= 0) continue;
      spLife[j] -= dt;
      if (spLife[j] <= 0) continue;
      spVY[j] -= V.sparkGravityPx * dt;
      spX[j] += spVX[j] * dt;
      spY[j] += spVY[j] * dt;
      const f = spLife[j] / spMax[j];
      spPos[cnt * 3] = spX[j];
      spPos[cnt * 3 + 1] = spY[j];
      spPos[cnt * 3 + 2] = 0;
      spCol[cnt * 3] = spR[j] * f;
      spCol[cnt * 3 + 1] = spG[j] * f;
      spCol[cnt * 3 + 2] = spB[j] * f;
      cnt++;
    }
    spPosAttr.needsUpdate = true;
    spColAttr.needsUpdate = true;
    spGeo.setDrawRange(0, cnt);
    sparks.visible = cnt > 0;

    // Bloom pulse: sent only when it changes, so the revenge burst's own pulse is not stomped every frame.
    if (flashT > 0) flashT = Math.max(0, flashT - dt);
    const flashK = flashT > 0 ? flashT / flashDur : 0;
    const bloom = flashK * flashPeak;
    if (bloom !== lastBloom) {
      composer.setBloomPulse('dance', bloom);
      lastBloom = bloom;
    }

    // Placement, billboard, scale, light.
    const live = vis > 0 || ghostT > 0 || cnt > 0 || fireOn;
    if (live) {
      const h = heroPosition();
      anchor.set(h.x, h.y + HEAD_M, h.z);
      root.position.copy(anchor);
      root.quaternion.copy(camera.quaternion);
      root.scale.setScalar(pxScale());
    }
    root.visible = live;
    light.position.copy(anchor);
    light.intensity = V.handLightIntensity * unit(lit * vis + flashK + lightFire);
    light.distance = V.handLightDistM;
  };

  return {
    events,
    update,
    dispose() {
      tips.dispose();
      composer.setBloomPulse('dance', 0);
      scene.remove(light);
      root.removeFromParent();
      barGeo.dispose();
      lineMat.dispose();
      outlineGeo.dispose();
      outlineMat.dispose();
      ghostMat.dispose();
      for (const m of nodeMats) m.dispose();
      headMat.dispose();
      focusMat.dispose();
      focusRingMat.dispose();
      for (const fx of stepFx) fx.ringMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      spGeo.dispose();
      spMat.dispose();
    },
  };
}

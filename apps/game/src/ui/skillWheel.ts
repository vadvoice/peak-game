/**
 * Skill wheel: hold the key to open, flick to a slice, release to commit, then trace that
 * skill's constellation before its timer runs out. Runs inside the game loop: never pauses.
 * One overlay canvas, created on first use and hidden while idle. Design: docs/systems/skill-wheel.md.
 *
 * Feel (all tunables in SKILL_WHEEL_TUNING): the wheel grows in with an overshoot; the drawn cursor is a
 * heavy spring behind the real pointer; a snapped node is kicked and wobbles back (jelly); sparks fall
 * under gravity; a complete trace blooms a ring; a miss drops the constellation and sheds embers.
 * The logic (snap, timer, clamp) always uses the real cursor, so the weight is visual only.
 */

import { SKILL_WHEEL_TUNING as T, type SkillWheelId } from '@peak/game-config';
import type { InputActions } from '../input/actions';
import { createWheelGlow } from './skillWheelGlow';
import {
  clampRadius,
  createGum,
  createSparkPool,
  easeOutBack,
  gumTarget,
  sliceAngle,
  sliceIndexAt,
  stepGum,
  segmentNear,
  type Gum,
} from './skillWheelMath';

export type SkillWheel = {
  /** Call once per frame with the frame dt (s). Reads input, advances the wheel, draws the overlay. */
  update: (dt: number) => void;
  /** Current phase, for DEV read-outs and scripts. */
  phase: () => Phase;
  dispose: () => void;
};

type WheelInput = Pick<
  InputActions,
  'skillKeyHeld' | 'consumeBlur' | 'pointerLockedActive' | 'pointerClient' | 'takePointerDelta' | 'setSkillWheelBusy'
>;

type Pt = { x: number; y: number };
export type Phase = 'idle' | 'select' | 'trace';

const TAU = Math.PI * 2;
const GOLD = '#e7be6f';
const ACCENT = '#ffb547';
const PARCH = '#fbe3bf';
const EMBER = '#d9582b';
const TEAL = '#3fa98a';
const TEAL_DEEP = '#1d4640';
const FONT = "'Arsenal SC', Georgia, serif";
const FONT_PX = 15;
/** Springs are stepped in fixed sub-steps: stiff springs go unstable at large dt. */
const SUB_DT = 1 / 120;

/** Step a spring toward (tx, ty) in fixed sub-steps, so a long frame cannot blow it up. */
function springStep(g: Gum, tx: number, ty: number, dt: number, k: number, damp: number): void {
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(SUB_DT, left);
    stepGum(g, tx, ty, h, k, damp);
    left -= h;
  }
}

export function createSkillWheel(opts: {
  parent: HTMLElement;
  input: WheelInput;
  canOpen: () => boolean;
  onActivate: (id: SkillWheelId) => void;
}): SkillWheel {
  const { input } = opts;
  const order = T.order;
  const count = order.length;
  const sector = TAU / count;

  const canvas = document.createElement('canvas');
  canvas.id = 'skill-wheel';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: '13',
    display: 'none',
  });
  opts.parent.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('skill wheel: 2d canvas unavailable');

  const sparks = createSparkPool(T.particles.max);
  // Sparks are drawn by three.js (additive points) on their own overlay canvas.
  const glow = createWheelGlow(opts.parent, T.particles.max);
  const tmp: Pt = { x: 0, y: 0 };
  const gum: Gum = createGum();
  /** Drawn cursor: absolute position, springs toward the real cursor (weight). */
  const lag: Gum = createGum();

  let phase: Phase = 'idle';
  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let cx = 0;
  let cy = 0;
  let cursorX = 0;
  let cursorY = 0;
  let hover = -1;
  let skill: SkillWheelId | null = null;
  let nodes: Pt[] = [];
  /** Per-node jelly springs (offsets from rest). Index matches nodes. */
  let jelly: Gum[] = [];
  /** Miss: the dropped constellation, one spring-less falling body per node. */
  let falls: Gum[] = [];
  let next = 0;
  let timeLeft = 0;
  let flashIdx = -1;
  let flashT = 0;
  let fallT = 0;
  let bloomT = 0;
  let bannerT = 0;
  let bannerText = '';
  let bannerColor = PARCH;
  let openT = 1;
  let time = 0;
  let visible = false;

  const fieldPx = (): number => Math.min(vw, vh) * T.trace.fieldFrac;

  const resize = (): void => {
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    glow.resize(vw, vh, dpr);
  };

  const setBusy = (busy: boolean): void => input.setSkillWheelBusy(busy);

  const open = (): void => {
    resize();
    // Unlocked: the wheel opens under the real pointer, so the rim clamp points where the mouse is.
    const p = input.pointerLockedActive ? null : input.pointerClient();
    const onScreen = p !== null && (p.x !== 0 || p.y !== 0);
    cx = onScreen ? Math.min(vw, Math.max(0, p.x)) : vw / 2;
    cy = onScreen ? Math.min(vh, Math.max(0, p.y)) : vh / 2;
    cursorX = cx;
    cursorY = cy;
    lag.ox = cx;
    lag.oy = cy;
    lag.vx = lag.vy = 0;
    hover = -1;
    openT = 0;
    phase = 'select';
    setBusy(true);
  };

  const endTrace = (): void => {
    phase = 'idle';
    skill = null;
    nodes = [];
    jelly = [];
    setBusy(false);
  };

  const startTrace = (id: SkillWheelId): void => {
    const s = T.skills[id];
    const list: readonly (readonly [number, number])[] = s.nodes;
    const f = fieldPx();
    nodes = list.map(([nx, ny]) => ({ x: cx + nx * f, y: cy + ny * f }));
    jelly = nodes.map(() => createGum());
    skill = id;
    next = 0;
    timeLeft = s.traceSec;
    flashIdx = -1;
    flashT = 0;
    gum.ox = gum.oy = gum.vx = gum.vy = 0;
    phase = 'trace';
    setBusy(true);
  };

  const snap = (node: Pt): void => {
    sparks.emit(node.x, node.y, T.particles.snapBurst, T.particles.speedPx, T.particles.lifeSec);
    // Kick the node away from the hub; the jelly spring brings it back with a wobble.
    const j = jelly[next];
    const d = Math.hypot(node.x - cx, node.y - cy) || 1;
    j.vx += ((node.x - cx) / d) * T.jelly.kickPx;
    j.vy += ((node.y - cy) / d) * T.jelly.kickPx;
    flashIdx = next;
    flashT = T.trace.flashSec;
    next++;
    gum.ox = gum.oy = gum.vx = gum.vy = 0;
  };

  const complete = (id: SkillWheelId): void => {
    sparks.emit(cx, cy, T.particles.activateBurst, T.particles.speedPx * 1.4, T.particles.lifeSec * 1.2);
    bannerText = T.skills[id].label;
    bannerColor = ACCENT;
    bannerT = 0.9;
    bloomT = T.bloom.sec;
    endTrace();
    opts.onActivate(id);
  };

  const fail = (): void => {
    bannerText = 'MISSED';
    bannerColor = EMBER;
    bannerT = 0.6;
    // The constellation drops: each node flies out a little, then falls under gravity and sheds embers.
    falls = nodes.map((p, i) => {
      const d = Math.hypot(p.x - cx, p.y - cy) || 1;
      const kick = i < next ? T.miss.kickPx * 0.6 : T.miss.kickPx;
      const f = { ox: p.x, oy: p.y, vx: ((p.x - cx) / d) * kick, vy: ((p.y - cy) / d) * kick };
      sparks.emit(p.x, p.y, 3, T.particles.speedPx * 0.6, T.particles.lifeSec);
      return f;
    });
    fallT = T.miss.sec;
    endTrace();
  };

  /** Read the cursor: locked pointer moves a virtual cursor by its deltas; unlocked uses the real one. */
  const readCursor = (): void => {
    if (input.pointerLockedActive) {
      const d = input.takePointerDelta();
      cursorX += d.x;
      cursorY += d.y;
    } else {
      input.takePointerDelta();
      const p = input.pointerClient();
      cursorX = p.x;
      cursorY = p.y;
    }
  };

  const update = (dt: number): void => {
    time += dt;
    bannerT = Math.max(0, bannerT - dt);
    flashT = Math.max(0, flashT - dt);
    fallT = Math.max(0, fallT - dt);
    bloomT = Math.max(0, bloomT - dt);
    openT = Math.min(1, openT + dt / T.open.sec);
    if (window.innerWidth !== vw || window.innerHeight !== vh) resize();
    const blurred = input.consumeBlur();

    if (phase === 'idle') {
      input.takePointerDelta();
      if (input.skillKeyHeld() && opts.canOpen() && !blurred) open();
    } else if (phase === 'select') {
      readCursor();
      if (blurred) {
        endTrace();
      } else if (!input.skillKeyHeld()) {
        const idx = sliceIndexAt(cursorX - cx, cursorY - cy, count, T.wheel.deadzonePx);
        if (idx >= 0) startTrace(order[idx]);
        else endTrace();
      } else {
        const c = clampRadius(cursorX - cx, cursorY - cy, T.wheel.ringPx);
        cursorX = cx + c.x;
        cursorY = cy + c.y;
        hover = sliceIndexAt(c.x, c.y, count, T.wheel.deadzonePx);
      }
    } else if (phase === 'trace' && skill) {
      const fromX = cursorX;
      const fromY = cursorY;
      readCursor();
      cursorX = Math.min(vw, Math.max(0, cursorX));
      cursorY = Math.min(vh, Math.max(0, cursorY));
      timeLeft -= dt;
      if (blurred) {
        endTrace();
      } else if (timeLeft <= 0) {
        fail();
      } else {
        const node = nodes[next];
        gumTarget(cursorX, cursorY, node.x, node.y, T.trace.stretchGain, T.trace.stretchMaxPx, tmp);
        // Viscosity: the more the gum is stretched, the thicker it is, so it resists and settles slowly.
        const stretch = Math.min(1, Math.hypot(gum.ox, gum.oy) / T.trace.stretchMaxPx);
        const damp = T.trace.springDamp * (1 + T.viscosity.stretchThick * stretch);
        springStep(gum, tmp.x, tmp.y, dt, T.trace.springK, damp);
        if (segmentNear(fromX, fromY, cursorX, cursorY, node.x, node.y, T.trace.snapPx)) {
          snap(node);
          if (next >= nodes.length) complete(skill);
        }
      }
    }

    // Weight: the drawn cursor trails the real one on a heavy, viscous spring.
    springStep(lag, cursorX, cursorY, dt, T.weight.cursorK, T.weight.cursorDamp);
    for (const j of jelly) springStep(j, 0, 0, dt, T.jelly.k, T.jelly.damp);
    for (const f of falls) {
      f.vy += T.particles.gravityPx * dt;
      f.ox += f.vx * dt;
      f.oy += f.vy * dt;
    }
    if (fallT <= 0) falls = [];
    sparks.update(dt, T.particles.gravityPx);

    const need = phase !== 'idle' || sparks.alive() > 0 || bannerT > 0 || fallT > 0 || bloomT > 0;
    if (need) {
      if (!visible) {
        canvas.style.display = 'block';
        visible = true;
      }
      draw();
    } else if (visible) {
      canvas.style.display = 'none';
      glow.show(false);
      visible = false;
    }
  };

  const draw = (): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    if (phase === 'select') {
      // Grow-in: the wheel scales up from the hub with a small overshoot.
      const s = Math.max(0, easeOutBack(openT));
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.translate(-cx, -cy);
      drawWheel();
      ctx.restore();
    } else if (phase === 'trace') {
      drawTrace();
    }
    if (bloomT > 0) drawBloom();
    if (fallT > 0) drawFalls();
    if (phase !== 'idle') drawCursor();
    if (sparks.alive() > 0) {
      glow.show(true);
      glow.render(sparks, fallT > 0 ? EMBER : '#fff8e8');
    } else {
      glow.show(false);
    }
    if (bannerT > 0) drawBanner();
  };

  const drawWheel = (): void => {
    const R = T.wheel.ringPx;
    for (let i = 0; i < count; i++) {
      const a0 = sliceAngle(i, count) - sector / 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a0 + sector);
      ctx.closePath();
      ctx.fillStyle = i === hover ? 'rgba(255, 181, 71, 0.28)' : 'rgba(18, 16, 26, 0.62)';
      ctx.fill();
    }
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    for (let i = 0; i < count; i++) {
      const a = sliceAngle(i, count) - sector / 2 - Math.PI / 2;
      ctx.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();

    for (let i = 0; i < count; i++) {
      const id = order[i];
      const mid = sliceAngle(i, count);
      const sx = Math.sin(mid);
      const sy = -Math.cos(mid);
      const hot = i === hover;
      // The hovered constellation swells a little (weight), the rest sit still.
      const scale = hot ? 24 + 3 * Math.sin(time * 6) : 22;
      drawConstellation(cx + sx * R * 0.56, cy + sy * R * 0.56, scale, T.skills[id].nodes, hot ? 0.95 : 0.5);
      ctx.font = `${FONT_PX}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hot ? ACCENT : PARCH;
      ctx.fillText(T.skills[id].label, cx + sx * R * 0.86, cy + sy * R * 0.86);
    }

    drawHub(T.wheel.deadzonePx);
  };

  /** Faceted teal planet at the hub with a white orbit arc, as in the galaxy reference. */
  const drawHub = (r: number): void => {
    ctx.fillStyle = TEAL_DEEP;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.9, 0, TAU);
    ctx.fill();
    const shades = [TEAL, '#2e8c72', '#27705d', '#34a085', '#2a7c66', '#1f5c4d'];
    for (let i = 0; i < shades.length; i++) {
      const a0 = (i / shades.length) * TAU + 0.2;
      const a1 = ((i + 1) / shades.length) * TAU + 0.2;
      ctx.fillStyle = shades[i];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * r * 0.9, cy + Math.sin(a0) * r * 0.9);
      ctx.lineTo(cx + Math.cos(a1) * r * 0.9, cy + Math.sin(a1) * r * 0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.15, -0.6, 2.2);
    ctx.stroke();
  };

  const drawConstellation = (
    ox: number,
    oy: number,
    scale: number,
    list: readonly (readonly [number, number])[],
    alpha: number,
  ): void => {
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.5})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    list.forEach(([nx, ny], i) => {
      const x = ox + nx * scale;
      const y = oy + ny * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    for (const [nx, ny] of list) {
      ctx.beginPath();
      ctx.arc(ox + nx * scale, oy + ny * scale, 2.2, 0, TAU);
      ctx.fill();
    }
  };

  const drawTrace = (): void => {
    if (!skill) return;
    const f = fieldPx();
    const frac = Math.max(0, Math.min(1, timeLeft / T.skills[skill].traceSec));
    // The timer ring turns amber then red as it runs out.
    const low = 1 - frac;
    ctx.strokeStyle = `rgba(${Math.round(231 + 24 * low)}, ${Math.round(190 - 100 * low)}, ${Math.round(111 - 60 * low)}, 0.6)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, f * 1.35, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
    ctx.stroke();

    // Traced path so far: bright white segments between reached nodes.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 1; i < next; i++) {
      const a = nodePos(i - 1);
      const b = nodePos(i);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // Gum: the next node is pulled toward the cursor from the last reached node (or the hub).
    if (next < nodes.length) {
      const rest = nodes[next];
      const anchor: Pt = next > 0 ? nodePos(next - 1) : { x: cx, y: cy };
      const tx = rest.x + gum.ox;
      const ty = rest.y + gum.oy;
      const stretch = Math.hypot(gum.ox, gum.oy);
      const mx = (anchor.x + tx) / 2;
      const my = (anchor.y + ty) / 2;
      const len = Math.hypot(tx - anchor.x, ty - anchor.y) || 1;
      const wobble = stretch * 0.15;
      ctx.strokeStyle = TEAL;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.quadraticCurveTo(
        mx - ((ty - anchor.y) / len) * wobble,
        my + ((tx - anchor.x) / len) * wobble,
        tx,
        ty,
      );
      ctx.stroke();
    }

    // Nodes: reached (bright), next (pulled, pulsing ring), upcoming (dim).
    for (let i = 0; i < nodes.length; i++) {
      const p = nodePos(i);
      if (i < next) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, TAU);
        ctx.fill();
        if (i === flashIdx && flashT > 0) {
          // Snap flash: a ring that grows and fades as the jelly settles.
          const k = 1 - flashT / T.trace.flashSec;
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = GOLD;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 6 + k * 18, 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      } else if (i === next) {
        const pulse = 2 * Math.sin(time * 8);
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(nodes[i].x + gum.ox, nodes[i].y + gum.oy, 12 + pulse, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(nodes[i].x + gum.ox, nodes[i].y + gum.oy, 7, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, TAU);
        ctx.fill();
      }
    }
  };

  /** Displayed position of node i: reached nodes ride their jelly spring after a snap. */
  const nodePos = (i: number): Pt => {
    const p = nodes[i];
    const j = jelly[i];
    if (!j) return p;
    return { x: p.x + j.ox, y: p.y + j.oy };
  };

  /** Success bloom: a ring grows from the hub and fades. */
  const drawBloom = (): void => {
    const k = 1 - bloomT / T.bloom.sec;
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 3 * (1 - k) + 1;
    ctx.beginPath();
    ctx.arc(cx, cy, T.bloom.maxPx * (1 - Math.pow(1 - k, 3)), 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  /** Miss: the dropped constellation, fading as it falls. */
  const drawFalls = (): void => {
    const a = Math.max(0, fallT / T.miss.sec);
    ctx.globalAlpha = a;
    ctx.strokeStyle = 'rgba(217, 88, 43, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    falls.forEach((f, i) => {
      if (i === 0) ctx.moveTo(f.ox, f.oy);
      else ctx.lineTo(f.ox, f.oy);
    });
    ctx.stroke();
    ctx.fillStyle = EMBER;
    for (const f of falls) {
      ctx.beginPath();
      ctx.arc(f.ox, f.oy, 4, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const drawCursor = (): void => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(lag.ox, lag.oy, 3, 0, TAU);
    ctx.fill();
  };

  const drawBanner = (): void => {
    ctx.globalAlpha = Math.min(1, bannerT * 3);
    ctx.font = `22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = bannerColor;
    ctx.fillText(bannerText, cx, Math.min(vh - 40, cy + fieldPx() * 1.5));
    ctx.globalAlpha = 1;
  };

  return {
    update,
    phase: () => phase,
    dispose() {
      glow.dispose();
      canvas.remove();
    },
  };
}

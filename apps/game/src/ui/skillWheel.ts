/**
 * Command wheel: hold Tab to open the ring, flick to a slice (or press its digit), release to commit.
 * Slices are the squad orders (Form Up, Hold, Charge) and the skills. An order fires at once; a skill
 * starts its ritual dance (skillDance.ts). A slice that is not ready (cooldown, no squad) refuses the pick.
 * Releasing over the hub picks nothing. Never pauses. One overlay canvas, hidden while idle.
 * Design: docs/systems/skill-wheel.md.
 */

import {
  SKILL_WHEEL_TUNING as T,
  type SkillWheelId,
  type WheelSliceId,
} from '@peak/game-config';
import type { InputActions } from '../input/actions';
import { playWheelOpen, playWheelPick, playWheelTick } from '../audio/danceSfx';
import { ORDER_SLOTS, type RefuseReason } from './commandSlots';
import { clampRadius, createGum, easeOutBack, easeOutCubic, sliceAngle, sliceIndexAt, stepGum, type Gum } from './skillWheelMath';

export type SkillWheel = {
  /** Call once per frame with the frame dt (s). */
  update: (dt: number) => void;
  phase: () => Phase;
  dispose: () => void;
};

type WheelInput = Pick<
  InputActions,
  | 'wheelKeyHeld'
  | 'consumeBlur'
  | 'pointerLockedActive'
  | 'pointerClient'
  | 'takePointerDelta'
  | 'setWheelBusy'
  | 'consumeWheelDigit'
  | 'requestOrder'
>;

/** select: the ring follows the cursor. pick: the chosen slice jellies, then the ring closes. */
export type Phase = 'idle' | 'select' | 'pick';

const TAU = Math.PI * 2;
/** Game palette: ink, engraved gold, parchment, and the ember accent used for the sun emblem. */
const INK = 'rgba(14, 12, 20, 0.78)';
const INK_HOVER = 'rgba(231, 190, 111, 0.2)';
const INK_PICK = 'rgba(255, 181, 71, 0.38)';
/** Liquid fill (experiment): ember at rest, brighter when hovered or picked. */
const LIQUID = 'rgba(217, 88, 43, 0.42)';
const LIQUID_HOT = 'rgba(255, 181, 71, 0.55)';
const GOLD = '#e7be6f';
const ACCENT = '#ffb547';
const PARCH = '#fbe3bf';
const EMBER = '#d9582b';
const FONT = "'Arsenal SC', Georgia, serif";
/** Springs are stepped in fixed sub-steps: stiff springs go unstable at large dt. */
const SUB_DT = 1 / 120;
const WOBBLE_STEPS = 12;

/** Step a spring toward (tx, ty) in fixed sub-steps, so a long frame cannot blow it up. */
function springStep(g: Gum, tx: number, ty: number, dt: number, k: number, damp: number): void {
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(SUB_DT, left);
    stepGum(g, tx, ty, h, k, damp);
    left -= h;
  }
}

const isSkill = (id: WheelSliceId): id is SkillWheelId => id in T.skills;

export function createSkillWheel(opts: {
  parent: HTMLElement;
  input: WheelInput;
  canOpen: () => boolean;
  onOpen: () => void;
  /** Ready fraction per slice, 0..1 (1 = ready). Drives the liquid level. */
  readiness: (id: WheelSliceId) => number;
  /** False: the slice is greyed out and cannot be picked (orders with no squad). */
  enabled: (id: WheelSliceId) => boolean;
  /** A pick that was refused. The ring closes with no pick; callers say why. */
  onRefuse: (id: WheelSliceId, reason: RefuseReason) => void;
  /** A skill slice was picked: start its ritual dance. Orders go straight to the input. */
  onSkill: (id: SkillWheelId) => void;
}): SkillWheel {
  const { input } = opts;
  const slices: readonly WheelSliceId[] = T.slices;
  const count = slices.length;
  const sector = TAU / count;
  const orderIcons = new Map(
    ORDER_SLOTS.map((o) => {
      const img = new Image();
      img.src = o.icon;
      return [o.id, { img, label: o.label }] as const;
    }),
  );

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

  /** Drawn cursor: springs toward the real one (weight). */
  const lag: Gum = createGum();

  let phase: Phase = 'idle';
  /** Pointer-lock state when the ring opened; a change mid-select closes it (the cursor would jump). */
  let openedLocked = false;
  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let cx = 0;
  let cy = 0;
  let cursorX = 0;
  let cursorY = 0;
  let hover = -1;
  /** Eased hover per slice (0..1): drives the lift and glow. Preallocated. */
  const hoverK = new Float32Array(count);
  /** Eased liquid level per slice (0..1, 1 = ready). Preallocated. */
  const level = new Float32Array(count);
  let picked = -1;
  let pickT = 0;
  let openT = 1;
  let time = 0;

  const resize = (): void => {
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
  };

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
    hoverK.fill(0);
    // Liquid starts at its real level, so the fill does not drain in from empty each time.
    for (let i = 0; i < count; i++) level[i] = opts.readiness(slices[i]);
    picked = -1;
    openT = 0;
    openedLocked = input.pointerLockedActive;
    phase = 'select';
    input.setWheelBusy(true);
    canvas.style.display = 'block';
    playWheelOpen();
    opts.onOpen();
  };

  const close = (): void => {
    phase = 'idle';
    input.setWheelBusy(false);
    canvas.style.display = 'none';
  };

  /** Commit slice idx: fire it if it is ready, else refuse and close. False when idx is not a slice. */
  const commit = (idx: number): boolean => {
    if (idx < 0 || idx >= count) return false;
    const id = slices[idx];
    if (opts.readiness(id) < 1 || !opts.enabled(id)) {
      opts.onRefuse(id, opts.readiness(id) < 1 ? 'cooling' : 'unavailable');
      close();
      return true;
    }
    // The chosen slice jellies; the ring closes when it settles.
    phase = 'pick';
    picked = idx;
    pickT = 0;
    input.setWheelBusy(false);
    playWheelPick();
    if (isSkill(id)) opts.onSkill(id);
    else input.requestOrder(id);
    return true;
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
    const held = input.wheelKeyHeld;
    // Drained every frame, so an old blur or digit cannot shut or pick the next ring.
    const blurred = input.consumeBlur();
    const digit = input.consumeWheelDigit();

    if (phase === 'idle') {
      input.takePointerDelta();
      if (held && !blurred && opts.canOpen()) {
        open();
        if (digit > 0) commit(digit - 1);
      }
      return;
    }
    time += dt;
    if (window.innerWidth !== vw || window.innerHeight !== vh) resize();
    if (phase === 'pick') {
      input.takePointerDelta();
      pickT += dt;
      if (pickT >= T.pick.sec) close();
      else draw();
      return;
    }
    openT = Math.min(1, openT + dt / T.open.sec);
    readCursor();
    if (blurred || !opts.canOpen() || input.pointerLockedActive !== openedLocked) return close();
    if (digit > 0 && commit(digit - 1)) return;
    if (!held) {
      const idx = sliceIndexAt(cursorX - cx, cursorY - cy, count, T.wheel.deadzonePx);
      if (idx < 0) return close();
      commit(idx);
      return;
    }
    const c = clampRadius(cursorX - cx, cursorY - cy, T.wheel.ringPx);
    cursorX = cx + c.x;
    cursorY = cy + c.y;
    const prevHover = hover;
    hover = sliceIndexAt(c.x, c.y, count, T.wheel.deadzonePx);
    if (hover !== prevHover && hover >= 0) playWheelTick();
    const ease = 1 - Math.exp(-T.wheel.hoverEase * dt);
    const levelEase = 1 - Math.exp(-T.liquid.levelEase * dt);
    for (let i = 0; i < count; i++) {
      hoverK[i] += ((i === hover ? 1 : 0) - hoverK[i]) * ease;
      level[i] += (opts.readiness(slices[i]) - level[i]) * levelEase;
    }
    springStep(lag, cursorX, cursorY, dt, T.weight.cursorK, T.weight.cursorDamp);
    draw();
  };

  /** Jelly for the chosen slice: a damped wobble of its radial stretch, 0 at rest. */
  const pickJelly = (): number => {
    const d = Math.max(0, pickT);
    return T.pick.stretch * Math.exp(-T.pick.decay * d) * Math.sin(TAU * T.pick.freqHz * d);
  };

  const draw = (): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    // Wind-up: the ring starts small, overshoots to full size, and its rotation settles to rest.
    const s = T.open.fromScale + (1 - T.open.fromScale) * easeOutBack(openT);
    const spin = T.open.spinRad * (1 - easeOutCubic(openT));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin);
    ctx.scale(Math.max(0, s), Math.max(0, s));
    ctx.translate(-cx, -cy);
    drawRing();
    ctx.restore();
    if (phase === 'select') {
      ctx.fillStyle = PARCH;
      ctx.beginPath();
      ctx.arc(lag.ox, lag.oy, 3, 0, TAU);
      ctx.fill();
    }
  };

  /** Stretch the canvas along the slice's radius (by j) and squash across it (by j/2), about the hub. */
  const jellyOn = (mid: number, j: number): void => {
    const th = mid - Math.PI / 2;
    ctx.translate(cx, cy);
    ctx.rotate(th);
    ctx.scale(1 + j, 1 - j * 0.5);
    ctx.rotate(-th);
    ctx.translate(-cx, -cy);
  };

  /** Wedge outline points for a slice: the wobbling rim (radius R + wave), from a0 to a0 + sector. */
  const rimPath = (a0: number, R: number, wobble: number): void => {
    for (let k = 0; k <= WOBBLE_STEPS; k++) {
      const th = a0 + (sector * k) / WOBBLE_STEPS;
      const r = R + wobble * Math.sin(5 * th + time * 6);
      const x = cx + Math.cos(th) * r;
      const y = cy + Math.sin(th) * r;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };

  const drawRing = (): void => {
    const R = T.wheel.ringPx;
    const L = T.liquid;
    const pickK = phase === 'pick' ? Math.min(1, pickT / T.pick.sec) : 0;
    const jelly = phase === 'pick' ? pickJelly() : 0;

    // Slices: ink wedges, the liquid fill rising to the slice's readiness, the hovered one lit gold, the picked one ember and jellied.
    for (let i = 0; i < count; i++) {
      const id = slices[i];
      const mid = sliceAngle(i, count);
      const a0 = mid - sector / 2 - Math.PI / 2;
      const isPick = i === picked;
      const glow = isPick ? 1 : hoverK[i];
      const lift = isPick ? 0 : glow * T.wheel.hoverLiftPx;
      const ox = cx + Math.sin(mid) * lift;
      const oy = cy - Math.cos(mid) * lift;
      const enabled = opts.enabled(id);
      ctx.save();
      if (isPick) jellyOn(mid, jelly);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.arc(ox, oy, R, a0, a0 + sector);
      ctx.closePath();
      ctx.globalAlpha = (phase === 'pick' && !isPick ? 1 - pickK * 0.85 : 1) * (enabled ? 1 : 0.4);
      ctx.fillStyle = isPick ? INK_PICK : i === hover ? INK_HOVER : INK;
      if (glow > 0.01) {
        ctx.shadowColor = ACCENT;
        ctx.shadowBlur = T.wheel.hoverGlowPx * glow;
      }
      ctx.fill();
      ctx.shadowBlur = 0;

      // Liquid: clipped to the wedge, its surface wobbling; the level is the slice's readiness.
      const fillR = R * Math.min(1, Math.max(0, level[i]));
      if (enabled && fillR > 1) {
        ctx.save();
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        for (let k = 0; k <= WOBBLE_STEPS; k++) {
          const th = a0 + (sector * k) / WOBBLE_STEPS;
          const r = Math.max(0, fillR + L.waveAmpPx * Math.sin(3 * th + TAU * L.waveHz * time));
          ctx.lineTo(ox + Math.cos(th) * r, oy + Math.sin(th) * r);
        }
        ctx.closePath();
        ctx.fillStyle = isPick || i === hover ? LIQUID_HOT : LIQUID;
        ctx.fill();
        ctx.restore();
      }

      ctx.strokeStyle = isPick || i === hover ? ACCENT : 'rgba(231, 190, 111, 0.45)';
      ctx.lineWidth = isPick || i === hover ? 2.5 : 1.5;
      if (i === hover && phase === 'select') {
        // The hovered rim wobbles like liquid under the surface.
        ctx.beginPath();
        rimPath(a0, R, L.rimWobblePx);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(ox, oy, R, a0, a0 + sector);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Engraved rim: a thick gold ring, a hairline outside it and small ticks between.
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(231, 190, 111, 0.6)';
    ctx.beginPath();
    ctx.arc(cx, cy, R + 7, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = GOLD;
    for (let t = 0; t < 36; t++) {
      const a = (t / 36) * TAU;
      const r0 = R + 7;
      const r1 = t % 3 === 0 ? R + 15 : R + 11;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    for (let i = 0; i < count; i++) {
      const id = slices[i];
      const mid = sliceAngle(i, count);
      const sx = Math.sin(mid);
      const sy = -Math.cos(mid);
      const isPick = i === picked;
      const hot = i === hover || isPick;
      const enabled = opts.enabled(id);
      const lift = isPick ? 0 : hoverK[i] * T.wheel.hoverLiftPx;
      const px = cx + sx * (R * 0.6 + lift);
      const py = cy + sy * (R * 0.6 + lift);
      const alpha = (phase === 'pick' && !isPick ? 1 - pickK * 0.85 : 1) * (enabled ? 1 : 0.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (isPick) jellyOn(mid, jelly);
      if (isSkill(id)) {
        const side = R * (hot ? 0.2 : 0.17);
        drawConstellation(px, py, side, T.skills[id].nodes, hot ? 1 : 0.6);
      } else {
        const icon = orderIcons.get(id);
        const side = R * (hot ? 0.3 : 0.26);
        if (icon?.img.complete && icon.img.naturalWidth > 0) {
          ctx.drawImage(icon.img, px - side / 2, py - side / 2, side, side);
        }
      }
      ctx.font = `${Math.round(R * 0.085)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = hot ? ACCENT : PARCH;
      const name = isSkill(id) ? T.skills[id].label : (orderIcons.get(id)?.label ?? id).toUpperCase();
      ctx.fillText(`${i + 1} ${name}`, cx + sx * R * 0.86, cy + sy * R * 0.86);
      ctx.restore();
    }

    drawHub(T.wheel.deadzonePx);
  };

  /** The hub: a dark disc whose rim wobbles like liquid, with an ember sun star, the Cossack emblem of the ring. */
  const drawHub = (r: number): void => {
    const L = T.liquid;
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * TAU;
      const rr = r + L.hubWobblePx * Math.sin(4 * a + time * 3);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const spin = time * 0.6;
    ctx.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = spin + (k / 16) * TAU;
      const rr = k % 2 === 0 ? r * 0.62 : r * 0.28;
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = EMBER;
    ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };

  const drawConstellation = (
    ox: number,
    oy: number,
    scale: number,
    list: readonly (readonly [number, number])[],
    alpha: number,
  ): void => {
    ctx.strokeStyle = `rgba(251, 227, 191, ${alpha * 0.55})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    list.forEach(([nx, ny], i) => {
      const x = ox + nx * scale;
      const y = oy + ny * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 248, 232, ${alpha})`;
    for (const [nx, ny] of list) {
      ctx.beginPath();
      ctx.arc(ox + nx * scale, oy + ny * scale, 2.6, 0, TAU);
      ctx.fill();
    }
  };

  return {
    update,
    phase: () => phase,
    dispose() {
      close();
      canvas.remove();
    },
  };
}

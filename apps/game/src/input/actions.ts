import { CONFIG, SKILL_WHEEL_TUNING, type SkillWheelId } from '@peak/game-config';

/** Action map: Move, Sprint, Jump, Look, Zoom, Attack (F / LMB), Orders, Dash. Skills (horn, Spirit of Revenge, beacon) come from the skill wheel. */

export type MoveAxes = { x: number; z: number };

function isShiftKey(code: string): boolean {
  return code === 'ShiftLeft' || code === 'ShiftRight';
}

export class InputActions {
  private readonly keys = new Set<string>();
  lookDeltaX = 0;
  lookDeltaY = 0;
  zoomDelta = 0;
  private pointerLocked = false;
  private shovePressed = false;
  private jumpPressed = false;
  private orderFollowPressed = false;
  private orderHoldPressed = false;
  private orderChargePressed = false;
  private orderClearPressed = false;
  private hornPressed = false;
  private helpBeaconPressed = false;
  private revengePressed = false;
  private interactPressed = false;
  private debugScaleRulerPressed = false;
  private debugPhysicsPressed = false;
  private debugTimeOfDayPressed = false;
  private restartPressed = false;
  private lastShiftUpTime = 0;
  private dashQueued = false;
  private dashQueuedAt = 0;
  /** Skill wheel is selecting or tracing: mouse drives the wheel, not the camera or melee. */
  private skillWheelBusy = false;
  private blurred = false;
  private pointerClientX = 0;
  private pointerClientY = 0;
  private pointerDx = 0;
  private pointerDy = 0;

  constructor(private readonly canvas: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('click', this.requestPointerLock);
    canvas.addEventListener('mousedown', this.onMouseDown);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('click', this.requestPointerLock);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('blur', this.onBlur);
  }

  /** Call once per frame after reading look/zoom. Jump/shove are edge-consumed. */
  endFrame(): void {
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.zoomDelta = 0;
  }

  getMove(): MoveAxes {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    const len = Math.hypot(x, z);
    if (len > 1e-6) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  get sprint(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  /** True while the game canvas holds pointer lock. */
  get pointerLockedActive(): boolean {
    return this.pointerLocked;
  }

  /** Last real pointer position in client px (used when the pointer is not locked). */
  pointerClient(): { x: number; y: number } {
    return { x: this.pointerClientX, y: this.pointerClientY };
  }

  /** Mouse movement since the last call (locked-pointer deltas). Always drain it once per frame. */
  takePointerDelta(): { x: number; y: number } {
    const d = { x: this.pointerDx, y: this.pointerDy };
    this.pointerDx = 0;
    this.pointerDy = 0;
    return d;
  }

  /** The skill wheel key is held. */
  skillKeyHeld(): boolean {
    return this.keys.has(SKILL_WHEEL_TUNING.key);
  }

  /** Window lost focus since the last call. */
  consumeBlur(): boolean {
    const b = this.blurred;
    this.blurred = false;
    return b;
  }

  /** While busy, the mouse does not look around and LMB does not swing. */
  setSkillWheelBusy(busy: boolean): void {
    this.skillWheelBusy = busy;
  }

  /** A skill was traced: raise the same edge flag its old key used. */
  activateSkill(id: SkillWheelId): void {
    if (id === 'horn') this.hornPressed = true;
    else if (id === 'revenge') this.revengePressed = true;
    else this.helpBeaconPressed = true;
  }

  /** Edge-triggered jump (Space down this frame). */
  consumeJump(): boolean {
    if (this.jumpPressed) {
      this.jumpPressed = false;
      return true;
    }
    return false;
  }

  /** True while Space is held — variable jump cut reads this after launch. */
  get jumpHeld(): boolean {
    return this.keys.has('Space');
  }

  /** Consumed once when LMB / F pressed this frame while locked (or F anytime). Starts a saber or kick string. */
  consumeShove(): boolean {
    if (this.shovePressed) {
      this.shovePressed = false;
      return true;
    }
    return false;
  }

  consumeOrderFollow(): boolean {
    if (this.orderFollowPressed) {
      this.orderFollowPressed = false;
      return true;
    }
    return false;
  }

  consumeOrderHold(): boolean {
    if (this.orderHoldPressed) {
      this.orderHoldPressed = false;
      return true;
    }
    return false;
  }

  consumeOrderCharge(): boolean {
    if (this.orderChargePressed) {
      this.orderChargePressed = false;
      return true;
    }
    return false;
  }

  /** Edge-triggered clear orders (Escape). */
  consumeOrderClear(): boolean {
    if (this.orderClearPressed) {
      this.orderClearPressed = false;
      return true;
    }
    return false;
  }

  /** Edge-triggered G: light a fihury beacon at the hero's feet. */
  consumeHelpBeacon(): boolean {
    if (this.helpBeaconPressed) {
      this.helpBeaconPressed = false;
      return true;
    }
    return false;
  }

  /** Edge-consumed: plant the saber, or recall it (chosen on the skill wheel). */
  consumeRevenge(): boolean {
    if (this.revengePressed) {
      this.revengePressed = false;
      return true;
    }
    return false;
  }

  consumeHorn(): boolean {
    if (this.hornPressed) {
      this.hornPressed = false;
      return true;
    }
    return false;
  }

  /**
   * Opening camp sit: first move / dash / jump / melee / E / order / horn.
   * Peeks without consuming so the same press still fires after stand-up.
   */
  hasCampSitWake(): boolean {
    const move = this.getMove();
    if (move.x * move.x + move.z * move.z > 1e-6) return true;
    return (
      this.jumpPressed ||
      this.shovePressed ||
      this.interactPressed ||
      this.hornPressed ||
      this.orderFollowPressed ||
      this.orderHoldPressed ||
      this.orderChargePressed ||
      this.dashQueued
    );
  }

  /** Non-consuming peek: jump, attack (LMB/F), dash, horn, orders. Lab cannon interrupts. */
  hasActionPress(): boolean {
    return (
      this.jumpPressed ||
      this.shovePressed ||
      this.hornPressed ||
      this.orderFollowPressed ||
      this.orderHoldPressed ||
      this.orderChargePressed ||
      this.orderClearPressed ||
      this.dashQueued
    );
  }

  /** Edge-triggered interact (E) — loot / hire villager, etc. */
  consumeInteract(): boolean {
    if (this.interactPressed) {
      this.interactPressed = false;
      return true;
    }
    return false;
  }

  /** E is held down (lab cannon load hold). */
  interactHeld(): boolean {
    return this.keys.has('KeyE');
  }

  /** Edge-triggered debug scale ruler toggle (Backquote / `). */
  consumeDebugScaleRuler(): boolean {
    if (this.debugScaleRulerPressed) {
      this.debugScaleRulerPressed = false;
      return true;
    }
    return false;
  }

  /** Edge-triggered Rapier collider wireframe toggle (Shift+Backquote). */
  consumeDebugPhysics(): boolean {
    if (this.debugPhysicsPressed) {
      this.debugPhysicsPressed = false;
      return true;
    }
    return false;
  }

  /** Edge-triggered day/night lighting toggle (N). */
  consumeDebugTimeOfDay(): boolean {
    if (this.debugTimeOfDayPressed) {
      this.debugTimeOfDayPressed = false;
      return true;
    }
    return false;
  }

  /** Edge-triggered encounter restart (Enter). */
  consumeRestart(): boolean {
    if (this.restartPressed) {
      this.restartPressed = false;
      return true;
    }
    return false;
  }

  /**
   * Edge-consumed double-tap Shift (press → release → press).
   * Returns camera-relative move axes at commit, or null if not moving.
   */
  consumeDash(): MoveAxes | null {
    if (!this.dashQueued) return null;
    if (performance.now() - this.dashQueuedAt > CONFIG.player.dash.tapWindowMs) {
      this.dashQueued = false;
      return null;
    }
    this.dashQueued = false;
    const m = this.getMove();
    if (m.x * m.x + m.z * m.z < 1e-6) return null;
    return m;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    this.keys.add(e.code);
    if (isShiftKey(e.code)) {
      const now = performance.now();
      if (
        this.lastShiftUpTime > 0 &&
        now - this.lastShiftUpTime <= CONFIG.player.dash.tapWindowMs
      ) {
        this.dashQueued = true;
        this.dashQueuedAt = now;
        this.lastShiftUpTime = 0;
      }
    }
    if (e.code === 'KeyF') this.shovePressed = true;
    if (e.code === 'Digit1' || e.code === 'Numpad1') {
      this.orderFollowPressed = true;
    }
    if (e.code === 'Digit2' || e.code === 'Numpad2') {
      this.orderHoldPressed = true;
    }
    if (e.code === 'Digit3' || e.code === 'Numpad3') {
      this.orderChargePressed = true;
    }
    if (e.code === 'Escape') {
      this.orderClearPressed = true;
      e.preventDefault();
    }
    if (e.code === 'KeyE') this.interactPressed = true;
    if (e.code === 'Backquote') {
      if (e.shiftKey) this.debugPhysicsPressed = true;
      else this.debugScaleRulerPressed = true;
    }
    if (e.code === 'KeyN') this.debugTimeOfDayPressed = true;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      this.restartPressed = true;
    }
    if (e.code === 'Space') {
      this.jumpPressed = true;
      e.preventDefault();
    }
    // Tab opens the skill wheel; stop the browser moving focus.
    if (e.code === SKILL_WHEEL_TUNING.key) e.preventDefault();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (isShiftKey(e.code)) {
      this.lastShiftUpTime = performance.now();
    }
  };

  private readonly requestPointerLock = (): void => {
    if (document.pointerLockElement !== this.canvas) {
      void this.canvas.requestPointerLock();
    }
  };

  private readonly onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this.pointerLocked || this.skillWheelBusy) return;
    if (e.button === 0) this.shovePressed = true;
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
    this.pointerDx += e.movementX;
    this.pointerDy += e.movementY;
    if (!this.pointerLocked || this.skillWheelBusy) return;
    this.lookDeltaX += e.movementX;
    this.lookDeltaY += e.movementY;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomDelta += e.deltaY;
  };

  private readonly onBlur = (): void => {
    this.blurred = true;
    this.keys.clear();
    this.lastShiftUpTime = 0;
    this.dashQueued = false;
  };
}

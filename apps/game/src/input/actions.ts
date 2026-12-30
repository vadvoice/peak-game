import { CONFIG, SKILL_WHEEL_TUNING, type DanceStep, type SkillWheelId } from '@peak/game-config';

/** Action map: Move, Sprint, Jump, Look, Zoom, Attack (F / LMB), Orders, Dash. Skills (horn, Spirit of Revenge, beacon) come from the skill wheel and its ritual dance. */

export type MoveAxes = { x: number; z: number };

function isShiftKey(code: string): boolean {
  return code === 'ShiftLeft' || code === 'ShiftRight';
}

/** Movement keys double as dance steps. */
const DANCE_KEYS: Record<string, DanceStep> = {
  KeyW: 'F',
  ArrowUp: 'F',
  KeyS: 'B',
  ArrowDown: 'B',
  KeyA: 'L',
  ArrowLeft: 'L',
  KeyD: 'R',
  ArrowRight: 'R',
};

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
  /** Digit 1..9 pressed while the wheel key is held (0 = none). Read by the skill wheel. */
  private wheelDigit = 0;
  private orderClearPressed = false;
  private hornPressed = false;
  private helpBeaconPressed = false;
  private revengePressed = false;
  private eaglePressed = false;
  private interactPressed = false;
  private debugPhysicsPressed = false;
  private debugTimeOfDayPressed = false;
  private restartPressed = false;
  private lastShiftUpTime = 0;
  private dashQueued = false;
  private dashQueuedAt = 0;
  /** Ring open: the mouse drives it, not the camera or melee. */
  private wheelBusy = false;
  /** Ritual dance: movement keys are steps; the hero does not walk, jump or attack. */
  private dancing = false;
  private readonly stepQueue: DanceStep[] = [];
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
    // The ring and the dance are menus: the hero stands still while either is up.
    if (this.dancing || this.wheelBusy) return { x: 0, z: 0 };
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
  get wheelKeyHeld(): boolean {
    return this.keys.has(SKILL_WHEEL_TUNING.key);
  }

  setWheelBusy(busy: boolean): void {
    this.wheelBusy = busy;
  }

  setDancing(on: boolean): void {
    this.dancing = on;
    this.stepQueue.length = 0;
    // A step key still held when the dance ends must not turn into a walk: forget it until pressed again.
    if (!on) for (const code in DANCE_KEYS) this.keys.delete(code);
  }

  /** The oldest dance step not yet read, or undefined. */
  takeDanceStep(): DanceStep | undefined {
    return this.stepQueue.shift();
  }

  /** Window lost focus since the last call. */
  consumeBlur(): boolean {
    const b = this.blurred;
    this.blurred = false;
    return b;
  }

  /** A ritual dance completed: raise the same edge flag its old key used. */
  activateSkill(id: SkillWheelId): void {
    if (id === 'horn') this.hornPressed = true;
    else if (id === 'revenge') this.revengePressed = true;
    else if (id === 'eagle') this.eaglePressed = true;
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

  /** Digit (1..9) pressed while the wheel key was held, or 0. Consumed once. */
  consumeWheelDigit(): number {
    const d = this.wheelDigit;
    this.wheelDigit = 0;
    return d;
  }

  /** The skill wheel picked a squad order: raise the same edge flag its key used. */
  requestOrder(cmd: 'follow' | 'hold' | 'charge'): void {
    if (cmd === 'follow') this.orderFollowPressed = true;
    else if (cmd === 'hold') this.orderHoldPressed = true;
    else this.orderChargePressed = true;
  }

  /** Edge-triggered clear orders (Escape). */
  consumeOrderClear(): boolean {
    if (this.orderClearPressed) {
      this.orderClearPressed = false;
      return true;
    }
    return false;
  }

  /** Edge-triggered beacon skill: main game hires from the hub fire; lab lights a practice beacon. */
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

  /** Edge-consumed: the Diving Eagle strike (chosen on the skill wheel). */
  consumeEagle(): boolean {
    if (this.eaglePressed) {
      this.eaglePressed = false;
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

  /** Seated: any move, action or E press asks to stand. Drains the edges it reads. */
  consumeSeatExit(): boolean {
    const m = this.getMove();
    const pressed =
      this.interactPressed ||
      this.jumpPressed ||
      this.shovePressed ||
      this.hornPressed ||
      this.orderFollowPressed ||
      this.orderHoldPressed ||
      this.orderChargePressed ||
      this.orderClearPressed ||
      this.dashQueued;
    this.interactPressed = false;
    this.jumpPressed = false;
    this.shovePressed = false;
    this.hornPressed = false;
    this.orderFollowPressed = false;
    this.orderHoldPressed = false;
    this.orderChargePressed = false;
    this.orderClearPressed = false;
    this.dashQueued = false;
    return pressed || m.x * m.x + m.z * m.z > 1e-6;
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
    // Tab is the wheel key: stop the browser's focus move on every press, auto-repeat included.
    if (e.code === SKILL_WHEEL_TUNING.key) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (isShiftKey(e.code)) {
      const now = performance.now();
      if (
        this.lastShiftUpTime > 0 &&
        now - this.lastShiftUpTime <= CONFIG.player.dash.tapWindowMs
      ) {
        // A double tap while the ring or a dance is up is not a dash: those keys belong to the wheel.
        this.lastShiftUpTime = 0;
        if (!this.dancing && !this.wheelBusy) {
          this.dashQueued = true;
          this.dashQueuedAt = now;
        }
      }
    }
    if (e.code === 'KeyF' && !this.dancing && !this.wheelBusy) this.shovePressed = true;
    // Digits pick a wheel slice while Tab is held; otherwise 1-3 are the order keys.
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (digit && this.wheelKeyHeld) {
      this.wheelDigit = Number(digit);
    } else {
      if (digit === '1') this.orderFollowPressed = true;
      if (digit === '2') this.orderHoldPressed = true;
      if (digit === '3') this.orderChargePressed = true;
    }
    if (e.code === 'Escape') {
      this.orderClearPressed = true;
      e.preventDefault();
    }
    if (e.code === 'KeyE') this.interactPressed = true;
    if (e.code === 'Backquote' && e.shiftKey) this.debugPhysicsPressed = true;
    if (e.code === 'KeyN') this.debugTimeOfDayPressed = true;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      this.restartPressed = true;
    }
    if (e.code === 'Space') {
      if (!this.dancing) this.jumpPressed = true;
      e.preventDefault();
    }
    const step = DANCE_KEYS[e.code];
    if (step) {
      // Arrows would scroll the page.
      if (e.code.startsWith('Arrow')) e.preventDefault();
      if (this.dancing) this.stepQueue.push(step);
    }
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
    if (!this.pointerLocked || this.wheelBusy || this.dancing) return;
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
    if (!this.pointerLocked || this.wheelBusy) return;
    this.lookDeltaX += e.movementX;
    this.lookDeltaY += e.movementY;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    // Scroll while the ring or the dance is up is dropped: it must not zoom the camera.
    if (this.wheelBusy || this.dancing) return;
    this.zoomDelta += e.deltaY;
  };

  private readonly onBlur = (): void => {
    this.blurred = true;
    this.keys.clear();
    this.stepQueue.length = 0;
    this.lastShiftUpTime = 0;
    this.dashQueued = false;
  };
}

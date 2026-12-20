/**
 * Critically damped springs for post-mixer juice.
 * Update paths reuse instance state only — no per-tick heap allocations.
 */

/** Default angular frequency (rad/s). ~2.5 Hz, snappy without ringing. */
const DEFAULT_OMEGA = 16;

/** Reused 1D step result — never returned to callers. */
const _step = { value: 0, velocity: 0 };

export type Vec3State = {
  x: number;
  y: number;
  z: number;
};

/**
 * Closed-form critically damped step toward `target`.
 * `x(t) = target + (x0 + (v0 + ω x0) t) e^(−ω t)`
 * Writes into the module scratch `_step`.
 */
function stepCriticallyDamped(
  value: number,
  velocity: number,
  target: number,
  omega: number,
  dt: number,
): void {
  const w = omega > 1e-4 ? omega : DEFAULT_OMEGA;
  const x = value - target;
  const exp = Math.exp(-w * dt);
  const temp = (velocity + w * x) * dt;
  _step.value = target + (x + temp) * exp;
  _step.velocity = (velocity - w * temp) * exp;
}

export class Spring1D {
  value: number;
  velocity: number;
  target: number;
  /** Angular frequency (rad/s). Higher = snappier. */
  omega: number;

  constructor(value = 0, omega = DEFAULT_OMEGA) {
    this.value = value;
    this.velocity = 0;
    this.target = value;
    this.omega = omega;
  }

  setTarget(target: number): void {
    this.target = target;
  }

  /** Jump to `value` with zero velocity. */
  snap(value: number): void {
    this.value = value;
    this.velocity = 0;
    this.target = value;
  }

  update(dt: number): number {
    if (dt <= 0) return this.value;
    stepCriticallyDamped(
      this.value,
      this.velocity,
      this.target,
      this.omega,
      dt,
    );
    this.value = _step.value;
    this.velocity = _step.velocity;
    return this.value;
  }

  /**
   * Semi-implicit under-damped step (`zeta` in (0, 1)).
   * Used for land bounce; combo springs stay critical.
   */
  updateUnderdamped(dt: number, zeta: number): number {
    if (dt <= 0) return this.value;
    const w = this.omega > 1e-4 ? this.omega : DEFAULT_OMEGA;
    const z = zeta > 0.05 ? Math.min(zeta, 0.98) : 0.5;
    const x = this.value - this.target;
    const accel = -2 * z * w * this.velocity - w * w * x;
    this.velocity += accel * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
}

export class Spring3D {
  readonly value: Vec3State;
  readonly velocity: Vec3State;
  readonly target: Vec3State;
  omega: number;

  constructor(x = 0, y = 0, z = 0, omega = DEFAULT_OMEGA) {
    this.value = { x, y, z };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.target = { x, y, z };
    this.omega = omega;
  }

  setTarget(x: number, y: number, z: number): void {
    this.target.x = x;
    this.target.y = y;
    this.target.z = z;
  }

  snap(x: number, y: number, z: number): void {
    this.value.x = x;
    this.value.y = y;
    this.value.z = z;
    this.velocity.x = 0;
    this.velocity.y = 0;
    this.velocity.z = 0;
    this.target.x = x;
    this.target.y = y;
    this.target.z = z;
  }

  /** Advances xyz independently. Returns the reused `value` object. */
  update(dt: number): Vec3State {
    if (dt <= 0) return this.value;
    const w = this.omega;
    stepCriticallyDamped(
      this.value.x,
      this.velocity.x,
      this.target.x,
      w,
      dt,
    );
    this.value.x = _step.value;
    this.velocity.x = _step.velocity;
    stepCriticallyDamped(
      this.value.y,
      this.velocity.y,
      this.target.y,
      w,
      dt,
    );
    this.value.y = _step.value;
    this.velocity.y = _step.velocity;
    stepCriticallyDamped(
      this.value.z,
      this.velocity.z,
      this.target.z,
      w,
      dt,
    );
    this.value.z = _step.value;
    this.velocity.z = _step.velocity;
    return this.value;
  }
}

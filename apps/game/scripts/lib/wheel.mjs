/**
 * Dev-script helper: cast a skill through the real skill wheel with CDP events (Tab held, flick to
 * the slice, release, then dance the step sequence). Same input path as a player. Dev tooling only.
 * Needs window.__labSkillWheel.phase() from the lab boot.
 */
import { createServer } from 'vite';
import { sleep } from './cdp.mjs';

const VK_TAB = 9;
const STEP_KEYS = { F: ['KeyW', 87], B: ['KeyS', 83], L: ['KeyA', 65], R: ['KeyD', 68] };

/** Shared tuning via Vite's SSR loader (plain Node cannot resolve @peak/game-config). */
export async function loadWheelTuning(gameDir) {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', root: gameDir });
  try {
    const { SKILL_WHEEL_TUNING } = await vite.ssrLoadModule('@peak/game-config');
    return SKILL_WHEEL_TUNING;
  } finally {
    await vite.close();
  }
}

/**
 * Returns cast(id): opens the wheel at screen centre, selects the slice for `id`, releases, and dances
 * its steps. Resolves to true if the dance ended; the caller checks effects.
 */
export function makeWheelCaster({ cdp, evalJs, T, width, height }) {
  const cx = width / 2;
  const cy = height / 2;
  let mouse = { x: cx, y: cy };

  const keyEvent = (type) =>
    cdp.send('Input.dispatchKeyEvent', { type, code: 'Tab', key: 'Tab', windowsVirtualKeyCode: VK_TAB, nativeVirtualKeyCode: VK_TAB });

  async function glide(x, y, steps) {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = Math.round(mouse.x + (x - mouse.x) * t);
      const py = Math.round(mouse.y + (y - mouse.y) * t);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py });
      await sleep(18);
    }
    mouse = { x, y };
  }

  async function phaseIs(want, timeoutMs = 1500) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if ((await evalJs('window.__labSkillWheel.phase()')) === want) return true;
      await sleep(30);
    }
    return false;
  }

  return async function cast(id) {
    const index = T.slices.indexOf(id);
    if (index < 0) throw new Error(`unknown skill ${id}`);
    await glide(cx, cy, 4);
    await sleep(150);
    await keyEvent('keyDown');
    await sleep(120);
    const a = (index * 2 * Math.PI) / T.slices.length;
    await glide(cx + Math.sin(a) * 110, cy - Math.cos(a) * 110, 8);
    await sleep(120);
    await keyEvent('keyUp');
    if (!(await phaseIs('dance'))) return false; // hub release: nothing to dance
    for (const step of T.skills[id].steps) {
      const [code, vk] = STEP_KEYS[step];
      const key = { code, key: code.slice(3).toLowerCase(), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
      await sleep(90);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      await sleep(90);
    }
    return phaseIs('idle');
  };
}

import { CONFIG, COMBAT_TUNING, assertGameConfig } from '@peak/game-config';
import { kenneyIcon } from '../ui/icons';

export type TuningRoot = 'CONFIG' | 'COMBAT_TUNING';

type Leaf = number | boolean;
type Obj = Record<string, unknown>;

const STORAGE_KEY = 'volya.devtools.tuning';
/** Day/night presets are rewritten by applyTimeOfDay; never edit them here. */
const SKIP_KEY = 'tod';
/**
 * Hidden from the panel only (values stay in code). COMBAT_TUNING copies are read once at load,
 * so editing them does nothing; CONFIG.combat.heroKnockdown duplicates COMBAT_TUNING.heroKnockdown;
 * layout data is not tuned by hand.
 */
const HIDDEN_PATHS = [
  'COMBAT_TUNING.hp',
  'COMBAT_TUNING.enemyDamage',
  'COMBAT_TUNING.heroInvulnMs',
  'COMBAT_TUNING.heroKnockback',
  'COMBAT_TUNING.enemyStaggerMs',
  'CONFIG.combat.heroKnockdown',
  'CONFIG.spawn',
  'CONFIG.camp',
  'CONFIG.hub',
  'CONFIG.overlook',
  'CONFIG.fort',
  'CONFIG.world',
];

/** First value seen for each path: the default to restore. */
const defaults = new Map<string, Leaf>();
/** Paths whose current value differs from the default. */
const overrides = new Map<string, Leaf>();

function store(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function isPlain(v: unknown): v is Obj {
  if (typeof v !== 'object' || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isLeaf(v: unknown): v is Leaf {
  return typeof v === 'number' || typeof v === 'boolean';
}

function rootObject(name: TuningRoot): Obj {
  return (name === 'CONFIG' ? CONFIG : COMBAT_TUNING) as unknown as Obj;
}

/** Resolves a path like `CONFIG.player.walkSpeed` to its parent object and leaf; null if not an editable leaf. */
function resolve(path: string): { parent: Obj; key: string; value: Leaf } | null {
  const [rootName, ...keys] = path.split('.');
  if (rootName !== 'CONFIG' && rootName !== 'COMBAT_TUNING') return null;
  if (keys.length === 0 || keys.some((k) => k === '' || k === SKIP_KEY)) return null;
  let node: unknown = rootObject(rootName);
  for (const k of keys.slice(0, -1)) {
    if (!isPlain(node) || !Object.hasOwn(node, k)) return null;
    node = node[k];
  }
  const key = keys[keys.length - 1]!;
  if (!isPlain(node) || !Object.hasOwn(node, key)) return null;
  const value = node[key];
  return isLeaf(value) ? { parent: node, key, value } : null;
}

function isHidden(path: string): boolean {
  return HIDDEN_PATHS.some((h) => path === h || path.startsWith(`${h}.`));
}

function collectLeaves(node: Obj, prefix: string, out: string[]): void {
  for (const key of Object.keys(node)) {
    if (key === SKIP_KEY) continue;
    const v = node[key];
    const path = `${prefix}.${key}`;
    if (isHidden(path)) continue;
    if (isLeaf(v)) out.push(path);
    else if (isPlain(v)) collectLeaves(v, path, out);
  }
}

function persist(): void {
  try {
    const s = store();
    if (!s) return;
    if (overrides.size === 0) s.removeItem(STORAGE_KEY);
    else s.setItem(STORAGE_KEY, overridesJson_());
  } catch {
    // Storage full or disabled: the override still applies for this page.
  }
}

function overridesJson_(): string {
  return JSON.stringify(Object.fromEntries(overrides), null, 2);
}

type WriteResult = { ok: true } | { ok: false; error: string };

function write(path: string, value: Leaf, save: boolean): WriteResult {
  const hit = resolve(path);
  if (!hit) return { ok: false, error: `not an editable field: ${path}` };
  if (typeof value !== typeof hit.value) {
    return { ok: false, error: `${path} expects ${typeof hit.value}` };
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { ok: false, error: `${path} must be a finite number` };
  }
  const previous = hit.value;
  if (!defaults.has(path)) defaults.set(path, previous);
  hit.parent[hit.key] = value;
  if (path.startsWith('CONFIG.')) {
    try {
      assertGameConfig(CONFIG);
    } catch (e) {
      hit.parent[hit.key] = previous;
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (value === defaults.get(path)) overrides.delete(path);
  else overrides.set(path, value);
  if (save) persist();
  return { ok: true };
}

export function getTuning(path: string): number | boolean | undefined {
  return resolve(path)?.value;
}

export function setTuning(
  path: string,
  value: number | boolean,
): { ok: true } | { ok: false; error: string } {
  return write(path, value, true);
}

/** Re-applies overrides saved in sessionStorage. Invalid or unknown entries are skipped. */
export function applyStoredTuning(): void {
  let data: unknown;
  try {
    const raw = store()?.getItem(STORAGE_KEY);
    if (!raw) return;
    data = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isPlain(data)) return;
  for (const [path, value] of Object.entries(data)) {
    if (isLeaf(value)) write(path, value, false);
  }
}

export function resetTuning(path: string): void {
  const def = defaults.get(path);
  if (def !== undefined) write(path, def, true);
}

export function resetAllTuning(): void {
  for (const path of [...overrides.keys()]) {
    const def = defaults.get(path);
    if (def !== undefined) write(path, def, false);
  }
  persist();
}

export function changedCount(): number {
  return overrides.size;
}

export function overridesJson(): string {
  return overridesJson_();
}

type Row = {
  path: string;
  kind: 'number' | 'boolean';
  el: HTMLElement;
  input: HTMLInputElement;
  hint: HTMLElement;
  reset: HTMLButtonElement;
  error: HTMLElement;
};

type Group = {
  leaves: string[];
  el: HTMLDetailsElement;
  body: HTMLElement;
  badge: HTMLElement;
  rows: Row[];
  rendered: boolean;
};

let seq = 0;

/**
 * Builds one `<details>` per top-level key into `root`. Rows render on first open.
 * `COMBAT_TUNING` is its own root; other keys are keys of `CONFIG`.
 */
export function mountTuningEditor(
  root: HTMLElement,
  topKeys: readonly string[],
): { refresh(): void; filter(query: string): void } {
  const doc = root.ownerDocument;
  const groups: Group[] = [];
  let query = '';

  const matches = (path: string): boolean =>
    query === '' || path.toLowerCase().includes(query);

  const syncRow = (row: Row): void => {
    const cur = getTuning(row.path);
    if (cur === undefined) return;
    if (row.kind === 'boolean') row.input.checked = cur as boolean;
    else row.input.value = String(cur);
    const changed = overrides.has(row.path);
    row.reset.hidden = !changed;
    row.hint.hidden = !changed;
    row.hint.textContent = `default: ${defaults.get(row.path) ?? cur}`;
  };

  const syncBadge = (g: Group): void => {
    const n = g.leaves.reduce((c, p) => c + (overrides.has(p) ? 1 : 0), 0);
    g.badge.hidden = n === 0;
    g.badge.textContent = `${n} changed`;
  };

  const buildRow = (g: Group, path: string): Row => {
    const hit = resolve(path)!;
    const kind = typeof hit.value === 'boolean' ? 'boolean' : 'number';
    const id = `dt-f-${++seq}`;

    const el = doc.createElement('div');
    el.className = 'dt-row';
    el.dataset.path = path;

    const label = doc.createElement('label');
    label.className = 'dt-label';
    label.htmlFor = id;
    label.title = path;
    label.textContent = path.slice(path.lastIndexOf('.') + 1);

    const input = doc.createElement('input');
    input.id = id;
    input.className = 'dt-input';
    if (kind === 'boolean') {
      input.type = 'checkbox';
    } else {
      input.type = 'number';
      input.step = 'any';
    }

    const hint = doc.createElement('span');
    hint.className = 'dt-hint';

    const reset = doc.createElement('button');
    reset.type = 'button';
    reset.className = 'dt-reset';
    reset.append(kenneyIcon('return'));
    reset.setAttribute('aria-label', `Reset ${path} to default`);

    const error = doc.createElement('span');
    error.className = 'dt-error';
    error.setAttribute('role', 'alert');

    el.append(label, input, hint, reset, error);
    const row: Row = { path, kind, el, input, hint, reset, error };
    el.hidden = !matches(path);

    const commit = (): void => {
      if (kind === 'number' && input.value.trim() === '') {
        error.replaceChildren(kenneyIcon('warning'), 'enter a number');
        syncRow(row);
        return;
      }
      const value = kind === 'boolean' ? input.checked : Number(input.value);
      const result = setTuning(path, value);
      error.textContent = result.ok ? '' : result.error;
      syncRow(row);
      syncBadge(g);
    };
    input.addEventListener('change', commit);
    reset.addEventListener('click', () => {
      resetTuning(path);
      error.textContent = '';
      syncRow(row);
      syncBadge(g);
    });
    return row;
  };

  const renderGroup = (g: Group): void => {
    if (g.rendered) return;
    g.rendered = true;
    for (const path of g.leaves) {
      const row = buildRow(g, path);
      g.rows.push(row);
      g.body.append(row.el);
      syncRow(row);
    }
    syncBadge(g);
  };

  for (const key of topKeys) {
    const isCombat = key === 'COMBAT_TUNING';
    if (key === SKIP_KEY) continue;
    const obj = isCombat
      ? (COMBAT_TUNING as unknown as Obj)
      : (CONFIG as unknown as Obj)[key];
    if (!isPlain(obj)) continue;
    const prefix = isCombat ? 'COMBAT_TUNING' : `CONFIG.${key}`;
    const leaves: string[] = [];
    collectLeaves(obj, prefix, leaves);
    if (leaves.length === 0) continue;

    const el = doc.createElement('details');
    el.className = 'dt-group';
    el.dataset.key = key;
    const summary = doc.createElement('summary');
    const title = doc.createElement('span');
    title.className = 'dt-title';
    title.textContent = key;
    const count = doc.createElement('span');
    count.className = 'dt-count';
    count.textContent = String(leaves.length);
    const badge = doc.createElement('span');
    badge.className = 'dt-badge';
    badge.hidden = true;
    summary.append(title, badge, count);
    const body = doc.createElement('div');
    body.className = 'dt-rows';
    el.append(summary, body);

    const g: Group = { leaves, el, body, badge, rows: [], rendered: false };
    el.addEventListener('toggle', () => {
      if (el.open) renderGroup(g);
    });
    groups.push(g);
    root.append(el);
  }

  return {
    refresh(): void {
      for (const g of groups) {
        for (const row of g.rows) syncRow(row);
        syncBadge(g);
      }
    },
    filter(q: string): void {
      query = q.trim().toLowerCase();
      for (const g of groups) {
        const hits = g.leaves.filter(matches);
        const show = query === '' || hits.length > 0;
        g.el.hidden = !show;
        if (query !== '' && hits.length > 0) {
          renderGroup(g);
          g.el.open = true;
        }
        for (const row of g.rows) row.el.hidden = !matches(row.path);
      }
    },
  };
}

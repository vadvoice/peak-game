import { CONFIG } from '@peak/game-config';
import { changedCount, mountTuningEditor, overridesJson, resetAllTuning } from './tuning';
import { KEY_HINTS, scenesLinks, type DevToolsSpec, type HostileArchetypeId } from './spec';
import './devtools.css';

const HERO_KEYS = ['player', 'camera', 'combat', 'COMBAT_TUNING', 'hp'] as const;
const ENEMY_KEYS = ['enemy', 'dummy', 'encounter'] as const;
const LIGHT_KEYS = ['lights', 'atmosphere', 'fog'] as const;
const MORE_KEYS = ['world', 'physics', 'landform', 'juice', 'destructionPilot', 'destructibles', 'cannon'] as const;
const ARCHETYPES: [HostileArchetypeId, string][] = [
  ['shieldGuard', 'Shield guard'],
  ['twoHandBrute', 'Two-hand brute'],
  ['lightRaider', 'Light raider'],
];

// Constant gear glyph (Material "settings" outline), drawn in currentColor. Not user input.
const GEAR_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

type Editor = { refresh(): void; filter(query: string): void };
type Tab = { id: string; button: HTMLButtonElement; panel: HTMLElement; build: (root: HTMLElement) => void; built: boolean };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void, aria?: string): HTMLButtonElement {
  const b = el('button', 'devtools-btn', label);
  b.type = 'button';
  if (aria) b.setAttribute('aria-label', aria);
  b.addEventListener('click', onClick);
  return b;
}

function link(label: string, href: string): HTMLAnchorElement {
  const a = el('a', 'devtools-link', label);
  a.href = href;
  return a;
}

function group(...nodes: Node[]): HTMLElement {
  const d = el('div', 'devtools-group');
  d.append(...nodes);
  return d;
}

/** True when a key is typing into a field, so P and game keys must not act. */
function isTextFocus(): boolean {
  const a = document.activeElement;
  return a instanceof HTMLElement && (a.isContentEditable || a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
}

function isPToggle(e: KeyboardEvent): boolean {
  return e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat;
}

export function openPanel(app: HTMLElement, spec: DevToolsSpec): void {
  if (app.querySelector('.devtools-gear')) return;

  const gear = el('button', 'devtools-gear');
  gear.type = 'button';
  gear.setAttribute('aria-label', 'Developer tools');
  gear.setAttribute('aria-expanded', 'false');
  gear.setAttribute('aria-controls', 'devtools-dialog');
  gear.innerHTML = GEAR_SVG;
  const badge = el('span', 'devtools-badge');
  badge.hidden = true;
  gear.append(badge);

  const dialog = el('dialog', 'devtools-dialog');
  dialog.id = 'devtools-dialog';
  dialog.setAttribute('aria-labelledby', 'devtools-title');

  const head = el('header', 'devtools-header');
  const title = el('h2', 'devtools-title', spec.title);
  title.id = 'devtools-title';
  const closeBtn = el('button', 'devtools-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close developer tools');
  head.append(title, closeBtn);

  const cols = el('div', 'devtools-cols');
  const rail = el('div', 'devtools-rail');
  rail.setAttribute('role', 'tablist');
  rail.setAttribute('aria-orientation', 'vertical');
  rail.setAttribute('aria-label', 'Developer tools sections');
  const main = el('div', 'devtools-main');
  const search = el('input', 'devtools-search');
  search.type = 'search';
  search.placeholder = 'Filter tunables';
  search.setAttribute('aria-label', 'Filter tunables');
  const body = el('div', 'devtools-body');
  main.append(search, body);
  cols.append(rail, main);

  const footer = el('footer', 'devtools-footer');
  const status = el('span', 'devtools-status');
  status.setAttribute('role', 'status');
  const hint = el('p', 'devtools-hint', 'Some values are read once at start: use Reload to apply them');
  footer.append(
    group(
      button('Copy changes as JSON', async () => {
        try {
          await navigator.clipboard.writeText(overridesJson());
          flash('Copied');
        } catch {
          flash('Copy failed');
        }
      }),
      button('Reset all tunables', () => {
        resetAllTuning();
        refreshAll();
        flash('Reset');
      }),
      button('Reload page', () => location.reload()),
    ),
    hint,
    status,
  );
  dialog.append(head, cols, footer);

  // Editors and refreshers exist only for tabs already built.
  const editors: Editor[] = [];
  const refreshers: (() => void)[] = [];
  let query = '';
  let flashTimer = 0;
  const flash = (msg: string): void => {
    status.textContent = msg;
    window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => {
      status.textContent = '';
    }, 1500);
  };

  const editorInto = (root: HTMLElement, keys: readonly string[]): void => {
    root.append(el('h3', 'devtools-h', 'Tunables'));
    const host = el('div');
    root.append(host);
    editors.push(mountTuningEditor(host, keys));
  };

  const updateBadge = (): void => {
    const n = changedCount();
    badge.textContent = String(n);
    badge.hidden = n === 0;
  };

  const refreshAll = (): void => {
    updateBadge();
    editors.forEach((e) => e.refresh());
    refreshers.forEach((f) => f());
  };

  const applyFilter = (): void => {
    editors.forEach((e) => e.filter(query));
  };

  // Tunables that belong to a named tab; the rest of CONFIG goes to "More".
  const claimed = new Set<string>(['devTools', ...HERO_KEYS, ...ENEMY_KEYS, ...LIGHT_KEYS, ...MORE_KEYS]);
  const moreKeys = [...MORE_KEYS, ...Object.keys(CONFIG).filter((k) => !claimed.has(k))];

  const en = spec.enemies;
  const v = spec.view;

  const tabDefs: { id: string; label: string; applies: boolean; build: (root: HTMLElement) => void }[] = [
    {
      id: 'scene',
      label: 'Scene',
      applies: true,
      build: (root) => {
        const links = el('div', 'devtools-group');
        for (const s of scenesLinks(spec.page)) links.append(link(s.label, s.href));
        if (spec.page === 'arena') {
          const inCoop = new URLSearchParams(location.search).has('coop');
          links.append(link(inCoop ? 'Solo' : 'Host co-op', inCoop ? '/arena.html' : '/arena.html?coop=new'));
        }
        const url = new URL(location.href);
        const kozak = url.searchParams.get('body') === 'kozak';
        if (kozak) url.searchParams.delete('body');
        else url.searchParams.set('body', 'kozak');
        links.append(
          link(kozak ? 'Hero model: Kozak (switch to Hetman)' : 'Hero model: Hetman (switch to Kozak)', url.pathname + url.search + url.hash),
        );
        root.append(el('h3', 'devtools-h', 'Go to'), links, el('h3', 'devtools-h', 'Hero'), group(button('Reset hero', () => spec.hero.reset())));
      },
    },
    {
      id: 'hero',
      label: 'Hero',
      applies: true,
      build: (root) => {
        root.append(
          el('h3', 'devtools-h', 'Actions'),
          group(
            button('Full heal', () => spec.hero.heal()),
            button('Fill berserk meter', () => spec.hero.fillBerserk()),
          ),
        );
        editorInto(root, HERO_KEYS);
      },
    },
    {
      id: 'enemies',
      label: 'Enemies',
      applies: !!en,
      build: (root) => {
        if (!en) return;
        root.append(el('h3', 'devtools-h', 'Spawn near hero'));
        for (const [id, name] of ARCHETYPES) {
          root.append(
            el('p', 'devtools-label', name),
            group(
              button('Spawn 1', () => en.spawn(id, 1), `Spawn 1 ${name}`),
              button('Spawn 5', () => en.spawn(id, 5), `Spawn 5 ${name}`),
            ),
          );
        }
        root.append(
          el('h3', 'devtools-h', 'All'),
          group(button('Respawn all', () => en.respawnAll()), button('Defeat all', () => en.defeatAll())),
        );
        editorInto(root, ENEMY_KEYS);
      },
    },
    {
      id: 'light',
      label: 'Light',
      applies: true,
      build: (root) => {
        const tod = el('p', 'devtools-note');
        const updateTod = (): void => {
          tod.textContent = `Current preset: ${spec.lighting.currentTod()}`;
        };
        refreshers.push(updateTod);
        root.append(
          el('h3', 'devtools-h', 'Time of day'),
          group(
            button('Day / night', () => {
              spec.lighting.toggleDayNight();
              updateTod();
            }),
            button('Apply lighting', () => {
              spec.lighting.applyLive();
              updateTod();
            }),
          ),
          tod,
        );
        editorInto(root, LIGHT_KEYS);
        updateTod();
      },
    },
    {
      id: 'view',
      label: 'View',
      applies: true,
      build: (root) => {
        const wire = button('Physics wireframe and hero anim chip', () => {
          v.togglePhysicsWire();
          syncWire();
        });
        const syncWire = (): void => wire.setAttribute('aria-pressed', String(v.isPhysicsWire()));
        refreshers.push(syncWire);
        syncWire();
        const extras: HTMLButtonElement[] = [];
        const optional: [string, (() => void) | undefined][] = [
          ['Scale ruler', v.toggleScaleRuler],
          ['Perf readout', v.togglePerfReadout],
          ['Break all', v.breakAll],
        ];
        for (const [label, fn] of optional) if (fn) extras.push(button(label, fn));
        root.append(el('h3', 'devtools-h', 'Debug overlays'), group(wire, ...extras));
      },
    },
    {
      id: 'more',
      label: 'More',
      applies: true,
      build: (root) => {
        editorInto(root, moreKeys);
      },
    },
    {
      id: 'keys',
      label: 'Keys',
      applies: true,
      build: (root) => {
        const list = el('ul', 'devtools-keys');
        for (const k of KEY_HINTS(spec.page)) {
          const li = el('li');
          li.append(el('kbd', 'devtools-kbd', k.keys), ' ', k.action);
          list.append(li);
        }
        root.append(list);
      },
    },
  ];

  const tabs: Tab[] = [];
  for (const d of tabDefs) {
    if (!d.applies) continue;
    const tabId = `devtools-tab-${d.id}`;
    const panelId = `devtools-panel-${d.id}`;
    const b = el('button', 'devtools-tab', d.label);
    b.type = 'button';
    b.id = tabId;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', panelId);
    const panel = el('div', 'devtools-panel');
    panel.id = panelId;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabId);
    panel.hidden = true;
    tabs.push({ id: d.id, button: b, panel, build: d.build, built: false });
  }

  let current = 0;
  const select = (i: number, focus = false): void => {
    current = i;
    tabs.forEach((t, j) => {
      const on = j === i;
      t.button.setAttribute('aria-selected', String(on));
      t.button.tabIndex = on ? 0 : -1;
      t.panel.hidden = !on;
    });
    const t = tabs[i];
    if (!t.built) {
      t.built = true;
      t.build(t.panel);
    }
    applyFilter();
    if (focus) t.button.focus();
  };

  tabs.forEach((t, i) => {
    t.button.addEventListener('click', () => select(i));
    rail.append(t.button);
    body.append(t.panel);
  });

  rail.addEventListener('keydown', (e) => {
    let next = -1;
    if (e.key === 'ArrowDown') next = (current + 1) % tabs.length;
    else if (e.key === 'ArrowUp') next = (current - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    select(next, true);
  });

  search.addEventListener('input', () => {
    query = search.value;
    applyFilter();
  });

  const open = (): void => {
    if (document.pointerLockElement) document.exitPointerLock();
    refreshAll();
    dialog.show();
    gear.setAttribute('aria-expanded', 'true');
    tabs[current].button.focus();
  };

  const close = (): void => {
    if (!dialog.open) return;
    dialog.close();
    gear.setAttribute('aria-expanded', 'false');
    gear.focus();
  };

  gear.addEventListener('click', () => (dialog.open ? close() : open()));
  closeBtn.addEventListener('click', close);

  // Keys typed in the panel never reach the game's window listeners.
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (isPToggle(e) && !isTextFocus())) {
      e.preventDefault();
      close();
    }
  });
  dialog.addEventListener('input', updateBadge);
  dialog.addEventListener('change', updateBadge);

  // Outside the dialog only P is handled; every other key passes through.
  window.addEventListener('keydown', (e) => {
    if (!isPToggle(e) || isTextFocus()) return;
    if (dialog.open) close();
    else open();
  });

  select(0);
  updateBadge();
  app.append(gear, dialog);
}

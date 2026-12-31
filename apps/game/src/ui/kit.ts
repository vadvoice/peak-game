/**
 * UI kit builders (docs/art/ui-kit-adoption.md). Each returns a plain element that carries a `ui-*` hook
 * class plus the caller's component class. Colours come from `--ui-*` tokens in main.css; a component's
 * look stays in its own rules. Only `ribbon` and `parchment` have shared rules in main.css.
 */

function make<K extends keyof HTMLElementTagNameMap>(tag: K, classes: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = classes;
  return node;
}

/** Framed gold plate: the base surface for panels and prompts. */
export function plate(extra = ''): HTMLDivElement {
  return make('div', `ui-plate ${extra}`.trim());
}

/** Parchment panel (dark ink on paper). Shared rule: `.ui-parchment`. */
export function parchment(extra = ''): HTMLDivElement {
  return make('div', `ui-parchment ${extra}`.trim());
}

/** Ribbon banner with a text line. Shared rule: `.ui-ribbon` (same recipe as the order toast). */
export function ribbon(text: string, extra = ''): HTMLDivElement {
  const el = make('div', `ui-ribbon ${extra}`.trim());
  el.textContent = text;
  return el;
}

/** Pill bar: a track holding a fill. Callers size and colour the fill with their own rules. */
export function bar(extra = '', fillExtra = ''): { root: HTMLDivElement; fill: HTMLDivElement } {
  const root = make('div', `ui-bar ${extra}`.trim());
  const fill = make('div', `ui-bar-fill ${fillExtra}`.trim());
  root.appendChild(fill);
  return { root, fill };
}

/** Action medallion slot. */
export function slot(extra = ''): HTMLDivElement {
  return make('div', `ui-slot ${extra}`.trim());
}

import { SKILL_WHEEL_TUNING } from '@peak/game-config';
import type { Order } from '../ai/orders';
import { kenneyIcon, kenneyIconUrl } from './icons';
import { ORDER_SLOTS } from './commandSlots';
import { hudState } from './hudState';
import { slot as kitSlot } from './kit';

export type ActionSlotId =
  | 'follow'
  | 'hold'
  | 'charge'
  | 'saber'
  | 'dash'
  | 'horn'
  | 'interact';

export type ActionBar = {
  root: HTMLElement;
  setOrder: (order: Order) => void;
  /** Writes the cooldown liquids from hudState.cooldowns and the DOM for changed slices. Call once per frame. */
  sync: () => void;
  flash: (id: ActionSlotId) => void;
  setInteractAvailable: (available: boolean) => void;
  setPointerLockHint: (visible: boolean) => void;
  /** Hide the orders group (Form Up / Hold / Charge) when there is no squad. */
  setSquadVisible: (visible: boolean) => void;
};

type SlotDef = {
  id: ActionSlotId;
  key: string;
  label: string;
  icon: string;
  group: 'orders' | 'combat' | 'utility';
};

/** Shared with the skill wheel: the orders come from ORDER_SLOTS, so both show the same label, icon and key. */
const SLOTS: readonly SlotDef[] = [
  ...ORDER_SLOTS.map((o): SlotDef => ({ ...o, group: 'orders' })),
  {
    id: 'saber',
    key: 'F',
    label: 'Melee',
    icon: '/ui/icons/saber.svg',
    group: 'combat',
  },
  {
    id: 'dash',
    key: '⇧⇧',
    label: 'Dash',
    icon: kenneyIconUrl('fastForward'),
    group: 'combat',
  },
  {
    id: 'horn',
    key: SKILL_WHEEL_TUNING.keyLabel,
    label: 'Horn',
    icon: '/ui/icons/horn.svg',
    group: 'combat',
  },
  {
    id: 'interact',
    key: 'E',
    label: 'Interact',
    icon: '/ui/icons/interact.svg',
    group: 'utility',
  },
];

export function createActionBar(parent: HTMLElement): ActionBar {
  const root = document.createElement('div');
  root.id = 'action-bar';
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-label', 'Actions');

  const lockHint = document.createElement('div');
  lockHint.className = 'action-bar-lock';
  // Leading space: the icon is inline, not flex, so it needs a gap.
  lockHint.append(kenneyIcon('mouse'), ' Click canvas to lock mouse');

  const loco = document.createElement('div');
  loco.className = 'action-bar-loco';
  loco.textContent = 'WASD move · Shift sprint · Space jump · F/LMB melee · Mouse look';

  const tray = document.createElement('div');
  tray.className = 'action-bar-tray';

  const slots = new Map<ActionSlotId, HTMLElement>();
  const liquids = new Map<'dash' | 'horn', HTMLElement>();
  const cdText = new Map<'dash' | 'horn', HTMLElement>();
  /** Last rendered cooldown slice, so sync() only touches the DOM on change. */
  type CdLast = { state: 'unset' | 'ready' | 'cooling'; ratio: number; whole: boolean; key: number };
  const cdLast: Record<'dash' | 'horn', CdLast> = {
    dash: { state: 'unset', ratio: NaN, whole: false, key: NaN },
    horn: { state: 'unset', ratio: NaN, whole: false, key: NaN },
  };

  const orderSlots: HTMLElement[] = [];
  let ordersGap: HTMLElement | null = null;

  let lastGroup: SlotDef['group'] | null = null;
  for (const def of SLOTS) {
    if (lastGroup && lastGroup !== def.group) {
      const gap = document.createElement('div');
      gap.className = 'action-slot-gap';
      gap.setAttribute('aria-hidden', 'true');
      tray.appendChild(gap);
      if (lastGroup === 'orders') ordersGap = gap;
    }
    lastGroup = def.group;

    const slot = kitSlot('action-slot');
    slot.dataset.id = def.id;
    slot.title = `${def.label} (${def.key})`;
    if (def.group === 'orders') orderSlots.push(slot);

    const icon = document.createElement('img');
    icon.className = 'action-slot-icon';
    icon.src = def.icon;
    icon.alt = '';
    icon.draggable = false;

    const keyBadge = document.createElement('span');
    keyBadge.className = 'action-slot-key';
    keyBadge.textContent = def.key;

    const name = document.createElement('span');
    name.className = 'action-slot-name';
    name.textContent = def.label;

    slot.append(icon, keyBadge, name);

    if (def.id === 'dash' || def.id === 'horn') {
      const liquid = document.createElement('div');
      liquid.className = 'action-slot-liquid';
      liquid.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.className = 'action-slot-cd';
      text.hidden = true;
      slot.append(liquid, text);
      liquids.set(def.id, liquid);
      cdText.set(def.id, text);
    }

    if (def.id === 'interact') {
      slot.classList.add('is-disabled');
    }

    slots.set(def.id, slot);
    tray.appendChild(slot);
  }

  root.append(lockHint, loco, tray);
  parent.appendChild(root);

  let activeOrder: Order | null = null;
  const setOrder = (order: Order): void => {
    if (order === activeOrder) return;
    // Class toggles only when the order actually changes; the pulse itself is pure CSS.
    if (activeOrder && activeOrder !== 'none') {
      const prev = slots.get(activeOrder);
      prev?.classList.remove('is-active', 'order-active');
    }
    if (order !== 'none') {
      const next = slots.get(order);
      next?.classList.add('is-active', 'order-active');
    }
    activeOrder = order;
  };

  const syncCooldown = (id: 'dash' | 'horn'): void => {
    const cd = hudState.cooldowns[id];
    const liquid = liquids.get(id);
    const text = cdText.get(id);
    const el = slots.get(id);
    if (!liquid || !text || !el) return;
    const last = cdLast[id];
    if (cd.remaining <= 0 || cd.duration <= 0) {
      if (last.state === 'ready') return;
      last.state = 'ready';
      last.ratio = NaN;
      last.key = NaN;
      text.hidden = true;
      liquid.style.setProperty('--fill', '1');
      el.classList.remove('is-cooling');
      return;
    }
    if (last.state !== 'cooling') {
      last.state = 'cooling';
      text.hidden = false;
      el.classList.add('is-cooling');
    }
    // Quantise to 1/200: finer steps are invisible and this runs every frame.
    const fill = Math.round((1 - Math.min(1, Math.max(0, cd.remaining / cd.duration))) * 200) / 200;
    if (fill !== last.ratio) {
      last.ratio = fill;
      liquid.style.setProperty('--fill', String(fill));
    }
    // Whole seconds count down; under a second shows one decimal. Numeric key, so no string per frame.
    const whole = cd.remaining >= 1;
    const key = whole ? Math.ceil(cd.remaining) : Math.round(cd.remaining * 10);
    if (whole !== last.whole || key !== last.key) {
      last.whole = whole;
      last.key = key;
      text.textContent = whole ? String(key) : cd.remaining.toFixed(1);
    }
  };

  const sync = (): void => {
    syncCooldown('dash');
    syncCooldown('horn');
  };

  const flash = (id: ActionSlotId): void => {
    const slot = slots.get(id);
    if (!slot) return;
    slot.classList.remove('is-flash');
    // Restart CSS animation.
    void slot.offsetWidth;
    slot.classList.add('is-flash');
  };

  setOrder('none');

  return {
    root,
    setOrder,
    sync,
    flash,
    setInteractAvailable(available) {
      slots.get('interact')?.classList.toggle('is-disabled', !available);
    },
    setPointerLockHint(visible) {
      lockHint.classList.toggle('is-hidden', !visible);
    },
    setSquadVisible(visible) {
      for (const slot of orderSlots) slot.hidden = !visible;
      if (ordersGap) ordersGap.hidden = !visible;
    },
  };
}

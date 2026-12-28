import { SKILL_WHEEL_TUNING } from '@peak/game-config';
import type { Order } from '../ai/orders';
import { kenneyIcon, kenneyIconUrl } from './icons';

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
  /** Sweep overlay: remaining/duration in seconds. duration<=0 clears. */
  setCooldown: (
    id: 'dash' | 'horn',
    remainingSec: number,
    durationSec: number,
  ) => void;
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

const SLOTS: readonly SlotDef[] = [
  {
    id: 'follow',
    key: '1',
    label: 'Form Up',
    icon: '/ui/icons/follow.svg',
    group: 'orders',
  },
  {
    id: 'hold',
    key: '2',
    label: 'Hold',
    icon: kenneyIconUrl('stop'),
    group: 'orders',
  },
  {
    id: 'charge',
    key: '3',
    label: 'Charge',
    icon: kenneyIconUrl('next'),
    group: 'orders',
  },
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
  const sweeps = new Map<'dash' | 'horn', HTMLElement>();
  const cdText = new Map<'dash' | 'horn', HTMLElement>();
  /** Last written cooldown values, so per-frame calls only touch the DOM on change. */
  const cdLast = new Map<'dash' | 'horn', { ratio: number; label: string }>();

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

    const slot = document.createElement('div');
    slot.className = 'action-slot';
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
      const sweep = document.createElement('div');
      sweep.className = 'action-slot-sweep';
      sweep.hidden = true;
      const text = document.createElement('span');
      text.className = 'action-slot-cd';
      text.hidden = true;
      slot.append(sweep, text);
      sweeps.set(def.id, sweep);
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

  const setCooldown = (
    id: 'dash' | 'horn',
    remainingSec: number,
    durationSec: number,
  ): void => {
    const sweep = sweeps.get(id);
    const text = cdText.get(id);
    if (!sweep || !text) return;
    const ready = remainingSec <= 0 || durationSec <= 0;
    if (ready) {
      cdLast.delete(id);
      sweep.hidden = true;
      text.hidden = true;
      sweep.style.setProperty('--cd', '0');
      slots.get(id)?.classList.remove('is-cooling');
      return;
    }
    // Quantise to 1/200 of the sweep: finer steps are invisible and this runs every frame.
    const ratio = Math.round(Math.min(1, Math.max(0, remainingSec / durationSec)) * 200) / 200;
    const label =
      remainingSec >= 1
        ? String(Math.ceil(remainingSec))
        : remainingSec.toFixed(1);
    sweep.hidden = false;
    text.hidden = false;
    if (cdLast.get(id)?.ratio !== ratio) {
      sweep.style.setProperty('--cd', String(ratio));
    }
    if (cdLast.get(id)?.label !== label) {
      text.textContent = label;
    }
    cdLast.set(id, { ratio, label });
    slots.get(id)?.classList.add('is-cooling');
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
    setCooldown,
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

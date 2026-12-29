import type { CoopPlayer } from '@peak/contracts';

/**
 * What the teammate strip reads. hp, maxHp and downed are not in CoopPlayer yet;
 * when absent the HP bar and the downed badge stay hidden.
 */
export type CoopHudPlayer = Pick<CoopPlayer, 'name' | 'connected'> & {
  hp?: number;
  maxHp?: number;
  downed?: boolean;
};

export type CoopRowText = {
  name: string;
  /** Null hides the HP bar. */
  hpFrac: number | null;
  hpText: string;
  /** Empty hides the badge. */
  badge: string;
  /** Zero hides the revive bar. */
  reviveFrac: number;
};

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Pure row formatting, so the text rules can be checked without a DOM. */
export function formatCoopRow(p: CoopHudPlayer, revive: number): CoopRowText {
  const { hp, maxHp } = p;
  const hasHp = hp !== undefined && maxHp !== undefined && maxHp > 0;
  return {
    name: p.name,
    hpFrac: hasHp ? clamp01(hp / maxHp) : null,
    hpText: hasHp ? `${Math.round(hp)}/${Math.round(maxHp)}` : '',
    badge: p.downed ? 'Downed' : p.connected ? '' : 'Offline',
    reviveFrac: clamp01(revive),
  };
}

export type CoopHud = {
  /**
   * Teammate rows only; `selfId` is skipped. `players` is `Map.entries()` of
   * session.players(). `reviveHold` maps a player id to revive progress 0..1.
   */
  update: (
    players: Iterable<[string, CoopHudPlayer]>,
    selfId: string,
    reviveHold: ReadonlyMap<string, number>,
  ) => void;
  dispose: () => void;
};

type Row = {
  el: HTMLElement;
  nameEl: HTMLElement;
  bar: HTMLElement;
  fill: HTMLElement;
  hpEl: HTMLElement;
  badgeEl: HTMLElement;
  revive: HTMLElement;
  reviveFill: HTMLElement;
  last: CoopRowText | null;
};

function makeRow(): Row {
  const el = document.createElement('div');
  el.className = 'coop-hud-row';
  const nameEl = document.createElement('span');
  nameEl.className = 'coop-hud-name';
  const bar = document.createElement('div');
  bar.className = 'coop-hud-bar';
  const track = document.createElement('div');
  track.className = 'hp-bar-track';
  const fill = document.createElement('div');
  fill.className = 'hp-bar-fill';
  track.append(fill);
  bar.append(track);
  const hpEl = document.createElement('span');
  hpEl.className = 'coop-hud-hp';
  const badgeEl = document.createElement('span');
  badgeEl.className = 'coop-hud-badge';
  const revive = document.createElement('div');
  revive.className = 'coop-hud-revive';
  const reviveFill = document.createElement('div');
  reviveFill.className = 'coop-hud-revive-fill';
  revive.append(reviveFill);
  el.append(nameEl, bar, hpEl, badgeEl, revive);
  return { el, nameEl, bar, fill, hpEl, badgeEl, revive, reviveFill, last: null };
}

/** Teammate strip centred above the action tray. Mount once per co-op session. */
export function createCoopHud(parent: HTMLElement): CoopHud {
  const root = document.createElement('div');
  root.id = 'coop-hud';
  parent.append(root);
  const rows = new Map<string, Row>();

  return {
    update(players, selfId, reviveHold) {
      const seen = new Set<string>();
      for (const [id, p] of players) {
        if (id === selfId) continue;
        seen.add(id);
        let row = rows.get(id);
        if (!row) {
          row = makeRow();
          rows.set(id, row);
          root.append(row.el);
        }
        const t = formatCoopRow(p, reviveHold.get(id) ?? 0);
        const last = row.last;
        // Write the DOM only for fields that changed; this runs at the status rate.
        if (last?.name !== t.name) row.nameEl.textContent = t.name;
        if (last?.hpFrac !== t.hpFrac) {
          row.bar.hidden = t.hpFrac === null;
          if (t.hpFrac !== null) row.fill.style.width = `${(t.hpFrac * 100).toFixed(1)}%`;
        }
        if (last?.hpText !== t.hpText) row.hpEl.textContent = t.hpText;
        if (last?.badge !== t.badge) {
          row.badgeEl.textContent = t.badge;
          row.badgeEl.hidden = t.badge === '';
        }
        if (last?.reviveFrac !== t.reviveFrac) {
          row.revive.hidden = t.reviveFrac === 0;
          row.reviveFill.style.width = `${(t.reviveFrac * 100).toFixed(1)}%`;
        }
        row.last = t;
      }
      for (const [id, row] of rows) {
        if (seen.has(id)) continue;
        row.el.remove();
        rows.delete(id);
      }
    },
    dispose() {
      root.remove();
      rows.clear();
    },
  };
}

/**
 * Headless self-check for co-op allies: follow toward the owner's slot, leash snap-back,
 * nearest foe in reach, the melee swing timing, and hurt. No Colyseus, no network.
 * Run: `pnpm --filter @peak/api exec tsx src/allies.check.ts`.
 */
import assert from 'node:assert/strict';
import { CONFIG } from '@peak/game-config';
import { allySlot, pickNearestFoeInReach, stepAllyFollow, type AllyFoe } from '@peak/sim';
import { alliesForRoom, createAllyService, type AllyRecord } from './allies';

const DT = 1 / 60;
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

// Slot: offset (x lateral, z behind) turns with the owner's yaw. Yaw 0: forward is +z. Yaw π/2: forward is +x.
{
  const s0 = allySlot({ x: 0, z: 0, yaw: 0 }, { x: 1, z: -2 });
  near(s0.x, 1);
  near(s0.z, -2);
  const s90 = allySlot({ x: 0, z: 0, yaw: Math.PI / 2 }, { x: 1, z: -2 });
  near(s90.x, -2);
  near(s90.z, -1);
}

// Follow: from behind the slot the ally walks toward it, never past it, and settles inside the arrive radius.
{
  const owner = { x: 0, z: 0, yaw: 0 };
  const slot = allySlot(owner, CONFIG.party.slotOffsets[0]!);
  const t = {
    maxSpeed: CONFIG.party.formWalk,
    catchUp: CONFIG.party.followCatchUp,
    arriveRadius: CONFIG.party.followArriveRadius,
    leash: CONFIG.party.looseLeash,
  };
  let a = { x: slot.x, z: slot.z - 4 };
  let prev = Math.hypot(a.x - slot.x, a.z - slot.z);
  for (let i = 0; i < 600; i++) {
    const f = stepAllyFollow(a, owner, slot, DT, t);
    assert.equal(f.snapped, false);
    a = f;
    const d = Math.hypot(a.x - slot.x, a.z - slot.z);
    assert.ok(d <= prev + 1e-9, 'follow must close the gap');
    prev = d;
  }
  assert.ok(prev <= t.arriveRadius + 1e-6, `settled at ${prev}`);
}

// Leash: past the leash the ally snaps to its slot in one step.
{
  const owner = { x: 0, z: 0, yaw: 0 };
  const slot = allySlot(owner, CONFIG.party.slotOffsets[1]!);
  const f = stepAllyFollow({ x: 20, z: 0 }, owner, slot, DT, {
    maxSpeed: 6,
    catchUp: 3,
    arriveRadius: 0.45,
    leash: CONFIG.party.looseLeash,
  });
  assert.equal(f.snapped, true);
  near(f.x, slot.x);
  near(f.z, slot.z);
}

// Nearest foe in reach: the closest one inside reach wins; none outside reach gives null.
{
  const foes: AllyFoe[] = [
    { id: 'far', x: 1.4, z: 0 },
    { id: 'near', x: 0.5, z: 0 },
    { id: 'out', x: 5, z: 0 },
  ];
  assert.equal(pickNearestFoeInReach(0, 0, foes, CONFIG.combat.allyRange)?.id, 'near');
  assert.equal(pickNearestFoeInReach(0, 0, [{ id: 'out', x: 5, z: 0 }], CONFIG.combat.allyRange), null);
}

// Spawn cap: heroes plus allies stay within maxIncludingMainCharacter.
{
  const max = CONFIG.party.maxIncludingMainCharacter;
  assert.equal(alliesForRoom(99, 1), Math.min(max - 1, CONFIG.party.slotOffsets.length));
  assert.equal(alliesForRoom(99, max), 0);
  assert.equal(alliesForRoom(2, 2), 2);
  assert.equal(alliesForRoom(-3, 1), 0);
  assert.equal(alliesForRoom(9, 1, 2), 2, 'scenario ally cap');
  assert.equal(alliesForRoom(Number.NaN, 1), 0);
}

// Service: an ally strikes the foe in reach on the swing timing, one blow per swing, and a hit lands through hurt.
{
  const records = new Map<string, AllyRecord>();
  const strikes: { id: string; damage: number }[] = [];
  // The foe sits beside the ally's slot, so the ally stands in reach and keeps swinging.
  const slot = allySlot({ x: 0, z: 0, yaw: 0 }, CONFIG.party.slotOffsets[0]!);
  const foe: AllyFoe = { id: 'hostile:0', x: slot.x + 0.5, z: slot.z };
  const players = new Map([['hero-a', { x: 0, z: 0, yaw: 0, ready: true, connected: true }]]);
  const svc = createAllyService({
    records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
    makeRecord: () => ({ owner: '', x: 0, y: 0, z: 0, yaw: 0, state: '', stateStart: 0, hitStart: 0, hp: 0, maxHp: 0 }),
    players: () => players,
    requested: () => 1,
    hostiles: () => ({
      foes: () => [foe],
      strike: (id, damage) => void strikes.push({ id, damage }),
    }),
  });
  let now = 0;
  for (let i = 0; i < 300; i++) {
    now += DT * 1000;
    svc.step(DT, now);
  }
  // Each swing is windup + active + recover, then a 1 s cooldown: more than one blow over 5 s, one per swing.
  assert.ok(strikes.length >= 2 && strikes.length <= 4, `strikes ${strikes.length}`);
  assert.equal(strikes[0]!.id, 'hostile:0');
  assert.equal(strikes[0]!.damage, CONFIG.combat.allyDamage);
  assert.equal(records.get('ally:0')?.owner, 'hero-a');

  // Hurt: an ally takes a hit, goes into i-frames, dies at zero; a non-ally id is left to the hero path.
  const ally = svc.heroes()[0]!;
  assert.equal(svc.hurt('hero-a', 5, now), false);
  assert.equal(svc.hurt(ally.id, 5, now), true);
  svc.hurt(ally.id, 1, now + 1); // inside i-frames: no damage
  svc.step(DT, now + 2);
  assert.equal(records.get('ally:0')?.hp, CONFIG.combat.allyMaxHp - 5);
  svc.hurt(ally.id, 1000, now + 10_000);
  svc.step(DT, now + 10_001);
  assert.equal(records.get('ally:0')?.state, 'dead');
  assert.equal(ally.alive, false);
}

console.log('allies check: ok');

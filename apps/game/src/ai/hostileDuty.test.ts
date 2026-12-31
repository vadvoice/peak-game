// Duty clip and slot checks (no browser): `pnpm exec tsx --test src/ai/hostileDuty.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HostileDutyKind, HostileDutyPoi, HostileSpawn } from '@peak/game-config';
import { createActivitySlotBook } from './activityCycle';
import { DUTY_ACTIVITY, createHostileDutyState, stepHostileDuty } from './hostileDuty';
import { stepDutyBody, type DutyBodyDeps } from './enemyPeace';

const ALL_KINDS: HostileDutyKind[] = [
  'patrol', 'post', 'pace', 'skirmish', 'lookout', 'drill', 'sit', 'forge', 'trade', 'tend',
];

const bench: HostileDutyPoi = {
  id: 'bench',
  kind: 'sit',
  x: 1,
  z: 2,
  faceYaw: 0,
  durationSec: [2, 2],
  exclusive: true,
};

test('every duty kind has an activity clip entry (clip or explicit null)', () => {
  for (const kind of ALL_KINDS) {
    assert.ok(kind in DUTY_ACTIVITY, `${kind} missing from DUTY_ACTIVITY`);
  }
  assert.equal(DUTY_ACTIVITY.sit, 'sitFloorIdle');
  assert.equal(DUTY_ACTIVITY.forge, 'hammering');
  assert.equal(DUTY_ACTIVITY.trade, 'interact');
  assert.equal(DUTY_ACTIVITY.tend, 'interact');
  assert.equal(DUTY_ACTIVITY.patrol, null);
});

function fakeDeps(
  spawn: HostileSpawn,
  owner: number,
): { deps: DutyBodyDeps; clips: Array<string | null> } {
  const clips: Array<string | null> = [];
  const state = createHostileDutyState(spawn, owner);
  const deps: DutyBodyDeps = {
    dt: 0.1,
    x: spawn.x,
    z: spawn.z,
    ownerId: owner,
    duty: state,
    canBlock: false,
    animator: {
      setIdleB() {},
      setActivity(name: string | null) {
        clips.push(name);
      },
    } as never,
    releaseTokens() {},
    resumeHome: false,
    setLinvelSteered() {},
    faceToward() {},
    setBlocking() {},
  };
  return { deps, clips };
}

test('a sit POI reaches act, sets sitFloorIdle, and clears when the leg ends', () => {
  const spawn: HostileSpawn = {
    x: bench.x,
    z: bench.z,
    posts: [bench],
    patrolRoute: [],
    homePostId: 'bench',
    schedule: ['sit'],
  };
  const { deps, clips } = fakeDeps(spawn, 0);
  // Travel timer runs out, POI is claimed, guard is already on it: it acts next frame.
  for (let i = 0; i < 6 && deps.duty.phase !== 'act'; i++) stepDutyBody(deps);
  assert.equal(deps.duty.phase, 'act');
  stepDutyBody(deps);
  assert.equal(deps.duty.clip, 'sitFloorIdle');
  assert.deepEqual(clips, ['sitFloorIdle']);
  // Act leg ends: the next frame is travel, so the clip is cleared.
  deps.duty.timer = 0;
  stepDutyBody(deps);
  stepDutyBody(deps);
  assert.equal(deps.duty.clip, null);
  assert.deepEqual(clips, ['sitFloorIdle', null]);
});

test('a kind with no POIs falls back to patrol without throwing', () => {
  const spawn: HostileSpawn = {
    x: 0,
    z: 0,
    posts: [{ ...bench, id: 'walk', kind: 'patrol', exclusive: false }],
    patrolRoute: [],
    homePostId: 'walk',
    schedule: ['forge'],
  };
  const state = createHostileDutyState(spawn, 901);
  const book = createActivitySlotBook();
  state.timer = 0;
  stepHostileDuty(state, 901, book, 0, 0, 0.1);
  assert.equal(state.activityId, null);
  assert.equal(state.actKind, 'patrol');
});

test('an exclusive POI is never reserved by two owners', () => {
  const book = createActivitySlotBook();
  const owners = [0, 1];
  const states = owners.map((owner) =>
    createHostileDutyState(
      { x: bench.x, z: bench.z, posts: [bench], patrolRoute: [], homePostId: 'bench', schedule: ['sit'] },
      owner,
    ),
  );
  let peakHolders = 0;
  for (let tick = 0; tick < 40; tick++) {
    owners.forEach((owner, i) => stepHostileDuty(states[i]!, owner, book, bench.x, bench.z, 0.1));
    const holders = states.filter((s) => s.activityId === bench.id);
    peakHolders = Math.max(peakHolders, holders.length);
    assert.ok(holders.length <= 1, 'two owners hold the exclusive bench');
  }
  assert.equal(peakHolders, 1, 'the bench was actually claimed');
});

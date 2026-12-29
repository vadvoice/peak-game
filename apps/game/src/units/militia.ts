import type * as THREE from 'three';
import { BRAIN_NPC, CONFIG } from '@peak/game-config';
import {
  createBrain,
  MILITIA_BRAIN,
  stepBrain,
  type Brain,
  type MilitiaCtx,
  type NpcFoe,
} from '@peak/sim';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import { NO_HIT, type HitResult, type MeleeHit } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { CharacterClips, ActivityAnimName } from './characterAnimator';
import { createVillager, type Villager } from './villager';
import { attachSword } from './weapon';
import { driveNpcBody, type Foe } from '../villages/npcActivity';
import { sampleHeight } from '../world/landform';

/**
 * Militia: player-side guard with a sword and its own HP. Built on the villager body.
 * Team 'party' so hostiles can target it (their target list lives outside this module).
 */
export type Militia = Villager & {
  team: 'party';
  alive: boolean;
  brain: Brain<MilitiaCtx>;
  ctx: MilitiaCtx;
  activityAnim: ActivityAnimName | null;
  simAcc: number;
  animAcc: number;
  position(): { x: number; y: number; z: number };
  takeHit(hit: MeleeHit): HitResult;
};

export type MilitiaPeople = {
  militia: Militia[];
  update: (dt: number, camera?: THREE.Camera) => void;
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
};

const FIGHTER = CONFIG.combat.squadRoles.fighter;

export async function createMilitia(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
  post: { x: number; z: number },
): Promise<Militia> {
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const y = sampleHeight(post.x, post.z) + capsuleHalfHeight + capsuleRadius;
  const base = await createVillager(
    physics,
    scene,
    { x: post.x, y, z: post.z },
    clips,
    { kind: 'rogue', homeX: post.x, homeZ: post.z, tintHue: 0.02, hireable: false },
  );
  await attachSword(base.visual);

  const ctx: MilitiaCtx = {
    t: BRAIN_NPC.militia,
    walkSpeed: CONFIG.hub.walkSpeed,
    x: post.x,
    z: post.z,
    hp: FIGHTER.maxHp,
    maxHp: FIGHTER.maxHp,
    postX: post.x,
    postZ: post.z,
    foes: [],
    target: -1,
    strikeCd: 0,
    sec: 0,
    vx: 0,
    vz: 0,
    faceX: 0,
    faceZ: 0,
    strike: -1,
    alarmRaised: false,
  };
  const militia: Militia = Object.assign(base, {
    team: 'party' as const,
    alive: true,
    brain: createBrain(MILITIA_BRAIN, ctx),
    ctx,
    activityAnim: null,
    simAcc: 0,
    animAcc: 0,
    position() {
      return base.body.translation();
    },
    takeHit(hit: MeleeHit): HitResult {
      if (!militia.alive) return NO_HIT;
      // shortcut: no hit flash or knockback on militia yet, add with the squad hit feel.
      ctx.hp = Math.max(0, ctx.hp - hit.damage);
      militia.alive = ctx.hp > 0;
      return { hit: true, killed: !militia.alive, damage: hit.damage };
    },
  });
  return militia;
}

/**
 * Drive one militia for a physics step. `refs` are the foes the percept was built from, so a
 * strike index maps back to the live hostile.
 */
function stepMilitia(
  physics: PhysicsWorld,
  m: Militia,
  dt: number,
  percept: NpcFoe[],
  refs: readonly Foe[],
): void {
  const t = m.body.translation();
  const c = m.ctx;
  c.x = t.x;
  c.z = t.z;
  c.foes = percept;
  c.strike = -1;
  c.alarmRaised = false;
  const wasDown = m.brain.state === 'down';
  stepBrain(m.brain, c, dt);
  const down = m.brain.state === 'down';
  if (down !== wasDown) m.collider.setEnabled(!down);
  m.alive = c.hp > 0;

  if (c.strike >= 0) {
    const foe = refs[c.strike];
    if (foe?.alive) {
      const p = foe.position();
      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const d = Math.hypot(dx, dz) || 1;
      foe.takeHit({
        damage: FIGHTER.damage,
        dirX: dx / d,
        dirZ: dz / d,
        impulse: FIGHTER.impulse,
        stagger: false,
      });
    }
  }

  driveNpcBody(physics, m, c.vx, c.vz, c.faceX, c.faceZ, dt);

  const s = m.brain.state;
  const want: ActivityAnimName | null =
    s === 'post' || s === 'alarm' ? 'blocking' : s === 'down' ? 'lieIdle' : null;
  if (want !== m.activityAnim) {
    m.activityAnim = want;
    m.animator.setActivity(want);
  }
}

/** Spawn one militia per post and drive them. `foes` is the live hostile list. */
export async function createMilitiaPeople(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
  posts: readonly { x: number; z: number }[],
  foes: () => readonly Foe[],
): Promise<MilitiaPeople> {
  const militia: Militia[] = [];
  for (const post of posts) militia.push(await createMilitia(physics, scene, clips, post));

  const percept: NpcFoe[] = [];
  let refs: Foe[] = [];

  const update = (dt: number, camera?: THREE.Camera): void => {
    const list = foes();
    percept.length = 0;
    refs = [];
    for (const f of list) {
      const p = f.position();
      percept.push({ x: p.x, z: p.z, alive: f.alive });
      refs.push(f);
    }
    const frustum = cullFrustum(camera);
    for (const m of militia) {
      m.simAcc += dt;
      if (frustum && m.simAcc < OFFSCREEN_STEP_SEC) {
        const p = m.body.translation();
        if (!inFrustum(frustum, p.x, p.y, p.z)) continue;
      }
      stepMilitia(physics, m, m.simAcc, percept, refs);
      m.simAcc = 0;
    }
  };

  const updateAnim = (dt: number, camera?: THREE.Camera): void => {
    const frustum = cullFrustum(camera);
    for (const m of militia) {
      m.animAcc += dt;
      if (frustum && m.animAcc < OFFSCREEN_STEP_SEC) {
        const p = m.body.translation();
        if (!inFrustum(frustum, p.x, p.y, p.z)) continue;
      }
      m.animator.update(m.animAcc, m.horizontalSpeed);
      m.animAcc = 0;
    }
  };

  const sync = (): void => {
    for (const m of militia) m.syncMesh();
  };

  return { militia, update, updateAnim, sync };
}

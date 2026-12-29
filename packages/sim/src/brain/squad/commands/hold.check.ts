/** Self-check for the hold command. Run: `apps/api/node_modules/.bin/tsx packages/sim/src/brain/squad/commands/hold.check.ts` */
/** Plain TS: console is declared here because the sim lib has no DOM/node types. */
declare const console: { log(msg: string): void };

import { holdIntent, type SquadHoldTuning } from './hold';
import type {
  SquadCtx,
  SquadFriend,
  SquadIntent,
  SquadMemory,
  SquadPercept,
  SquadRole,
  SquadStance,
  SquadThreat,
  SquadTuning,
} from '../types';

function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-hold: ${msg}`);
}

const stance = (leashM: number, aggroM: number): SquadStance => ({
  leashM,
  aggroM,
  urgency: 1,
  maxSpeed: 3,
  catchUp: 2.4,
});

const TUNE = {
  stance: {
    none: stance(14, 6),
    follow: stance(6, 10),
    hold: stance(4, 9),
    charge: stance(30, 25),
  },
  walkSpeed: 6,
  minKeepSpeed: 0.55,
  jogSpeed: 5.4,
  dodgeBurstMult: 0.65,
  windupSec: 0.45,
  ackSec: 0.28,
  ackCloseM: 1.2,
  arriveM: 0.45,
  comfortM: 2.4,
  keepUpRadiusM: 6,
  maxAttackers: 3,
  overcrowdPenalty: 4,
  retargetSec: 0.25,
  engageSlackM: 0.5,
  interceptM: 4.5,
  coverM: 2.2,
  fallbackHp: 0.3,
  fallbackRecoverHp: 0.55,
  kiteM: 3.2,
  kiteStepM: 1.8,
  behindM: 2.2,
  hold: { arcRadiusM: 3.2, arcSpanRad: 1.35, rangedBackM: 2.2, arcDepthFrac: 0.35 },
} as unknown as SquadTuning & { hold: SquadHoldTuning };

type Member = { id: number; x: number; z: number; ranged: boolean; hpFrac?: number };

/** Hero at origin facing +z; anchor on the hero; `me` is the member being stepped. */
function ctxFor(role: SquadRole, me: Member, members: Member[], threats: SquadThreat[], heroDown = false): SquadCtx {
  const self = {
    id: me.id,
    x: me.x,
    z: me.z,
    yaw: 0,
    hpFrac: me.hpFrac ?? 1,
    ranged: me.ranged,
    speedScale: 1,
    fightRange: 1.4,
    orbitAngle: 0,
    orbitR: 2,
  };
  const friends: SquadFriend[] = members.map((m) => ({
    id: m.id,
    x: m.x,
    z: m.z,
    hpFrac: m.hpFrac ?? 1,
    ranged: m.ranged,
    focusId: -1,
  }));
  const p: SquadPercept = {
    self,
    hero: { x: 0, z: 0, yaw: 0, down: heroDown },
    order: 'hold',
    anchor: { x: 0, z: 0 },
    faceYaw: 0,
    hornMove: 1,
    threats,
    friends,
  };
  const mem: SquadMemory = { reactLeft: 0, ackLeft: 0, phaseT: 0, focusId: -1, retargetCd: 0 };
  const out: SquadIntent = { go: null, speed: 0, yaw: null, focusId: -1, allowMelee: false, brace: false, jog: false };
  return { tune: TUNE, role, p, mem, out };
}

/** Copy the intent out of the shared scratch so later calls cannot change it. */
function step(c: SquadCtx) {
  holdIntent(c);
  const o = c.out;
  return {
    go: o.go ? { x: o.go.x, z: o.go.z } : null,
    speed: o.speed,
    yaw: o.yaw,
    focusId: o.focusId,
    allowMelee: o.allowMelee,
    brace: o.brace,
  };
}

const fighter = (id: number, x: number, z: number, hpFrac?: number): Member => ({ id, x, z, ranged: false, hpFrac });
const archer = (id: number, x: number, z: number): Member => ({ id, x, z, ranged: true });

// 1. Fighters spread across the front arc, not stacked.
{
  const members = [fighter(1, 0, 0), fighter(2, 0, 0), fighter(3, 0, 0), fighter(4, 0, 0)];
  const pts = members.map((m) => step(ctxFor('fighter', m, members, [])).go!);
  for (let i = 0; i < pts.length; i++) {
    assert(pts[i]!.z > 1.5, `fighter ${i + 1} slot not in front of hero (z=${pts[i]!.z.toFixed(2)})`);
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z);
      assert(d > 0.8, `fighters ${i + 1} and ${j + 1} stacked (d=${d.toFixed(2)})`);
    }
  }
  const xs = pts.map((p) => p.x);
  assert(Math.max(...xs) - Math.min(...xs) > 3, 'fighters not spread laterally');
}

// 2. Archers sit behind the fighters.
{
  const members = [fighter(1, 0, 0), fighter(2, 0, 0), fighter(3, 0, 0), archer(4, 0, 0)];
  const archerGo = step(ctxFor('archer', members[3]!, members, [])).go!;
  for (const m of members.slice(0, 3)) {
    const fz = step(ctxFor('fighter', m, members, [])).go!.z;
    assert(archerGo.z < fz - 1.5, `archer not behind fighter ${m.id} (archer z=${archerGo.z.toFixed(2)}, fighter z=${fz.toFixed(2)})`);
  }
}

// 3. A foe closing inside kite distance makes the archer back off and shoot it.
{
  const threat: SquadThreat = { id: 7, x: 0, z: 2.0 };
  const members = [fighter(1, 0, 3), archer(4, 0, 0)];
  const r = step(ctxFor('archer', members[1]!, members, [threat]));
  assert(r.go !== null && r.go.z < 0, `archer did not back off (go=${JSON.stringify(r.go)})`);
  assert(r.focusId === 7 && r.allowMelee, 'kiting archer does not shoot the foe');
  // Outside kite distance the archer keeps its band instead of retreating.
  const far: SquadThreat = { id: 8, x: 0, z: 6.0 };
  const calm = step(ctxFor('archer', members[1]!, members, [far]));
  assert(calm.go === null || calm.go.z > -0.5, 'archer backed off from a foe outside kite distance');
}

// 4. A settled fighter braces and stands still.
{
  const members = [fighter(1, 0, 0), fighter(2, 0, 0), fighter(3, 0, 0)];
  const first = step(ctxFor('fighter', members[1]!, members, [])).go!;
  const placed = [fighter(1, 0, 0), fighter(2, first.x, first.z), fighter(3, 0, 0)];
  const settled = step(ctxFor('fighter', placed[1]!, placed, []));
  assert(settled.brace === true, 'settled fighter did not brace');
  assert(settled.go === null && settled.speed === 0, 'settled fighter still moving');
}

// 5. A downed hero makes the nearest fighter break the line to cover.
{
  const threat: SquadThreat = { id: 9, x: 0, z: 6 };
  const members = [fighter(1, 1, 3), fighter(2, -1.5, 0), fighter(3, 1.5, 0)];
  const covering = step(ctxFor('fighter', members[0]!, members, [threat], true));
  assert(covering.focusId === 9, 'nearest fighter did not take the downed hero threat');
  assert(covering.go !== null && Math.abs(covering.go.x) < 0.01 && Math.abs(covering.go.z - 2.2) < 0.01,
    `cover spot wrong (go=${JSON.stringify(covering.go)})`);
  // Not nearest: stays on the line (may fight a foe inside its leash) and never steps to the cover spot.
  const holding = step(ctxFor('fighter', members[1]!, members, [threat], true));
  const atCover = holding.go !== null && Math.abs(holding.go.x) < 0.01 && Math.abs(holding.go.z - 2.2) < 0.01;
  assert(!atCover, 'a fighter that is not nearest stepped to the cover spot');
}

// 6. A hurt friend pressed by a foe pulls the nearest fighter off the line.
{
  const threat: SquadThreat = { id: 5, x: -3, z: 2.5 };
  const members = [fighter(1, 1, 3), fighter(2, -2, -1), fighter(3, 1.5, 0), archer(4, -3, 0)];
  members[3]!.hpFrac = 0.2;
  members[3]!.ranged = true;
  const pulled = step(ctxFor('fighter', members[1]!, members, [threat]));
  assert(pulled.focusId === 5, 'nearest fighter did not cover the hurt friend');
}

console.log('check-hold: 6 scenarios passed');

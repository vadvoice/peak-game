import { createBrain } from '../machine';
import { createChaseWatch } from '../../hostile/chase';
import { hostileBrainDef, hostileGo } from './states';
import type { HostileCtx, HostileIo, HostileKind, HostileOut, HostileTune, HostileVec2 } from './types';

export type CreateHostileMindArgs = {
  kind: HostileKind;
  tune: HostileTune;
  io: HostileIo;
  home: HostileVec2;
  side: 1 | -1;
};

function emptyOut(): HostileOut {
  return {
    loco: 'hold',
    vx: 0,
    vz: 0,
    look: 0,
    face: null,
    brace: false,
    idleB: null,
    hop: false,
    resumeHome: false,
  };
}

/** A hostile's brain, starting on duty at home. */
export function createHostileMind(args: CreateHostileMindArgs): HostileCtx {
  const ctx: HostileCtx = {
    kind: args.kind,
    tune: args.tune,
    io: args.io,
    home: { x: args.home.x, z: args.home.z },
    side: args.side,
    machine: null as unknown as HostileCtx['machine'],
    get phase() {
      return ctx.machine.state as HostileCtx['phase'];
    },
    x: args.home.x,
    z: args.home.z,
    contact: false,
    hero: null,
    heroKnocked: false,
    heroOpen: false,
    hpFrac: 1,
    pack: { hurt: null, any: null, nearCount: 0 },
    chargers: 0,
    chargerAt: null,
    stagger: false,
    dead: false,
    timer: 0,
    engagedSec: 0,
    restLeft: 0,
    chargeSetSec: 0,
    chargeArmed: true,
    lure: null,
    lastSeen: null,
    returnHome: false,
    chase: createChaseWatch(args.home.x, args.home.z),
    out: emptyOut(),
  };
  ctx.machine = createBrain(hostileBrainDef(args.kind), ctx);
  return ctx;
}

/** Full soft reset to home on duty (respawn, or a leash-free return). Keeps the body's own position. */
export function resetHostileMind(c: HostileCtx): void {
  c.timer = 0;
  c.engagedSec = 0;
  c.restLeft = 0;
  c.chargeSetSec = 0;
  c.chargeArmed = true;
  c.lure = null;
  c.lastSeen = null;
  c.returnHome = false;
  c.stagger = false;
  c.dead = false;
  c.chase.stuckSec = 0;
  c.chase.prevX = c.home.x;
  c.chase.prevZ = c.home.z;
  hostileGo(c, 'duty');
}

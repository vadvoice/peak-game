import type * as THREE from 'three';
import { CONFIG, HIT_CROWD_WINDOW_MS } from '@peak/game-config';
import { COOP_REVENGE_PHASES, coopActionId, type CoopActionName, type CoopPlayer } from '@peak/contracts';
import type { MainCharacter } from '../player/mainCharacterController';
import type { CharacterClips } from '../units/characterAnimator';
import type { Pose } from './session';
import { kenneyIcon } from '../ui/icons';
import { createRemoteHeroes } from './remoteHeroes';
import { createRemoteHostiles } from './remoteHostiles';
import { createCoopBreakables } from './breakables';
import { createCoopHits } from './hits';
import { joinCoop } from './session';
import { createRemoteAllies, parseAlliesParam, parseLayersParam } from './remoteAllies';
import { playLayered, preloadLayeredSfx } from '../audio/layeredSfx';
import { distanceFrom, hitEventOf, shouldPlayBlowSound } from './remoteFxRules';
import { createRemoteSpirits } from './remoteSpirit';
import { createCoopHud } from '../ui/coopHud';
import { hudState } from '../ui/hudState';
import type { PhysicsWorld } from '../physics/world';
import type { DustPool } from '../feel/dustPool';
import type { JuiceSystem } from '../feel/juice';

/** Co-op glue for a pad: join, publish the local hero, draw the others. */
export async function startCoop(args: {
  app: HTMLElement;
  scene: THREE.Scene;
  clips: CharacterClips;
  bodyGlb?: string;
  code: string;
  physics: PhysicsWorld;
  dust: DustPool;
  juice: JuiceSystem;
}) {
  const name = new URLSearchParams(location.search).get('name')?.trim().slice(0, 24) || 'Hetman';
  // `?layers=0` keeps the old co-op sounds (no layered playback).
  const layered = parseLayersParam(location.search);
  if (layered) preloadLayeredSfx();
  const blowAt = new Map<string, number>();
  const session = await joinCoop(args.code, name, parseAlliesParam(location.search));
  const remotes = await createRemoteHeroes(args.scene, args.clips, args.dust, args.bodyGlb);
  const hostiles = await createRemoteHostiles(args.scene, args.clips, args.physics, layered, blowAt);
  const allies = await createRemoteAllies(args.scene, args.clips, layered);
  const spirits = createRemoteSpirits(args.scene);
  const breakables = createCoopBreakables(session);
  // Hit effects for every accepted blow except this client's own (its hit plays from the local path).
  session.onHitAccepted((ev) => {
    if (ev.attacker === session.sessionId) return;
    if (layered) {
      const now = performance.now();
      if (shouldPlayBlowSound(blowAt.get(ev.targetId) ?? -Infinity, now, HIT_CROWD_WINDOW_MS)) {
        blowAt.set(ev.targetId, now);
        playLayered(hitEventOf(ev.kind), { distanceM: distanceFrom(heroXZ(), ev.x, ev.z), heavy: ev.killed, fromHero: false });
      }
    }
    const from = session.players().get(ev.attacker);
    let dirX = 1;
    let dirZ = 0;
    if (from) {
      const dx = ev.x - session.smooth(from, 'x');
      const dz = ev.z - session.smooth(from, 'z');
      const len = Math.hypot(dx, dz);
      if (len > 1e-3) {
        dirX = dx / len;
        dirZ = dz / len;
      }
    }
    if (remotes.heavy().has(ev.attacker)) {
      args.juice.emitImpact({
        x: ev.x,
        y: ev.y,
        z: ev.z,
        dirX,
        dirZ,
        tier: ev.killed ? 'kill' : 'medium',
        playerInvolved: false,
      });
    } else {
      args.dust.emit(ev.x, ev.y, ev.z, 1);
    }
  });
  // The hero the last fixed step published; a hit reads its live move.
  let liveHero: MainCharacter | null = null;
  /** The local hero's ground point, or null before the first publish. */
  const heroXZ = (): { x: number; z: number } | null => {
    if (!liveHero) return null;
    const t = liveHero.body.translation();
    return { x: t.x, z: t.z };
  };
  const hits = createCoopHits(
    {
      sessionId: session.sessionId,
      serverNow: () => session.clock.serverNow(),
      hit: (req) => session.hit(req),
    },
    () => liveHero?.combatMoveId() ?? null,
  );

  if (import.meta.env.DEV) {
    // Dev-only read-only probe for scripts/check-coop-two-client.mjs: plain copies, never live Colyseus objects.
    let probeHits = 0;
    (window as unknown as { __coopProbe?: unknown }).__coopProbe = {
      status: () => session.status(),
      code: session.code,
      sessionId: session.sessionId,
      players: () =>
        [...session.players()].map(([id, p]) => ({
          id,
          name: p.name,
          x: p.x,
          y: p.y,
          z: p.z,
          slot: p.slot,
          ready: p.ready,
          hp: p.hp,
          maxHp: p.maxHp,
          downed: p.downed,
        })),
      breakables: () =>
        [...session.breakables().values()].map((b) => ({
          id: b.id,
          hp: b.hp,
          state: b.state,
          fallDir: b.fallDir,
          startTick: b.startTick,
        })),
      /** Dev write hook for the two-client check: one breakable blow from this client, through the server's range check. */
      hitBreakable: (id: string, damage: number) => {
        probeHits += 1;
        session.hitBreakable({ id, hitDir: 0, damage, eventId: `${session.sessionId}:probe${probeHits}` });
      },
      hostiles: () =>
        [...session.hostiles().values()].map((h) => ({
          archetype: h.archetype,
          x: h.x,
          y: h.y,
          z: h.z,
          state: h.state,
          hp: h.hp,
          maxHp: h.maxHp,
        })),
    };
  }

  // A reload of the host tab rejoins this room instead of opening another one.
  const url = new URL(location.href);
  url.searchParams.set('coop', session.code);
  history.replaceState(null, '', url);

  const panel = document.createElement('div');
  panel.className = 'coop-panel';
  const status = document.createElement('div');
  const invite = document.createElement('div');
  invite.className = 'coop-invite';
  url.searchParams.delete('name'); // the friend picks their own
  invite.textContent = url.href;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.replaceChildren(kenneyIcon('share'), 'Copy invite');
  copy.onclick = async () => {
    await navigator.clipboard.writeText(url.href);
    copy.replaceChildren(kenneyIcon('checkmark'), 'Copied');
  };
  panel.append(status, invite, copy);
  args.app.append(panel);
  const teammates = createCoopHud(args.app);
  let shown = '';
  let sinceStatus = Infinity;
  /** Renders the status line from hudState.coop; writes the DOM only when the text moved. */
  const syncStatus = (): void => {
    const c = hudState.coop;
    const text = `Co-op ${c.code} · ${c.status} · ${c.players}/${CONFIG.net.maxPlayers}: ${c.names}`;
    if (text !== shown) status.textContent = shown = text;
  };

  const sendEvery = 1 / CONFIG.net.tickHz;
  let sinceSend = sendEvery;
  // The server keeps the last pose it got, so an unchanged hero sends nothing;
  // a heartbeat keeps the link visibly alive and resends the pose.
  const MOVE_EPS = 1e-3;
  const HEARTBEAT_SEC = 1;
  let sinceSent = 0;
  let last: Pose | null = null;
  // The hero's live action and when it started (server ms). A new start is any change of
  // name, or a combo progress that drops (the same string chained again).
  let action: CoopActionName = 'none';
  let actionTick = 0;
  let lastProgress = 0;
  let lastReviving = false;
  // Server ms when the local revive hold began. The server keeps hold progress private, so the bar is local.
  let reviveSince = 0;
  const reviveBar = new Map<string, number>();
  // Airborne edges give the take-off and touchdown ticks (a walk off a ledge reads as a take-off).
  let lastAirborne = false;
  let jumpTick = 0;
  let landTick = 0;

  /** The server owns HP and downed: the local hero follows them. Vignette and HP bar read this hero. */
  const syncSelf = (self: CoopPlayer, hero: MainCharacter): void => {
    if (self.downed && !hero.downed) {
      // A lethal blow runs the local death sequence.
      hero.takeHit({ damage: Infinity, dirX: 0, dirZ: 0, impulse: 0, stagger: false });
    } else if (!self.downed && hero.downed) {
      // Revived where the hero lies; respawn also gives brief invulnerability.
      const t = hero.body.translation();
      hero.respawn({ x: t.x, y: t.y, z: t.z });
    }
    // A partial blow: the server owns the number, but the solo hurt reaction (vignette, hitstun, flinch) plays here.
    if (!self.downed && !hero.downed && self.hp > 0 && hero.hp > self.hp) {
      // The blow's direction is not on the wire, so the recoil has no bearing; the reaction still reads.
      hero.takeHit({ damage: hero.hp - self.hp, dirX: 0, dirZ: 0, impulse: 0, stagger: true });
    }
    if (hero.hp !== self.hp) hero.hp = self.hp;
  };

  return {
    spawnOffset: CONFIG.net.spawnOffsets[session.slot] ?? { x: 0, z: 0 },
    /** Server hostile targets for the local melee sweep; wrap each once (`hits.wrap`). */
    hostileTargets: () => hostiles.targets(),
    /** The slam's wind burst from this hero (the server shoves). */
    burst: () => session.burst(),
    /** Shared breakables: wrap the lab's targets, bind their ids, then the frame loop applies the server's breaks. */
    breakables,
    /** Client hits on other targets: a request to the server, local hit reaction only. */
    hits,
    /** Call from the fixed step. `reviving`: the interact hold is down. */
    publish(dt: number, hero: MainCharacter, reviving: boolean): void {
      liveHero = hero;
      const self = session.players().get(session.sessionId);
      if (self?.ready) syncSelf(self, hero);
      if (reviving !== lastReviving) {
        lastReviving = reviving;
        if (reviving) reviveSince = session.clock.serverNow();
        session.setReviving(reviving);
      }
      const name: CoopActionName =
        hero.combatMoveId() ?? (hero.dashActive() ? 'dash' : hero.sitting() ? 'sit' : 'none');
      const progress = hero.combatProgress();
      if (name !== action || (name !== 'none' && progress < lastProgress)) {
        action = name;
        actionTick = session.clock.serverNow();
      }
      lastProgress = progress;
      const airborneNow = !hero.controller.computedGrounded();
      if (airborneNow !== lastAirborne) {
        lastAirborne = airborneNow;
        if (airborneNow) jumpTick = session.clock.serverNow();
        else landTick = session.clock.serverNow();
      }
      sinceSend += dt;
      if (sinceSend < sendEvery - 1e-6) return;
      sinceSend = 0;
      sinceSent += sendEvery;
      const t = hero.body.translation();
      const yaw = hero.yaw();
      const pose: Pose = {
        x: t.x,
        y: t.y,
        z: t.z,
        yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
        speed: hero.horizontalSpeed(),
        airborne: airborneNow,
        action: coopActionId(action),
        actionTick,
        revenge: Math.max(0, COOP_REVENGE_PHASES.indexOf(hero.revenge.phase)),
        sprint: hero.horizontalSpeed() >= CONFIG.party.locoSprintSpeed,
        jumpTick,
        landTick,
      };
      if (last && sinceSent < HEARTBEAT_SEC) {
        const moved =
          Math.abs(pose.x - last.x) > MOVE_EPS ||
          Math.abs(pose.y - last.y) > MOVE_EPS ||
          Math.abs(pose.z - last.z) > MOVE_EPS ||
          Math.abs(pose.yaw - last.yaw) > MOVE_EPS ||
          Math.abs(pose.speed - last.speed) > MOVE_EPS ||
          pose.airborne !== last.airborne ||
          pose.action !== last.action ||
          pose.actionTick !== last.actionTick ||
          pose.revenge !== last.revenge ||
          pose.sprint !== last.sprint ||
          pose.jumpTick !== last.jumpTick ||
          pose.landTick !== last.landTick;
        if (!moved) return;
      }
      sinceSent = 0;
      last = pose;
      session.send(pose);
    },
    /** Call once per render frame. `camera` lets off-screen remote heroes skip animation. */
    update(dt: number, camera?: THREE.Camera): void {
      session.tick();
      remotes.update(dt, session, camera);
      hostiles.update(dt, session, heroXZ());
      allies.update(dt, session.allies(), heroXZ());
      spirits.update(dt, session);
      // Local fill only (the server does not replicate hold progress): the nearest downed teammate in reach.
      reviveBar.clear();
      const me = session.players().get(session.sessionId);
      if (lastReviving && me) {
        let best: string | undefined;
        let bestD = CONFIG.net.reviveReachM;
        for (const [id, p] of session.players()) {
          if (id === session.sessionId || !p.downed || !p.ready) continue;
          const d = Math.hypot(p.x - me.x, p.z - me.z);
          if (d <= bestD) {
            best = id;
            bestD = d;
          }
        }
        if (best) reviveBar.set(best, Math.min(1, (session.clock.serverNow() - reviveSince) / (CONFIG.net.reviveHoldSec * 1000)));
      }
      teammates.update(session.players().entries(), session.sessionId, reviveBar);
      breakables.update();
      // The status line is for humans; 4 Hz is plenty and keeps string work out of the frame.
      sinceStatus += dt;
      if (sinceStatus < 0.25) return;
      sinceStatus = 0;
      Object.assign(hudState.coop, {
        code: session.code,
        status: session.status(),
        players: session.players().size,
        names: [...session.players().values()].map((p) => p.name).join(', '),
      });
      syncStatus();
    },
  };
}

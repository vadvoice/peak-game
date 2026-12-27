import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { MainCharacter } from '../player/mainCharacterController';
import type { CharacterClips } from '../units/characterAnimator';
import type { Pose } from './session';
import { kenneyIcon } from '../ui/icons';
import { createRemoteHeroes } from './remoteHeroes';
import { joinCoop } from './session';

/** Co-op glue for a pad: join, publish the local hero, draw the others. */
export async function startCoop(args: {
  app: HTMLElement;
  scene: THREE.Scene;
  clips: CharacterClips;
  bodyGlb?: string;
  code: string;
}) {
  const name = new URLSearchParams(location.search).get('name')?.trim().slice(0, 24) || 'Hetman';
  const session = await joinCoop(args.code, name);
  const remotes = await createRemoteHeroes(args.scene, args.clips, args.bodyGlb);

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
  let shown = '';
  let sinceStatus = Infinity;

  const sendEvery = 1 / CONFIG.net.tickHz;
  let sinceSend = sendEvery;
  // The server keeps the last pose it got, so an unchanged hero sends nothing;
  // a heartbeat keeps the link visibly alive and resends the pose.
  const MOVE_EPS = 1e-3;
  const HEARTBEAT_SEC = 1;
  let sinceSent = 0;
  let last: Pose | null = null;

  return {
    spawnOffset: CONFIG.net.spawnOffsets[session.slot] ?? { x: 0, z: 0 },
    /** Call from the fixed step. */
    publish(dt: number, hero: MainCharacter): void {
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
        airborne: !hero.controller.computedGrounded(),
      };
      if (last && sinceSent < HEARTBEAT_SEC) {
        const moved =
          Math.abs(pose.x - last.x) > MOVE_EPS ||
          Math.abs(pose.y - last.y) > MOVE_EPS ||
          Math.abs(pose.z - last.z) > MOVE_EPS ||
          Math.abs(pose.yaw - last.yaw) > MOVE_EPS ||
          Math.abs(pose.speed - last.speed) > MOVE_EPS ||
          pose.airborne !== last.airborne;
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
      // The status line is for humans; 4 Hz is plenty and keeps string work out of the frame.
      sinceStatus += dt;
      if (sinceStatus < 0.25) return;
      sinceStatus = 0;
      const names = [...session.players().values()].map((p) => p.name).join(', ');
      const text = `Co-op ${session.code} · ${session.status()} · ${session.players().size}/${CONFIG.net.maxPlayers}: ${names}`;
      if (text !== shown) status.textContent = shown = text;
    },
  };
}

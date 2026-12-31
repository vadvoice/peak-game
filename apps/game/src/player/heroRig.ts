import type * as THREE from 'three';
import type { CombatContext, GroundForce } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { PhysicsWorld } from '../physics/world';
import type { Spring3D } from '../feel/springUtils';
import type { CharacterAnimator, CharacterClips } from '../units/characterAnimator';
import type { createProceduralMotion } from '../feel/proceduralMotion';
import type { createStylizedLocomotionController } from './StylizedLocomotionController';
import type { createHeroJump } from './jump';
import type { createHeroCommandVerb } from './commandVerb';
import type { createHeroDash } from './dash';
import type { createCombatAnimator } from './CombatAnimator';
import type { createCombatPhysics } from './CombatPhysics';
import type { createCombatSystem } from '../combat/CombatSystem';
import type { createHeroBlend } from './heroBlend';
import type { createClaySpringRig } from './ClaySpringRig';
import type { createVaultGhosts } from '../feel/vaultGhosts';
import type { createStamina } from './stamina';
import type { createHeavyPose } from './heavyPose';
import type { createAirTuck } from './airTuck';

/**
 * Closure handles the hero modules share: the body, physics, animation, and the
 * small helpers `createMainCharacter` defines. Built once in mainCharacterController.ts.
 * Mutable scalars live in `HeroState` (heroState.ts), not here.
 */
export type HeroRig = {
  body: ReturnType<PhysicsWorld['world']['createRigidBody']>;
  collider: ReturnType<PhysicsWorld['world']['createCollider']>;
  controller: ReturnType<PhysicsWorld['world']['createCharacterController']>;
  world: PhysicsWorld['world'];
  RAPIER: PhysicsWorld['rapier'];
  mesh: THREE.Group;
  visualRoot: THREE.Group;
  prevPos: THREE.Vector3;
  handL: THREE.Object3D | null;
  handR: THREE.Object3D | null;
  clips: CharacterClips;
  animator: CharacterAnimator;
  motion: ReturnType<typeof createProceduralMotion>;
  loco: ReturnType<typeof createStylizedLocomotionController>;
  jump: ReturnType<typeof createHeroJump>;
  command: ReturnType<typeof createHeroCommandVerb>;
  dash: ReturnType<typeof createHeroDash>;
  combat: ReturnType<typeof createCombatAnimator>;
  combatPhysics: ReturnType<typeof createCombatPhysics>;
  combatSystem: ReturnType<typeof createCombatSystem>;
  combatCtx: CombatContext;
  heroBlend: ReturnType<typeof createHeroBlend>;
  clayRig: ReturnType<typeof createClaySpringRig>;
  visualLag: Spring3D;
  vaultGhosts: ReturnType<typeof createVaultGhosts>;
  stamina: ReturnType<typeof createStamina>;
  heavy: ReturnType<typeof createHeavyPose>;
  airTuck: ReturnType<typeof createAirTuck>;
  capsuleHalfHeight: number;
  capsuleRadius: number;
  capsuleHeight: number;
  maxHp: number;
  reducedMotion: boolean;
  facing: () => { x: number; z: number };
  easeYawToward: (targetYaw: number, dt: number, rate: number) => void;
  feetY: (bodyY: number) => number;
  pushGroundBurst: (
    events: CombatEvents,
    force: GroundForce,
    dirX?: number,
    dirZ?: number,
    power?: number,
  ) => void;
  pushDashSkid: (events: CombatEvents) => void;
  pushFootDust: (events: CombatEvents, count: 1 | 2) => void;
  cancelCombat: () => void;
  resetCombat: () => void;
  tintIFrames: (dt: number, on: boolean) => void;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  moveDir: THREE.Vector3;
  desired: { x: number; y: number; z: number };
  pushVaultDust: (events: CombatEvents) => void;
  vaultTouchdown: (events: CombatEvents) => void;
};

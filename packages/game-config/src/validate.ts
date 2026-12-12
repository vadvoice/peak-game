import { SCALE_TABLE } from './scaleTable';
import type { GameConfig } from './types';

function fail(message: string): never {
  throw new Error(`@peak/game-config: ${message}`);
}

const CAPSULE_HEIGHT_EPS = 0.05;

/** Runtime range checks for tunables (fail-fast at import). */
export function assertGameConfig(config: GameConfig): void {
  const {
    player,
    camera,
    physics,
    combat,
    dummy,
    juice,
    hp,
    fog,
    lights,
    party,
    orders,
    spawn,
    world,
  } = config;

  if (!(player.walkSpeed > 0)) fail('player.walkSpeed must be > 0');
  if (!(player.sprintSpeed >= player.walkSpeed)) {
    fail('player.sprintSpeed must be >= walkSpeed');
  }
  if (!(player.jumpVelocity > 0)) fail('player.jumpVelocity must be > 0');
  if (!(player.capsuleHalfHeight > 0 && player.capsuleRadius > 0)) {
    fail('player capsule sizes must be > 0');
  }

  if (!(camera.pitchMin < camera.pitchMax)) {
    fail('camera.pitchMin must be < pitchMax');
  }
  if (!(camera.zoomMin < camera.zoomMax)) {
    fail('camera.zoomMin must be < zoomMax');
  }
  if (!(camera.fov > 0 && camera.fov < 180)) fail('camera.fov out of range');
  if (!(camera.distance > 0 && camera.followLerp > 0)) {
    fail('camera.distance and followLerp must be > 0');
  }
  if (!(camera.recenterLerp > 0)) fail('camera.recenterLerp must be > 0');
  if (
    !(
      camera.pitchDefault >= camera.pitchMin &&
      camera.pitchDefault <= camera.pitchMax
    )
  ) {
    fail('camera.pitchDefault must be within pitchMin..pitchMax');
  }

  if (!(physics.timestep > 0 && physics.timestep <= 1 / 30)) {
    fail('physics.timestep must be in (0, 1/30]');
  }
  if (!(physics.characterMass > 0)) fail('physics.characterMass must be > 0');
  if (!(physics.shoveImpulse > 0)) fail('physics.shoveImpulse must be > 0');

  if (!(combat.saberRange > 0 && combat.saberConeDot >= -1 && combat.saberConeDot <= 1)) {
    fail('combat saberRange/coneDot invalid');
  }
  if (!(combat.saberDamage > 0 && combat.saberCooldown >= 0)) {
    fail('combat saberDamage/cooldown invalid');
  }
  if (!(combat.chargeDamage >= 0)) fail('combat.chargeDamage must be >= 0');

  if (!(dummy.maxHp > 0 && dummy.respawnSec > 0)) {
    fail('dummy maxHp/respawnSec must be > 0');
  }

  if (!(juice.hitstopMediumMs >= 0 && juice.shakeMeleeAmp >= 0)) {
    fail('juice hitstop/shake invalid');
  }
  if (!(juice.flashFrames >= 0 && juice.splatLifeMs > 0)) {
    fail('juice flashFrames/splatLifeMs invalid');
  }

  if (!(hp.max > 0)) fail('hp.max must be > 0');
  if (!(hp.regenDisplay >= 0)) fail('hp.regenDisplay must be >= 0');

  if (!(fog.density >= 0)) fail('fog.density must be >= 0');
  if (!(lights.hemiIntensity >= 0 && lights.sunIntensity >= 0)) {
    fail('light intensities must be >= 0');
  }

  if (!(party.maxIncludingHetman >= 1)) {
    fail('party.maxIncludingHetman must be >= 1');
  }
  const hireable = party.maxIncludingHetman - 1;
  if (!(party.allyCount >= 0 && party.allyCount <= hireable)) {
    fail('party.allyCount must be in 0..hireable');
  }
  if (party.slotOffsets.length < party.allyCount) {
    fail('party.slotOffsets length must be >= allyCount');
  }
  if (!(party.capsuleHalfHeight > 0 && party.capsuleRadius > 0)) {
    fail('party capsule sizes must be > 0');
  }
  if (!(party.followMaxSpeed > 0 && party.followCatchUp > 0)) {
    fail('party followMaxSpeed/followCatchUp must be > 0');
  }
  if (!(party.followArriveRadius > 0)) {
    fail('party.followArriveRadius must be > 0');
  }
  if (!(party.separationRadius > 0 && party.separationStrength >= 0)) {
    fail('party separationRadius/strength invalid');
  }
  if (party.allySpeedScales.length < party.allyCount) {
    fail('party.allySpeedScales length must be >= allyCount');
  }
  if (party.allySlotLags.length < party.allyCount) {
    fail('party.allySlotLags length must be >= allyCount');
  }
  if (!(party.holdSlotScale > 0 && party.holdSlotScale <= 1)) {
    fail('party.holdSlotScale must be in (0, 1]');
  }
  if (!(party.chargeSpeed > 0 && party.chargeClusterRadius > 0)) {
    fail('party chargeSpeed/clusterRadius must be > 0');
  }
  if (!(party.chargeImpulse > 0 && party.chargeContactRange > 0)) {
    fail('party chargeImpulse/contactRange must be > 0');
  }

  if (!(orders.barkDurationMs > 0 && orders.hornCooldownMs > 0)) {
    fail('orders barkDurationMs/hornCooldownMs must be > 0');
  }

  if (!Number.isFinite(spawn.hetman.x + spawn.hetman.y + spawn.hetman.z)) {
    fail('spawn.hetman must be finite');
  }

  if (world.metersPerUnit !== 1) {
    fail('world.metersPerUnit must be 1 (1 unit = 1 m)');
  }
  if (!(world.humanHeight >= 1.4 && world.humanHeight <= 1.9)) {
    fail('world.humanHeight out of KayKit squat band');
  }
  if (!(world.allyHeight > 0 && world.allyHeight <= world.humanHeight)) {
    fail('world.allyHeight must be in (0, humanHeight]');
  }
  if (!(world.fenceHeight > world.humanHeight)) {
    fail('world.fenceHeight must exceed humanHeight');
  }
  if (!(world.treeCanopyMin > world.fenceHeight)) {
    fail('world.treeCanopyMin must exceed fenceHeight');
  }
  if (!(world.treeCanopyMax >= world.treeCanopyMin)) {
    fail('world.treeCanopyMax must be >= treeCanopyMin');
  }
  if (!(world.rockHeight > 0 && world.rockHeight < world.humanHeight)) {
    fail('world.rockHeight must be in (0, humanHeight)');
  }
  if (!(world.doorClearance > world.humanHeight)) {
    fail('world.doorClearance must exceed humanHeight');
  }
  if (!(world.houseHeight > world.humanHeight)) {
    fail('world.houseHeight must exceed humanHeight');
  }
  if (!(world.watchtowerHeight > world.fenceHeight)) {
    fail('world.watchtowerHeight must exceed fenceHeight');
  }
  if (!(world.propHeight > 0 && world.propHeight < world.humanHeight)) {
    fail('world.propHeight must be in (0, humanHeight)');
  }
  if (!(world.grassHeight > 0 && world.grassHeight < world.humanHeight)) {
    fail('world.grassHeight must be in (0, humanHeight)');
  }
  if (
    !(world.vergeFenceHeight > 0 && world.vergeFenceHeight < world.fenceHeight)
  ) {
    fail('world.vergeFenceHeight must be in (0, fenceHeight)');
  }
  if (world.rulerPosts.length < 1) fail('world.rulerPosts must be non-empty');
  for (const h of world.rulerPosts) {
    if (!(h > 0)) fail('world.rulerPosts entries must be > 0');
  }

  const hetmanCapsule =
    player.capsuleHalfHeight * 2 + player.capsuleRadius * 2;
  if (Math.abs(hetmanCapsule - world.humanHeight) > CAPSULE_HEIGHT_EPS) {
    fail(
      `player capsule total (${hetmanCapsule}) must ≈ world.humanHeight (${world.humanHeight})`,
    );
  }
  const allyCapsule = party.capsuleHalfHeight * 2 + party.capsuleRadius * 2;
  if (Math.abs(allyCapsule - world.allyHeight) > CAPSULE_HEIGHT_EPS) {
    fail(
      `party capsule total (${allyCapsule}) must ≈ world.allyHeight (${world.allyHeight})`,
    );
  }

  const requiredAssets = [
    'shipped-hetman-barbarian',
    'shipped-ally-knight',
    'shipped-fence-wood-straight',
    'shipped-fence-wood-straight-gate',
    'shipped-tree-oak-fall',
    'shipped-tree-thin-fall',
    'shipped-rock-small-a',
    'shipped-house',
    'shipped-watchtower',
    'shipped-grass',
    'shipped-barrel',
    'shipped-crate-wooden',
    'shipped-prop-wagon',
  ] as const;
  for (const id of requiredAssets) {
    const asset = SCALE_TABLE.assets[id];
    if (!asset) {
      fail(`scale-table missing asset "${id}"`);
    }
    if (!(asset.nativeHeight > 0 && asset.runtimeScale > 0)) {
      fail(
        `scale-table asset "${id}" needs nativeHeight/runtimeScale — run apps/game/scripts/measure-native-heights.mjs`,
      );
    }
  }
  const requiredColliders = [
    'gate-wing-left',
    'gate-wing-right',
    'gate-lintel',
    'gate-floor',
    'palisade-left',
    'palisade-right',
    'palisade-rear-left',
    'palisade-rear-right',
  ] as const;
  for (const id of requiredColliders) {
    const c = SCALE_TABLE.colliders[id];
    if (!c) fail(`scale-table missing collider "${id}"`);
    if (!(c.halfExtents[0] > 0 && c.halfExtents[1] > 0 && c.halfExtents[2] > 0)) {
      fail(`scale-table collider "${id}" halfExtents must be > 0`);
    }
  }
}

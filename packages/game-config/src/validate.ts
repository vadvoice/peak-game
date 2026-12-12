import type { GameConfig } from './types';

function fail(message: string): never {
  throw new Error(`@peak/game-config: ${message}`);
}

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
}

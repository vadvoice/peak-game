import { CONFIG } from '@peak/game-config';
import type { Wallet } from '@peak/sim';
import type { CoinHud } from '../ui/coinHud';
import type { InputActions } from './actions';
import type { StripState, Frame } from '../strip/stripState';
import type { createMainCharacter } from '../player/mainCharacterController';
import type { createSquad } from '../units/squad';
import type { createCannonRig } from '../cannon/cannon';
import type { createLootPickups } from '../world/lootPickups';
import type { createLootChests } from '../world/lootChests';
import type { createVillagePeople } from '../villages/villagePeople';
import type { createHeroCommands } from '../ai/heroCommands';
import type { createActionBar } from '../ui/actionBar';
import type { createInteractWorldPrompt } from '../ui/interactWorldPrompt';
import type { createHelpController } from '../help/helpController';
import type { createSeatHold } from '../seats/seatHold';
import type { createDeathOverlay } from '../ui/deathOverlay';
import type { createFollowCamera } from '../camera/followCamera';
import type { createOrderToast } from '../ui/orderToast';
import type { MainCharacterWeaponKind } from '../units/weapon';
import { playCoinDeny, playLootGold, playLootOpen, playLootWeaponHeavy, playLootWeaponLight } from '../audio/sfx';
import { sampleHeight } from '../world/landform';
import { seatCandidate as toSeatCandidate } from '../seats/seats';
import { stripSeats as listStripSeats } from '../world/stripBreakables';

/**
 * Hero input to action, for the downed / camp / sit branch of the frame:
 * orders, horn, interact (pickup, chest, hire hold, help beacon), seat hold and the cannon hint.
 * Keeps the frame's call order (see strip/frameSystems.ts).
 */
export interface HeroActionDeps {
  input: InputActions;
  wallet: Wallet;
  coinHud: CoinHud;
  mainCharacter: Awaited<ReturnType<typeof createMainCharacter>>;
  squad: Awaited<ReturnType<typeof createSquad>>;
  clips: { sitFloorStandUp: { duration: number } };
  cannons: ReturnType<typeof createCannonRig>;
  lootPickups: Awaited<ReturnType<typeof createLootPickups>>;
  lootChests: Awaited<ReturnType<typeof createLootChests>>;
  villagePeople: Awaited<ReturnType<typeof createVillagePeople>>;
  commands: ReturnType<typeof createHeroCommands>;
  actionBar: ReturnType<typeof createActionBar>;
  interactPrompt: ReturnType<typeof createInteractWorldPrompt>;
  help: ReturnType<typeof createHelpController>;
  seatHold: ReturnType<typeof createSeatHold>;
  deathOverlay: ReturnType<typeof createDeathOverlay>;
  follow: ReturnType<typeof createFollowCamera>;
  toast: ReturnType<typeof createOrderToast>;
  st: StripState;
  doRespawn: () => void;
  beaconHire: () => void;
  startHire: (candidate: NonNullable<ReturnType<HeroActionDeps['villagePeople']['nearestHireable']>>) => void;
  dropWeaponAtFeet: (kind: MainCharacterWeaponKind) => void;
}

export function createHeroActions(d: HeroActionDeps) {
  const {
    input,
    wallet,
    coinHud,
    mainCharacter,
    squad,
    clips,
    cannons,
    lootPickups,
    lootChests,
    villagePeople,
    commands,
    actionBar,
    interactPrompt,
    help,
    seatHold,
    deathOverlay,
    follow,
    toast,
    st,
    doRespawn,
    beaconHire,
    startHire,
    dropWeaponAtFeet,
  } = d;

  return {
    tick(dt: number, f: Frame): void {
      if (mainCharacter.downed) {
        st.interactAvailable = false;
        interactPrompt.clearAnchor();
        if (deathOverlay.canRespawn() && input.consumeJump()) {
          doRespawn();
        }
        return;
      }
      if (st.campTableau) {
        if (
          input.hasCampSitWake() &&
          mainCharacter.campSitLocked() &&
          squad.openingSitLocked()
        ) {
          mainCharacter.beginCampStandUp();
          squad.beginCampStandUp(clips.sitFloorStandUp.duration);
        }
        mainCharacter.tickCampStandUp(dt);
        squad.tickCampStandUp(dt);
        if (
          !mainCharacter.campSitLocked() &&
          !squad.openingSitLocked()
        ) {
          st.campTableau = false;
          st.campFollowOnce = true;
        }
      }
      const sitLocked =
        st.campTableau ||
        mainCharacter.campSitLocked() ||
        squad.openingSitLocked();
      if (sitLocked) {
        st.interactAvailable = false;
        interactPrompt.clearAnchor();
        actionBar.setInteractAvailable(false);
        return;
      }
      if (input.consumeOrderClear()) {
        commands.clear();
      } else {
        if (input.consumeOrderFollow()) commands.order('follow');
        if (input.consumeOrderHold()) commands.order('hold');
        if (input.consumeOrderCharge()) commands.order('charge');
      }

      f.hornPressed = input.consumeHorn();
      if (f.hornPressed) commands.horn();

      const ht = mainCharacter.body.translation();
      // A cannon in reach owns E (its hold); pickups, chests, villagers and seats wait.
      const cannonHint = cannons.hint();
      const nearPickup = cannonHint ? null : lootPickups.nearest(ht.x, ht.z);
      const nearChest = cannonHint ? null : lootChests.nearestClosed(ht.x, ht.z);
      const nearVillager = cannonHint ? null : villagePeople.nearestHireable(ht.x, ht.z);
      // A hire costs coins: without them the hold does not start and a press shakes the counter.
      const canAfford = wallet.coins >= CONFIG.economy.hireCost;

      st.interactAvailable = false;
      if (nearPickup) {
        st.interactAvailable = true;
        const p = nearPickup.root.position;
        interactPrompt.setAnchor(
          p.x,
          p.y + CONFIG.visualSupport.interactTooltip.pickupM,
          p.z,
        );
      } else if (nearChest) {
        st.interactAvailable = true;
        const p = nearChest.root.position;
        interactPrompt.setAnchor(
          p.x,
          p.y + CONFIG.visualSupport.interactTooltip.chestM,
          p.z,
        );
      } else if (nearVillager) {
        st.interactAvailable = true;
        const p = nearVillager.body.translation();
        // Tooltip above the head: ground + body height + gap (the body Y is the capsule centre).
        interactPrompt.setAnchor(
          p.x,
          sampleHeight(p.x, p.z) +
            CONFIG.world.humanHeight +
            CONFIG.visualSupport.interactTooltip.villagerGapM,
          p.z,
        );
      } else {
        interactPrompt.clearAnchor();
      }
      actionBar.setInteractAvailable(st.interactAvailable);

      // A cannon in reach reads the tap itself (pick, load, aim); the strip's pickups and chests wait.
      if (!cannonHint && input.consumeInteract()) {
        if (nearPickup || nearChest) {
          actionBar.flash('interact');
          interactPrompt.pulse();
        }
        if (nearPickup) {
          const prevKind = mainCharacter.weaponKind();
          const taken = lootPickups.take(nearPickup);
          if (taken) mainCharacter.playPickup();
          if (taken === 'gold') {
            playLootGold();
            toast.show('Gold!');
          } else if (taken) {
            dropWeaponAtFeet(prevKind);
            void mainCharacter.equipWeapon(taken).then(() => {
              if (taken === 'light') {
                playLootWeaponLight();
                toast.show(`${CONFIG.loot.weapons.light.displayName} (light)`);
              } else if (taken === 'heavy') {
                playLootWeaponHeavy();
                toast.show(`${CONFIG.loot.weapons.heavy.displayName} (heavy)`);
              } else {
                toast.show('KayKit saber (default)');
              }
            });
          }
        } else if (nearChest) {
          if (lootChests.tryOpen(nearChest)) {
            mainCharacter.playInteract();
            playLootOpen();
            follow.addTrauma(0.12, 0, 1);
          }
        } else if (nearVillager && !canAfford) {
          coinHud.deny();
          playCoinDeny();
          toast.show('Need 2 coins', undefined, 'locked');
        }
      }
      if (input.consumeHelpBeacon()) {
        help.startBeacon(st.helpClock);
        beaconHire();
      }
      // Hire is the hold action: E held for hireHoldSec while a villager is the nearest target.
      const villagerHire = !nearPickup && !nearChest && nearVillager && !st.hireBusy ? nearVillager : null;
      const holdTarget = villagerHire && canAfford ? villagerHire : null;
      interactPrompt.setCost(nearVillager && !nearPickup && !nearChest ? CONFIG.economy.hireCost : null, canAfford);
      interactPrompt.setHold(holdTarget !== null);
      if (holdTarget && input.interactHeld()) {
        st.hireHold += dt;
        if (st.hireHold >= CONFIG.hub.hireHoldSec) {
          st.hireHold = 0;
          interactPrompt.complete();
          startHire(holdTarget);
        } else {
          interactPrompt.setProgress(st.hireHold / CONFIG.hub.hireHoldSec);
        }
      } else {
        st.hireHold = 0;
        interactPrompt.setProgress(null);
      }
      // Seat hold: only when no pickup, chest or villager is in reach (E is theirs first).
      const seatFrame = seatHold.update(
        dt,
        listStripSeats().map(toSeatCandidate),
        mainCharacter.position(),
        input.interactHeld() && !mainCharacter.downed,
        !cannonHint && !nearPickup && !nearChest && !nearVillager && !st.campTableau && mainCharacter.canSit(),
        CONFIG.seat,
      );
      if (seatFrame.sit) {
        mainCharacter.sit(seatFrame.sit);
        st.seatedPose = seatFrame.sit;
      }
      if (st.seatedPose && mainCharacter.seated()) {
        const at = st.seatedPose;
        const still = listStripSeats().some((seat) => {
          if (!seat.alive) return false;
          const p = toSeatCandidate(seat).pose;
          return Math.hypot(p.x - at.x, p.z - at.z) < 0.05;
        });
        if (!still) mainCharacter.standUp();
      } else if (!mainCharacter.seated()) {
        st.seatedPose = null;
      }
      if (seatFrame.hint && !holdTarget && !nearPickup && !nearChest && !nearVillager) {
        interactPrompt.setAnchor(seatFrame.hint.x, seatFrame.hint.y, seatFrame.hint.z);
        interactPrompt.setHold(true);
        // The hold fill animates while E is down (the lab's prompt does the same).
        interactPrompt.setProgress(seatFrame.progress);
        actionBar.setInteractAvailable(true);
      }
      if (cannonHint) {
        interactPrompt.setAnchor(cannonHint.x, cannonHint.y, cannonHint.z);
        interactPrompt.setHold(cannonHint.hold);
        interactPrompt.setProgress(cannons.holdProgress());
        actionBar.setInteractAvailable(true);
      }
      if (st.campFollowOnce && commands.followOnce()) st.campFollowOnce = false;
    },
  };
}

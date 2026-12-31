import { CONFIG, partyHireableMax } from '@peak/game-config';
import { seededRandom, type Wallet } from '@peak/sim';
import { playCoinDeny, playCoinPay, playHireConfirm } from '../audio/sfx';
import { createMainCharacter } from '../player/mainCharacterController';
import { createActionBar } from '../ui/actionBar';
import { createOrderToast } from '../ui/orderToast';
import { createSquad, type HireResult } from '../units/squad';
import { playAllyJoin } from '../audio/allySfx';
import { createHireHub } from '../villages/hireHub';
import type { CoinHud } from '../ui/coinHud';
import type { ActivityNpc } from '../villages/npcActivity';
import { createStripState } from './stripState';
import { sampleHeight } from '../world/landform';

export interface HireFlowDeps {
  st: ReturnType<typeof createStripState>;
  mainCharacter: Awaited<ReturnType<typeof createMainCharacter>>;
  /** The hire pool: the strip's village people or the lab castle's. Only these members are used. */
  villagePeople: {
    readonly villagers: readonly ActivityNpc[];
    nearestHireable: (x: number, z: number) => ActivityNpc | null;
    take: (v: ActivityNpc) => boolean;
    restore: (v: ActivityNpc) => void;
  };
  squad: Awaited<ReturnType<typeof createSquad>>;
  hireHub: Awaited<ReturnType<typeof createHireHub>>;
  actionBar: ReturnType<typeof createActionBar>;
  toast: ReturnType<typeof createOrderToast>;
  wallet: Wallet;
  coinHud: CoinHud;
}

/** The E-hold hire and the beacon hire (strip). Callers: the hero actions. */
export function createHireFlow(d: HireFlowDeps) {
  const { st, mainCharacter, villagePeople, squad, hireHub, actionBar, toast, wallet, coinHud } = d;
  /** Shared beacon-hire event counter: same order of beacon calls gives the same pick on every client. */
  let hireSeq = 0;
  /** Hire a villager once the E hold completes. */
  const startHire = (candidate: NonNullable<ReturnType<typeof villagePeople.nearestHireable>>): void => {
    // The hire costs coins; a short wallet stops it before the villager leaves the pool.
    if (!wallet.spend(CONFIG.economy.hireCost)) {
      coinHud.deny();
      playCoinDeny();
      toast.show('Need 2 coins', undefined, 'locked');
      return;
    }
    st.hireBusy = true;
    mainCharacter.playInteract();
    const ht = mainCharacter.body.translation();
    const vp = candidate.body.translation();
    const dx = ht.x - vp.x;
    const dz = ht.z - vp.z;
    if (dx * dx + dz * dz > 0.04) {
      candidate.yaw = Math.atan2(dx, dz);
      candidate.syncMesh();
    }
    candidate.animator.playFull('interact', {
      fadeIn: 0.05,
      fadeOut: 0.12,
    });
    st.hirePendingAnim = candidate;
    if (!villagePeople.take(candidate)) {
      wallet.add(CONFIG.economy.hireCost);
      st.hireBusy = false;
      st.hirePendingAnim = null;
    } else {
      const commitAfterMs = CONFIG.hub.hireCommitDelayMs;
      void new Promise<HireResult>((resolve) => {
        window.setTimeout(() => {
          void squad.tryHire(candidate).then(resolve);
        }, commitAfterMs);
      }).then((result) => {
        st.hireBusy = false;
        st.hirePendingAnim = null;
        if (result === 'hired') {
          actionBar.setSquadVisible(true);
          toast.show(`Hired! (${squad.allies.length} allies)`, undefined, 'plus');
          playCoinPay();
          playHireConfirm();
          playAllyJoin();
        } else {
          // Party full — refund the coins, put them back; they resume activity cycles.
          wallet.add(CONFIG.economy.hireCost);
          villagePeople.restore(candidate);
          toast.show('Party full', undefined, 'locked');
        }
      });
    }
  };

  /** Beacon skill: a random hireable villager steps out of the hire hub fire, no E hold. */
  const beaconHire = (): void => {
    if (st.hireBusy) return;
    const pool = villagePeople.villagers;
    if (pool.length === 0) {
      toast.show('No one to call');
      return;
    }
    if (squad.allies.length >= partyHireableMax()) {
      toast.show('Party full', undefined, 'locked');
      return;
    }
    const pick = pool[Math.floor(seededRandom(`beacon:hire:${++hireSeq}`)() * pool.length)]!;
    const { x, z } = hireHub.center;
    const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
    pick.setTranslation(x, sampleHeight(x, z) + capsuleHalfHeight + capsuleRadius, z);
    pick.syncMesh();
    startHire(pick);
  };

  return { startHire, beaconHire };
}

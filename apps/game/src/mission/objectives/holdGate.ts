// `hold_gate` objective: won when every fort garrison hostile is down. The gate matters only as an open approach:
// the generator validates it (gate-clear), and a spec whose gate is blocked is refused here.
// Indexes are positions in spec.garrison; toLabScene builds the lab hostiles in that same order.
import { gateBlockers, type MapSpec } from '@peak/scenarios';

export type MissionObjective = {
  /** Called on every alive/dead change of lab hostile `index`, respawns included. */
  onHostileState(index: number, alive: boolean): void;
  /** True once every fort garrison hostile is down. */
  readonly won: boolean;
};

/** Indexes into spec.garrison whose home post is a post slot of the holder: the fort, or the ford when there is no fort. */
export function fortGarrisonIndexes(spec: MapSpec): number[] {
  const holder = spec.pois.find((p) => p.kind === 'fort') ?? spec.pois.find((p) => p.kind === 'ford');
  if (!holder) throw new Error(`mission ${spec.templateId} seed ${spec.seed} has no garrison holder`);
  const posts = new Set(holder.slots.filter((s) => s.role === 'post').map((s) => s.id));
  return spec.garrison.flatMap((g, i) => (posts.has(g.homePostId) ? [i] : []));
}

export function createObjective(spec: MapSpec): MissionObjective {
  if (spec.objective.kind !== 'hold_gate') throw new Error(`unknown objective ${spec.objective.kind}`);
  const fort = new Set(fortGarrisonIndexes(spec));
  if (fort.size === 0) throw new Error(`mission ${spec.templateId} seed ${spec.seed} has no fort garrison`);
  const blocked = gateBlockers(spec);
  if (blocked.length > 0) throw new Error(`mission ${spec.templateId} seed ${spec.seed}: ${blocked[0].kind} blocks the gate`);
  const down = new Set<number>();
  return {
    onHostileState(index, alive) {
      if (!fort.has(index)) return;
      if (alive) down.delete(index);
      else down.add(index);
    },
    get won() {
      return down.size === fort.size;
    },
  };
}

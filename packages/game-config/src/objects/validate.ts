import type { ObjectDef } from './types';

/** Rule breaks for one definition. Empty when the definition is valid. Pure: used by the library test and by `assertObjectLibrary`. */
export function objectDefProblems(id: string, def: ObjectDef): string[] {
  const out: string[] = [];
  const bad = (msg: string) => out.push(`${id}: ${msg}`);
  if (def.level !== 'molecule' && def.level !== 'organism') bad('level must be molecule or organism (ADR-007)');
  if (def.breakable && !def.breakage) bad('breakable but no breakage spec');
  if (!def.breakable && def.breakage) bad('has breakage but breakable is false');
  if (def.breakage && def.breakage.mode !== 'collapse' && def.breakage.mode !== 'dummy' && def.breakage.mode !== 'cannon' && (!def.model || !def.height)) bad('needs model and height');
  if (def.breakage?.mode === 'collapse' && (def.model || def.height)) bad('collapse takes its pieces from the graph, not model/height');
  if (def.breakage && !['shatter', 'collapse', 'single', 'topple', 'fell', 'dummy', 'cannon'].includes(def.breakage.mode)) {
    bad('unknown breakage mode');
  }
  if (def.breakage?.mode === 'shatter' && !def.breakage.chunks.startsWith('/data/destruction/')) bad('shatter chunks must live under /data/destruction/');
  if (def.breakage?.mode === 'shatter' && def.breakage.onBreak === 'keg' && !def.solid) bad('a keg must be solid');
  if (def.breakage && 'collider' in def.breakage && !def.breakage.collider) bad('empty collider id');
  if (def.breakage?.mode === 'fell' && !def.breakage.fellModel) bad('fell needs a fellModel (the pre-cut model)');
  if (!def.solid && def.breakable) bad('walk-through object cannot be breakable');
  if (def.seat && !def.solid) bad('a seat must be solid');
  if (def.height && 'scaleOf' in def.height && def.breakable) bad('scaleOf is for non-breakable objects only');
  if (def.height && 'asset' in def.height && !def.height.asset) bad('empty scale-table asset id');
  if (def.groundLayer && def.breakage?.mode !== 'collapse') bad('groundLayer is only valid on collapse');
  if (def.model && !def.model.startsWith('/')) bad('model must be a public path starting with /');
  return out;
}

/** Throws with every problem in the library. Call at boot or in the library test. */
export function assertObjectLibrary(lib: Record<string, ObjectDef>): void {
  const problems = Object.entries(lib).flatMap(([id, def]) => objectDefProblems(id, def));
  if (problems.length) throw new Error(`object library invalid:\n  ${problems.join('\n  ')}`);
}

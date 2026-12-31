// Strip nature and verge library entries. Owned by the nature worker; merged in index.ts.
import type { ObjectDef } from './types';

/** Verge fence rail: breakable wood, `prop-fence-post` hp. The low rail is 0.75 of the full rail height. */
const vergeFence = (model: string, height: ObjectDef['height']): ObjectDef => ({
  model,
  height,
  level: 'molecule',
  solid: true,
  breakable: true,
  breakage: { mode: 'single', collider: 'prop-fence-post' },
});

export const STRIP_NATURE_OBJECTS = {
  vergeFence: vergeFence('/models/nature/fence_simple.glb', { asset: 'shipped-fence-simple' }),
  vergeFenceLow: vergeFence('/models/nature/fence_simpleLow.glb', { m: 0.9 }),
} satisfies Record<string, ObjectDef>;

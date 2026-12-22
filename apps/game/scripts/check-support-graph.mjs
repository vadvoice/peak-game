// Self-check for support-graph reachability: `pnpm --filter @peak/game check-support-graph`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { createSupportGraph } = await vite.ssrLoadModule(
    '/src/world/supportGraph.ts',
  );

  /** Tiny 2-column wall: bases B0/B1, link L, tops T0/T1. */
  const json = {
    id: 'smoke',
    pieces: [
      { id: 'B0', grounded: true, asset: '', position: [0, 0, 0] },
      { id: 'B1', grounded: true, asset: '', position: [1, 0, 0] },
      { id: 'L', grounded: false, asset: '', position: [0.5, 1, 0] },
      { id: 'T0', grounded: false, asset: '', position: [0, 2, 0] },
      { id: 'T1', grounded: false, asset: '', position: [1, 2, 0] },
    ],
    adjacency: [
      ['B0', 'L'],
      ['B1', 'L'],
      ['L', 'T0'],
      ['L', 'T1'],
      ['B0', 'T0'],
      ['B1', 'T1'],
    ],
  };

  // 1. Remove a top → only that falls; bases stay.
  {
    const g = createSupportGraph(json);
    const fallen = g.removePiece('T0');
    assert.deepEqual(fallen, []);
    assert.equal(g.isBroken('T0'), true);
    assert.equal(g.isBroken('B0'), false);
    assert.deepEqual(g.takeUnsupported(), []);
  }

  // 2. Remove a base that others rest on → upper island falls.
  {
    const g = createSupportGraph({
      id: 'base',
      pieces: [
        { id: 'G', grounded: true, asset: '', position: [0, 0, 0] },
        { id: 'U', grounded: false, asset: '', position: [0, 1, 0] },
        { id: 'U2', grounded: false, asset: '', position: [0, 2, 0] },
      ],
      adjacency: [
        ['G', 'U'],
        ['U', 'U2'],
      ],
    });
    const fallen = g.removePiece('G');
    assert.deepEqual([...fallen].sort(), ['U', 'U2']);
  }

  // 3. Break the linking piece → two islands (T0 via B0, T1 via B1) stay if bases hold;
  //    use a graph where L is the only link between left and right uppers over one base.
  {
    const g = createSupportGraph({
      id: 'split',
      pieces: [
        { id: 'G', grounded: true, asset: '', position: [0, 0, 0] },
        { id: 'L', grounded: false, asset: '', position: [0, 1, 0] },
        { id: 'A', grounded: false, asset: '', position: [-1, 2, 0] },
        { id: 'B', grounded: false, asset: '', position: [1, 2, 0] },
      ],
      adjacency: [
        ['G', 'L'],
        ['L', 'A'],
        ['L', 'B'],
      ],
    });
    const fallen = g.removePiece('L');
    assert.deepEqual([...fallen].sort(), ['A', 'B']);
    assert.equal(g.isBroken('G'), false);
  }

  // 4. Remove the last grounded piece → everything unsupported falls.
  {
    const g = createSupportGraph(json);
    g.removePiece('B0');
    const fallen = g.removePiece('B1');
    assert.deepEqual([...fallen].sort(), ['L', 'T0', 'T1']);
  }

  // Stagger: farther pieces get later delays within [0.3, 0.8].
  {
    const g = createSupportGraph({
      id: 'stagger',
      pieces: [
        { id: 'G', grounded: true, asset: '', position: [0, 0, 0] },
        { id: 'M', grounded: false, asset: '', position: [0, 1, 0] },
        { id: 'T', grounded: false, asset: '', position: [0, 2, 0] },
      ],
      adjacency: [
        ['G', 'M'],
        ['M', 'T'],
      ],
    });
    const delays = g.staggerDelays('G', ['M', 'T'], 0.3, 0.8);
    const byId = Object.fromEntries(delays.map((d) => [d.id, d.delaySec]));
    assert.ok(byId.M >= 0.3 && byId.M <= 0.8);
    assert.ok(byId.T >= 0.3 && byId.T <= 0.8);
    assert.ok(byId.T >= byId.M);
  }

  console.log('check-support-graph: ok');
} finally {
  await vite.close();
}

// Self-check for help requests (beacon, sworn and toloka rules): `pnpm --filter @peak/game check-help`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const H = await vite.ssrLoadModule('/src/help/helpRequests.ts');
  const C = CONFIG.help;

  const responder = (id, x, z, sworn = false) => ({ id, x, z, sworn });

  // Fihury: a non-sworn ally inside the radius answers, one outside does not.
  {
    const board = H.createHelpBoard();
    const req = H.raiseRequest(board, 'fihury', 0, 0, 0);
    H.offerAnswers(board, [responder('near', C.fihury.radiusM - 1, 0), responder('far', C.fihury.radiusM + 5, 0)], 0);
    assert.ok(req.answers.has('near'), 'near ally answers the beacon');
    assert.ok(!req.answers.has('far'), 'far ally does not answer the beacon');
  }

  // Sworn brothers answer a beacon from any distance; the arrival is faster than a walk-up.
  {
    const board = H.createHelpBoard();
    const req = H.raiseRequest(board, 'fihury', 0, 0, 0);
    H.offerAnswers(board, [responder('brother', 200, 0, true)], 0);
    assert.ok(req.answers.has('brother'), 'sworn ally answers from 200 m');
    assert.equal(req.answers.get('brother'), C.answer.swornBaseSec);
  }

  // Arrival order: a closer ally arrives before a farther one.
  {
    const board = H.createHelpBoard();
    const req = H.raiseRequest(board, 'fihury', 0, 0, 0);
    H.offerAnswers(board, [responder('a', 2, 0), responder('b', 10, 0)], 0);
    assert.ok(req.answers.get('a') < req.answers.get('b'), 'closer ally arrives first');
  }

  // Answers are never revoked or moved by a later offer.
  {
    const board = H.createHelpBoard();
    const req = H.raiseRequest(board, 'fihury', 0, 0, 0);
    H.offerAnswers(board, [responder('a', 4, 0)], 0);
    const t = req.answers.get('a');
    H.offerAnswers(board, [responder('a', 12, 0)], 3);
    assert.equal(req.answers.get('a'), t, 'answer time is fixed at first offer');
  }

  // Expiry: no new answers after expiresAt; prune removes the request.
  {
    const board = H.createHelpBoard();
    const req = H.raiseRequest(board, 'fihury', 0, 0, 0);
    H.offerAnswers(board, [responder('late', 1, 0)], C.fihury.lifeSec + 1);
    assert.ok(!req.answers.has('late'), 'no answers after expiry');
    H.pruneBoard(board, C.fihury.lifeSec + 1);
    assert.equal(board.requests.length, 0, 'expired request pruned');
  }

  // Toloka: one answer gives no boon; the minimum number arriving starts it for boonSec.
  {
    const board = H.createHelpBoard();
    const req = H.raiseRequest(board, 'fihury', 0, 0, 0);
    H.offerAnswers(board, [responder('a', 1, 0), responder('b', 12, 0)], 0);
    const firstArrival = Math.min(...req.answers.values());
    const secondArrival = [...req.answers.values()].sort((x, y) => x - y)[C.toloka.minAnswers - 1];
    assert.equal(H.tolokaDamageMult(req, firstArrival), 1, 'no boon before the minimum answers');
    assert.equal(H.tolokaDamageMult(req, secondArrival), C.toloka.damageMult, 'boon starts at the minimum answers');
    assert.equal(H.tolokaDamageMult(req, secondArrival + C.toloka.boonSec), 1, 'boon ends after boonSec');
  }

  // Ritual: one kindling at a time; the beacon lights at readyAt, timed from that moment.
  {
    const board = H.createHelpBoard();
    const ritual = H.startRitual(board, 3, 4, 10);
    assert.ok(ritual, 'ritual started');
    assert.equal(ritual.readyAt, 10 + C.fihury.ritualSec, 'ritual readyAt uses ritualSec');
    assert.equal(H.startRitual(board, 0, 0, 10.1), null, 'no second ritual while kindling');
    assert.equal(H.completeRituals(board, ritual.readyAt - 0.01).length, 0, 'not lit before readyAt');
    const lit = H.completeRituals(board, ritual.readyAt + 0.2);
    assert.equal(lit.length, 1, 'beacon lit when ritual completes');
    assert.equal(lit[0].raisedAt, ritual.readyAt, 'beacon timed from readyAt, not from the check time');
    assert.equal(lit[0].x, 3);
    assert.equal(board.rituals.length, 0, 'ritual cleared after lighting');
    assert.equal(H.ignitionProgress(lit[0], lit[0].raisedAt), 0, 'flame starts at 0');
    assert.equal(H.ignitionProgress(lit[0], lit[0].raisedAt + C.fihury.ignitionSec), 1, 'flame full after ignitionSec');
    assert.equal(H.ignitionProgress(lit[0], lit[0].raisedAt + 99), 1, 'progress clamps at 1');
  }

  console.log('CHECK-HELP ok');
} finally {
  await vite.close();
}

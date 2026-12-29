// Self-check for the overworld co-op code field: `pnpm --filter @peak/game check-overworld-coop`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_ROOM = join(GAME_DIR, '../api/src/coopRoom.ts');

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
  // The module has no imports: skip Vite's background dependency scan, which races the close.
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const C = await vite.ssrLoadModule('/src/overworld/coopCode.ts');

  // The alphabet must match the server's room code minting, or valid-looking codes would never join.
  const serverMatch = /const CODE_CHARS = '([A-Z0-9]+)'/.exec(readFileSync(SERVER_ROOM, 'utf8'));
  assert.ok(serverMatch, 'server CODE_CHARS found');
  assert.equal(C.ROOM_CODE_ALPHABET, serverMatch[1], 'alphabet matches the server');
  assert.equal(C.ROOM_CODE_LENGTH, 6, 'room codes are 6 characters');

  // Good codes pass, trimmed and uppercased.
  assert.deepEqual(C.checkRoomCode('abc234'), { ok: true, code: 'ABC234' }, 'lowercase accepted');
  assert.deepEqual(C.checkRoomCode('  KLMN23 '), { ok: true, code: 'KLMN23' }, 'padding trimmed');

  // Wrong length is refused with the readable message.
  const short = C.checkRoomCode('ABC');
  assert.equal(short.ok, false, 'short code refused');
  assert.equal(short.message, 'Code is 6 letters or digits', 'length message');
  assert.equal(C.checkRoomCode('ABCDEFG').ok, false, 'long code refused');
  assert.equal(C.checkRoomCode('').ok, false, 'empty refused');

  // Excluded look-alikes (0, O, 1, I) and punctuation are refused.
  for (const bad of ['ABC0EF', 'ABCOEF', 'ABC1EF', 'ABCIEF', 'ABC-EF', 'ABC EF']) {
    const r = C.checkRoomCode(bad);
    assert.equal(r.ok, false, `${bad} refused`);
    assert.ok(r.message.length > 0, `${bad} has a message`);
  }

  console.log('check-overworld-coop: ok');
} finally {
  await vite.close();
}

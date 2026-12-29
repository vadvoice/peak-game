/** Room codes as the co-op server mints them (apps/api/src/coopRoom.ts): 6 chars, no 0/O/1/I. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export type RoomCodeResult = { ok: true; code: string } | { ok: false; message: string };

/** Trims and uppercases the typed code, then checks length and alphabet. */
export function checkRoomCode(raw: string): RoomCodeResult {
  const code = raw.trim().toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) {
    return { ok: false, message: `Code is ${ROOM_CODE_LENGTH} letters or digits` };
  }
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) {
      return { ok: false, message: 'Code uses letters A-Z without I or O, and digits 2-9' };
    }
  }
  return { ok: true, code };
}

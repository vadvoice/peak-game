// Castle palisade rule (settlement-build-rules.md, Castle siting): a round ring of fence runs on the castle's
// flat top, outside the castle walls and inside the flat-top edge, with one gate on the bridge bearing.
// Run: `pnpm exec tsx --test src/lab/labPalisade.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { LAB_SCENES, LAB_VILLAGE, PALISADE_BRIDGE_BEARING, palisadeRing } from '@peak/scenarios';
import { siteScale } from '@peak/scenarios';

const CENTRE = { x: 3, z: -150 };
const P = CONFIG.castleSite.palisade;
const S = CONFIG.castleSite;
const ring = palisadeRing(CENTRE);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test('the palisade is a circle: every run and the gate sit on one radius', () => {
  for (const r of [...ring.runs, ring.gate]) {
    assert.ok(Math.abs(dist(r, CENTRE) - P.radiusM) < 0.01, `(${r.x}, ${r.z}) off the circle`);
  }
});

test('the circle stands on the flat top: inside the flat-top edge at every bearing', () => {
  let minFlat = Infinity;
  for (let i = 0; i < 720; i++) minFlat = Math.min(minFlat, S.flatTopM * siteScale((2 * Math.PI * i) / 720));
  assert.ok(P.radiusM + 1 < minFlat, `ring ${P.radiusM} m must sit inside the flat top (min edge ${minFlat.toFixed(1)} m)`);
});

test('no lab layout piece stands on the palisade circle band', () => {
  const band = 3;
  const onRing = (p: { x: number; z: number }) => ring.runs.some((r) => dist(r, p) < 0.01) || dist(ring.gate, p) < 0.01;
  const pieces: { label: string; x: number; z: number }[] = [];
  const scene = LAB_SCENES.destruction as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(scene)) {
    if (!Array.isArray(value)) continue;
    value.forEach((p, i) => {
      if (p && typeof (p as { x?: unknown }).x === 'number') pieces.push({ label: `${key}[${i}]`, ...(p as { x: number; z: number }) });
    });
  }
  for (const p of pieces) {
    if (onRing(p)) continue;
    const d = dist(p, CENTRE);
    assert.ok(Math.abs(d - P.radiusM) > band, `${p.label} at (${p.x}, ${p.z}) sits on the palisade circle (r ${d.toFixed(1)} m)`);
  }
});

test('the gate sits on the bridge bearing, on the castle side of the bridge', () => {
  assert.ok(Math.abs(ring.gate.x - CENTRE.x) < 0.05, 'gate x on the castle axis');
  assert.ok(Math.abs(ring.gate.z - (CENTRE.z + P.radiusM)) < 0.05, 'gate z at the circle radius');
  const bridgeStart = S.bridgeStartM * siteScale(PALISADE_BRIDGE_BEARING);
  assert.ok(bridgeStart > P.radiusM, 'the bridge lies beyond the gate');
});

test('runs close the circle: ends meet, spacing equals the stretched run length', () => {
  assert.ok(ring.runs.length >= 8, `expected a ring of runs, got ${ring.runs.length}`);
  const len = P.runLengthM * ring.runs[0]!.stretch;
  for (const r of ring.runs) assert.ok(r.stretch >= 0.9 && r.stretch <= 1.1, `stretch ${r.stretch.toFixed(3)} out of range`);
  for (let i = 1; i < ring.runs.length; i++) {
    const d = dist(ring.runs[i - 1]!, ring.runs[i]!);
    assert.ok(Math.abs(d - len) < 0.05, `runs ${i - 1}/${i} spacing ${d.toFixed(2)} vs ${len.toFixed(2)}`);
  }
});

test('village houses and wells stay beyond the moat', () => {
  const m = CONFIG.castleSite.moat;
  const outer = (m.radiusM + m.halfWidthM) * 1.065;
  for (const p of [...LAB_VILLAGE.houses, LAB_VILLAGE.wells[0]!]) {
    assert.ok(dist(p, CENTRE) > outer, `village point (${p.x}, ${p.z}) inside the moat`);
  }
});

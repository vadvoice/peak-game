#!/usr/bin/env node
/**
 * Freesound CC0 search + HQ-preview download for Peak Phase A audio.
 * Token from FREESOUND_API_KEY only — never log or write the key.
 *
 * Usage:
 *   node freesound-fetch.mjs search --query "..." --duration-min 0 --duration-max 2 --page-size 15
 *   node freesound-fetch.mjs download --id 12345 --out path/to/file.mp3
 *   node freesound-fetch.mjs fetch --query "..." --out path/to/file.mp3 --duration-min 0 --duration-max 2
 *
 * `fetch` searches CC0, prints top candidates as JSON, downloads the first hit
 * unless --pick N (0-based index) is set.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const API = 'https://freesound.org/apiv2';

function token() {
  const t = process.env.FREESOUND_API_KEY;
  if (!t) {
    console.error('FREESOUND_API_KEY unset — skip Freesound.');
    process.exit(2);
  }
  return t;
}

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

async function apiGet(path, params = {}) {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  url.searchParams.set('token', token());
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Freesound ${res.status} ${path}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function search({
  query,
  durationMin = 0,
  durationMax = 120,
  pageSize = 15,
  fields = 'id,name,username,license,duration,previews,avg_rating,num_ratings,url',
}) {
  const filter = [
    'license:"Creative Commons 0"',
    `duration:[${durationMin} TO ${durationMax}]`,
  ].join(' ');
  return apiGet('/search/text/', {
    query,
    filter,
    fields,
    page_size: pageSize,
    sort: 'rating_desc',
  });
}

function summarizeResults(data) {
  const results = data.results ?? [];
  return results.map((r, i) => ({
    pick: i,
    id: r.id,
    name: r.name,
    author: r.username,
    license: r.license,
    duration: r.duration,
    avg_rating: r.avg_rating,
    num_ratings: r.num_ratings,
    url: r.url ?? `https://freesound.org/s/${r.id}/`,
    previewHq:
      r.previews?.['preview-hq-mp3'] ??
      r.previews?.['preview-lq-mp3'] ??
      null,
  }));
}

async function downloadPreview(id, outPath) {
  const detail = await apiGet(`/sounds/${id}/`, {
    fields: 'id,name,username,license,duration,previews,url',
  });
  const license = String(detail.license ?? '');
  if (!/creative.?commons.?0|cc0/i.test(license) && !license.includes('0')) {
    // Freesound returns full URI e.g. http://creativecommons.org/publicdomain/zero/1.0/
    if (!/publicdomain\/zero/i.test(license)) {
      throw new Error(`Refusing non-CC0 license for #${id}: ${license}`);
    }
  }
  const preview =
    detail.previews?.['preview-hq-mp3'] ?? detail.previews?.['preview-lq-mp3'];
  if (!preview) throw new Error(`No preview URL for sound #${id}`);

  const res = await fetch(preview);
  if (!res.ok) throw new Error(`Preview download failed ${res.status} for #${id}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, buf);

  return {
    id: detail.id,
    name: detail.name,
    author: detail.username,
    license: 'CC0-1.0',
    licenseUrl: detail.license,
    duration: detail.duration,
    url: detail.url ?? `https://freesound.org/s/${detail.id}/`,
    filename: outPath,
    bytes: buf.length,
  };
}

async function main() {
  const cmd = process.argv[2];
  if (!cmd || hasFlag('help') || cmd === '-h') {
    console.log(`Usage:
  node freesound-fetch.mjs search --query "..." [--duration-min 0] [--duration-max 2] [--page-size 15]
  node freesound-fetch.mjs download --id 12345 --out path/file.mp3
  node freesound-fetch.mjs fetch --query "..." --out path/file.mp3 [--pick 0] [--duration-min 0] [--duration-max 2]`);
    process.exit(0);
  }

  if (cmd === 'search') {
    const query = arg('query');
    if (!query) throw new Error('--query required');
    const data = await search({
      query,
      durationMin: Number(arg('duration-min', '0')),
      durationMax: Number(arg('duration-max', '120')),
      pageSize: Number(arg('page-size', '15')),
    });
    console.log(JSON.stringify({ count: data.count, results: summarizeResults(data) }, null, 2));
    return;
  }

  if (cmd === 'download') {
    const id = arg('id');
    const out = arg('out');
    if (!id || !out) throw new Error('--id and --out required');
    const meta = await downloadPreview(Number(id), out);
    console.log(JSON.stringify(meta, null, 2));
    return;
  }

  if (cmd === 'fetch') {
    const query = arg('query');
    const out = arg('out');
    if (!query || !out) throw new Error('--query and --out required');
    const data = await search({
      query,
      durationMin: Number(arg('duration-min', '0')),
      durationMax: Number(arg('duration-max', '120')),
      pageSize: Number(arg('page-size', '15')),
    });
    const results = summarizeResults(data);
    if (!results.length) {
      console.log(JSON.stringify({ ok: false, error: 'no_results', query, results: [] }, null, 2));
      process.exit(1);
    }
    const pick = Number(arg('pick', '0'));
    const chosen = results[pick];
    if (!chosen) throw new Error(`--pick ${pick} out of range (0..${results.length - 1})`);
    const meta = await downloadPreview(chosen.id, out);
    console.log(
      JSON.stringify({ ok: true, pick, candidates: results, downloaded: meta }, null, 2),
    );
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(String(err?.message ?? err));
  process.exit(1);
});

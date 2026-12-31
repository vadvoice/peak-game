// Shared import scanner for the architecture scripts (gen-import-graph, check-layers).
// Regex-based on purpose: it reads static `import`/`export from` and dynamic `import()` specifiers only.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SPEC_RE =
  /(?:^|[\s;])(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Scan roots: each is a source directory whose files form the graph. */
export function sourceRoots(repoRoot) {
  const roots = [join(repoRoot, 'apps/game/src')];
  for (const pkg of readdirSync(join(repoRoot, 'packages'))) {
    const src = join(repoRoot, 'packages', pkg, 'src');
    if (safeIsDir(src)) roots.push(src);
  }
  return roots;
}

function safeIsDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** All .ts/.tsx/.mjs source files under the roots (no .d.ts, no node_modules). */
export function listSources(repoRoot) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === 'dist') continue;
      const p = join(dir, name);
      if (safeIsDir(p)) walk(p);
      else if (/\.(ts|tsx|mjs)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
    }
  };
  for (const r of sourceRoots(repoRoot)) walk(r);
  return out.sort();
}

/** Package name for a file: '@peak/sim', '@peak/game' for apps/game/src, or 'app' fallback. */
export function ownerOf(repoRoot, file) {
  const rel = relative(repoRoot, file).split(sep);
  if (rel[0] === 'apps' && rel[1] === 'game') return '@peak/game';
  if (rel[0] === 'packages') {
    const pkgDir = join(repoRoot, 'packages', rel[1], 'package.json');
    try {
      return JSON.parse(readFileSync(pkgDir, 'utf8')).name;
    } catch {
      return `packages/${rel[1]}`;
    }
  }
  return 'other';
}

/** Parse specifiers (raw strings) from one file. */
export function specifiersOf(source) {
  const out = [];
  for (const m of source.matchAll(SPEC_RE)) out.push(m[1] ?? m[2]);
  return out;
}

/**
 * Resolve a specifier to a repo file path, or to a bare package name.
 * Relative paths resolve to .ts / .tsx / .mjs / index files. `@peak/<pkg>` maps to that package's src.
 */
export function resolveSpecifier(repoRoot, fromFile, spec, pkgNameToSrc) {
  if (spec.startsWith('.')) {
    const base = resolve(dirname(fromFile), spec);
    const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, join(base, 'index.ts'), join(base, 'index.mjs')];
    const hit = candidates.find((c) => {
      try {
        return statSync(c).isFile();
      } catch {
        return false;
      }
    });
    return { kind: 'file', target: hit ? relative(repoRoot, hit) : null, raw: spec };
  }
  for (const [name, src] of pkgNameToSrc) {
    if (spec === name || spec.startsWith(`${name}/`)) {
      const sub = spec.slice(name.length + 1);
      const base = sub ? join(src, sub) : join(src, 'index.ts');
      const candidates = [base, `${base}.ts`, join(base, 'index.ts')];
      const hit = candidates.find((c) => {
        try {
          return statSync(c).isFile();
        } catch {
          return false;
        }
      });
      return { kind: 'file', target: hit ? relative(repoRoot, hit) : null, raw: spec };
    }
  }
  return { kind: 'external', target: spec, raw: spec };
}

/** Map of workspace package name -> absolute src dir. */
export function workspacePackages(repoRoot) {
  const map = new Map();
  for (const dir of readdirSync(join(repoRoot, 'packages'))) {
    try {
      const pj = JSON.parse(readFileSync(join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
      map.set(pj.name, join(repoRoot, 'packages', dir, 'src'));
    } catch {
      /* not a package */
    }
  }
  return map;
}

/** Full edge list: [{ from, to, raw, external }] with repo-relative paths. */
export function buildEdges(repoRoot) {
  const pkgs = workspacePackages(repoRoot);
  const edges = [];
  for (const file of listSources(repoRoot)) {
    const from = relative(repoRoot, file);
    const src = readFileSync(file, 'utf8');
    for (const spec of specifiersOf(src)) {
      const r = resolveSpecifier(repoRoot, file, spec, pkgs);
      edges.push({ from, to: r.target, raw: spec, external: r.kind === 'external' });
    }
  }
  return edges;
}

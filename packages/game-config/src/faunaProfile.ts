import type {
  FaunaConfig,
  FaunaKind,
  FaunaSpeciesConfig,
  FaunaTemperament,
} from './types';

export const FAUNA_KINDS = [
  'deer',
  'stag',
  'fox',
  'wolf',
  'husky',
  'shiba',
  'cow',
  'horse',
  'alpaca',
  'donkey',
] as const satisfies readonly FaunaKind[];

export type FaunaResolvedSpecies = FaunaSpeciesConfig & {
  kind: FaunaKind;
  walkSpeed: number;
  gallopSpeed: number;
  fleeRadiusM: number;
  fleeClearRadiusM: number;
  leashRadiusM: number;
  eatChance: number;
};

export type FaunaMotionProfile = FaunaResolvedSpecies & {
  alertOuterRadiusM: number;
  alertLingerSec: number;
  returnHomeDistM: number;
};

function num(
  v: number | undefined,
  fallback: number,
): number {
  return v !== undefined ? v : fallback;
}

export function faunaMotionForKind(
  kind: FaunaKind,
  fauna: FaunaConfig,
): FaunaMotionProfile {
  const f = fauna;
  const base = f.species[kind];
  const resolved: FaunaResolvedSpecies = {
    ...base,
    kind,
    walkSpeed: num(base.walkSpeed, f.walkSpeed),
    gallopSpeed: num(base.gallopSpeed, f.gallopSpeed),
    fleeRadiusM: num(base.fleeRadiusM, f.fleeRadiusM),
    fleeClearRadiusM: num(base.fleeClearRadiusM, f.fleeClearRadiusM),
    leashRadiusM: num(base.leashRadiusM, f.leashRadiusM),
    eatChance: num(base.eatChance, f.eatChance),
  };

  const t = base.temperament;
  let fleeScale = 1;
  let alertLinger = 1.2;
  if (t === 'canine') {
    fleeScale = kind === 'wolf' ? 1 : 0.88;
    alertLinger = kind === 'wolf' ? 2.4 : 1.1;
  } else if (t === 'livestock') {
    fleeScale = 0.75;
    alertLinger = 0.9;
  }

  const fleeRadiusM = resolved.fleeRadiusM * fleeScale;
  const fleeClearRadiusM = Math.max(
    fleeRadiusM + 2,
    resolved.fleeClearRadiusM * fleeScale,
  );
  const alertOuterRadiusM = fleeRadiusM * (t === 'canine' && kind === 'wolf' ? 1.65 : 1.45);

  return {
    ...resolved,
    fleeRadiusM,
    fleeClearRadiusM,
    alertOuterRadiusM,
    alertLingerSec: alertLinger,
    returnHomeDistM: resolved.leashRadiusM * 0.6,
  };
}

export function faunaTemperament(
  kind: FaunaKind,
  fauna: FaunaConfig,
): FaunaTemperament {
  return fauna.species[kind].temperament;
}
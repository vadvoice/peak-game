// `/world.html?mission=<template>&seed=N`: generate a mission and run it in the lab's boot.
import '../styles/main.css';
import { generateMapSpec, planFeatures } from '@peak/scenarios';
import { OVERWORLD_TUNING } from '@peak/game-config';
import { bootLab } from '../lab/boot';
import { toLabScene } from '../mission/build/toLabScene';
import { buildGeneratedTerrain, dressGeneratedCover, dressGeneratedFeatures } from '../mission/build/terrain';
import { createObjective } from '../mission/objectives/holdGate';
import { markLiberated } from '../overworld/liberation';
import { clearSeed, resolveSeed } from './missionSeed';

export async function bootMission(app: HTMLElement, templateId: string, rawSeed: string | null): Promise<void> {
  const seed = resolveSeed(templateId, rawSeed);
  const generated = generateMapSpec(templateId, seed, (msg) => console.warn(msg));
  const spec = { ...generated, features: planFeatures(generated) };
  const objective = createObjective(spec);
  let won = false;
  await bootLab(app, toLabScene(spec), {
    ground: async (physics, scene, breaks) => {
      const terrain = buildGeneratedTerrain(physics, scene, spec);
      await dressGeneratedCover(physics, scene, terrain.sampler, terrain.map);
      const features = await dressGeneratedFeatures(physics, scene, terrain.sampler, spec, breaks);
      breaks.crops = features.crops;
      // DEV read-out for the wheat check (scripts/check-crop-browser.mjs).
      if (import.meta.env.DEV) (window as unknown as { __cropField?: unknown }).__cropField = features.crops;
      return features.destructibles;
    },
    onHostileState: (index, alive) => {
      objective.onHostileState(index, alive);
      if (won || !objective.won) return;
      won = true;
      // Ids that are not signals are refused by markLiberated; the return to the map still happens.
      markLiberated(templateId);
      clearSeed(templateId);
      showWin(app);
      setTimeout(() => window.location.assign('/'), OVERWORLD_TUNING.missionReturnDelay * 1000);
    },
  });
}

/** Short win line over the battle, styled with the UI tokens. */
function showWin(app: HTMLElement): void {
  const el = document.createElement('p');
  el.setAttribute('role', 'status');
  el.textContent = 'Signal answered. Back to the map…';
  el.style.cssText = [
    'position:fixed', 'left:50%', 'top:18%', 'transform:translateX(-50%)', 'margin:0',
    'padding:10px 20px', 'z-index:20', 'pointer-events:none',
    'background:var(--ui-ribbon-purple)', 'color:var(--ui-text)',
    'border:2px solid var(--ui-gold)', 'font-size:var(--font-lg)',
  ].join(';');
  app.appendChild(el);
}

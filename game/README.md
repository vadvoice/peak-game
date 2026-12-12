# game/

Exclusive root for the runnable browser app.

**Status:** Module folders ready — **await Vite + three.js r187 + Rapier scaffold**  
Spec: `docs/architecture/STAGE-1-READY.md` · `docs/game-design-and-tech.md` §4

## Layout

- `public/fonts/` — **Arsenal SC** (primary UI) + **Monomakh** (accents), OFL  
- `src/{input,camera,player,physics,world,rendering,ui}/` — Stage 1  
- `src/{units,ai,villages,audio}/` — Stage 2+  
- `src/assets/` — only runtime-copied glTFs from `refs/assets/`

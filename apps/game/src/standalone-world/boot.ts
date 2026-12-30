// Entry for world.html: a `?mission=` URL boots the generated mission; otherwise the free-look landscape (main.ts).
const params = new URLSearchParams(location.search);
const mission = params.get('mission');
const app = document.getElementById('app')!;

if (mission === null) {
  void import('./main');
} else {
  void import('./missionBoot').then(({ bootMission }) =>
    bootMission(app, mission, params.get('seed')).catch((err) => {
      console.error(err);
      app.textContent = `Mission failed to load: ${(err as Error).message}`;
    }),
  );
}

export function installLabChrome(app: HTMLElement, title: string): void {
  const bar = document.createElement('div');
  bar.className = 'arena-chrome lab-chrome';
  bar.append(title);
  bar.append(document.createElement('br'));
  const home = document.createElement('a');
  home.href = '/';
  home.textContent = 'Main strip';
  bar.append(home);
  bar.append(' · ');
  const arena = document.createElement('a');
  arena.href = '/arena.html';
  arena.textContent = 'Arena';
  bar.append(arena);
  bar.append(' · Shift+` debug anim · Enter respawn · ?body=kozak');
  app.appendChild(bar);
}

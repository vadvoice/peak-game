export function installArenaChrome(app: HTMLElement, title: string): void {
  const bar = document.createElement('div');
  bar.className = 'arena-chrome';
  bar.append(title);
  bar.append(document.createElement('br'));
  const home = document.createElement('a');
  home.href = '/';
  home.textContent = 'Main strip';
  bar.append(home);
  bar.append(' · Shift+` debug anim · Enter respawn');
  app.appendChild(bar);
}
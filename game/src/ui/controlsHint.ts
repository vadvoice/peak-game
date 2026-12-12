export function addControlsHint(parent: HTMLElement): void {
  const hint = document.createElement('div');
  hint.id = 'hint-hud';
  hint.append(
    document.createTextNode('Click canvas to lock mouse'),
    document.createElement('br'),
    document.createTextNode('WASD · Shift sprint · Space jump'),
    document.createElement('br'),
    document.createTextNode('Mouse orbit · Wheel zoom · F / LMB shove'),
  );
  parent.appendChild(hint);
}
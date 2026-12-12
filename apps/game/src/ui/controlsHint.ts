export function addControlsHint(parent: HTMLElement): void {
  const hint = document.createElement('div');
  hint.id = 'hint-hud';
  hint.append(
    document.createTextNode('Click canvas to lock mouse'),
    document.createElement('br'),
    document.createTextNode('WASD · Shift sprint · Space jump'),
    document.createElement('br'),
    document.createTextNode('Mouse orbit · Wheel zoom · F / LMB saber'),
    document.createElement('br'),
    document.createTextNode('1 Follow · 2 Hold · 3 Charge'),
    document.createElement('br'),
    document.createTextNode('R horn (cooldown toast)'),
    document.createElement('br'),
    document.createTextNode('` scale ruler'),
    document.createElement('br'),
    document.createTextNode('Squad Follow (auto)'),
  );
  parent.appendChild(hint);
}

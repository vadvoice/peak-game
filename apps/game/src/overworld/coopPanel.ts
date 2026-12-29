import { checkRoomCode, ROOM_CODE_LENGTH } from './coopCode';

/** Host and Join co-op controls on the overworld. Both open the lab, the only co-op surface. */
export function createCoopPanel(parent: HTMLElement): void {
  const panel = document.createElement('section');
  panel.className = 'ow-coop';
  panel.setAttribute('aria-label', 'Co-op');
  panel.innerHTML = `
    <button type="button" class="ow-coop-host">Host a room</button>
    <form class="ow-coop-join" novalidate>
      <label class="ow-coop-label" for="ow-coop-code">Join with a code</label>
      <div class="ow-coop-row">
        <input id="ow-coop-code" class="ow-coop-input" name="code" autocomplete="off" spellcheck="false"
          maxlength="${ROOM_CODE_LENGTH}" placeholder="CODE" aria-describedby="ow-coop-msg" />
        <button type="submit" class="ow-coop-submit">Join</button>
      </div>
      <p id="ow-coop-msg" class="ow-coop-msg" aria-live="polite"></p>
    </form>
  `;
  parent.appendChild(panel);

  const hostBtn = panel.querySelector<HTMLButtonElement>('.ow-coop-host')!;
  const form = panel.querySelector<HTMLFormElement>('.ow-coop-join')!;
  const input = panel.querySelector<HTMLInputElement>('.ow-coop-input')!;
  const msg = panel.querySelector<HTMLElement>('.ow-coop-msg')!;

  hostBtn.addEventListener('click', () => {
    window.location.assign('/lab.html?coop=new');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const result = checkRoomCode(input.value);
    if (!result.ok) {
      msg.textContent = result.message;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    msg.textContent = '';
    input.removeAttribute('aria-invalid');
    window.location.assign(`/lab.html?coop=${encodeURIComponent(result.code)}`);
  });
}

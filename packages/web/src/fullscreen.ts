/**
 * Full screen (port only): the button by the volume. The whole page goes full screen, so the on-screen keyboard strip
 * and the network menu, which sit outside #game, stay visible.
 *
 * Esc is both the browser's way out and one of the game's keys (cancel a word, back, quit):
 * - Chrome / Edge on HTTPS or localhost hand it over (Keyboard Lock); holding it leaves full screen. The page sees the
 *   press at once either way, so the game gets Esc on release, and only for a short press.
 * - Elsewhere Esc always leaves full screen; that press is kept from the game, whichever side of the change it comes.
 */
type KeyboardLock = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };

/** A press this long is on its way to leaving full screen (Chrome asks for about 1.5 s), not one for the game. */
const TAP_MS = 500;
/** Some browsers deliver the Esc that left full screen just after the change. */
const AFTER_EXIT_MS = 300;

export function setUpFullscreen(button: HTMLButtonElement) {
  const root = document.documentElement;
  if (!document.fullscreenEnabled || !root.requestFullscreen) return; // e.g. iPhone Safari: the button stays hidden
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
  let locked = false, leftAt = -Infinity;
  let held: { at: number; target: EventTarget } | undefined;

  const label = () => {
    const on = !!document.fullscreenElement;
    button.textContent = on ? 'Exit full screen' : 'Full screen';
    button.title = on ? (locked ? 'Or hold Esc' : 'Or press Esc') : 'Fill the whole screen';
  };
  button.hidden = false;
  label();

  button.addEventListener('click', () => {
    button.blur();
    if (document.fullscreenElement) void document.exitFullscreen();
    else root.requestFullscreen({ navigationUI: 'hide' }).catch((e) => console.warn('Full screen refused:', e));
  });

  document.addEventListener('fullscreenchange', () => {
    held = undefined;
    locked = false;
    if (document.fullscreenElement)
      keyboard?.lock?.(['Escape']).then(
        () => {
          locked = !!document.fullscreenElement;
          label();
        },
        () => {}, // refused: Esc leaves full screen as usual
      );
    else {
      leftAt = performance.now();
      keyboard?.unlock?.();
    }
    label();
  });

  /** The short press, now the game's. */
  const pass = () => {
    const h = held;
    held = undefined;
    if (h && performance.now() - h.at < TAP_MS) h.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  };
  // before every other key handler (capture); made-up presses (the on-screen Esc, `pass`) go straight through
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted) return;
    if (e.key !== 'Escape') return pass(); // typed on before Esc was up: keep the order
    if (!document.fullscreenElement && performance.now() - leftAt > AFTER_EXIT_MS) return;
    e.stopImmediatePropagation();
    if (locked && !e.repeat) held = { at: performance.now(), target: e.target ?? window };
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.isTrusted && e.key === 'Escape') pass();
  }, true);
  window.addEventListener('blur', () => (held = undefined));
}

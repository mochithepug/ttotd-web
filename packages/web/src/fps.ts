/**
 * `?fps=on`: a small meter in the top-left corner — the pictures the browser draws a second (its animation frames,
 * normally the screen's refresh rate) and the game's steps a second (normally 60; fewer while a network game waits
 * for the other player) — and in a network game the input delay and the round trip. Updated twice a second.
 */
import { BUILD } from './version.ts';

export function startFpsMeter(gameFrame: () => number | undefined, netStatus?: () => string | undefined) {
  const el = document.createElement('div');
  el.id = 'fps-meter';
  // (under the dev line "lives · rank · word level" when that shows)
  const top = new URLSearchParams(location.search).has('dev') ? 32 : 6;
  el.style.cssText = `position:fixed;left:8px;top:${top}px;z-index:3000;pointer-events:none;font:12px ui-monospace,monospace;color:#9f9;background:rgba(0,0,0,.55);padding:2px 6px;border-radius:3px;white-space:pre`;
  document.body.append(el);
  let pictures = 0, since = performance.now(), lastFrame = gameFrame();
  const tick = (now: number) => {
    pictures++;
    const dt = now - since;
    if (dt >= 500) {
      const f = gameFrame();
      const steps = f !== undefined && lastFrame !== undefined && f >= lastFrame ? ((f - lastFrame) * 1000) / dt : undefined;
      const n = netStatus?.();
      el.textContent = `${Math.round((pictures * 1000) / dt)} fps` + (steps !== undefined ? ` · ${Math.round(steps)} steps/s` : '') + (n ? `\n${n}` : '') + `\nbuild ${BUILD}`;
      pictures = 0;
      since = now;
      lastFrame = f;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

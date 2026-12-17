/**
 * The network screen (`FUN_00477210`, mode code 9) as the exe draws it: GDI blits from three bitmaps — tex/
 * scr_etc000…002.bin, plain BMP files (`FUN_00476f70`) — by the table @005b8b28 (`FUN_00477060(0, n)`: {dst rect,
 * src rect, bitmap}): 13 / 14 the background, 0 the title, the menu (`FUN_00477bb0`: JOIN SESSION 2 / 5, CREATE SESSION
 * 1 / 4, EXIT 3 / 6 — plain / chosen; up / down 0x3e16a9, Enter 0x3416a9, Esc or EXIT 0x500a9), the panels at
 * (160, 192): 9 the IP address to type (a Win32 edit box at (170, 224) 320 × 32, font "ＭＳ 明朝" 32), 7 "please wait",
 * 8 "failed" and 10 "cancel" (each until a key, then the mode select — states 9 / 10), 11 a blank one.
 * Here a session code (PeerJS) takes the address's place: the blank panel with a label of ours instead of panel 9 —
 * to type it (joining), or to show it (the host, who in the exe types nothing; a click copies the invitation link,
 * …?join=CODE). Once connected the host sends its settings.
 */
import { NET_VERSION, NetSession, cleanCode, type NetMsg, type NetSettings } from './net';

/** @005b8b28: {dst l, t, r, b; src l, t, r, b; bitmap}. */
const BLITS: [number, number, number, number, number, number, number, number, number][] = [
  [64, 32, 576, 64, 0, 0, 512, 32, 0],
  [176, 160, 464, 192, 128, 80, 416, 112, 1],
  [176, 112, 400, 144, 0, 32, 224, 64, 0],
  [272, 416, 368, 464, 0, 96, 96, 144, 0],
  [176, 160, 464, 192, 128, 112, 416, 144, 1],
  [176, 112, 400, 144, 224, 32, 448, 64, 0],
  [272, 416, 368, 464, 96, 96, 192, 144, 0],
  [160, 192, 496, 272, 0, 224, 336, 304, 0],
  [160, 192, 496, 272, 0, 304, 336, 384, 0],
  [160, 192, 496, 272, 0, 384, 336, 464, 0],
  [160, 192, 496, 272, 128, 0, 464, 80, 1],
  [160, 192, 496, 272, 0, 144, 336, 224, 0],
  [0, 0, 0, 0, 192, 96, 528, 128, 0],
  [0, 0, 512, 480, 0, 0, 512, 480, 2],
  [511, 0, 640, 480, 0, 0, 128, 480, 1],
];
/** FUN_00477bb0: JOIN, CREATE, EXIT — [plain, chosen]. */
const ITEMS: [number, number][] = [
  [2, 5],
  [1, 4],
  [3, 6],
];
const PANEL = { wait: 7, failed: 8, cancel: 10, blank: 11 } as const;

const CSS = `
#net-lobby{position:fixed;inset:0;background:#000;z-index:2000;overflow:hidden}
#net-lobby .stage{position:absolute;left:50%;top:50%;width:640px;height:480px;transform-origin:0 0}
#net-lobby canvas{position:absolute;left:0;top:0;width:640px;height:480px}
#net-lobby input{position:absolute;left:170px;top:224px;width:320px;height:32px;box-sizing:border-box;border:0;padding:0 4px;margin:0;
  font:32px "MS Mincho","ＭＳ 明朝","Hiragino Mincho ProN",serif;background:#fff;color:#000;outline:none;text-transform:uppercase;letter-spacing:.12em}
#net-lobby input[readonly]{cursor:copy}
#net-lobby .note{position:absolute;left:120px;width:400px;top:282px;text-align:center;font:13px system-ui,sans-serif;color:#ddd;background:rgba(0,0,0,.6);border-radius:4px;padding:3px 0}\n#net-lobby .note:empty{display:none}
`;

export interface LobbyResult {
  session: NetSession;
  settings: NetSettings;
  /** The round trips measured while connecting (ms; the host's — the first game's delay). */
  rtts: number[];
}

/** What the screen needs from the game: the bitmaps (tex/scr_etc00N.bin) and the sound. */
export interface LobbyHost {
  bitmap(n: number): Promise<ImageBitmap | undefined>;
  sound(id: number): void;
}

let shown: HTMLElement | undefined;

type Screen = 'menu' | 'address' | 'connecting' | 'hosting' | 'failed' | 'cancel';

/** The screen; resolves with the connected session (and the host's settings), or undefined when left. */
export function openLobby(mine: NetSettings, host: LobbyHost): Promise<LobbyResult | undefined> {
  return new Promise((resolve) => {
    closeLobby();
    const root = document.createElement('div');
    root.id = 'net-lobby';
    root.innerHTML = `<style>${CSS}</style><div class="stage"><canvas width="640" height="480"></canvas><div class="note"></div></div>`;
    document.body.append(root);
    shown = root;
    const stage = root.querySelector('.stage') as HTMLElement;
    const canvas = root.querySelector('canvas') as HTMLCanvasElement;
    const note = root.querySelector('.note') as HTMLElement;
    const ctx = canvas.getContext('2d')!;
    const fit = () => {
      const k = Math.min(window.innerWidth / 640, window.innerHeight / 480);
      stage.style.transform = `scale(${k}) translate(-50%, -50%)`;
    };
    fit();
    window.addEventListener('resize', fit);

    const bitmaps: (ImageBitmap | undefined)[] = [];
    let screen: Screen = 'menu', choice = 0;
    let input: HTMLInputElement | undefined;
    let attempt = new AbortController();
    let result: LobbyResult | undefined;

    const blit = (n: number) => {
      const [dl, dt, dr, db, sl, st, sr, sb, b] = BLITS[n]!;
      const img = bitmaps[b];
      if (img && dr > dl) ctx.drawImage(img, sl, st, sr - sl, sb - st, dl, dt, dr - dl, db - dt);
    };
    /** The blank panel 11 with a label where panel 9 has its "input IP address" (the players type a session code here). */
    const label = (text: string) => {
      blit(PANEL.blank);
      ctx.font = '22px "Times New Roman", serif';
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(text, 328, 216);
    };
    const draw = () => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 640, 480);
      blit(13);
      blit(14);
      blit(0);
      if (screen === 'menu') ITEMS.forEach((it, i) => blit(it[i === choice ? 1 : 0]));
      else if (screen === 'address') label('I N P U T   S E S S I O N   C O D E');
      else if (screen === 'connecting') blit(PANEL.wait);
      else if (screen === 'hosting') label('S E S S I O N   C O D E');
      else if (screen === 'failed') blit(PANEL.failed);
      else if (screen === 'cancel') blit(PANEL.cancel);
    };
    const setNote = (t: string) => (note.textContent = t);
    const field = (value: string, readonly: boolean) => {
      input?.remove();
      input = document.createElement('input');
      input.maxLength = 12;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.value = value;
      input.readOnly = readonly;
      stage.append(input);
      if (!readonly) input.focus();
      return input;
    };
    const dropField = () => {
      input?.remove();
      input = undefined;
    };
    const go = (s: Screen) => {
      screen = s;
      if (s !== 'address' && s !== 'hosting') dropField();
      draw();
    };
    const finish = (r: LobbyResult | undefined) => {
      if (!r) attempt.abort(); // (connected: the session lives on)
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', fit);
      closeLobby();
      resolve(r);
    };
    /** FAILED!! / CANCEL!! — until a key, then the mode select (states 9 / 10 → 8). */
    const stop = (s: 'failed' | 'cancel', why = '') => {
      attempt.abort();
      result?.session.close();
      result = undefined;
      setNote(why);
      go(s);
    };

    /** Connected: the host sends its settings and version; the joiner takes them. */
    const handshake = (session: NetSession) => {
      session.onClose = (reason) => stop('failed', reason);
      if (session.host) {
        // a few pings first (the round trip: the first game's delay), then the settings
        const rtts: number[] = [];
        let sent = 0;
        const ping = () => {
          if (sent++ < 5) {
            session.send({ t: 'ping', at: performance.now() });
            setTimeout(ping, 60);
          } else {
            session.send({ t: 'hello', v: NET_VERSION, settings: mine });
            result = { session, settings: mine, rtts };
          }
        };
        session.onMessage = (m: NetMsg) => {
          if (m.t === 'pong') rtts.push(performance.now() - m.at);
          else if (m.t === 'ready' && result) finish(result);
        };
        ping();
      } else {
        session.onMessage = (m: NetMsg) => {
          if (m.t === 'ping') return session.send({ t: 'pong', at: m.at });
          if (m.t !== 'hello') return;
          if (m.v !== NET_VERSION) return stop('failed', 'The other player runs another version of the game.');
          session.send({ t: 'ready' });
          finish({ session, settings: m.settings, rtts: [] });
        };
      }
    };

    const join = (code: string) => {
      attempt = new AbortController();
      const sig = attempt.signal;
      go('connecting');
      setNote('');
      NetSession.join(code, sig)
        .then((s) => (sig.aborted ? s.close() : handshake(s)))
        .catch((e: Error) => !sig.aborted && stop('failed', e.message));
    };

    const create = () => {
      attempt = new AbortController();
      const sig = attempt.signal;
      go('hosting');
      const box = field('······', true);
      setNote('Connecting to the session server…');
      NetSession.create((code) => {
        if (sig.aborted) return;
        box.value = code;
        const link = `${location.origin}${location.pathname}?join=${code}`;
        box.title = 'Click to copy the invitation link';
        box.onclick = () => void navigator.clipboard?.writeText(link).then(() => setNote('Link copied — send it to the other player.'));
        setNote('Give this code (or a click: the link) to the other player.');
      }, sig)
        .then((s) => {
          if (sig.aborted) return s.close();
          go('connecting');
          setNote('');
          handshake(s);
        })
        .catch((e: Error) => !sig.aborted && stop('failed', e.message));
    };

    const choose = () => {
      if (choice === 0) {
        host.sound(0x3416a9);
        go('address');
        field('', false);
        setNote('');
      } else if (choice === 1) {
        host.sound(0x3416a9);
        create();
      } else {
        host.sound(0x500a9);
        finish(undefined);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      // the keys stay on this screen (never the mode select behind it); typing goes to the code box
      if (e.target !== input || k === 'Escape' || k === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
      } else {
        e.stopPropagation();
        return;
      }
      if (screen === 'failed' || screen === 'cancel') return finish(undefined);
      if (screen === 'menu') {
        if (k === 'ArrowUp' && choice > 0) {
          host.sound(0x3e16a9);
          choice--;
          draw();
        } else if (k === 'ArrowDown' && choice < 2) {
          host.sound(0x3e16a9);
          choice++;
          draw();
        } else if (k === 'Enter') choose();
        else if (k === 'Escape') {
          host.sound(0x500a9);
          finish(undefined);
        }
        return;
      }
      if (screen === 'address') {
        if (k === 'Escape') {
          // FUN_00477860: ')' — the box gone, back to the menu
          host.sound(0x500a9);
          go('menu');
        } else if (k === 'Enter') {
          const code = cleanCode(input?.value ?? '');
          if (code.length < 4) host.sound(0x500a9);
          else {
            host.sound(0x3416a9);
            join(code);
          }
        }
        return;
      }
      // waiting (hosting / connecting): Esc → CANCEL!! (FUN_004775f0 → state 10)
      if (k === 'Escape') stop('cancel');
    };
    window.addEventListener('keydown', onKey, true);
    // clicks on the menu's items (the exe takes keys only)
    canvas.addEventListener('click', (e) => {
      if (screen !== 'menu') return;
      const r = canvas.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 640, y = ((e.clientY - r.top) / r.height) * 480;
      ITEMS.forEach((it, i) => {
        const [l, t, rr, b] = BLITS[it[0]]!;
        if (x >= l && x < rr && y >= t && y < b) {
          choice = i;
          choose();
        }
      });
    });

    void Promise.all([0, 1, 2].map((n) => host.bitmap(n))).then((imgs) => {
      imgs.forEach((b, i) => (bitmaps[i] = b));
      draw();
    });
    draw();
    // an invitation link (…?join=CODE): straight to joining with it
    const pre = new URLSearchParams(location.search).get('join');
    if (pre) {
      choice = 0;
      go('address');
      field(cleanCode(pre), false);
      join(cleanCode(pre));
    }
  });
}

export function closeLobby() {
  shown?.remove();
  shown = undefined;
}

/** A network message over the game (the exe's "… has disconnected."), gone after a few seconds or a key. */
export function showNetMessage(text: string) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);background:#16161a;border:1px solid #555;border-radius:8px;padding:18px 26px;color:#eee;font:18px system-ui,sans-serif;z-index:2001';
  el.textContent = text;
  document.body.append(el);
  const gone = () => {
    el.remove();
    window.removeEventListener('keydown', gone);
  };
  setTimeout(gone, 5000);
  window.addEventListener('keydown', gone);
}

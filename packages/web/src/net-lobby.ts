/**
 * The network mode's lobby (the exe's network screen FUN_00477210 with its Win32 edit box for the host's address):
 * "Create session" — a code (and a link) to give the other player, waiting for them; "Join session" — the code typed
 * (or the link opened: ?join=CODE). Esc / Cancel goes back. Once connected the host sends its settings and version.
 */
import { NET_VERSION, NetSession, cleanCode, type NetMsg, type NetSettings } from './net';

const CSS = `
#net-lobby{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.82);z-index:2000;font:16px system-ui,sans-serif;color:#eee}
#net-lobby .box{background:#16161a;border:1px solid #444;border-radius:8px;padding:24px 28px;min-width:340px;max-width:440px;text-align:center}
#net-lobby h2{margin:0 0 16px;font-size:20px;letter-spacing:.04em}
#net-lobby button{font:inherit;padding:8px 16px;margin:6px;border-radius:6px;border:1px solid #666;background:#2a2a32;color:#eee;cursor:pointer}
#net-lobby button:hover{background:#383844}
#net-lobby input{font:24px ui-monospace,monospace;letter-spacing:.2em;text-transform:uppercase;width:10ch;text-align:center;padding:6px;border-radius:6px;border:1px solid #666;background:#0d0d10;color:#fff}
#net-lobby .code{font:32px ui-monospace,monospace;letter-spacing:.25em;margin:8px 0}
#net-lobby .status{min-height:1.4em;margin-top:12px;color:#bbb;font-size:14px}
#net-lobby .err{color:#f88}
`;

export interface LobbyResult {
  session: NetSession;
  settings: NetSettings;
}

let shown: HTMLElement | undefined;

/** The lobby; resolves with the connected session (and the host's settings), or undefined when left. */
export function openLobby(mine: NetSettings): Promise<LobbyResult | undefined> {
  return new Promise((resolve) => {
    closeLobby();
    const root = document.createElement('div');
    root.id = 'net-lobby';
    root.innerHTML = `<style>${CSS}</style><div class="box"></div>`;
    document.body.append(root);
    shown = root;
    const box = root.querySelector('.box') as HTMLElement;
    let abort = new AbortController();
    const done = (r: LobbyResult | undefined) => {
      // (connected: the session lives on — only a cancel tears the attempt down)
      if (!r) abort.abort();
      window.removeEventListener('keydown', onKey, true);
      closeLobby();
      resolve(r);
    };
    // keys: Esc leaves; the rest reach the lobby's own fields but never the game behind it (the mode select)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (r && r.session) r.session.close();
        done(undefined);
        return;
      }
      if (!root.contains(e.target as Node)) e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    root.addEventListener('keydown', (e) => e.stopPropagation());
    let r: LobbyResult | undefined;
    const status = (t: string, err = false) => {
      const el = box.querySelector('.status');
      if (el) {
        el.textContent = t;
        el.className = err ? 'status err' : 'status';
      }
    };
    /** Connected: the host sends its settings; the joiner waits for them. */
    const handshake = (session: NetSession) => {
      if (session.host) {
        session.send({ t: 'hello', v: NET_VERSION, settings: mine });
        r = { session, settings: mine };
        session.onMessage = (m: NetMsg) => {
          if (m.t === 'ready') done(r);
        };
      } else {
        session.onMessage = (m: NetMsg) => {
          if (m.t !== 'hello') return;
          if (m.v !== NET_VERSION) {
            status('The other player runs a different version.', true);
            session.close();
            return;
          }
          session.send({ t: 'ready' });
          r = { session, settings: m.settings };
          done(r);
        };
      }
      session.onClose = (reason) => status(reason, true);
    };
    const menu = () => {
      abort.abort();
      abort = new AbortController();
      box.innerHTML = `<h2>NETWORK</h2>
        <div><button data-a="create">Create session</button><button data-a="join">Join session</button></div>
        <div><button data-a="back">Back</button></div><div class="status"></div>`;
      box.querySelector('[data-a=create]')!.addEventListener('click', create);
      box.querySelector('[data-a=join]')!.addEventListener('click', () => join());
      box.querySelector('[data-a=back]')!.addEventListener('click', () => done(undefined));
    };
    const create = () => {
      abort.abort();
      abort = new AbortController();
      box.innerHTML = `<h2>CREATE SESSION</h2><div>Give this code to the other player:</div><div class="code">······</div>
        <div><button data-a="copy" disabled>Copy link</button><button data-a="back">Cancel</button></div><div class="status">Connecting to the session server…</div>`;
      box.querySelector('[data-a=back]')!.addEventListener('click', menu);
      const sig = abort.signal;
      NetSession.create((code) => {
        if (sig.aborted) return;
        (box.querySelector('.code') as HTMLElement).textContent = code;
        const link = `${location.origin}${location.pathname}?join=${code}`;
        const copy = box.querySelector('[data-a=copy]') as HTMLButtonElement;
        copy.disabled = false;
        copy.onclick = () => void navigator.clipboard?.writeText(link).then(() => status('Link copied.'));
        status('Waiting for the other player (Player 2)…');
      }, sig)
        .then((session) => {
          if (sig.aborted) return session.close();
          status('Connected.');
          handshake(session);
        })
        .catch((e: Error) => !sig.aborted && status(e.message, true));
    };
    const join = (preset?: string) => {
      abort.abort();
      abort = new AbortController();
      box.innerHTML = `<h2>JOIN SESSION</h2><div>Type the other player's code:</div>
        <div style="margin:10px 0"><input maxlength="12" spellcheck="false" autocomplete="off"></div>
        <div><button data-a="go">Join</button><button data-a="back">Cancel</button></div><div class="status"></div>`;
      const input = box.querySelector('input') as HTMLInputElement;
      if (preset) input.value = preset;
      input.focus();
      box.querySelector('[data-a=back]')!.addEventListener('click', menu);
      const go = () => {
        const code = cleanCode(input.value);
        if (code.length < 4) return status('Type the six-letter code.', true);
        const sig = abort.signal;
        status('Connecting…');
        NetSession.join(code, sig)
          .then((session) => {
            if (sig.aborted) return session.close();
            status('Connected — waiting for the host…');
            handshake(session);
          })
          .catch((e: Error) => !sig.aborted && status(e.message, true));
      };
      box.querySelector('[data-a=go]')!.addEventListener('click', go);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
      });
      if (preset) go();
    };
    const pre = new URLSearchParams(location.search).get('join');
    if (pre) join(cleanCode(pre));
    else menu();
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

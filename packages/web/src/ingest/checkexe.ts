/**
 * Which `Tod_e.exe` this port supports. The game's logic is ported, but its data tables (file lookups, text, layouts,
 * constants) are read from the exe at fixed addresses — correct only for the one build those addresses belong to.
 * A different build keeps the same data elsewhere, so the reads land on the wrong bytes and crash deep in the game
 * ("address 0x… is outside the image"). Checking the exe up front turns that into a clear message.
 */
import type { GameFS } from './gamefs.ts';

/** The English PC v1.0 build (the one reverse-engineered). */
export const SUPPORTED_EXE = { size: 2048000, sha1: 'd851aedaa1f7bb097cf38f5e2498d609c6373b03' };

async function sha1hex(buf: ArrayBuffer): Promise<string | undefined> {
  if (!crypto?.subtle) return undefined; // needs a secure context (https / localhost)
  const d = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `ok` false with a reason when the exe is missing or an unsupported build. */
export async function checkExe(fs: GameFS): Promise<{ ok: boolean; reason?: string }> {
  if (!fs.has('Tod_e.exe')) return { ok: false, reason: 'That folder has no Tod_e.exe — choose the game folder itself.' };
  const buf = await fs.read('Tod_e.exe');
  const support = `This port supports the English PC v1.0 build (Tod_e.exe, ${SUPPORTED_EXE.size.toLocaleString()} bytes, SHA-1 ${SUPPORTED_EXE.sha1}).`;
  if (buf.byteLength !== SUPPORTED_EXE.size) {
    return { ok: false, reason: `This Tod_e.exe is ${buf.byteLength.toLocaleString()} bytes — a different build. ${support}` };
  }
  const sha1 = await sha1hex(buf);
  if (sha1 && sha1 !== SUPPORTED_EXE.sha1) {
    return { ok: false, reason: `This Tod_e.exe (SHA-1 ${sha1}) is a different build. ${support}` };
  }
  return { ok: true };
}

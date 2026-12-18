/**
 * Load the game from a zip at a URL into OPFS (the browser's private, persistent on-disk storage for this origin), so a
 * machine with the data cached need not pick the folder again. Bring-your-own-data still holds: this is for loading YOUR
 * OWN copy of the game from a location you control, for your own use — not for redistributing SEGA's game data.
 *
 * `?data_url=<zip>` triggers it (see main.ts). The zip is the game folder (the one with Tod_e.exe); its path prefix up
 * to Tod_e.exe is stripped, so any nesting ("data/Tod_e.exe", "TTOTD/Tod_e.exe") works.
 */
import { fsFromEntries, type GameFS } from './gamefs.ts';

const DIR = 'ttotd-data'; // the OPFS directory the files live in
const MARKER = '.ready'; // written last: a complete copy is present (a half-written cache is ignored)

async function dataDir(create = false): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create });
}

/** Whether a complete copy is already cached in OPFS. */
export async function opfsReady(): Promise<boolean> {
  try {
    await (await dataDir()).getFileHandle(MARKER);
    return true;
  } catch {
    return false;
  }
}

/** Forget the cached copy (next `?data_url=` downloads again). */
export async function clearOpfs(): Promise<void> {
  try {
    await (await navigator.storage.getDirectory()).removeEntry(DIR, { recursive: true });
  } catch {
    /* nothing cached */
  }
}

// --- minimal zip reader (store + deflate), via the browser's DecompressionStream -----------------------------------

interface ZipEntry {
  path: string;
  method: number;
  compSize: number;
  offset: number;
}

/** Entries from the zip's central directory (the reliable index at the end of the file). */
function centralDirectory(v: DataView): ZipEntry[] {
  const len = v.byteLength;
  let eocd = -1;
  for (let i = len - 22; i >= Math.max(0, len - 22 - 0x10000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = v.getUint16(eocd + 10, true);
  const cdOffset = v.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error('ZIP64 archives are not supported — re-zip without ZIP64');
  const out: ZipEntry[] = [];
  let p = cdOffset;
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const path = dec.decode(new Uint8Array(v.buffer, v.byteOffset + p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!path.endsWith('/')) out.push({ path, method, compSize, offset });
  }
  return out;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function entryBytes(v: DataView, e: ZipEntry): Promise<Uint8Array> {
  if (v.getUint32(e.offset, true) !== 0x04034b50) throw new Error(`bad zip entry: ${e.path}`);
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  const comp = new Uint8Array(v.buffer, v.byteOffset + start, e.compSize);
  if (e.method === 0) return comp.slice();
  if (e.method === 8) return inflateRaw(comp);
  throw new Error(`unsupported zip compression (method ${e.method})`);
}

// --- OPFS write / read ---------------------------------------------------------------------------------------------

async function writeFile(rel: string, data: Uint8Array): Promise<void> {
  const parts = rel.split('/');
  let dir = await dataDir(true);
  for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]!, { create: true });
  const fh = await dir.getFileHandle(parts[parts.length - 1]!, { create: true });
  const w = await fh.createWritable();
  await w.write(data as BufferSource);
  await w.close();
}

/** A GameFS reading the files cached in OPFS. */
export async function fsFromOpfs(): Promise<GameFS> {
  const entries: { path: string; size: number; open: () => Promise<File> }[] = [];
  async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (h.name === MARKER) continue;
      const path = prefix + h.name;
      if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, path + '/');
      else {
        const fh = h as FileSystemFileHandle;
        entries.push({ path, size: (await fh.getFile()).size, open: () => fh.getFile() });
      }
    }
  }
  await walk(await dataDir(), '');
  return fsFromEntries('TTOTD (downloaded)', entries);
}

// --- orchestration -------------------------------------------------------------------------------------------------

async function download(url: string, onProgress: (msg: string) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    const mb = (got / 1048576).toFixed(0);
    onProgress(total ? `Downloading game data… ${Math.round((got / total) * 100)}% (${mb} MB)` : `Downloading game data… ${mb} MB`);
  }
  const buf = new Uint8Array(got);
  let at = 0;
  for (const c of chunks) {
    buf.set(c, at);
    at += c.length;
  }
  return buf.buffer;
}

/**
 * The game from `?data_url=<zip>`: the cached copy in OPFS if present, else download, unzip into OPFS, and load that.
 * `onProgress` reports the stage for the play screen.
 */
export async function loadFromDataUrl(url: string, onProgress: (msg: string) => void): Promise<GameFS> {
  if (await opfsReady()) {
    onProgress('Loading cached game data…');
    return fsFromOpfs();
  }
  const buf = await download(url, onProgress);
  onProgress('Unpacking game data…');
  const v = new DataView(buf);
  const entries = centralDirectory(v);
  const exe = entries.find((e) => /(^|\/)tod_e\.exe$/i.test(e.path));
  if (!exe) throw new Error('that zip has no Tod_e.exe — it must be the game folder zipped up');
  const prefix = exe.path.slice(0, exe.path.toLowerCase().lastIndexOf('tod_e.exe'));
  const pl = prefix.toLowerCase();
  await clearOpfs(); // a fresh, complete write (no leftovers from a half-done one)
  const theirs = entries.filter((e) => e.path.toLowerCase().startsWith(pl));
  let done = 0;
  for (const e of theirs) {
    const rel = e.path.slice(prefix.length);
    if (rel) await writeFile(rel, await entryBytes(v, e));
    if (++done % 25 === 0 || done === theirs.length) onProgress(`Unpacking game data… ${done}/${theirs.length} files`);
  }
  await (await (await dataDir(true)).getFileHandle(MARKER, { create: true })).createWritable().then((w) => w.close());
  void navigator.storage.persist?.(); // ask the browser not to evict it
  onProgress('Loading game data…');
  return fsFromOpfs();
}

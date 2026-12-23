/**
 * Load the game from a zip at a URL into OPFS (the browser's private, persistent on-disk storage for this origin), so a
 * machine with the data cached need not pick the folder again. Bring-your-own-data still holds: this is for loading YOUR
 * OWN copy of the game from a location you control, for your own use — not for redistributing SEGA's game data.
 *
 * `?data_url=<zip>` triggers it (see main.ts). The zip is STREAMED and unpacked entry by entry straight into OPFS — the
 * whole archive is never held in memory (it is hundreds of MB, more than a mobile browser tab can allocate at once:
 * "ArrayBuffer allocation failed"). The path prefix up to Tod_e.exe is stripped on read, so any nesting works.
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

// --- a forward byte reader over a fetch body (never holds more than a few unconsumed chunks) ------------------------

class ByteReader {
  private chunks: Uint8Array[] = [];
  private avail = 0;
  private done = false;
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  /** Bytes consumed so far. */
  consumed = 0;
  /** Bytes received from the network so far, and a callback after each chunk (for progress). */
  received = 0;
  onChunk?: () => void;

  constructor(body: ReadableStream<Uint8Array>) {
    this.reader = body.getReader();
  }

  private async pull(): Promise<void> {
    if (this.done) return;
    const { done, value } = await this.reader.read();
    if (done) this.done = true;
    else if (value && value.length) {
      this.chunks.push(value);
      this.avail += value.length;
      this.received += value.length;
      this.onChunk?.();
    }
  }

  /** Read until at least `n` bytes are buffered; false if the stream ended first. */
  async ensure(n: number): Promise<boolean> {
    while (this.avail < n && !this.done) await this.pull();
    return this.avail >= n;
  }

  /** Consume exactly `n` bytes (call `ensure(n)` first). */
  take(n: number): Uint8Array {
    const out = new Uint8Array(n);
    let got = 0;
    while (got < n) {
      const c = this.chunks[0]!;
      const need = n - got;
      if (c.length <= need) {
        out.set(c, got);
        got += c.length;
        this.chunks.shift();
      } else {
        out.set(c.subarray(0, need), got);
        this.chunks[0] = c.subarray(need);
        got += need;
      }
    }
    this.avail -= n;
    this.consumed += n;
    return out;
  }
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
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

/** A GameFS reading the files cached in OPFS, with the path prefix up to Tod_e.exe stripped (the game root). */
export async function fsFromOpfs(): Promise<GameFS> {
  const all: { path: string; getFile: () => Promise<File> }[] = [];
  async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (h.name === MARKER) continue;
      const path = prefix + h.name;
      if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, path + '/');
      else {
        const fh = h as FileSystemFileHandle;
        all.push({ path, getFile: () => fh.getFile() });
      }
    }
  }
  await walk(await dataDir(), '');
  const exe = all.find((e) => /(^|\/)tod_e\.exe$/i.test(e.path));
  const prefix = exe ? exe.path.slice(0, exe.path.toLowerCase().lastIndexOf('tod_e.exe')) : '';
  const pl = prefix.toLowerCase();
  const entries: { path: string; size: number; open: () => Promise<File> }[] = [];
  for (const e of all) {
    if (!e.path.toLowerCase().startsWith(pl)) continue;
    const rel = e.path.slice(prefix.length);
    if (!rel) continue;
    entries.push({ path: rel, size: (await e.getFile()).size, open: e.getFile });
  }
  return fsFromEntries('TTOTD (downloaded)', entries);
}

// --- orchestration -------------------------------------------------------------------------------------------------

const LOCAL_HEADER = 0x04034b50;

/**
 * The game from `?data_url=<zip>`: the cached copy in OPFS if present, else stream the zip into OPFS and load that.
 * `onProgress` reports the stage for the play screen.
 */
export async function loadFromDataUrl(url: string, onProgress: (msg: string) => void): Promise<GameFS> {
  // OPFS (and crypto.subtle) need a secure context: https, or http on localhost / 127.0.0.1. A plain http LAN address
  // (http://192.168.x.x) has neither, so fail before downloading the whole archive for nothing.
  if (!window.isSecureContext || typeof navigator.storage?.getDirectory !== 'function') {
    throw new Error('open this page over https (or http://localhost) — a plain http:// address has no OPFS storage to cache the game in');
  }
  if (await opfsReady()) {
    onProgress('Loading cached game data…');
    return fsFromOpfs();
  }

  onProgress('Downloading game data…');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
  if (!res.body) throw new Error('this browser cannot stream the download');
  const total = Number(res.headers.get('content-length')) || 0;

  await clearOpfs(); // a fresh, complete write (no leftovers from a half-done one)
  const z = new ByteReader(res.body);
  const td = new TextDecoder();
  let files = 0;
  // progress by bytes received (a few times a second): download and unpack run together, and counting files left the
  // text still for a long time inside the big music WAVs
  let shown = 0;
  z.onChunk = () => {
    const now = performance.now();
    if (now - shown < 200) return;
    shown = now;
    const mb = (z.received / 1048576).toFixed(0);
    onProgress(total ? `Downloading game data… ${Math.round((z.received / total) * 100)}% (${mb} MB, ${files} files)` : `Downloading game data… ${mb} MB (${files} files)`);
  };
  let sawExe = false;
  for (;;) {
    if (!(await z.ensure(4))) break;
    if (new DataView(z.take(4).buffer).getUint32(0, true) !== LOCAL_HEADER) break; // central directory / EOCD: entries done
    if (!(await z.ensure(26))) throw new Error('the zip is truncated');
    const h = new DataView(z.take(26).buffer);
    const flags = h.getUint16(2, true);
    const method = h.getUint16(4, true);
    const compSize = h.getUint32(14, true);
    const nameLen = h.getUint16(22, true);
    const extraLen = h.getUint16(24, true);
    if (flags & 0x08) throw new Error('this zip uses streaming data descriptors — re-create it with the `zip` command, not Finder’s Compress');
    if (compSize === 0xffffffff) throw new Error('ZIP64 archives are not supported — re-zip without ZIP64');
    await z.ensure(nameLen);
    const name = td.decode(z.take(nameLen));
    if (extraLen) {
      await z.ensure(extraLen);
      z.take(extraLen);
    }
    if (compSize) {
      await z.ensure(compSize);
      const comp = z.take(compSize);
      if (!name.endsWith('/')) {
        const data = method === 0 ? comp : method === 8 ? await inflateRaw(comp) : undefined;
        if (data === undefined) throw new Error(`unsupported zip compression (method ${method}) in ${name}`);
        await writeFile(name, data);
        if (/(^|\/)tod_e\.exe$/i.test(name)) sawExe = true;
        files++;
      }
    }
  }
  if (!sawExe) throw new Error('that zip has no Tod_e.exe — it must be the game folder zipped up');

  await (await (await dataDir(true)).getFileHandle(MARKER, { create: true })).createWritable().then((w) => w.close());
  void navigator.storage.persist?.(); // ask the browser not to evict it
  onProgress('Loading game data…');
  return fsFromOpfs();
}

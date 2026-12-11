/**
 * Local song storage.
 *
 * Songs are real audio files the user picks from their device. They are kept in
 * IndexedDB (not localStorage — that tops out around 5 MB and is synchronous),
 * which gives us blobs of tens of megabytes, survives reloads, and needs no
 * network at all.
 */

export interface LocalTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  mime: string;
  size: number;
  duration: number;
  addedAt: number;
  blob: Blob;
}

const DB_NAME = "syncbeat";
const DB_VERSION = 1;
const STORE = "tracks";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is not available"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: "id" });
          store.createIndex("addedAt", "addedAt");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Could not open storage"));
      req.onblocked = () => reject(new Error("Storage is blocked by another tab"));
    });
  }
  return dbPromise;
}

function toPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Write aborted"));
  });
}

export async function listTracks(): Promise<LocalTrack[]> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE, "readonly");
    const all = await toPromise(tx.objectStore(STORE).getAll() as IDBRequest<LocalTrack[]>);
    return all.sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

async function putTrack(track: LocalTrack): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(track);
  await done(tx);
}

export async function deleteTrack(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(id);
  await done(tx);
}

export async function storageInfo(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  const fallback = { usage: 0, quota: 0, persisted: false };
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return fallback;
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted?.() ?? Promise.resolve(false),
    ]);
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, persisted };
  } catch {
    return fallback;
  }
}

/** Ask the browser not to evict our songs when space gets tight. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    /* ignore */
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* Metadata                                                                   */
/* -------------------------------------------------------------------------- */

function parseFileName(name: string): { artist: string; title: string } {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ").trim();
  const cleaned = base.replace(/^\s*\d{1,3}[\s.\-]+/, "").trim();
  const parts = cleaned.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    const [artist, ...rest] = parts;
    return { artist: artist.trim(), title: rest.join(" - ").trim() };
  }
  return { artist: "", title: cleaned || "Untitled" };
}

function decodeTextFrame(data: Uint8Array): string {
  if (data.length < 2) return "";
  const encoding = data[0];
  const body = data.subarray(1);
  let label = "utf-8";
  let payload = body;
  if (encoding === 0) label = "windows-1252";
  else if (encoding === 1) {
    label = "utf-16";
    // Strip a UTF-16 BOM if present; TextDecoder handles it, but be explicit.
    if (body[0] === 0xff && body[1] === 0xfe) payload = body.subarray(2);
  } else if (encoding === 2) label = "utf-16be";
  try {
    return new TextDecoder(label as string, { fatal: false })
      .decode(payload)
      .replace(/\u0000/g, "")
      .trim();
  } catch {
    return "";
  }
}

interface Tags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
}

/** Minimal ID3v2 reader — enough for title/artist/album/genre on most MP3s. */
export function readTags(buffer: ArrayBuffer): Tags {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 10) return {};
  if (!(bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)) return {}; // "ID3"
  const version = bytes[3];
  const flags = bytes[5];
  const size = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
  const end = Math.min(bytes.length, 10 + size);
  let offset = 10;

  // Extended header (rare) — skip it rather than misread frames.
  if (flags & 0x40 && offset + 4 < end) {
    const extSize =
      version === 4
        ? (bytes[offset] << 21) | (bytes[offset + 1] << 14) | (bytes[offset + 2] << 7) | bytes[offset + 3]
        : (bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    offset += 4 + Math.max(0, extSize);
  }

  const idLen = version === 2 ? 3 : 4;
  const headerLen = version === 2 ? 6 : 10;
  const tags: Tags = {};

  while (offset + headerLen <= end) {
    let id = "";
    for (let i = 0; i < idLen; i += 1) id += String.fromCharCode(bytes[offset + i]);
    if (!/^[A-Z0-9]+$/.test(id)) break;

    let frameSize: number;
    if (version === 2) {
      frameSize = (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5];
    } else if (version === 4) {
      frameSize =
        (bytes[offset + 4] << 21) |
        (bytes[offset + 5] << 14) |
        (bytes[offset + 6] << 7) |
        bytes[offset + 7];
    } else {
      frameSize =
        (bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7];
    }
    if (frameSize <= 0 || offset + headerLen + frameSize > end + 1) break;

    const dataStart = offset + headerLen;
    const data = bytes.subarray(dataStart, Math.min(dataStart + frameSize, end));
    const value = decodeTextFrame(data);

    if (id === "TIT2" || id === "TT2") tags.title = value;
    else if (id === "TPE1" || id === "TP1") tags.artist = value;
    else if (id === "TALB" || id === "TAL") tags.album = value;
    else if (id === "TCON" || id === "TCO") {
      // Some taggers write "(17)Rock"; keep the readable part.
      tags.genre = value.replace(/^\(\d+\)/, "").trim();
    }
    offset = dataStart + frameSize;
  }

  return tags;
}

function readDuration(file: Blob): Promise<number> {
  if (typeof window === "undefined" || typeof Audio === "undefined") return Promise.resolve(0);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(value) ? value : 0);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    window.setTimeout(() => finish(audio.duration), 4000);
    audio.src = url;
  });
}

const MAX_TAG_BYTES = 512 * 1024;

export async function addFiles(
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<LocalTrack[]> {
  const added: LocalTrack[] = [];
  const audioFiles = files.filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|opus|flac|webm)$/i.test(f.name));

  for (let i = 0; i < audioFiles.length; i += 1) {
    const file = audioFiles[i];
    let tags: Tags = {};
    try {
      tags = readTags(await file.slice(0, MAX_TAG_BYTES).arrayBuffer());
    } catch {
      /* unreadable tags are fine, the filename is enough */
    }
    const fallback = parseFileName(file.name);
    const track: LocalTrack = {
      id: `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      title: tags.title || fallback.title,
      artist: tags.artist || fallback.artist,
      album: tags.album || "",
      genre: tags.genre || "",
      mime: file.type || "audio/mpeg",
      size: file.size,
      duration: await readDuration(file),
      addedAt: Date.now() + i,
      blob: file,
    };
    await putTrack(track);
    added.push(track);
    onProgress?.(i + 1, audioFiles.length);
  }

  return added;
}

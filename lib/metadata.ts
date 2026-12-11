/**
 * Client-side audio metadata: ID3v2 tags, filename fallback and a duration
 * probe. Runs entirely in the browser before a file is uploaded, so the server
 * never has to decode audio.
 */

export interface Tags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
}

export function parseFileName(name: string): { artist: string; title: string } {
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
    if (body[0] === 0xff && body[1] === 0xfe) payload = body.subarray(2);
  } else if (encoding === 2) label = "utf-16be";

  try {
    return new TextDecoder(label, { fatal: false })
      .decode(payload)
      .replace(/\u0000/g, "")
      .trim();
  } catch {
    return "";
  }
}

/** Minimal ID3v2 reader for title/artist/album/genre. */
export function readTags(buffer: ArrayBuffer): Tags {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 10) return {};
  if (!(bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)) return {};

  const version = bytes[3];
  const flags = bytes[5];
  const size = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
  const end = Math.min(bytes.length, 10 + size);
  let offset = 10;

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
    const value = decodeTextFrame(bytes.subarray(dataStart, Math.min(dataStart + frameSize, end)));

    if (id === "TIT2" || id === "TT2") tags.title = value;
    else if (id === "TPE1" || id === "TP1") tags.artist = value;
    else if (id === "TALB" || id === "TAL") tags.album = value;
    else if (id === "TCON" || id === "TCO") tags.genre = value.replace(/^\(\d+\)/, "").trim();

    offset = dataStart + frameSize;
  }

  return tags;
}

export function isAudioFile(file: File): boolean {
  return (
    file.type.startsWith("audio/") ||
    /\.(mp3|m4a|mp4|aac|wav|ogg|oga|opus|flac|webm|3gp)$/i.test(file.name)
  );
}

export function probeDuration(file: Blob): Promise<number> {
  if (typeof window === "undefined" || typeof Audio === "undefined") return Promise.resolve(0);
  return new Promise((resolvePromise) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolvePromise(Number.isFinite(value) ? value : 0);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    window.setTimeout(() => finish(audio.duration), 5000);
    audio.src = url;
  });
}

export async function describeFile(file: File): Promise<{
  title: string;
  artist: string;
  album: string;
  genre: string;
  duration: number;
}> {
  let tags: Tags = {};
  try {
    tags = readTags(await file.slice(0, 512 * 1024).arrayBuffer());
  } catch {
    /* tags are optional */
  }
  const fallback = parseFileName(file.name);
  return {
    title: tags.title || fallback.title,
    artist: tags.artist || fallback.artist,
    album: tags.album || "",
    genre: tags.genre || "",
    duration: await probeDuration(file),
  };
}

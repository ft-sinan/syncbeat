import type { Artist } from "./types";

/**
 * Renders a short demo song to a real WAV file entirely on the device.
 *
 * This exists so the local library is testable without hunting for MP3s: the
 * output is a normal audio file, stored through the same IndexedDB path as an
 * imported one, and it works with the network switched off.
 */

const SAMPLE_RATE = 22050;

function noteHz(artist: Artist, degree: number, octave: number): number {
  const { scale, rootHz } = artist.sound;
  const len = scale.length;
  const oct = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return rootHz * Math.pow(2, (scale[idx] + 12 * oct) / 12) * Math.pow(2, octave);
}

function env(t: number, attack: number, release: number, dur: number): number {
  if (t < 0 || t > dur) return 0;
  const a = attack > 0 ? Math.min(1, t / attack) : 1;
  const remaining = dur - t;
  const r = release > 0 ? Math.min(1, remaining / release) : 1;
  return Math.max(0, Math.min(a, r));
}

function addTone(
  buffer: Float32Array,
  freq: number,
  startSec: number,
  durSec: number,
  gain: number,
  shape: "sine" | "triangle",
  attack: number,
  release: number,
) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(durSec * SAMPLE_RATE);
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index < 0 || index >= buffer.length) continue;
    const t = i / SAMPLE_RATE;
    const phase = 2 * Math.PI * freq * t;
    const wave = shape === "sine" ? Math.sin(phase) : (2 / Math.PI) * Math.asin(Math.sin(phase));
    buffer[index] += wave * gain * env(t, attack, release, durSec);
  }
}

function addKick(buffer: Float32Array, startSec: number, gain: number) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(0.28 * SAMPLE_RATE);
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index < 0 || index >= buffer.length) continue;
    const t = i / SAMPLE_RATE;
    const freq = 130 * Math.exp(-t * 18) + 42;
    const decay = Math.exp(-t * 11);
    buffer[index] += Math.sin(2 * Math.PI * freq * t) * gain * decay;
  }
}

function writeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return buffer;
}

export function renderDemoTrack(artist: Artist, seconds = 10): Blob {
  const spec = artist.sound;
  const total = Math.floor(SAMPLE_RATE * seconds);
  const out = new Float32Array(total);

  const beat = 60 / spec.bpm;
  const barSeconds = beat * 4;
  const bars = Math.ceil(seconds / barSeconds);

  for (let bar = 0; bar < bars; bar += 1) {
    const barStart = bar * barSeconds;
    const chord = spec.progression[bar % spec.progression.length];

    // Chord pad
    for (const offset of [0, 2, 4]) {
      addTone(out, noteHz(artist, chord + offset, 1), barStart, barSeconds * 0.98, 0.1, "sine", 0.35, 0.6);
    }

    // Bass on beats 1 and 3
    addTone(out, noteHz(artist, chord, 0), barStart, beat * 1.7, 0.26, "sine", 0.01, 0.25);
    addTone(out, noteHz(artist, chord, 0), barStart + beat * 2, beat * 1.5, 0.2, "sine", 0.01, 0.25);

    // Arpeggio on eighths
    for (let step = 0; step < 8; step += 1) {
      const degree = spec.arp[step % spec.arp.length] ?? 0;
      const octave = step % 4 === 3 ? 2 : 1;
      addTone(
        out,
        noteHz(artist, chord + degree, octave),
        barStart + (step * beat) / 2,
        beat * 0.85,
        spec.timbre === "bell" ? 0.055 : 0.085,
        "triangle",
        0.006,
        0.4,
      );
    }

    // Soft pulse
    addKick(out, barStart, 0.22);
    addKick(out, barStart + beat * 2, 0.18);
  }

  // Normalise with a little headroom, then fade the edges.
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  const target = 0.82;
  const scale = peak > 0 ? target / peak : 1;

  const fade = Math.floor(SAMPLE_RATE * 0.25);
  for (let i = 0; i < out.length; i += 1) {
    let value = out[i] * scale;
    if (i < fade) value *= i / fade;
    if (i > out.length - fade) value *= (out.length - i) / fade;
    out[i] = value;
  }

  return new Blob([writeWav(out, SAMPLE_RATE)], { type: "audio/wav" });
}

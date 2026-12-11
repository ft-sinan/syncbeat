import type { DemoTrackSeed } from "./data";

/**
 * Renders a demo track to a real 16-bit WAV, entirely offline. The output is
 * uploaded to the local library like any imported file, so every speaker can
 * stream and stay in sync on it.
 */

const SAMPLE_RATE = 22050;

function noteHz(seed: DemoTrackSeed, degree: number, octave: number): number {
  const len = seed.scale.length;
  const oct = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return seed.rootHz * Math.pow(2, (seed.scale[idx] + 12 * oct) / 12) * Math.pow(2, octave);
}

function env(t: number, attack: number, release: number, duration: number): number {
  if (t < 0 || t > duration) return 0;
  const a = attack > 0 ? Math.min(1, t / attack) : 1;
  const r = release > 0 ? Math.min(1, (duration - t) / release) : 1;
  return Math.max(0, Math.min(a, r));
}

function addTone(
  buffer: Float32Array,
  freq: number,
  startSec: number,
  durSec: number,
  gain: number,
  triangle: boolean,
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
    const wave = triangle ? (2 / Math.PI) * Math.asin(Math.sin(phase)) : Math.sin(phase);
    buffer[index] += wave * gain * env(t, attack, release, durSec);
  }
}

function addKick(buffer: Float32Array, startSec: number, gain: number) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const length = Math.floor(0.3 * SAMPLE_RATE);
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index < 0 || index >= buffer.length) continue;
    const t = i / SAMPLE_RATE;
    const freq = 130 * Math.exp(-t * 18) + 42;
    buffer[index] += Math.sin(2 * Math.PI * freq * t) * gain * Math.exp(-t * 11);
  }
}

function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };

  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return buffer;
}

export function renderDemoTrack(seed: DemoTrackSeed, seconds = 24): Blob {
  const total = Math.floor(SAMPLE_RATE * seconds);
  const out = new Float32Array(total);
  const beat = 60 / seed.bpm;
  const barSeconds = beat * 4;

  for (let bar = 0; bar * barSeconds < seconds; bar += 1) {
    const barStart = bar * barSeconds;
    const chord = seed.chords[bar % seed.chords.length];

    for (const offset of [0, 2, 4]) {
      addTone(out, noteHz(seed, chord + offset, 1), barStart, barSeconds * 0.98, 0.1, false, 0.35, 0.6);
    }

    addTone(out, noteHz(seed, chord, 0), barStart, beat * 1.7, 0.26, false, 0.01, 0.25);
    addTone(out, noteHz(seed, chord, 0), barStart + beat * 2, beat * 1.5, 0.2, false, 0.01, 0.25);

    for (let step = 0; step < 8; step += 1) {
      const degree = seed.arp[step % seed.arp.length] ?? 0;
      const octave = step % 4 === 3 ? 2 : 1;
      addTone(
        out,
        noteHz(seed, chord + degree, octave),
        barStart + (step * beat) / 2,
        beat * 0.85,
        0.085,
        true,
        0.006,
        0.4,
      );
    }

    addKick(out, barStart, 0.22);
    addKick(out, barStart + beat * 2, 0.18);
  }

  let peak = 0;
  for (let i = 0; i < out.length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  const scale = peak > 0 ? 0.82 / peak : 1;
  const fade = Math.floor(SAMPLE_RATE * 0.3);
  for (let i = 0; i < out.length; i += 1) {
    let value = out[i] * scale;
    if (i < fade) value *= i / fade;
    if (i > out.length - fade) value *= (out.length - i) / fade;
    out[i] = value;
  }

  return new Blob([encodeWav(out, SAMPLE_RATE)], { type: "audio/wav" });
}

export function demoFileName(seed: DemoTrackSeed): string {
  return `${seed.artist} - ${seed.title}.wav`;
}

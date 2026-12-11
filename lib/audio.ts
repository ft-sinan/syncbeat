import type { SoundSpec, Timbre } from "./types";

/**
 * SyncBeat preview engine.
 *
 * Every artist ships a "sound DNA" (tempo, scale, chord walk, timbre choice)
 * and this engine turns it into a looping 15-second-ish preview in the browser.
 * No audio files, no network requests — which is also why it works offline.
 */

const TIMBRE_PAD: Record<Timbre, OscillatorType> = {
  pluck: "triangle",
  bell: "sine",
  glass: "sine",
  reed: "sawtooth",
  marimba: "triangle",
};

const PAD_CUTOFF: Record<Timbre, number> = {
  pluck: 1300,
  bell: 1800,
  glass: 2400,
  reed: 850,
  marimba: 1100,
};

function midiRatio(semitones: number) {
  return Math.pow(2, semitones / 12);
}

function scaleSemitone(scale: number[], degree: number) {
  const len = scale.length;
  const octave = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return scale[idx] + 12 * octave;
}

function noteFreq(spec: SoundSpec, degree: number, octaveShift = 0) {
  return spec.rootHz * midiRatio(scaleSemitone(spec.scale, degree)) * Math.pow(2, octaveShift);
}

/** Deterministic pseudo-random so a track sounds the same each time you replay it. */
function seeded(seed: number) {
  let t = seed + 0x6d2b79f5;
  return () => {
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashId(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeImpulse(ctx: AudioContext, seconds: number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8) * (1 - t * 0.2);
    }
  }
  return buf;
}

function makeNoise(ctx: AudioContext) {
  const len = Math.floor(ctx.sampleRate * 1.2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export class PreviewEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noise: AudioBuffer | null = null;
  private bus: GainNode | null = null;

  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextTime = 0;
  private spec: SoundSpec | null = null;
  private rand: (() => number) | null = null;

  currentId: string | null = null;
  volume = 0.9;
  private listeners = new Set<(id: string | null) => void>();

  subscribe(fn: (id: string | null) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) fn(this.currentId);
  }

  /** Must be called from a user gesture at least once on iOS/Safari. */
  async unlock() {
    const ctx = this.ensure();
    if (ctx && ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        /* ignore */
      }
    }
  }

  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 28;
      comp.ratio.value = 3;
      comp.attack.value = 0.006;
      comp.release.value = 0.25;
      comp.connect(ctx.destination);

      const master = ctx.createGain();
      master.gain.value = this.volume;
      master.connect(comp);

      const reverb = ctx.createConvolver();
      reverb.buffer = makeImpulse(ctx, 2.6);
      reverb.connect(master);

      this.ctx = ctx;
      this.master = master;
      this.reverb = reverb;
      this.noise = makeNoise(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private tone(opts: {
    freq: number;
    at: number;
    dur: number;
    type: OscillatorType;
    gain: number;
    attack: number;
    cutoff: number;
    detune?: number;
  }) {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.value = opts.freq;
    if (opts.detune) osc.detune.value = opts.detune;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = opts.cutoff;

    const vca = ctx.createGain();
    const peak = Math.max(0.0002, opts.gain);
    const at = Math.max(opts.at, ctx.currentTime);
    vca.gain.setValueAtTime(0.0001, at);
    vca.gain.exponentialRampToValueAtTime(peak, at + Math.max(0.005, opts.attack));
    vca.gain.exponentialRampToValueAtTime(0.0001, at + opts.dur);

    osc.connect(filter);
    filter.connect(vca);
    vca.connect(bus);
    osc.start(at);
    osc.stop(at + opts.dur + 0.06);
  }

  private kick(at: number, gain = 0.42) {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const start = Math.max(at, ctx.currentTime);
    osc.frequency.setValueAtTime(160, start);
    osc.frequency.exponentialRampToValueAtTime(44, start + 0.17);
    const vca = ctx.createGain();
    vca.gain.setValueAtTime(0.0001, start);
    vca.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    vca.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
    osc.connect(vca);
    vca.connect(bus);
    osc.start(start);
    osc.stop(start + 0.45);
  }

  private noiseHit(at: number, opts: { type: BiquadFilterType; freq: number; gain: number; dur: number }) {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.value = opts.freq;
    filter.Q.value = opts.type === "bandpass" ? 1.4 : 0.8;
    const vca = ctx.createGain();
    const start = Math.max(at, ctx.currentTime);
    vca.gain.setValueAtTime(0.0001, start);
    vca.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), start + 0.006);
    vca.gain.exponentialRampToValueAtTime(0.0001, start + opts.dur);
    src.connect(filter);
    filter.connect(vca);
    vca.connect(bus);
    src.start(start);
    src.stop(start + opts.dur + 0.05);
  }

  private arp(freq: number, at: number, sd: number, timbre: Timbre) {
    switch (timbre) {
      case "bell":
        this.tone({ freq, at, dur: sd * 6, type: "sine", gain: 0.085, attack: 0.01, cutoff: 6500 });
        this.tone({ freq: freq * 2.01, at, dur: sd * 3, type: "sine", gain: 0.022, attack: 0.01, cutoff: 8000 });
        break;
      case "glass":
        this.tone({ freq, at, dur: sd * 4.4, type: "sine", gain: 0.075, attack: 0.008, cutoff: 7200 });
        this.tone({ freq: freq * 3.01, at, dur: sd * 1.6, type: "sine", gain: 0.019, attack: 0.006, cutoff: 9000 });
        break;
      case "reed":
        this.tone({ freq, at, dur: sd * 3, type: "sawtooth", gain: 0.055, attack: 0.09, cutoff: 1500 });
        break;
      case "marimba":
        this.tone({ freq, at, dur: sd * 2.4, type: "sine", gain: 0.095, attack: 0.005, cutoff: 4200 });
        this.tone({ freq: freq * 4, at, dur: sd * 0.7, type: "sine", gain: 0.02, attack: 0.003, cutoff: 6000 });
        break;
      default:
        this.tone({ freq, at, dur: sd * 2.3, type: "triangle", gain: 0.1, attack: 0.004, cutoff: 3000 });
        break;
    }
  }

  private scheduleStep(step: number, at: number) {
    const spec = this.spec;
    const rand = this.rand;
    if (!spec || !rand) return;

    const sd = 60 / spec.bpm / 4;
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const chordDegree = spec.progression[bar % spec.progression.length];
    const padType = TIMBRE_PAD[spec.timbre];

    // Chord pad at the top of every bar.
    if (inBar === 0) {
      const padDur = sd * 16 * 0.98;
      const cutoff = PAD_CUTOFF[spec.timbre];
      for (const offset of [0, 2, 4]) {
        this.tone({
          freq: noteFreq(spec, chordDegree + offset, 1),
          at,
          dur: padDur,
          type: padType,
          gain: spec.drums === "none" ? 0.038 : 0.03,
          attack: 0.55,
          cutoff,
          detune: offset === 2 ? 6 : -4,
        });
      }
    }

    // Sub bass on the downbeat and halfway.
    if (inBar === 0 || inBar === 8) {
      this.tone({
        freq: noteFreq(spec, chordDegree, 0),
        at,
        dur: sd * 7,
        type: "sine",
        gain: 0.19,
        attack: 0.025,
        cutoff: 260,
      });
    }

    // Arpeggio / melody layer.
    const arpHit = inBar % 2 === 0 ? rand() < spec.density : rand() < spec.density * 0.18;
    if (arpHit) {
      const arpDeg = spec.arp[Math.floor(rand() * spec.arp.length)] ?? 0;
      const octave = rand() < 0.3 ? 2 : 1;
      this.arp(noteFreq(spec, chordDegree + arpDeg, octave), at, sd, spec.timbre);
    }

    // Percussion.
    if (spec.drums !== "none") {
      const club = spec.drums === "club";
      const dusty = spec.drums === "dusty";
      if (club) {
        if (inBar % 4 === 0) this.kick(at, 0.4);
        if (inBar % 4 === 2) this.noiseHit(at, { type: "highpass", freq: 7200, gain: 0.05, dur: 0.05 });
        if (inBar === 4 || inBar === 12) this.noiseHit(at, { type: "bandpass", freq: 1900, gain: 0.055, dur: 0.11 });
      } else if (dusty) {
        if (inBar === 0 || inBar === 6 || inBar === 10) this.kick(at, 0.3);
        if (inBar === 4 || inBar === 12) this.noiseHit(at, { type: "bandpass", freq: 1500, gain: 0.05, dur: 0.1 });
        if (inBar % 2 === 0 && rand() < 0.5) this.noiseHit(at, { type: "highpass", freq: 5400, gain: 0.022, dur: 0.05 });
      } else {
        if (inBar === 0 || inBar === 8) this.kick(at, 0.26);
        if (inBar % 4 === 2) this.noiseHit(at, { type: "highpass", freq: 6800, gain: 0.03, dur: 0.045 });
      }
    }
  }

  private tick = () => {
    const ctx = this.ctx;
    if (!ctx || !this.spec) return;
    const sd = 60 / this.spec.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.35) {
      this.scheduleStep(this.step, this.nextTime);
      const swing = this.step % 2 === 1 ? sd * this.spec.swing : 0;
      this.nextTime += sd + swing;
      this.step += 1;
    }
  };

  async play(id: string, spec: SoundSpec) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        /* ignore */
      }
    }
    if (this.currentId === id && this.timer) return;

    this.halt();

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, ctx.currentTime);
    bus.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 0.28);
    bus.connect(this.master as GainNode);
    if (this.reverb) {
      const send = ctx.createGain();
      send.gain.value = 0.32;
      bus.connect(send);
      send.connect(this.reverb);
    }

    this.bus = bus;
    this.spec = spec;
    this.rand = seeded(hashId(id));
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.08;
    this.currentId = id;
    this.timer = setInterval(this.tick, 30);
    this.tick();
    this.emit();
  }

  private halt() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const ctx = this.ctx;
    const bus = this.bus;
    if (ctx && bus) {
      const now = ctx.currentTime;
      try {
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
        bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      } catch {
        /* ignore */
      }
      setTimeout(() => {
        try {
          bus.disconnect();
        } catch {
          /* ignore */
        }
      }, 420);
    }
    this.bus = null;
  }

  stop() {
    this.halt();
    if (this.currentId !== null) {
      this.currentId = null;
      this.emit();
    }
  }

  toggle(id: string, spec: SoundSpec) {
    if (this.currentId === id) this.stop();
    else void this.play(id, spec);
  }

  isPlaying(id: string) {
    return this.currentId === id;
  }
}

let singleton: PreviewEngine | null = null;

export function getEngine(): PreviewEngine {
  if (!singleton) singleton = new PreviewEngine();
  return singleton;
}

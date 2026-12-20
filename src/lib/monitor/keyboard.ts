// Privacy-first keyboard cadence monitor.
//
// STRICT PRIVACY: the handler never reads e.key, e.code, e.target.value or any typed content.
// It only records the *time* a key went down. Timestamps are kept in a short in-memory window
// (2 minutes) and discarded immediately when monitoring stops.
//
// Browser limitation: web pages only receive keyboard events while the BlinkFlow tab is focused.
// A website cannot (and should not) observe keystrokes in other apps. While the tab is not
// focused the monitor reports "unavailable" instead of treating the silence as inactivity.

export interface KeyStats {
  cpm: number | null; // keystrokes in the last 60 s
  meanIntervalMs: number | null; // mean inter-key interval over active typing (last 2 min)
  cv: number | null; // variability (std/mean) of the same intervals
  idleSec: number | null; // seconds since last keystroke
  typingNow: boolean; // keystroke within the last 4 s
  pausesToday: number;
  keystrokesToday: number;
  samples: number;
}

const WINDOW_MS = 120_000;
const ACTIVE_GAP_MS = 5_000; // gaps longer than this are "pauses", not rhythm
const MAX_PAUSE_MS = 300_000; // longer than this is inactivity

export class KeyboardMonitor {
  listening = false;
  windowFocused = true;
  private times: number[] = []; // performance.now() of recent key-downs
  private intervals: { t: number; dt: number }[] = [];
  private last: number | null = null;
  pausesToday = 0;
  keystrokesToday = 0;

  constructor(private onChange: () => void) {}

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || !e.isTrusted) return;
    const t = performance.now();
    if (this.last !== null) {
      const dt = t - this.last;
      if (dt >= 15 && dt < ACTIVE_GAP_MS) this.intervals.push({ t, dt });
      else if (dt >= ACTIVE_GAP_MS && dt < MAX_PAUSE_MS) this.pausesToday++;
    }
    this.last = t;
    this.times.push(t);
    this.keystrokesToday++;
    this.trim(t);
  };

  private onFocus = () => {
    this.windowFocused = true;
    this.onChange();
  };
  private onBlur = () => {
    this.windowFocused = false;
    this.onChange();
  };

  private trim(now: number) {
    const cutoff = now - WINDOW_MS;
    while (this.times.length && this.times[0] < cutoff) this.times.shift();
    while (this.intervals.length && this.intervals[0].t < cutoff) this.intervals.shift();
  }

  start() {
    if (this.listening) return; // never register twice
    this.listening = true;
    this.windowFocused = typeof document === "undefined" ? true : document.hasFocus();
    window.addEventListener("keydown", this.onKeyDown, { passive: true });
    window.addEventListener("focus", this.onFocus);
    window.addEventListener("blur", this.onBlur);
    this.onChange();
  }

  stop() {
    if (!this.listening) return;
    this.listening = false;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("focus", this.onFocus);
    window.removeEventListener("blur", this.onBlur);
    this.times = [];
    this.intervals = [];
    this.last = null;
    this.onChange();
  }

  resetDaily(keystrokes: number, pauses: number) {
    this.keystrokesToday = keystrokes;
    this.pausesToday = pauses;
  }

  stats(now = performance.now()): KeyStats {
    this.trim(now);
    const recent = this.times.filter((t) => t > now - 60_000).length;
    const n = this.intervals.length;
    let mean: number | null = null;
    let cv: number | null = null;
    if (n >= 15) {
      mean = this.intervals.reduce((a, b) => a + b.dt, 0) / n;
      const v = this.intervals.reduce((a, b) => a + (b.dt - mean!) ** 2, 0) / n;
      cv = mean > 0 ? Math.sqrt(v) / mean : null;
    }
    const idle = this.last === null ? null : (now - this.last) / 1000;
    return {
      cpm: this.listening ? recent : null,
      meanIntervalMs: mean,
      cv,
      idleSec: idle,
      typingNow: idle !== null && idle < 4,
      pausesToday: this.pausesToday,
      keystrokesToday: this.keystrokesToday,
      samples: n,
    };
  }
}

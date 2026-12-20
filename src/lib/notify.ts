// Web notifications + audio chime. Falls back gracefully (callers always also show in-app toasts).

export type NotifPermission = NotificationPermission | "unsupported";

export function notificationPermission(): NotifPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

let swReg: ServiceWorkerRegistration | null = null;

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    swReg = await navigator.serviceWorker.register("/sw.js");
    return swReg;
  } catch {
    return null;
  }
}

export async function requestNotificationPermission(): Promise<NotifPermission> {
  if (notificationPermission() === "unsupported") return "unsupported";
  try {
    const res = await Notification.requestPermission();
    return res;
  } catch {
    return Notification.permission;
  }
}

export interface NotifyOptions {
  tag: string;
  actions?: { action: string; title: string }[];
  requireInteraction?: boolean;
}

type ExtendedOptions = NotificationOptions & {
  actions?: { action: string; title: string }[];
  renotify?: boolean;
};

export async function showSystemNotification(
  title: string,
  body: string,
  opts: NotifyOptions
): Promise<boolean> {
  if (notificationPermission() !== "granted") return false;
  const options: ExtendedOptions = {
    body,
    tag: opts.tag,
    requireInteraction: opts.requireInteraction ?? false,
    silent: false,
    renotify: true,
  };
  try {
    const reg = swReg ?? (await navigator.serviceWorker?.getRegistration?.()) ?? null;
    if (reg && reg.active) {
      if (opts.actions) options.actions = opts.actions;
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    /* try constructor */
  }
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

let audioCtx: AudioContext | null = null;

/** Must be called from a user gesture at least once so chimes can play in the background. */
export function primeAudio() {
  if (typeof window === "undefined") return;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") void audioCtx.resume();
  } catch {
    /* ignore */
  }
}

export function playChime(kind: "alert" | "done" = "alert") {
  try {
    if (!audioCtx) return;
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const notes = kind === "alert" ? [660, 880] : [880, 660, 990];
    const start = audioCtx.currentTime + 0.01;
    notes.forEach((freq, i) => {
      const osc = audioCtx!.createOscillator();
      const gain = audioCtx!.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t0 = start + i * 0.18;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      osc.connect(gain).connect(audioCtx!.destination);
      osc.start(t0);
      osc.stop(t0 + 0.18);
    });
  } catch {
    /* ignore */
  }
}

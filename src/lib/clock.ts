// Background-safe interval. Browsers throttle main-thread timers in hidden tabs
// (to 1/sec, later 1/min). Timers running inside a dedicated Web Worker are not
// throttled the same way, so monitoring keeps running when the tab is in the background.

export interface Ticker {
  stop(): void;
}

export function createTicker(intervalMs: number, cb: () => void): Ticker {
  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
    try {
      const src = `let id=setInterval(()=>postMessage(0),${Math.max(4, Math.floor(intervalMs))});onmessage=(e)=>{if(e.data==='stop'){clearInterval(id);close();}}`;
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = () => cb();
      worker.onerror = () => {
        /* ignore; fallback not re-armed to avoid duplicate loops */
      };
      return {
        stop() {
          try {
            worker.postMessage("stop");
            worker.terminate();
          } catch {
            /* ignore */
          }
        },
      };
    } catch {
      /* fall through to main-thread timer */
    }
  }
  const id = window.setInterval(cb, intervalMs);
  return { stop: () => window.clearInterval(id) };
}

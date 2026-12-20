# BlinkFlow: Work in Flow. Rest in Rhythm.

AI-powered adaptive focus and screen-strain monitoring. BlinkFlow watches *behavioural indicators* (blink rate, head posture, typing cadence, work duration and break patterns), learns **your own** baseline, and recommends breaks at sensible moments instead of at fixed intervals. It also ships a complete Pomodoro / flow-timer, burnout awareness and analytics.

> BlinkFlow estimates behavioural patterns. It does **not** measure eye strain medically and never diagnoses fatigue, burnout or any condition.

## Run locally (Windows 11 / macOS / Linux)

Requirements: Node.js 20+ and npm. Chrome or Edge is recommended (best background support).

```bash
npm install
npm run dev        # http://localhost:3000   (camera needs https:// or localhost)
# production:
npm run build && npm run start
```

Open `http://localhost:3000`, then **Dashboard → Enable camera** and/or **Enable keyboard cadence**, and allow notifications when asked.

The MediaPipe WASM runtime (`public/mediapipe/wasm`) and the Face Landmarker model (`public/models/face_landmarker.task`) are bundled so the app works offline; if a local file is missing it falls back to the official CDN.

### Dependencies
`next`, `react`, `react-dom`, `@mediapipe/tasks-vision` (Face Landmarker), `recharts` (charts), `lucide-react` (icons), `tailwindcss`. Everything else is hand-written TypeScript. (`drizzle-orm`/`pg` remain from the starter template and are only used by `/api/health`; BlinkFlow stores no data in a database.)

## What was changed in this update

- **Background operation.** The engine is a client singleton outside React (survives navigation). The camera pipeline uses `MediaStreamTrackProcessor` (frames arrive as events, unaffected by hidden-tab `requestAnimationFrame` pausing) with a Web-Worker 30 Hz poller fallback. All timers run on a Web-Worker clock (not throttled in background tabs), session timers are timestamp-based, a Web Lock keeps the page from being frozen, and optional Picture-in-Picture floats the camera preview.
- **Web notifications.** Permission UI on Dashboard/Settings, notifications through a service worker (`public/sw.js`) with *Start break* / *Postpone* action buttons that talk back to the app, in-app toast + banner fallback, chime, and tab-title alerts (`● Break recommended`).
- **Sensitive blink engine @ ~30 fps.** Requests 30 fps from the camera, processes every frame, and replaces the fixed "eye closed" threshold with adaptive detection: blendshape + landmark-EAR fusion, normalisation to the user's open-eye level, relative-rise detection above a drifting baseline, noise-adaptive thresholds with hysteresis, and acceptance of 1–3-frame soft blinks. Sensitivity is selectable (Low / Medium / High). A live oscilloscope on *Eye Monitoring* shows the signal, thresholds and detected blinks.
- **Industrial instrument theme.** Zinc palette, tabular monospace figures, 0–2 px corners, 1 px dividers, flat colour, rectangular tags, high-contrast status dots.

## Architecture

```
src/
  app/                    Next.js routes (all client-rendered instruments)
    page.tsx              Dashboard
    focus/ eyes/ posture/ insights/ analytics/ settings/
    api/health/           platform health check
  components/             UI kit (ui.tsx), shell, overlays, charts, camera preview, timer
  lib/
    engine.ts             Central singleton: sensors → AI → break manager → session controller → snapshot
    useEngine.ts          useSyncExternalStore bindings
    types.ts storage.ts   Domain types, local persistence (localStorage, "bf." keys)
    clock.ts              Web-Worker ticker (background-safe timers)
    notify.ts             Notifications, service worker bridge, audio chime
    stats.ts              Range / bucket helpers for analytics
    vision/
      faceMonitor.ts      Camera, MediaPipe Face Landmarker, frame loop, error handling
      blinkDetector.ts    Signal fusion + adaptive blink detector
      headPose.ts         Pitch / yaw / roll from the facial transformation matrix
    monitor/keyboard.ts   Timing-only keyboard cadence monitor
    ai/
      baseline.ts         Personal baseline learning (running mean/variance)
      fatigue.ts          Transparent weighted fatigue-risk model + explanations
      burnout.ts          Non-medical burnout-awareness analysis
public/
  sw.js                   Notification service worker
  mediapipe/wasm, models/ Bundled MediaPipe runtime and model
```

### Adaptive AI
`risk = 100 × Σ(wᵢ·cᵢ) / Σ(wᵢ of available components)` with weights blink 0.30, duration 0.30, posture 0.15, typing 0.15, break-pattern 0.10. Components (0..1): relative blink-rate drop vs your baseline plus persistence; sustained posture deviation; typing-interval slowdown vs baseline; continuous work duration; recently postponed breaks. States: Normal / Attention Needed / Possible Screen Fatigue / Break Recommended, with configurable thresholds, a multi-indicator requirement, and a plain-language explanation of why. Recommendations wait for a natural typing pause (≤ 90 s), respect postponement and a minimum gap, and fire at most once per recommendation (plus the 20-20-20 reminder).

### Privacy
- Camera frames are processed in memory and discarded. Nothing is recorded or uploaded.
- The keyboard handler never reads `key`, `code` or any input value: only timestamps, kept for 2 minutes in memory and only aggregates are stored.
- Stored locally: settings, per-minute statistics, sessions, breaks, recommendations, baselines. *Settings → Reset data* wipes them.

## Browser limitations (honest notes)
- Websites receive keyboard events **only while their tab is focused**. While BlinkFlow is in the background, typing cadence is reported as unavailable (never treated as inactivity). Camera, blink, posture, timers and notifications keep running.
- Background camera processing is reliable in Chrome/Edge. Firefox/Safari may throttle hidden tabs.
- Camera access requires `https://` or `http://localhost`.
- Blink detection depends on lighting, angle, glasses and the camera's real frame rate (shown live on the Eye page).
- Closing the tab ends monitoring; a web page cannot run after it is closed.

## Testing performed
Type generation, TypeScript, production build and server health check pass. The blink detector and risk model were verified with synthetic signals (soft 0.2-amplitude blinks detected at 30 and 15 fps; no false positives on noise). Camera-dependent flows need a physical webcam and browser permission prompt.

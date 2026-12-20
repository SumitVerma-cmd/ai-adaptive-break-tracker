"use client";

import { Bell } from "lucide-react";
import { getEngine, useSnapshot } from "@/lib/useEngine";
import { Btn, Panel } from "./ui";

/** Friendly explanation + permission request for web notifications. Hidden once decided. */
export function NotificationPrompt() {
  const s = useSnapshot();
  const engine = getEngine();
  if (!s.ready) return null;
  if (s.notifPermission === "granted") return null;

  return (
    <Panel title="Break notifications" index="!" className="mb-6 border-zinc-600">
      {s.notifPermission === "default" && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-2xl text-sm leading-relaxed text-zinc-300">
            BlinkFlow can send a desktop notification when a break is recommended, even while this tab is in the background or another window is
            in front. Notifications only contain break reminders. No camera data or typing information.
          </p>
          <Btn variant="primary" icon={<Bell size={13} />} onClick={() => void engine.requestNotifications()}>
            Enable notifications
          </Btn>
        </div>
      )}
      {s.notifPermission === "denied" && (
        <p className="text-sm leading-relaxed text-zinc-300">
          Desktop notifications are blocked for this site, so BlinkFlow will use in-app notifications (banner, toast, sound and tab title). To
          enable desktop alerts, allow notifications in the browser’s site settings (lock icon in the address bar) and reload.
        </p>
      )}
      {s.notifPermission === "unsupported" && (
        <p className="text-sm leading-relaxed text-zinc-300">This browser does not support web notifications. In-app notifications are used instead.</p>
      )}
    </Panel>
  );
}

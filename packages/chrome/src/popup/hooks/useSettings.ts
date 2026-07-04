import { useState, useEffect, useCallback } from "react";
import type { Settings } from "../../storage/settings-store.js";

export function useSettings(): {
  settings: Settings | null;
  update: (patch: Partial<Settings>) => Promise<void>;
  /** Apply a full Settings object already returned by another handler (e.g. Google sign-in), without a redundant UPDATE_SETTINGS round-trip. */
  setSettings: (settings: Settings) => void;
} {
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: "GET_SETTINGS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Settings };
        if (r.ok) setSettings(r.result);
      })
      .catch(() => {});
  }, []);

  const update = useCallback(async (patch: Partial<Settings>) => {
    try {
      const res: { ok: boolean; result: Settings } = await chrome.runtime.sendMessage({
        type: "UPDATE_SETTINGS",
        payload: patch,
      });
      if (res.ok) setSettings(res.result);
    } catch (err) {
      console.error("Failed to update settings:", err);
    }
  }, []);

  return { settings, update, setSettings };
}

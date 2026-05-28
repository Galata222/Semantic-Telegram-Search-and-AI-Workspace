import { useState, useEffect, useCallback } from "react";
import type { Settings } from "../../storage/settings-store.js";

export function useSettings(): {
  settings: Settings | null;
  update: (patch: Partial<Settings>) => Promise<void>;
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
    const res = await chrome.runtime.sendMessage({
      type: "UPDATE_SETTINGS",
      payload: patch,
    }) as { ok: boolean; result: Settings };
    if (res.ok) setSettings(res.result);
  }, []);

  return { settings, update };
}

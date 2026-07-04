const BATTERY_KEY = "tgs:battery";
const STALE_AFTER_MS = 30 * 60 * 1000; // treat a report older than this as unknown

export interface BatteryState {
  level: number; // 0..1
  charging: boolean;
  updatedAt: number;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener(type: "levelchange" | "chargingchange", listener: () => void): void;
}

interface NavigatorWithBattery {
  getBattery?: () => Promise<BatteryManagerLike>;
}

/** Read the most recent battery reading reported by any open popup/side panel. */
export async function getBatteryState(): Promise<BatteryState | null> {
  const stored = await chrome.storage.local.get(BATTERY_KEY);
  const state = stored[BATTERY_KEY] as BatteryState | undefined;
  if (!state || Date.now() - state.updatedAt > STALE_AFTER_MS) return null;
  return state;
}

export function isBatteryLow(state: BatteryState | null): boolean {
  return state !== null && !state.charging && state.level < 0.2;
}

/**
 * Battery Status API is only available in a Window context, not the service
 * worker, so the popup/side panel reports it here whenever it's open. Safe
 * no-op if the API is unavailable (deprecated in some browsers).
 */
export function startBatteryReporting(): void {
  const nav = navigator as unknown as NavigatorWithBattery;
  if (typeof nav.getBattery !== "function") return;

  void nav.getBattery().then((battery) => {
    const report = (): void => {
      void chrome.storage.local
        .set({
          [BATTERY_KEY]: {
            level: battery.level,
            charging: battery.charging,
            updatedAt: Date.now(),
          } satisfies BatteryState,
        })
        .then(() => chrome.runtime.sendMessage({ type: "BATTERY_UPDATED" }))
        .catch(() => {});
    };
    report();
    battery.addEventListener("levelchange", report);
    battery.addEventListener("chargingchange", report);
  });
}

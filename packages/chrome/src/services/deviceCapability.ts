import { getBatteryState, isBatteryLow } from "../storage/battery-store.js";

export type DeviceTier = "low" | "medium" | "high";

export interface DeviceProfile {
  tier: DeviceTier;
  batchSize: number;
  throttleBackground: boolean;
  cores: number;
  memoryGb: number | null;
  saveData: boolean;
  lowBattery: boolean;
}

// Non-standard APIs (Device Memory, Network Information) — typed loosely
// since they aren't in the DOM lib and are available on Navigator/WorkerNavigator.
interface ExtendedNavigator {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
  hardwareConcurrency?: number;
}

const BATCH_SIZE_BY_TIER: Record<DeviceTier, number> = {
  low: 4,
  medium: 12,
  high: 32,
};

function readNavigatorSignals(): { cores: number; memoryGb: number | null; saveData: boolean } {
  const nav = (typeof navigator !== "undefined" ? navigator : {}) as ExtendedNavigator;
  return {
    cores: nav.hardwareConcurrency ?? 4,
    memoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    saveData: Boolean(nav.connection?.saveData),
  };
}

function computeTier(cores: number, memoryGb: number | null, saveData: boolean): DeviceTier {
  if (saveData || cores <= 2 || (memoryGb !== null && memoryGb <= 2)) return "low";
  if (cores <= 4 || (memoryGb !== null && memoryGb <= 4)) return "medium";
  return "high";
}

/**
 * Reads whatever device-capability signals are available in the current
 * context (works from the service worker — hardwareConcurrency, deviceMemory
 * and Network Information are all exposed on WorkerNavigator) plus the most
 * recent battery reading reported by the popup (Battery Status API is
 * Window-only, so it can't be read from the service worker directly).
 */
export async function getDeviceProfile(): Promise<DeviceProfile> {
  const { cores, memoryGb, saveData } = readNavigatorSignals();
  const tier = computeTier(cores, memoryGb, saveData);
  const battery = await getBatteryState();
  const lowBattery = isBatteryLow(battery);

  return {
    tier,
    batchSize: BATCH_SIZE_BY_TIER[tier],
    // Hold back best-effort background embedding work when the device is
    // constrained or running low on battery off-charger; high/normal
    // priority jobs (active search, live indexing) are never throttled.
    throttleBackground: tier === "low" || lowBattery,
    cores,
    memoryGb,
    saveData,
    lowBattery,
  };
}

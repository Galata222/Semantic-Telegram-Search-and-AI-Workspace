import { createLogger } from "@telegram-search/shared";
import { initHandlers } from "./handlers.js";
import { getContainer } from "../services/container.js";
import { getSettings } from "../storage/settings-store.js";

const log = createLogger("sw");

// Wire message handlers on every SW activation (MV3 SWs are ephemeral).
initHandlers();

chrome.runtime.onInstalled.addListener((details) => {
  log.info("Installed:", details.reason);
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
});

// Periodically move messages older than the user's retention window to cold
// storage. Re-created on every SW activation — harmless no-op if it already
// exists with the same schedule.
const RETENTION_ALARM = "tgs-retention";
void chrome.alarms.create(RETENTION_ALARM, { periodInMinutes: 360 });

// Re-check device/battery signals periodically so embedding batch size and
// background throttling adapt as conditions change (e.g. unplugged mid-session).
const DEVICE_PROFILE_ALARM = "tgs-device-profile";
void chrome.alarms.create(DEVICE_PROFILE_ALARM, { periodInMinutes: 15 });

async function runRetentionCheck(): Promise<void> {
  const settings = await getSettings();
  if (settings.retentionDays <= 0) return; // 0 = keep forever, enforce nothing
  const olderThanMs = settings.retentionDays * 24 * 60 * 60 * 1000;
  const archived = await getContainer().store.archiveOldMessages(olderThanMs);
  if (archived > 0) log.info(`Retention: archived ${archived} messages to cold storage`);
}

// Keep the SW alive while an import is in progress by holding an alarm.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "keepalive") {
    log.debug("Keepalive tick");
    return;
  }
  if (alarm.name === RETENTION_ALARM) {
    void runRetentionCheck().catch((err: unknown) => log.error("Retention check failed:", err));
  }
  if (alarm.name === DEVICE_PROFILE_ALARM) {
    void getContainer().refreshDeviceProfile();
  }
});

export {};

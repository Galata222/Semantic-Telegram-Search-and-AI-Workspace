import { createLogger } from "@telegram-search/shared";
import { initHandlers } from "./handlers.js";

const log = createLogger("sw");

// Wire message handlers on every SW activation (MV3 SWs are ephemeral).
initHandlers();

chrome.runtime.onInstalled.addListener((details) => {
  log.info("Installed:", details.reason);
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
});

// Keep the SW alive while an import is in progress by holding an alarm.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "keepalive") {
    log.debug("Keepalive tick");
  }
});

export {};

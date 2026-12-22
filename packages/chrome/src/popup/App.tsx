import { useState, useEffect, useCallback } from "react";
import { SearchBar } from "./components/SearchBar.js";
import { SearchFilters } from "./components/SearchFilters.js";
import { ResultList } from "./components/ResultList.js";
import { IndexChatBar } from "./components/IndexChatBar.js";
import { AskPanel } from "./components/AskPanel.js";
import { WorkspacePanel } from "./components/WorkspacePanel.js";
import { ImportPanel } from "./components/ImportPanel.js";
import { SettingsPanel } from "./components/SettingsPanel.js";
import { SummaryPanel } from "./components/SummaryPanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { OnboardingFlow } from "./components/OnboardingFlow.js";
import { useSearch } from "./hooks/useSearch.js";
import { useStats } from "./hooks/useStats.js";
import { useExtractorHealth } from "./hooks/useExtractorHealth.js";
import type { Settings } from "../storage/settings-store.js";
import { startBatteryReporting } from "../storage/battery-store.js";

const CRIT_PCT = 90;

function storagePctApp(usageBytes?: number, quotaBytes?: number): number | null {
  if (!usageBytes || !quotaBytes || quotaBytes === 0) return null;
  return Math.min(100, Math.round((usageBytes / quotaBytes) * 100));
}

type Tab = "search" | "workspaces" | "ai" | "import" | "settings";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "search",     label: "Search",   icon: "🔍" },
  { id: "workspaces", label: "Spaces",   icon: "📁" },
  { id: "ai",         label: "AI",       icon: "✨" },
  { id: "import",     label: "Import",   icon: "📥" },
  { id: "settings",   label: "Settings", icon: "⚙️" },
];

function PaperPlaneIcon(): JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="white" style={{ flexShrink: 0 }}>
      <path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
    </svg>
  );
}

export function App(): JSX.Element {
  const [tab, setTab] = useState<Tab>("search");
  const { query, setQuery, results, isSearching, totalFound, durationMs, filters, setFilters, activeFilterCount } = useSearch();
  const { stats: storageStats } = useStats(30_000);
  const extractorHealth = useExtractorHealth();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [healthDismissed, setHealthDismissed] = useState(false);
  const storagePct = storagePctApp(storageStats?.usageBytes, storageStats?.quotaBytes);
  const showCritBanner = !bannerDismissed && storagePct !== null && storagePct >= CRIT_PCT;
  const showHealthBanner =
    !healthDismissed &&
    extractorHealth !== null &&
    !extractorHealth.ok &&
    extractorHealth.chatRootFound === false;

  const [onboardingDone, setOnboardingDone] = useState<boolean | null>(null);

  useEffect(() => {
    startBatteryReporting();
  }, []);

  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: "GET_SETTINGS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Settings };
        setOnboardingDone(r.ok ? (r.result.onboardingComplete ?? false) : true);
      })
      .catch(() => setOnboardingDone(true));
  }, []);

  const completeOnboarding = useCallback((patch: Partial<Settings>) => {
    chrome.runtime
      .sendMessage({ type: "UPDATE_SETTINGS", payload: patch })
      .then(() => setOnboardingDone(true))
      .catch(() => setOnboardingDone(true));
  }, []);

  if (onboardingDone === null) {
    return (
      <div style={{ width: "100%", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#fff" }}>
        <span style={{ color: "#aaa", fontSize: 13 }}>Loading…</span>
      </div>
    );
  }

  if (!onboardingDone) {
    return <OnboardingFlow onComplete={completeOnboarding} />;
  }

  return (
    <div style={{
      width: "100%",
      height: "100vh",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      display: "flex",
      flexDirection: "column",
      background: "#fff",
      overflow: "hidden",
    }}>
      {/* Header */}
      <header style={{
        background: "linear-gradient(145deg, #2AABEE 0%, #1D93C9 100%)",
        paddingBottom: 0,
        flexShrink: 0,
      }}>
        {/* Title row */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 3% 8px" }}>
          <PaperPlaneIcon />
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 600, color: "#fff", letterSpacing: 0.2 }}>
            ChatSearch
          </h1>
        </div>

        {/* Tab row */}
        <nav style={{ display: "flex", width: "100%" }}>
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              style={{
                flex: 1,
                padding: "8px 0",
                border: "none",
                borderBottom: tab === id ? "2.5px solid #fff" : "2.5px solid transparent",
                background: "none",
                fontSize: 14,
                color: tab === id ? "#fff" : "rgba(255,255,255,0.6)",
                fontWeight: tab === id ? 600 : 400,
                cursor: "pointer",
                letterSpacing: 0.1,
                transition: "color 0.15s",
                textAlign: "center",
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {/* Critical storage banner */}
      {showCritBanner && (
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "6px 3%", background: "#fff3f3",
          borderBottom: "1px solid #ffcdd2", fontSize: 13, color: "#c62828",
          flexShrink: 0,
        }}>
          <span>
            ⚠ Storage {storagePct}% full —{" "}
            <button
              onClick={() => setTab("settings")}
              style={{ background: "none", border: "none", color: "#c62828", textDecoration: "underline", cursor: "pointer", fontSize: 12, padding: 0 }}
            >
              Manage data
            </button>
          </span>
          <button
            onClick={() => setBannerDismissed(true)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#e57373", fontSize: 18, padding: "0 0 0 8px", lineHeight: 1 }}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      {showHealthBanner && (
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "6px 3%", background: "#FFF8E1",
          borderBottom: "1px solid #FFE082", fontSize: 12, color: "#E65100",
          flexShrink: 0,
        }}>
          <span>{extractorHealth?.reason ?? "Telegram layout not recognized"}</span>
          <button
            onClick={() => setHealthDismissed(true)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#FFA000", fontSize: 18, padding: "0 0 0 8px", lineHeight: 1 }}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      {/* Fixed search controls — only visible on the search tab */}
      {tab === "search" && (
        <div style={{ flexShrink: 0, padding: "8px 3% 4px", borderBottom: "1px solid #F0F2F5", background: "#fff" }}>
          <SearchBar value={query} onChange={setQuery} />
          <SearchFilters
            filters={filters}
            onChange={setFilters}
            activeCount={activeFilterCount}
          />
          <IndexChatBar />
          <AskPanel />
          {results.length > 0 && (
            <div style={{ fontSize: 13, color: "#a0a0a0", marginTop: 5, paddingLeft: 2 }}>
              {totalFound} results · {durationMs}ms
            </div>
          )}
        </div>
      )}

      {/* Scrollable content */}
      <main style={{ flex: 1, overflow: "auto" }}>
        {tab === "search" && <ResultList results={results} isLoading={isSearching} query={query} />}
        {tab === "workspaces" && <div style={{ padding: "12px 3%" }}><WorkspacePanel /></div>}
        {tab === "ai" && <div style={{ padding: "12px 3%" }}><SummaryPanel /></div>}
        {tab === "import" && <div style={{ padding: "12px 3%" }}><ImportPanel /></div>}
        {tab === "settings" && <div style={{ padding: "12px 3%" }}><SettingsPanel /></div>}
      </main>

      {/* Footer status */}
      <StatusBar />
    </div>
  );
}

import { useState, useEffect, useCallback } from "react";
import { SearchBar } from "./components/SearchBar.js";
import { SearchFilters } from "./components/SearchFilters.js";
import { ResultList } from "./components/ResultList.js";
import { WorkspacePanel } from "./components/WorkspacePanel.js";
import { ImportPanel } from "./components/ImportPanel.js";
import { SettingsPanel } from "./components/SettingsPanel.js";
import { SummaryPanel } from "./components/SummaryPanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { OnboardingFlow } from "./components/OnboardingFlow.js";
import { useSearch } from "./hooks/useSearch.js";
import { useStats } from "./hooks/useStats.js";
import type { Settings } from "../storage/settings-store.js";

const CRIT_PCT = 90;

function storagePctApp(usageBytes?: number, quotaBytes?: number): number | null {
  if (!usageBytes || !quotaBytes || quotaBytes === 0) return null;
  return Math.min(100, Math.round((usageBytes / quotaBytes) * 100));
}

type Tab = "search" | "workspaces" | "ai" | "import" | "settings";

const TABS: { id: Tab; label: string }[] = [
  { id: "search", label: "Search" },
  { id: "workspaces", label: "Spaces" },
  { id: "ai", label: "AI" },
  { id: "import", label: "Import" },
  { id: "settings", label: "Settings" },
];

export function App(): JSX.Element {
  const [tab, setTab] = useState<Tab>("search");
  const { query, setQuery, results, isSearching, totalFound, durationMs, filters, setFilters, activeFilterCount } = useSearch();
  const { stats: storageStats } = useStats(30_000);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const storagePct = storagePctApp(storageStats?.usageBytes, storageStats?.quotaBytes);
  const showCritBanner = !bannerDismissed && storagePct !== null && storagePct >= CRIT_PCT;

  // Onboarding gate — null means still loading
  const [onboardingDone, setOnboardingDone] = useState<boolean | null>(null);

  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: "GET_SETTINGS" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Settings };
        setOnboardingDone(r.ok ? (r.result.onboardingComplete ?? false) : true);
      })
      .catch(() => setOnboardingDone(true)); // fail-safe: skip onboarding on error
  }, []);

  const completeOnboarding = useCallback((patch: Partial<Settings>) => {
    chrome.runtime
      .sendMessage({ type: "UPDATE_SETTINGS", payload: patch })
      .then(() => setOnboardingDone(true))
      .catch(() => setOnboardingDone(true));
  }, []);

  if (onboardingDone === null) {
    return (
      <div style={{ width: 420, minHeight: 540, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ color: "#aaa", fontSize: 13 }}>Loading…</span>
      </div>
    );
  }

  if (!onboardingDone) {
    return <OnboardingFlow onComplete={completeOnboarding} />;
  }

  return (
    <div style={{ width: 420, minHeight: 540, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <header style={{ padding: "10px 16px 0", borderBottom: "1px solid #eee" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 16, fontWeight: 700, color: "#0088cc" }}>⚡</span>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#222" }}>
            Telegram Search
          </h1>
        </div>
        <nav style={{ display: "flex", gap: 0 }}>
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              style={{
                padding: "6px 10px",
                border: "none",
                borderBottom: tab === id ? "2px solid #0088cc" : "2px solid transparent",
                background: "none",
                fontSize: 13,
                color: tab === id ? "#0088cc" : "#666",
                fontWeight: tab === id ? 600 : 400,
                cursor: "pointer",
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
          padding: "6px 16px", background: "#fff3f3",
          borderBottom: "1px solid #ffcdd2", fontSize: 12, color: "#c62828",
        }}>
          <span>
            ⚠ Storage {storagePct}% full — free space to avoid losing new messages.{" "}
            <button
              onClick={() => setTab("settings")}
              style={{ background: "none", border: "none", color: "#c62828", textDecoration: "underline", cursor: "pointer", fontSize: 12, padding: 0 }}
            >
              Manage data
            </button>
          </span>
          <button
            onClick={() => setBannerDismissed(true)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#e57373", fontSize: 16, padding: "0 0 0 8px", lineHeight: 1 }}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      {/* Main content */}
      <main style={{ flex: 1, padding: 16, overflow: "auto" }}>
        {tab === "search" && (
          <>
            <SearchBar value={query} onChange={setQuery} />
            <SearchFilters
              filters={filters}
              onChange={setFilters}
              activeCount={activeFilterCount}
            />
            {results.length > 0 && (
              <div style={{ fontSize: 11, color: "#aaa", margin: "6px 0 0" }}>
                {totalFound} results · {durationMs}ms
              </div>
            )}
            <ResultList results={results} isLoading={isSearching} />
          </>
        )}
        {tab === "workspaces" && <WorkspacePanel />}
        {tab === "ai" && <SummaryPanel />}
        {tab === "import" && <ImportPanel />}
        {tab === "settings" && <SettingsPanel />}
      </main>

      {/* Footer status */}
      <StatusBar />
    </div>
  );
}

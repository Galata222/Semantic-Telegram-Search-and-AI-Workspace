import { useGoogleSync } from "../hooks/useGoogleSync.js";
import type { Settings } from "../../storage/settings-store.js";

export function GoogleSyncPanel({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (s: Settings) => void;
}): JSX.Element {
  const { state, error, backupInfo, lastActionMessage, signIn, signOut, backupNow, restore } =
    useGoogleSync(settings, onSettingsChange);

  const account = settings.googleAccount;
  const busy = state !== "idle";

  if (!account) {
    return (
      <div>
        <button onClick={signIn} disabled={busy} style={signInButtonStyle}>
          {state === "signing-in" ? "Signing in…" : "Sign in with Google"}
        </button>
        <p style={helpTextStyle}>
          Lets you back up the same JSON snapshot as the local Export feature to a private,
          app-only folder in your own Google Drive (not visible in your regular Drive, not
          accessible to other apps) and restore it on another device. Not end-to-end encrypted —
          identical in that respect to a local export file.
        </p>
        {error && <p style={errorStyle}>{error}</p>}
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {account.picture && (
          <img
            src={account.picture}
            alt=""
            width={28}
            height={28}
            style={{ borderRadius: "50%", flexShrink: 0 }}
          />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={ellipsisNameStyle}>{account.name}</div>
          <div style={ellipsisEmailStyle}>{account.email}</div>
        </div>
        <button onClick={signOut} disabled={busy} style={linkButtonStyle}>
          {state === "signing-out" ? "…" : "Sign out"}
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button onClick={backupNow} disabled={busy} style={actionButtonStyle}>
          {state === "backing-up" ? "Backing up…" : "Back up now"}
        </button>
        <button onClick={restore} disabled={busy} style={actionButtonStyle}>
          {state === "restoring" ? "Restoring…" : "Restore from Drive"}
        </button>
      </div>

      <p style={helpTextStyle}>
        {backupInfo
          ? `Last backup: ${new Date(backupInfo.modifiedTime).toLocaleString()}`
          : "No backup yet."}
      </p>
      {lastActionMessage && <p style={successTextStyle}>{lastActionMessage}</p>}
      {error && <p style={errorStyle}>{error}</p>}
    </div>
  );
}

const signInButtonStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 12px",
  borderRadius: 6,
  border: "1px solid #ddd",
  background: "#fff",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  color: "#444",
};

const actionButtonStyle: React.CSSProperties = {
  flex: 1,
  padding: "6px 8px",
  borderRadius: 6,
  border: "1px solid #ddd",
  background: "#fff",
  fontSize: 12,
  cursor: "pointer",
  color: "#444",
};

const linkButtonStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#0088cc",
  fontSize: 12,
  cursor: "pointer",
  padding: 0,
  flexShrink: 0,
};

const ellipsisNameStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const ellipsisEmailStyle: React.CSSProperties = {
  fontSize: 11,
  color: "#888",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const helpTextStyle: React.CSSProperties = { fontSize: 11, color: "#888", marginTop: 6 };
const successTextStyle: React.CSSProperties = { fontSize: 11, color: "#2e7d32", marginTop: 2 };
const errorStyle: React.CSSProperties = { fontSize: 11, color: "#c62828", marginTop: 6 };

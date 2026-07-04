import { useGoogleAccount } from "../hooks/useGoogleAccount.js";
import type { Settings } from "../../storage/settings-store.js";

export function GoogleAccountPanel({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (s: Settings) => void;
}): JSX.Element {
  const { state, error, signIn, signOut } = useGoogleAccount(onSettingsChange);

  const account = settings.googleAccount;
  const busy = state !== "idle";

  if (!account) {
    return (
      <div>
        <button onClick={signIn} disabled={busy} style={signInButtonStyle}>
          {state === "signing-in" ? "Signing in…" : "Sign in with Google"}
        </button>
        <p style={helpTextStyle}>
          Shows your Google account here. No data is sent to Google beyond your name/email —
          nothing else is requested or shared.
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
const errorStyle: React.CSSProperties = { fontSize: 11, color: "#c62828", marginTop: 6 };

import { useGoogleAccount } from "../hooks/useGoogleAccount.js";
import type { Settings } from "../../storage/settings-store.js";

/** Drop-in replacement for a feature's content when it requires Google sign-in. */
export function SignInGate({
  feature,
  onSettingsChange,
}: {
  feature: string;
  onSettingsChange: (s: Settings) => void;
}): JSX.Element {
  const { state, error, signIn } = useGoogleAccount(onSettingsChange);

  return (
    <div style={{ textAlign: "center", padding: "24px 12px" }}>
      <div style={{ fontSize: 26, marginBottom: 8 }}>🔒</div>
      <p style={{ margin: "0 0 14px", fontSize: 13, color: "#666", lineHeight: 1.5 }}>
        Sign in with Google to unlock {feature}.
      </p>
      <button onClick={signIn} disabled={state !== "idle"} style={buttonStyle}>
        {state === "signing-in" ? "Signing in…" : "Sign in with Google"}
      </button>
      {error && <p style={{ margin: "8px 0 0", fontSize: 11, color: "#c62828" }}>{error}</p>}
    </div>
  );
}

const buttonStyle: React.CSSProperties = {
  padding: "8px 16px",
  borderRadius: 6,
  border: "1px solid #ddd",
  background: "#fff",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  color: "#444",
};

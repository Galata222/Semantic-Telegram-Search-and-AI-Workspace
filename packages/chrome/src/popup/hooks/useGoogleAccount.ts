import { useState, useCallback } from "react";
import type { Settings } from "../../storage/settings-store.js";

type ActionState = "idle" | "signing-in" | "signing-out";

export function useGoogleAccount(
  setSettings: (s: Settings) => void,
): {
  state: ActionState;
  error: string | null;
  signIn: () => void;
  signOut: () => void;
} {
  const [state, setState] = useState<ActionState>("idle");
  const [error, setError] = useState<string | null>(null);

  const signIn = useCallback(() => {
    setState("signing-in");
    setError(null);
    chrome.runtime
      .sendMessage({ type: "GOOGLE_SIGN_IN" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Settings; error?: string };
        if (!r.ok) {
          setError(r.error ?? "Sign-in failed");
          setState("idle");
          return;
        }
        setSettings(r.result);
        setState("idle");
      })
      .catch((err: unknown) => {
        setError(String(err));
        setState("idle");
      });
  }, [setSettings]);

  const signOut = useCallback(() => {
    setState("signing-out");
    setError(null);
    chrome.runtime
      .sendMessage({ type: "GOOGLE_SIGN_OUT" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: Settings; error?: string };
        if (!r.ok) {
          setError(r.error ?? "Sign-out failed");
          setState("idle");
          return;
        }
        setSettings(r.result);
        setState("idle");
      })
      .catch((err: unknown) => {
        setError(String(err));
        setState("idle");
      });
  }, [setSettings]);

  return { state, error, signIn, signOut };
}

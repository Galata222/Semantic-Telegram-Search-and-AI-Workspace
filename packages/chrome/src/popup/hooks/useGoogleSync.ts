import { useState, useCallback, useEffect } from "react";
import type { Settings } from "../../storage/settings-store.js";

type ActionState = "idle" | "signing-in" | "signing-out" | "backing-up" | "restoring";

export interface DriveBackupInfo {
  modifiedTime: string;
}

export function useGoogleSync(
  settings: Settings,
  setSettings: (s: Settings) => void,
): {
  state: ActionState;
  error: string | null;
  backupInfo: DriveBackupInfo | null;
  lastActionMessage: string | null;
  signIn: () => void;
  signOut: () => void;
  backupNow: () => void;
  restore: () => void;
} {
  const [state, setState] = useState<ActionState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [backupInfo, setBackupInfo] = useState<DriveBackupInfo | null>(null);
  const [lastActionMessage, setLastActionMessage] = useState<string | null>(null);

  const hasAccount = settings.googleAccount !== null;

  const refreshBackupInfo = useCallback(() => {
    if (!hasAccount) {
      setBackupInfo(null);
      return;
    }
    chrome.runtime
      .sendMessage({ type: "DRIVE_GET_BACKUP_INFO" })
      .then((res: unknown) => {
        const r = res as { ok: boolean; result: DriveBackupInfo | null };
        if (r.ok) setBackupInfo(r.result);
      })
      .catch(() => {});
  }, [hasAccount]);

  useEffect(() => {
    refreshBackupInfo();
  }, [refreshBackupInfo]);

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
        setBackupInfo(null);
        setLastActionMessage(null);
        setState("idle");
      })
      .catch((err: unknown) => {
        setError(String(err));
        setState("idle");
      });
  }, [setSettings]);

  const backupNow = useCallback(() => {
    setState("backing-up");
    setError(null);
    setLastActionMessage(null);
    chrome.runtime
      .sendMessage({ type: "DRIVE_BACKUP_NOW" })
      .then((res: unknown) => {
        const r = res as {
          ok: boolean;
          result: { modifiedTime: string; sizeKb: number };
          error?: string;
        };
        if (!r.ok) {
          setError(r.error ?? "Backup failed");
          setState("idle");
          return;
        }
        setBackupInfo({ modifiedTime: r.result.modifiedTime });
        setLastActionMessage(`Backed up (${r.result.sizeKb.toLocaleString()} KB)`);
        setState("idle");
      })
      .catch((err: unknown) => {
        setError(String(err));
        setState("idle");
      });
  }, []);

  const restore = useCallback(() => {
    setState("restoring");
    setError(null);
    setLastActionMessage(null);
    chrome.runtime
      .sendMessage({ type: "DRIVE_RESTORE" })
      .then((res: unknown) => {
        const r = res as {
          ok: boolean;
          result: { addedMessages: number; skippedMessages: number; workspaceCount: number };
          error?: string;
        };
        if (!r.ok) {
          setError(r.error ?? "Restore failed");
          setState("idle");
          return;
        }
        setLastActionMessage(
          `Restored ${r.result.addedMessages.toLocaleString()} new messages ` +
            `(${r.result.skippedMessages.toLocaleString()} already present), ` +
            `${r.result.workspaceCount} workspaces`,
        );
        setState("idle");
      })
      .catch((err: unknown) => {
        setError(String(err));
        setState("idle");
      });
  }, []);

  return { state, error, backupInfo, lastActionMessage, signIn, signOut, backupNow, restore };
}

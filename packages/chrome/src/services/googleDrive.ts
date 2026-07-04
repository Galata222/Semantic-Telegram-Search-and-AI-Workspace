import { createLogger } from "@telegram-search/shared";
import { getAccessToken } from "./googleAuth.js";

const log = createLogger("google-drive");

// Stored in the app-specific hidden Drive folder (appDataFolder) — never
// visible in the user's regular Drive UI and inaccessible to other apps.
const BACKUP_FILENAME = "telegram-search-backup.json";
const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const BOUNDARY = "tgs-backup-boundary";

interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
}

async function findBackupFile(token: string): Promise<DriveFile | null> {
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    q: `name = '${BACKUP_FILENAME}' and trashed = false`,
    fields: "files(id,name,modifiedTime)",
  });

  const res = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Drive lookup failed (${res.status})`);

  const data = (await res.json()) as { files?: DriveFile[] };
  return data.files?.[0] ?? null;
}

export async function getBackupInfo(): Promise<{ modifiedTime: string } | null> {
  const token = await getAccessToken(false).catch(() => null);
  if (!token) return null;
  const existing = await findBackupFile(token).catch(() => null);
  return existing ? { modifiedTime: existing.modifiedTime } : null;
}

export async function backupToDrive(
  json: string,
): Promise<{ modifiedTime: string; sizeKb: number }> {
  const token = await getAccessToken(true);
  const existing = await findBackupFile(token);

  const metadata = existing ? { name: BACKUP_FILENAME } : { name: BACKUP_FILENAME, parents: ["appDataFolder"] };
  const body =
    `--${BOUNDARY}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${BOUNDARY}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${BOUNDARY}--`;

  const url = existing
    ? `${DRIVE_UPLOAD_URL}/${existing.id}?uploadType=multipart`
    : `${DRIVE_UPLOAD_URL}?uploadType=multipart`;

  const res = await fetch(url, {
    method: existing ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${BOUNDARY}`,
    },
    body,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Drive backup upload failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const result = (await res.json()) as { modifiedTime?: string };
  log.info(existing ? "Backup updated in Drive appDataFolder" : "Backup created in Drive appDataFolder");
  return {
    modifiedTime: result.modifiedTime ?? new Date().toISOString(),
    sizeKb: Math.round(json.length / 1024),
  };
}

export async function restoreFromDrive(): Promise<string> {
  const token = await getAccessToken(true);
  const existing = await findBackupFile(token);
  if (!existing) throw new Error("No backup found in this Google account's Drive");

  const res = await fetch(`${DRIVE_FILES_URL}/${existing.id}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Drive download failed (${res.status})`);

  return res.text();
}

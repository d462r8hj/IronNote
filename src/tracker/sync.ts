// Automatic sync targets:
//  1. A folder (Syncthing, Nextcloud, Dropbox, a NAS share...). Ironnote keeps
//     `ironnote.json` (full notebook) plus CSV tables up to date there and
//     merges in changes other machines wrote to the same folder.
//  2. A self-hosted Ironnote sync service backed by MariaDB/MySQL
//     (see server/ in the repository).
import { exercisesCsv, measurementsCsv, workoutsCsv } from './csv';
import { kvGet, kvSet, mergeDb, portable } from './store';
import type { Db } from './types';

export const FILES = { json: 'ironnote.json', workouts: 'workouts.csv', measurements: 'measurements.csv', exercises: 'exercises.csv' };

interface NativeBridge {
  platform: string;
  pickFolder(): Promise<string | null>;
  readText(dir: string, name: string): Promise<string | null>;
  writeText(dir: string, name: string, text: string): Promise<void>;
}
declare global {
  interface Window {
    ironnoteNative?: NativeBridge;
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;
  }
}

export const native = () => window.ironnoteNative;
export const canPickFolder = () => !!native() || typeof window.showDirectoryPicker === 'function';

type Perm = { queryPermission?: (o: { mode: string }) => Promise<string>; requestPermission?: (o: { mode: string }) => Promise<string> };

/** Ask the person for a folder. Returns a display name, or null if cancelled. */
export async function chooseFolder(): Promise<{ name: string; path?: string } | null> {
  const n = native();
  if (n) {
    const path = await n.pickFolder();
    return path ? { name: path, path } : null;
  }
  if (!window.showDirectoryPicker) throw new Error('This browser cannot write to folders. Use the desktop app, or Chrome / Edge / Chromium.');
  const handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'ironnote-sync' });
  await kvSet('folderHandle', handle);
  return { name: handle.name };
}

async function browserHandle(interactive: boolean): Promise<FileSystemDirectoryHandle> {
  const h = await kvGet<FileSystemDirectoryHandle>('folderHandle');
  if (!h) throw new Error('No sync folder chosen yet.');
  const p = h as unknown as Perm;
  let state = p.queryPermission ? await p.queryPermission({ mode: 'readwrite' }) : 'granted';
  if (state !== 'granted' && interactive && p.requestPermission) state = await p.requestPermission({ mode: 'readwrite' });
  if (state !== 'granted') throw new Error('Click "Sync now" once to allow access to the sync folder again.');
  return h;
}

async function readFile(db: Db, name: string, interactive: boolean): Promise<string | null> {
  const n = native();
  if (n && db.settings.sync.folderPath) return n.readText(db.settings.sync.folderPath, name);
  const dir = await browserHandle(interactive);
  try {
    const fh = await dir.getFileHandle(name);
    return await (await fh.getFile()).text();
  } catch { return null; }
}

async function writeFile(db: Db, name: string, text: string, interactive: boolean) {
  const n = native();
  if (n && db.settings.sync.folderPath) return n.writeText(db.settings.sync.folderPath, name, text);
  const dir = await browserHandle(interactive);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await (fh as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
  await w.write(text);
  await w.close();
}

/** Read what other devices wrote, merge it in, then write everything back. */
export async function syncFolder(db: Db, interactive = false): Promise<Db> {
  let merged = db;
  const existing = await readFile(db, FILES.json, interactive);
  if (existing) {
    try { merged = mergeDb(db, JSON.parse(existing)); } catch { /* unreadable file: overwrite with ours */ }
  }
  await writeFile(merged, FILES.json, JSON.stringify(portable(merged), null, 1), interactive);
  if (merged.settings.sync.writeCsv) {
    await writeFile(merged, FILES.workouts, workoutsCsv(merged), interactive);
    await writeFile(merged, FILES.measurements, measurementsCsv(merged), interactive);
    await writeFile(merged, FILES.exercises, exercisesCsv(merged), interactive);
  }
  return merged;
}

/** Push to / pull from the self-hosted sync service. */
export async function syncServer(db: Db): Promise<Db> {
  const { serverUrl, serverToken } = db.settings.sync;
  if (!serverUrl) throw new Error('Enter the address of your sync service first.');
  const res = await fetch(serverUrl.replace(/\/+$/, '') + '/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serverToken}` },
    body: JSON.stringify(portable(db)),
  });
  if (!res.ok) throw new Error(`Sync service answered ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const remote = await res.json();
  return mergeDb(db, remote);
}

export async function testServer(url: string, token: string): Promise<string> {
  const res = await fetch(url.replace(/\/+$/, '') + '/api/health', { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return `Connected · ${body.storage || 'database'} · ${body.workouts ?? 0} workouts stored`;
}

export function download(name: string, text: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

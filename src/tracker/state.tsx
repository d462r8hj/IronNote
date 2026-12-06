import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { loadDb, saveDb } from './store';
import { syncFolder, syncServer } from './sync';
import type { Db, Settings } from './types';

export interface SyncStatus { busy: boolean; message?: string; error?: string }

interface Ctx {
  db: Db;
  update: (fn: (db: Db) => Db) => void;
  setSettings: (patch: Partial<Settings>, shared?: boolean) => void;
  syncNow: (interactive?: boolean) => Promise<void>;
  sync: SyncStatus;
  toast: (msg: string) => void;
}

const NotebookCtx = createContext<Ctx | null>(null);
export const useNotebook = () => {
  const c = useContext(NotebookCtx);
  if (!c) throw new Error('NotebookProvider missing');
  return c;
};

export function NotebookProvider({ children, onToast }: { children: (ready: boolean) => ReactNode; onToast: (m: string) => void }) {
  const [db, setDb] = useState<Db | null>(null);
  const [sync, setSync] = useState<SyncStatus>({ busy: false });
  const dbRef = useRef<Db | null>(null);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const syncing = useRef(false);

  useEffect(() => { loadDb().then((d) => { dbRef.current = d; setDb(d); }); }, []);

  const runSync = useCallback(async (interactive = false) => {
    const cur = dbRef.current;
    if (!cur || syncing.current) return;
    const s = cur.settings.sync;
    if (!s.folderEnabled && !s.serverEnabled) return;
    syncing.current = true;
    setSync({ busy: true, message: 'Syncing…' });
    let next = cur;
    const errors: string[] = [];
    const now = Date.now();
    if (s.folderEnabled) {
      try { next = await syncFolder(next, interactive); next = { ...next, settings: { ...next.settings, sync: { ...next.settings.sync, lastFolderSync: now } } }; }
      catch (e) { errors.push('Folder: ' + (e as Error).message); }
    }
    if (s.serverEnabled) {
      try { next = await syncServer(next); next = { ...next, settings: { ...next.settings, sync: { ...next.settings.sync, lastServerSync: now } } }; }
      catch (e) { errors.push('Database: ' + (e as Error).message); }
    }
    // keep edits made while we were syncing
    const latest = dbRef.current!;
    if (latest !== cur) {
      const { mergeDb } = await import('./store');
      next = mergeDb(latest, next);
    }
    next = { ...next, settings: { ...next.settings, sync: { ...next.settings.sync, lastError: errors.join(' · ') || undefined } } };
    dbRef.current = next;
    setDb(next);
    await saveDb(next);
    syncing.current = false;
    dirty.current = false;
    setSync({ busy: false, error: errors.join(' · ') || undefined, message: errors.length ? undefined : 'Up to date' });
  }, []);

  const schedule = useCallback(() => {
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => runSync(false), 2500);
  }, [runSync]);

  const update = useCallback((fn: (db: Db) => Db) => {
    const cur = dbRef.current;
    if (!cur) return;
    const next = fn(cur);
    if (next === cur) return;
    dbRef.current = next;
    setDb(next);
    saveDb(next);
    schedule();
  }, [schedule]);

  const setSettings = useCallback((patch: Partial<Settings>, shared = true) => {
    update((d) => ({ ...d, settings: { ...d.settings, ...patch }, settingsUpdatedAt: shared ? Date.now() : d.settingsUpdatedAt }));
  }, [update]);

  // pull changes from other devices every minute and when the window regains focus
  useEffect(() => {
    if (!db) return;
    const iv = window.setInterval(() => runSync(false), 60000);
    const onFocus = () => runSync(false);
    window.addEventListener('focus', onFocus);
    const first = window.setTimeout(() => runSync(false), 800);
    return () => { window.clearInterval(iv); window.clearTimeout(first); window.removeEventListener('focus', onFocus); };
  }, [!!db, runSync]); // eslint-disable-line react-hooks/exhaustive-deps

  // apply theme
  useEffect(() => {
    if (!db) return;
    const t = db.settings.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : db.settings.theme;
    document.documentElement.dataset.theme = t;
  }, [db?.settings.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!db) return <>{children(false)}</>;
  return (
    <NotebookCtx.Provider value={{ db, update, setSettings, syncNow: runSync, sync, toast: onToast }}>
      {children(true)}
    </NotebookCtx.Provider>
  );
}

// ---------- unit helpers ----------
export const LB = 0.45359237;
export function useUnits() {
  const { db } = useNotebook();
  const lb = db.settings.weightUnit === 'lb';
  return {
    w: db.settings.weightUnit,
    toDisplay: (kg?: number) => (kg === undefined ? undefined : Math.round((lb ? kg / LB : kg) * 100) / 100),
    fromDisplay: (v?: number) => (v === undefined ? undefined : lb ? v * LB : v),
    fmtW: (kg?: number) => (kg === undefined ? '' : `${Math.round((lb ? kg / LB : kg) * 10) / 10} ${lb ? 'lb' : 'kg'}`),
    size: db.settings.sizeUnit,
  };
}

export const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}min` : `${m}min`;
};
export const fmtClock = (s: number) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(sec).padStart(2, '0')}`;
};
export const ago = (ts?: number) => {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return `${s} sec ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
};

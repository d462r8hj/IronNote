import { builtInExercises } from './exercises';
import type { Db, Exercise, Folder, Measurement, SetEntry, Settings, Template, Workout, WorkoutExercise } from './types';

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

export function defaultSettings(): Settings {
  return {
    profileName: 'Lifter',
    weightUnit: 'kg',
    distanceUnit: 'km',
    sizeUnit: 'cm',
    weekStart: 1,
    theme: 'dark',
    defaultRest: 120,
    weeklyGoal: 3,
    previousFrom: 'any',
    sync: { folderEnabled: false, writeCsv: true, serverEnabled: false, serverUrl: '', serverToken: '' },
  };
}

export function emptyDb(): Db {
  const now = Date.now();
  const folder: Folder = { id: uid(), name: 'My Templates', order: 0, updatedAt: now };
  const ex = (id: string, n: number, reps: number): WorkoutExercise => ({
    id: uid(), exerciseId: id, restSeconds: 120,
    sets: Array.from({ length: n }, () => ({ id: uid(), kind: 'normal' as const, reps, done: false })),
  });
  const templates: Template[] = [
    { id: uid(), name: 'Push', folderId: folder.id, updatedAt: now, exercises: [ex('ex-bench-press-barbell', 3, 8), ex('ex-overhead-press-barbell', 3, 8), ex('ex-incline-bench-press-dumbbell', 3, 10), ex('ex-triceps-pushdown-cable', 3, 12)] },
    { id: uid(), name: 'Pull', folderId: folder.id, updatedAt: now, exercises: [ex('ex-deadlift-barbell', 3, 5), ex('ex-bent-over-row-barbell', 3, 8), ex('ex-pull-up', 3, 8), ex('ex-bicep-curl-barbell', 3, 10)] },
    { id: uid(), name: 'Legs', folderId: folder.id, updatedAt: now, exercises: [ex('ex-squat-barbell', 3, 5), ex('ex-romanian-deadlift-barbell', 3, 8), ex('ex-leg-press', 3, 10), ex('ex-calf-raise-machine', 3, 12)] },
  ];
  return {
    format: 'ironnote', version: 1, deviceId: uid(),
    exercises: builtInExercises(), workouts: [], templates, folders: [folder], measurements: [],
    settings: defaultSettings(), settingsUpdatedAt: 0,
  };
}

// ---------------- persistence (IndexedDB, one JSON document) ----------------
const DB_NAME = 'ironnote';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((res, rej) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => res(r.result as T | undefined);
    r.onerror = () => rej(r.error);
  });
}
export async function kvSet(key: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite');
    t.objectStore('kv').put(value, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export async function loadDb(): Promise<Db> {
  try {
    const saved = await kvGet<Db>('db');
    if (saved && saved.format === 'ironnote') return normalize(saved);
  } catch { /* fall through to a fresh notebook */ }
  return emptyDb();
}
export const saveDb = (db: Db) => kvSet('db', db);

/** Fill in fields added in later versions and make sure built-ins exist. */
export function normalize(db: Db): Db {
  const s = { ...defaultSettings(), ...db.settings };
  s.sync = { ...defaultSettings().sync, ...(db.settings?.sync || {}) };
  const have = new Set(db.exercises.map((e) => e.id));
  const missing = builtInExercises().filter((e) => !have.has(e.id));
  return {
    ...db,
    exercises: [...db.exercises, ...missing],
    workouts: db.workouts || [], templates: db.templates || [], folders: db.folders || [], measurements: db.measurements || [],
    settings: s, settingsUpdatedAt: db.settingsUpdatedAt || 0,
  };
}

// ---------------- merging two copies (sync) ----------------
function mergeList<T extends { id: string; updatedAt: number }>(a: T[], b: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of a) map.set(r.id, r);
  for (const r of b) {
    const cur = map.get(r.id);
    if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) map.set(r.id, r);
  }
  return [...map.values()];
}

/** Merge `other` into `mine`; newest version of every record wins. Device-local sync settings are kept. */
export function mergeDb(mine: Db, other: Partial<Db>): Db {
  const theirsNewer = (other.settingsUpdatedAt || 0) > mine.settingsUpdatedAt;
  const settings = theirsNewer && other.settings ? { ...other.settings, sync: mine.settings.sync } : mine.settings;
  return normalize({
    ...mine,
    exercises: mergeList(mine.exercises, other.exercises || []),
    workouts: mergeList(mine.workouts, other.workouts || []),
    templates: mergeList(mine.templates, other.templates || []),
    folders: mergeList(mine.folders, other.folders || []),
    measurements: mergeList(mine.measurements, other.measurements || []),
    settings,
    settingsUpdatedAt: Math.max(mine.settingsUpdatedAt, other.settingsUpdatedAt || 0),
  });
}

/** Only the data part that is shared between devices. */
export function portable(db: Db) {
  const { sync: _sync, ...rest } = db.settings;
  return { ...db, settings: { ...rest, sync: defaultSettings().sync } };
}

// ---------------- training maths ----------------
export const live = <T extends { deleted?: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);

export const e1rm = (w = 0, r = 0) => (r <= 0 || w <= 0 ? 0 : r === 1 ? w : w * (1 + r / 30));

export function setVolume(s: SetEntry) {
  return s.done && s.kind !== 'warmup' ? (s.weight || 0) * (s.reps || 0) : 0;
}
export function workoutVolume(w: Workout) {
  return w.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + setVolume(s), 0), 0);
}

export function bestSet(sets: SetEntry[]): SetEntry | undefined {
  let best: SetEntry | undefined;
  for (const s of sets) {
    if (!s.done) continue;
    const score = s.weight ? e1rm(s.weight, s.reps) : (s.reps || 0) + (s.seconds || 0) / 60 + (s.distance || 0);
    const bScore = best ? (best.weight ? e1rm(best.weight, best.reps) : (best.reps || 0) + (best.seconds || 0) / 60 + (best.distance || 0)) : -1;
    if (score > bScore) best = s;
  }
  return best;
}

export function finishedWorkouts(db: Db) {
  return live(db.workouts).filter((w) => w.finishedAt).sort((a, b) => b.startedAt - a.startedAt);
}

/** Sets of the last finished workout that contained this exercise. */
export function previousSets(db: Db, exerciseId: string, beforeTs = Infinity): SetEntry[] {
  for (const w of finishedWorkouts(db)) {
    if (w.startedAt >= beforeTs) continue;
    const ex = w.exercises.find((e) => e.exerciseId === exerciseId);
    if (ex) return ex.sets.filter((s) => s.done);
  }
  return [];
}

export interface ExerciseHistoryPoint { at: number; workoutId: string; workoutName: string; sets: SetEntry[]; best?: SetEntry; e1rm: number; volume: number; maxWeight: number }

export function exerciseHistory(db: Db, exerciseId: string): ExerciseHistoryPoint[] {
  const out: ExerciseHistoryPoint[] = [];
  for (const w of finishedWorkouts(db)) {
    for (const e of w.exercises) {
      if (e.exerciseId !== exerciseId) continue;
      const done = e.sets.filter((s) => s.done);
      if (!done.length) continue;
      const best = bestSet(done);
      out.push({
        at: w.startedAt, workoutId: w.id, workoutName: w.name, sets: done, best,
        e1rm: Math.max(0, ...done.map((s) => e1rm(s.weight, s.reps))),
        volume: done.reduce((a, s) => a + setVolume(s), 0),
        maxWeight: Math.max(0, ...done.map((s) => s.weight || 0)),
      });
    }
  }
  return out;
}

/** Count personal records set in a workout (best e1RM or max weight beating all earlier workouts). */
export function countPRs(db: Db, w: Workout) {
  let prs = 0;
  for (const e of w.exercises) {
    const done = e.sets.filter((s) => s.done && s.weight);
    if (!done.length) continue;
    const hist = exerciseHistory(db, e.exerciseId).filter((h) => h.at < w.startedAt);
    const prevE = Math.max(0, ...hist.map((h) => h.e1rm));
    const prevW = Math.max(0, ...hist.map((h) => h.maxWeight));
    const curE = Math.max(...done.map((s) => e1rm(s.weight, s.reps)));
    const curW = Math.max(...done.map((s) => s.weight || 0));
    if (hist.length && curE > prevE) prs++;
    if (hist.length && curW > prevW) prs++;
  }
  return prs;
}

export function weekStartOf(ts: number, weekStart: 0 | 1) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() - weekStart + 7) % 7;
  d.setDate(d.getDate() - diff);
  return d.getTime();
}

export function workoutsPerWeek(db: Db, weeks = 8) {
  const ws = db.settings.weekStart;
  const now = weekStartOf(Date.now(), ws);
  const buckets = Array.from({ length: weeks }, (_, i) => ({ start: now - (weeks - 1 - i) * 7 * 86400000, count: 0, volume: 0 }));
  for (const w of finishedWorkouts(db)) {
    const k = weekStartOf(w.startedAt, ws);
    const b = buckets.find((x) => Math.abs(x.start - k) < 3600000 * 2);
    if (b) { b.count++; b.volume += workoutVolume(w); }
  }
  return buckets;
}

export type { Db, Exercise, Folder, Measurement, Template, Workout, WorkoutExercise, SetEntry };

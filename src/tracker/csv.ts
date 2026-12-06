import { slug } from './exercises';
import { live, uid } from './store';
import type { Category, Db, Exercise, MeasureKey, SetEntry, Workout } from './types';

// ---------- writing ----------
const esc = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const row = (xs: unknown[]) => xs.map(esc).join(',');
const iso = (ts: number) => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const kindCode = (s: SetEntry, n: number) => (s.kind === 'warmup' ? 'W' : s.kind === 'drop' ? 'D' : s.kind === 'failure' ? 'F' : String(n));

/** One row per set — the common layout used by most workout trackers. */
export function workoutsCsv(db: Db): string {
  const names = new Map(db.exercises.map((e) => [e.id, e.name]));
  const out = [row(['Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Weight Unit', 'Reps', 'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE', 'Set Type', 'Workout Id'])];
  const ws = live(db.workouts).filter((w) => w.finishedAt).sort((a, b) => a.startedAt - b.startedAt);
  for (const w of ws) {
    const dur = Math.round(((w.finishedAt || w.startedAt) - w.startedAt) / 1000);
    for (const e of w.exercises) {
      let n = 0;
      for (const s of e.sets) {
        if (!s.done) continue;
        if (s.kind !== 'warmup') n++;
        out.push(row([iso(w.startedAt), w.name, `${dur}s`, names.get(e.exerciseId) || e.exerciseId, kindCode(s, n), s.weight ?? '', 'kg', s.reps ?? '', s.distance ?? '', s.seconds ?? '', e.note ?? '', w.note ?? '', s.rpe ?? '', s.kind, w.id]));
      }
    }
  }
  return out.join('\n') + '\n';
}

export function measurementsCsv(db: Db): string {
  const out = [row(['Date', 'Measurement', 'Value', 'Unit'])];
  for (const m of live(db.measurements).sort((a, b) => a.at - b.at)) {
    out.push(row([iso(m.at), m.key, m.value, m.key === 'weight' ? 'kg' : m.key === 'bodyfat' ? '%' : m.key === 'calories' ? 'kcal' : 'cm']));
  }
  return out.join('\n') + '\n';
}

export function exercisesCsv(db: Db): string {
  const out = [row(['Id', 'Name', 'Body Part', 'Category', 'Custom'])];
  for (const e of live(db.exercises)) out.push(row([e.id, e.name, e.bodyPart, e.category, e.custom ? 'yes' : 'no']));
  return out.join('\n') + '\n';
}

// ---------- reading ----------
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { cur.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      cur.push(field); field = '';
      if (cur.some((x) => x.trim() !== '')) rows.push(cur);
      cur = [];
    } else field += c;
  }
  cur.push(field);
  if (cur.some((x) => x.trim() !== '')) rows.push(cur);
  return rows;
}

function parseDuration(s: string): number {
  if (!s) return 0;
  if (/^\d+s$/.test(s)) return parseInt(s, 10);
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  let t = 0;
  const h = s.match(/(\d+)\s*h/); const m = s.match(/(\d+)\s*m(?!s)/); const sec = s.match(/(\d+)\s*s/);
  if (h) t += +h[1] * 3600; if (m) t += +m[1] * 60; if (sec) t += +sec[1];
  return t;
}

function guessCategory(name: string): Category {
  if (/barbell/i.test(name)) return 'Barbell';
  if (/dumbbell|kettlebell/i.test(name)) return 'Dumbbell';
  if (/machine|cable/i.test(name)) return 'Machine/Other';
  if (/assisted/i.test(name)) return 'Assisted Bodyweight';
  if (/run|cycl|row(ing)?\b|walk/i.test(name)) return 'Cardio';
  return 'Reps Only';
}

const num = (s: string | undefined) => {
  if (s === undefined || s.trim() === '') return undefined;
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

export interface ImportResult { workouts: Workout[]; exercises: Exercise[]; skipped: number }

/**
 * Imports a per-set CSV export (Date, Workout Name, Duration, Exercise Name,
 * Set Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE).
 * Columns are matched by name, so most tracker exports work.
 */
export function importWorkoutsCsv(text: string, db: Db, lbs = false): ImportResult {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  if (rows.length < 2) return { workouts: [], exercises: [], skipped: 0 };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const cDate = col('date'), cName = col('workout name', 'workout'), cDur = col('duration'), cEx = col('exercise name', 'exercise'),
    cOrder = col('set order', 'set'), cW = col('weight', 'weight (kg)', 'weight (lbs)'), cR = col('reps'), cD = col('distance'),
    cS = col('seconds', 'duration (s)'), cN = col('notes'), cWN = col('workout notes'), cRpe = col('rpe'), cUnit = col('weight unit');
  if (cDate < 0 || cEx < 0) throw new Error('This file has no "Date" and "Exercise Name" columns.');
  const factor = lbs || head[cW] === 'weight (lbs)' ? 0.45359237 : 1;

  const byName = new Map(db.exercises.map((e) => [e.name.toLowerCase(), e]));
  const newEx: Exercise[] = [];
  const groups = new Map<string, Workout>();
  let skipped = 0;
  const now = Date.now();

  for (const r of rows.slice(1)) {
    const dateStr = r[cDate]?.trim();
    const exName = r[cEx]?.trim();
    if (!dateStr || !exName) { skipped++; continue; }
    const ts = Date.parse(dateStr.replace(' ', 'T'));
    if (!Number.isFinite(ts)) { skipped++; continue; }
    const wName = (cName >= 0 && r[cName]?.trim()) || 'Workout';
    const key = `${ts}|${wName}`;
    let w = groups.get(key);
    if (!w) {
      const dur = cDur >= 0 ? parseDuration(r[cDur]?.trim() || '') : 0;
      w = { id: 'imp-' + slug(key), name: wName, startedAt: ts, finishedAt: ts + Math.max(dur, 60) * 1000, note: cWN >= 0 ? r[cWN] || undefined : undefined, exercises: [], updatedAt: now };
      groups.set(key, w);
    }
    let ex = byName.get(exName.toLowerCase());
    if (!ex) {
      ex = { id: 'ex-' + slug(exName), name: exName, bodyPart: 'Other', category: guessCategory(exName), custom: true, updatedAt: now };
      byName.set(exName.toLowerCase(), ex);
      newEx.push(ex);
    }
    let we = w.exercises[w.exercises.length - 1];
    if (!we || we.exerciseId !== ex.id) {
      we = { id: uid(), exerciseId: ex.id, restSeconds: db.settings.defaultRest, note: cN >= 0 ? r[cN] || undefined : undefined, sets: [] };
      w.exercises.push(we);
    }
    const order = (cOrder >= 0 ? r[cOrder] : '').trim().toUpperCase();
    const rowFactor = cUnit >= 0 && /lb/i.test(r[cUnit] || '') ? 0.45359237 : factor;
    const weight = num(r[cW]);
    we.sets.push({
      id: uid(),
      kind: order === 'W' ? 'warmup' : order === 'D' ? 'drop' : order === 'F' ? 'failure' : 'normal',
      weight: weight !== undefined ? Math.round(weight * rowFactor * 100) / 100 || undefined : undefined,
      reps: num(r[cR]), distance: cD >= 0 ? num(r[cD]) || undefined : undefined, seconds: cS >= 0 ? num(r[cS]) || undefined : undefined,
      rpe: cRpe >= 0 ? num(r[cRpe]) : undefined, done: true,
    });
  }
  return { workouts: [...groups.values()], exercises: newEx, skipped };
}

export const MEASURE_LABELS: Record<MeasureKey, string> = {
  weight: 'Body weight', bodyfat: 'Body fat', calories: 'Calorie intake', neck: 'Neck', shoulders: 'Shoulders', chest: 'Chest',
  bicepL: 'Left biceps', bicepR: 'Right biceps', forearmL: 'Left forearm', forearmR: 'Right forearm', upperAbs: 'Upper abs',
  waist: 'Waist', lowerAbs: 'Lower abs', hips: 'Hips', thighL: 'Left thigh', thighR: 'Right thigh', calfL: 'Left calf', calfR: 'Right calf',
};

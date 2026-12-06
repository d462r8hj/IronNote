import { useMemo, useRef, useState } from 'react';
import { BarChart, LineChart } from './charts';
import { MEASURE_LABELS, exercisesCsv, importWorkoutsCsv, measurementsCsv, workoutsCsv } from './csv';
import { ago, fmtDuration, useNotebook, useUnits } from './state';
import { bestSet, countPRs, exerciseHistory, finishedWorkouts, live, mergeDb, portable, uid, workoutVolume, workoutsPerWeek } from './store';
import { canPickFolder, chooseFolder, download, native, testServer } from './sync';
import type { Exercise, Folder, MeasureKey, Template, Workout } from './types';
import { ExIcon, Modal, NewExercise, useExerciseFilter, useSetText } from './workout';

const dayFmt = (ts: number) => new Date(ts).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

// ======================= Profile / dashboard =======================
export function ProfilePage({ openSettings }: { openSettings: () => void }) {
  const { db, setSettings } = useNotebook();
  const u = useUnits();
  const weeks = workoutsPerWeek(db, 10);
  const ws = finishedWorkouts(db);
  const weights = live(db.measurements).filter((m) => m.key === 'weight').sort((a, b) => a.at - b.at);
  const fats = live(db.measurements).filter((m) => m.key === 'bodyfat').sort((a, b) => a.at - b.at);
  const totalVol = ws.reduce((a, w) => a + workoutVolume(w), 0);
  const totalTime = ws.reduce((a, w) => a + ((w.finishedAt || w.startedAt) - w.startedAt), 0);
  const thisWeek = weeks[weeks.length - 1]?.count || 0;
  const wk = (t: number) => { const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1}`; };
  return (
    <div className="page">
      <header className="page-head"><h1>Profile</h1><button className="link-btn" onClick={openSettings}>Settings</button></header>
      <div className="card profile-card">
        <span className="avatar">{db.settings.profileName.charAt(0).toUpperCase()}</span>
        <div>
          <input className="name-in" value={db.settings.profileName} onChange={(e) => setSettings({ profileName: e.target.value })} aria-label="Your name" />
          <div className="muted">{ws.length} workouts · {fmtDuration(totalTime)} trained · {u.fmtW(totalVol)} lifted</div>
        </div>
      </div>
      <h2 className="sub-h">Dashboard</h2>
      <div className="widgets">
        <div className="card">
          <div className="card-head"><div><b>Workouts per week</b><small>Goal {db.settings.weeklyGoal} · {thisWeek}/{db.settings.weeklyGoal} this week</small></div>
            <select value={db.settings.weeklyGoal} onChange={(e) => setSettings({ weeklyGoal: +e.target.value })} aria-label="Weekly goal">{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}/week</option>)}</select></div>
          <BarChart bars={weeks.map((w, i) => ({ label: wk(w.start), value: w.count, soft: i === weeks.length - 1 }))} goal={db.settings.weeklyGoal} />
        </div>
        <div className="card">
          <div className="card-head"><div><b>Volume per week</b><small>Completed working sets, {u.w}</small></div></div>
          <BarChart bars={weeks.map((w) => ({ label: wk(w.start), value: Math.round(u.toDisplay(w.volume) || 0) }))} color="var(--accent)" />
        </div>
        <div className="card">
          <div className="card-head"><div><b>Body weight</b><small>Absolute</small></div></div>
          <LineChart points={weights.map((m) => ({ x: m.at, y: u.toDisplay(m.value)! }))} unit={` ${u.w}`} empty="Log your weight under Measure to see a trend." />
        </div>
        <div className="card">
          <div className="card-head"><div><b>Body fat</b><small>Percent</small></div></div>
          <LineChart points={fats.map((m) => ({ x: m.at, y: m.value }))} unit="%" color="var(--green)" empty="No body-fat entries yet." />
        </div>
      </div>
    </div>
  );
}

// ======================= History =======================
export function HistoryPage({ onEdit, onSaveTemplate }: { onEdit: (w: Workout) => void; onSaveTemplate: (w: Workout) => void }) {
  const { db, update, toast } = useNotebook();
  const [cal, setCal] = useState(false);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); });
  const [detail, setDetail] = useState<Workout | null>(null);
  const ws = finishedWorkouts(db);
  const groups = useMemo(() => {
    const g = new Map<string, Workout[]>();
    for (const w of ws) {
      const k = new Date(w.startedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      g.set(k, [...(g.get(k) || []), w]);
    }
    return [...g.entries()];
  }, [ws]);
  const del = (w: Workout) => {
    if (!confirm(`Delete “${w.name}”?`)) return;
    update((d) => ({ ...d, workouts: d.workouts.map((x) => (x.id === w.id ? { ...x, deleted: true, updatedAt: Date.now() } : x)) }));
    setDetail(null); toast('Workout deleted');
  };
  return (
    <div className="page">
      <header className="page-head"><h1>History</h1><button className="link-btn" onClick={() => setCal(!cal)}>{cal ? 'List' : 'Calendar'}</button></header>
      {cal ? <Calendar month={month} setMonth={setMonth} workouts={ws} onPick={setDetail} /> : null}
      {!ws.length && <div className="empty"><p>No finished workouts yet.</p><p className="muted">Start one from “Workout”, or import an existing CSV export in Settings → Data.</p></div>}
      {!cal && groups.map(([label, items]) => (
        <section key={label}>
          <h2 className="month-h">{label.toUpperCase()}</h2>
          <div className="history-grid">{items.map((w) => <WorkoutCard key={w.id} w={w} onOpen={() => setDetail(w)} />)}</div>
        </section>
      ))}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(null)} wide actions={<>
          <button className="link-btn" onClick={() => { onSaveTemplate(detail); setDetail(null); }}>Save as template</button>
          <button className="link-btn" onClick={() => { onEdit(detail); setDetail(null); }}>Edit</button>
          <button className="link-btn danger" onClick={() => del(detail)}>Delete</button>
        </>}>
          <WorkoutCard w={detail} full />
        </Modal>
      )}
    </div>
  );
}

function WorkoutCard({ w, onOpen, full }: { w: Workout; onOpen?: () => void; full?: boolean }) {
  const { db } = useNotebook();
  const u = useUnits();
  const setText = useSetText();
  const names = new Map(db.exercises.map((e) => [e.id, e.name]));
  const prs = useMemo(() => countPRs(db, w), [db, w]);
  return (
    <div className={'card w-card' + (onOpen ? ' click' : '')} onClick={onOpen}>
      <div className="card-head"><b>{w.name}</b></div>
      <div className="muted">{dayFmt(w.startedAt)}</div>
      <div className="w-stats"><span>⏱ {fmtDuration((w.finishedAt || w.startedAt) - w.startedAt)}</span><span>⚖ {u.fmtW(workoutVolume(w))}</span><span>🏆 {prs} PRs</span></div>
      {w.note && <p className="muted">{w.note}</p>}
      <div className="w-table">
        <b>Exercise</b><b>{full ? 'Sets' : 'Best set'}</b>
        {w.exercises.map((e) => (
          <div key={e.id} style={{ display: 'contents' }}>
            <span className="ellipsis">{e.sets.filter((s) => s.done).length} × {names.get(e.exerciseId) || '?'}</span>
            <span>{full ? e.sets.filter((s) => s.done).map((s) => setText(s)).join(', ') : setText(bestSet(e.sets))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Calendar({ month, setMonth, workouts, onPick }: { month: number; setMonth: (m: number) => void; workouts: Workout[]; onPick: (w: Workout) => void }) {
  const { db } = useNotebook();
  const d = new Date(month);
  const first = (d.getDay() - db.settings.weekStart + 7) % 7;
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: first + days }, (_, i) => (i < first ? null : i - first + 1));
  const byDay = new Map<number, Workout[]>();
  for (const w of workouts) { const x = new Date(w.startedAt); if (x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear()) byDay.set(x.getDate(), [...(byDay.get(x.getDate()) || []), w]); }
  const names = db.settings.weekStart ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  return (
    <div className="card cal">
      <div className="card-head"><button className="chip-btn" onClick={() => setMonth(new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime())}>‹</button><b>{d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b><button className="chip-btn" onClick={() => setMonth(new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime())}>›</button></div>
      <div className="cal-grid">{names.map((n) => <span key={n} className="cal-h">{n}</span>)}
        {cells.map((c, i) => <button key={i} className={'cal-c' + (c && byDay.has(c) ? ' has' : '')} disabled={!c || !byDay.has(c)} onClick={() => c && byDay.get(c) && onPick(byDay.get(c)![0])}>{c || ''}</button>)}
      </div>
    </div>
  );
}

// ======================= Start workout / templates =======================
export function StartPage({ onStart, onEditTemplate, activeExists }: { onStart: (t?: Template) => void; onEditTemplate: (t: Template) => void; activeExists: boolean }) {
  const { db, update } = useNotebook();
  const [preview, setPreview] = useState<Template | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const names = new Map(db.exercises.map((e) => [e.id, e.name]));
  const folders = live(db.folders).sort((a, b) => a.order - b.order);
  const tpls = live(db.templates).filter((t) => showArchived || !t.archived);
  const lastDone = (t: Template) => finishedWorkouts(db).find((w) => w.templateId === t.id)?.startedAt;
  const newTemplate = (folderId?: string) => onEditTemplate({ id: uid(), name: 'New Template', folderId, exercises: [], updatedAt: Date.now() });
  const addFolder = () => {
    const name = prompt('Name of the new folder');
    if (name) update((d) => ({ ...d, folders: [...d.folders, { id: uid(), name, order: d.folders.length, updatedAt: Date.now() }] }));
  };
  const patchT = (t: Template, p: Partial<Template>) => update((d) => ({ ...d, templates: d.templates.map((x) => (x.id === t.id ? { ...x, ...p, updatedAt: Date.now() } : x)) }));
  const patchF = (f: Folder, p: Partial<Folder>) => update((d) => ({ ...d, folders: d.folders.map((x) => (x.id === f.id ? { ...x, ...p, updatedAt: Date.now() } : x)) }));
  const groups: [Folder | null, Template[]][] = [...folders.map((f) => [f, tpls.filter((t) => t.folderId === f.id)] as [Folder, Template[]]), [null, tpls.filter((t) => !t.folderId || !folders.some((f) => f.id === t.folderId))]];
  return (
    <div className="page">
      <header className="page-head"><h1>Start workout</h1></header>
      <h2 className="sub-h">Quick start</h2>
      <button className="btn primary wide" onClick={() => onStart()} disabled={activeExists}>{activeExists ? 'A workout is already running' : 'Start an empty workout'}</button>
      <div className="row-between"><h2 className="sub-h big">Templates</h2>
        <div className="row-gap"><button className="chip-btn" onClick={() => newTemplate()}>+ Template</button><button className="chip-btn" onClick={addFolder}>+ Folder</button>
          <button className="chip-btn" onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Hide archived' : 'Show archived'}</button></div></div>
      {groups.map(([f, list]) => (f || list.length) ? (
        <section key={f?.id || 'none'}>
          <div className="row-between folder-h"><h3>🗀 {f ? f.name : 'Other templates'} ({list.length})</h3>
            {f && <div className="row-gap"><button className="link-btn" onClick={() => newTemplate(f.id)}>Add</button><button className="link-btn" onClick={() => { const n = prompt('Rename folder', f.name); if (n) patchF(f, { name: n }); }}>Rename</button><button className="link-btn danger" onClick={() => { if (confirm(`Delete folder “${f.name}”? Templates move to “Other templates”.`)) { patchF(f, { deleted: true }); } }}>Delete</button></div>}
          </div>
          <div className="tpl-grid">
            {list.map((t) => (
              <button key={t.id} className={'card tpl' + (t.archived ? ' archived' : '')} onClick={() => setPreview(t)}>
                <b>{t.name}</b>
                <span className="muted clamp">{t.exercises.map((e) => names.get(e.exerciseId)).join(', ') || 'No exercises yet'}</span>
                <small className="muted">{lastDone(t) ? '◷ ' + new Date(lastDone(t)!).toLocaleDateString() : 'Not performed yet'}</small>
              </button>
            ))}
            {!list.length && <p className="muted">Empty folder.</p>}
          </div>
        </section>
      ) : null)}
      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(null)} actions={<>
          <button className="link-btn" onClick={() => { onEditTemplate(preview); setPreview(null); }}>Edit</button>
          <button className="link-btn" onClick={() => { patchT(preview, { archived: !preview.archived }); setPreview(null); }}>{preview.archived ? 'Unarchive' : 'Archive'}</button>
          <button className="link-btn" onClick={() => { update((d) => ({ ...d, templates: [...d.templates, { ...preview, id: uid(), name: preview.name + ' (copy)', updatedAt: Date.now() }] })); setPreview(null); }}>Duplicate</button>
          <button className="link-btn danger" onClick={() => { if (confirm('Delete this template?')) { patchT(preview, { deleted: true }); setPreview(null); } }}>Delete</button>
        </>}>
          <p className="muted">Last performed: {lastDone(preview) ? new Date(lastDone(preview)!).toLocaleDateString() : 'never'}</p>
          <ul className="tpl-list">{preview.exercises.map((e) => { const ex = db.exercises.find((x) => x.id === e.exerciseId); return <li key={e.id}><ExIcon ex={ex} /><span><b>{e.sets.length} × {ex?.name}</b><small>{ex?.bodyPart}</small></span></li>; })}</ul>
          <button className="btn primary wide" disabled={activeExists} onClick={() => { onStart(preview); setPreview(null); }}>Start workout</button>
        </Modal>
      )}
    </div>
  );
}

// ======================= Exercises =======================
export function ExercisesPage() {
  const { db, update } = useNotebook();
  const { filtered, controls, stats } = useExerciseFilter(db.exercises);
  const [open, setOpen] = useState<Exercise | null>(null);
  const [creating, setCreating] = useState(false);
  const u = useUnits();
  const letters = [...new Set(filtered.map((e) => e.name.charAt(0).toUpperCase()))];
  return (
    <div className="page">
      <header className="page-head"><h1>Exercises</h1><button className="link-btn" onClick={() => setCreating(true)}>New</button></header>
      {controls}
      <div className="ex-list page-list">
        {filtered.map((e, i) => {
          const L = e.name.charAt(0).toUpperCase();
          const best = exerciseHistory(db, e.id)[0]?.best;
          return (
            <div key={e.id}>
              {(i === 0 || filtered[i - 1].name.charAt(0).toUpperCase() !== L) && <div className="letter" id={'L-' + L}>{L}</div>}
              <button className="ex-item" onClick={() => setOpen(e)}><ExIcon ex={e} /><span><b>{e.name}</b><small>{e.bodyPart}{stats.get(e.id) ? ` · ${stats.get(e.id)!.n}×` : ''}</small></span>
                <span className="muted">{best?.weight ? `${u.toDisplay(best.weight)} ${u.w} (×${best.reps})` : best?.reps ? `${best.reps} reps` : ''}</span></button>
            </div>
          );
        })}
      </div>
      <nav className="az">{letters.map((l) => <a key={l} href={'#L-' + l}>{l}</a>)}</nav>
      {open && <ExerciseDetail ex={open} onClose={() => setOpen(null)} />}
      {creating && <NewExercise onClose={() => setCreating(false)} onCreated={(ex) => { update((d) => ({ ...d, exercises: [...d.exercises, ex] })); setCreating(false); }} />}
    </div>
  );
}

function ExerciseDetail({ ex, onClose }: { ex: Exercise; onClose: () => void }) {
  const { db, update } = useNotebook();
  const u = useUnits();
  const setText = useSetText();
  const [tab, setTab] = useState<'about' | 'history' | 'charts' | 'records'>('about');
  const [editing, setEditing] = useState(false);
  const hist = exerciseHistory(db, ex.id);
  const asc = [...hist].reverse();
  const best = (f: (h: (typeof hist)[0]) => number) => hist.reduce((a, h) => (f(h) > (a ? f(a) : -1) ? h : a), undefined as (typeof hist)[0] | undefined);
  const r1 = best((h) => h.e1rm), rw = best((h) => h.maxWeight), rv = best((h) => h.volume);
  const repRecords = useMemo(() => {
    const m = new Map<number, { w: number; at: number }>();
    for (const h of hist) for (const s of h.sets) if (s.weight && s.reps && s.reps <= 12 && (m.get(s.reps)?.w || 0) < s.weight) m.set(s.reps, { w: s.weight, at: h.at });
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [hist]);
  return (
    <Modal title={ex.name} onClose={onClose} wide actions={ex.custom ? <><button className="link-btn" onClick={() => setEditing(true)}>Edit</button><button className="link-btn danger" onClick={() => { if (confirm('Delete this exercise? Past workouts keep their sets.')) { update((d) => ({ ...d, exercises: d.exercises.map((x) => (x.id === ex.id ? { ...x, deleted: true, updatedAt: Date.now() } : x)) })); onClose(); } }}>Delete</button></> : null}>
      <div className="seg">{(['about', 'history', 'charts', 'records'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
      {tab === 'about' && (<div className="about"><div className="about-art"><ExIcon ex={ex} /></div><p><b>{ex.bodyPart}</b> · {ex.category}{ex.custom ? ' · custom' : ''}</p><h4>Instructions</h4><p className="muted">{ex.instructions || 'No instructions yet. Custom exercises can carry your own cues.'}</p></div>)}
      {tab === 'history' && (hist.length ? hist.map((h) => (<div className="card" key={h.workoutId}><b>{h.workoutName}</b><div className="muted">{dayFmt(h.at)}</div><ol className="sets-ol">{h.sets.map((s) => <li key={s.id}>{setText(s)}{s.weight && s.reps ? <span className="muted"> · 1RM {u.toDisplay(Math.round(h.e1rm))}</span> : null}</li>)}</ol></div>)) : <p className="muted">Not performed yet.</p>)}
      {tab === 'charts' && (<>
        <h4>Estimated 1RM</h4><LineChart points={asc.filter((h) => h.e1rm).map((h) => ({ x: h.at, y: u.toDisplay(h.e1rm)! }))} unit={` ${u.w}`} />
        <h4>Heaviest weight</h4><LineChart points={asc.filter((h) => h.maxWeight).map((h) => ({ x: h.at, y: u.toDisplay(h.maxWeight)! }))} unit={` ${u.w}`} color="var(--green)" />
        <h4>Volume per session</h4><LineChart points={asc.map((h) => ({ x: h.at, y: Math.round(u.toDisplay(h.volume)!) }))} color="var(--purple)" />
      </>)}
      {tab === 'records' && (<div>
        <div className="records"><div><small>Estimated 1RM</small><b>{r1 ? u.fmtW(Math.round(r1.e1rm)) : '—'}</b></div><div><small>Max weight</small><b>{rw ? u.fmtW(rw.maxWeight) : '—'}</b></div><div><small>Best session volume</small><b>{rv ? u.fmtW(rv.volume) : '—'}</b></div><div><small>Times performed</small><b>{hist.length}</b></div></div>
        <h4>Best weight by reps</h4>
        <div className="w-table"><b>Reps</b><b>Best</b>{repRecords.map(([r, x]) => <div key={r} style={{ display: 'contents' }}><span>{r}</span><span>{u.fmtW(x.w)} <span className="muted">· {new Date(x.at).toLocaleDateString()}</span></span></div>)}</div>
      </div>)}
      {editing && <NewExercise initial={ex} onClose={() => setEditing(false)} onCreated={(e2) => { update((d) => ({ ...d, exercises: d.exercises.map((x) => (x.id === e2.id ? e2 : x)) })); setEditing(false); onClose(); }} />}
    </Modal>
  );
}

// ======================= Measurements =======================
const CORE: MeasureKey[] = ['weight', 'bodyfat', 'calories'];
const PARTS: MeasureKey[] = ['neck', 'shoulders', 'chest', 'bicepL', 'bicepR', 'forearmL', 'forearmR', 'upperAbs', 'waist', 'lowerAbs', 'hips', 'thighL', 'thighR', 'calfL', 'calfR'];

export function MeasurePage() {
  const { db, update, toast } = useNotebook();
  const u = useUnits();
  const [open, setOpen] = useState<MeasureKey | null>(null);
  const [adding, setAdding] = useState<MeasureKey | null>(null);
  const [val, setVal] = useState('');
  const ms = live(db.measurements);
  const unitOf = (k: MeasureKey) => (k === 'weight' ? u.w : k === 'bodyfat' ? '%' : k === 'calories' ? 'kcal' : u.size);
  const show = (k: MeasureKey, v: number) => (k === 'weight' ? u.toDisplay(v)! : PARTS.includes(k) && u.size === 'in' ? Math.round((v / 2.54) * 10) / 10 : v);
  const store = (k: MeasureKey, v: number) => (k === 'weight' ? u.fromDisplay(v)! : PARTS.includes(k) && u.size === 'in' ? v * 2.54 : v);
  const latest = (k: MeasureKey) => ms.filter((m) => m.key === k).sort((a, b) => b.at - a.at)[0];
  const row = (k: MeasureKey) => {
    const l = latest(k);
    return (<div className="m-row" key={k}><button className="m-name" onClick={() => setOpen(k)}>{MEASURE_LABELS[k]}</button><span className="muted">{l ? `${show(k, l.value)} ${unitOf(k)}` : ''}</span><button className="plus" aria-label={`Log ${MEASURE_LABELS[k]}`} onClick={() => { setAdding(k); setVal(''); }}>+</button></div>);
  };
  const save = () => {
    const n = parseFloat(val.replace(',', '.'));
    if (!adding || !Number.isFinite(n)) return;
    update((d) => ({ ...d, measurements: [...d.measurements, { id: uid(), key: adding, value: store(adding, n), at: Date.now(), updatedAt: Date.now() }] }));
    toast(`${MEASURE_LABELS[adding]} saved`);
    setAdding(null);
  };
  const series = open ? ms.filter((m) => m.key === open).sort((a, b) => a.at - b.at) : [];
  return (
    <div className="page narrow">
      <header className="page-head"><h1>Measure</h1></header>
      <h2 className="month-h">CORE</h2>{CORE.map(row)}
      <h2 className="month-h">BODY PART</h2>{PARTS.map(row)}
      {adding && (<Modal title={`Log ${MEASURE_LABELS[adding]}`} onClose={() => setAdding(null)} actions={<button className="btn primary sm" onClick={save}>Save</button>}>
        <label className="field"><span>Value ({unitOf(adding)})</span><input autoFocus inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
      </Modal>)}
      {open && (<Modal title={MEASURE_LABELS[open]} onClose={() => setOpen(null)} wide>
        <LineChart points={series.map((m) => ({ x: m.at, y: show(open, m.value) }))} unit={' ' + unitOf(open)} />
        <div className="w-table"><b>Date</b><b>Value</b>{[...series].reverse().map((m) => (<div key={m.id} style={{ display: 'contents' }}><span>{new Date(m.at).toLocaleString()}</span><span>{show(open, m.value)} {unitOf(open)} <button className="link-btn danger" onClick={() => update((d) => ({ ...d, measurements: d.measurements.map((x) => (x.id === m.id ? { ...x, deleted: true, updatedAt: Date.now() } : x)) }))}>delete</button></span></div>))}</div>
      </Modal>)}
    </div>
  );
}

// ======================= Settings & sync =======================
export function SettingsPage() {
  const { db, setSettings, update, syncNow, sync, toast } = useNotebook();
  const s = db.settings;
  const sy = s.sync;
  const [url, setUrl] = useState(sy.serverUrl);
  const [token, setToken] = useState(sy.serverToken);
  const [test, setTest] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);
  const jsonIn = useRef<HTMLInputElement>(null);
  const setSync = (p: Partial<typeof sy>) => setSettings({ sync: { ...sy, ...p } }, false);

  const pickFolder = async () => {
    try {
      const r = await chooseFolder();
      if (!r) return;
      setSync({ folderEnabled: true, folderName: r.name, folderPath: r.path });
      setTimeout(() => syncNow(true), 100);
    } catch (e) { toast((e as Error).message); }
  };
  const importCsv = async (f: File) => {
    try {
      const res = importWorkoutsCsv(await f.text(), db, s.weightUnit === 'lb' && confirm('Are the weights in this file in pounds (lb)? OK = pounds, Cancel = kilograms'));
      update((d) => mergeDb(d, { exercises: res.exercises, workouts: res.workouts }));
      toast(`Imported ${res.workouts.length} workouts${res.skipped ? `, skipped ${res.skipped} rows` : ''}`);
    } catch (e) { toast('Import failed: ' + (e as Error).message); }
  };
  const importJson = async (f: File) => {
    try { const other = JSON.parse(await f.text()); update((d) => mergeDb(d, other)); toast('Notebook merged'); } catch (e) { toast('Import failed: ' + (e as Error).message); }
  };
  const stamp = new Date().toISOString().slice(0, 10);
  return (
    <div className="page narrow">
      <header className="page-head"><h1>Settings</h1></header>

      <h2 className="month-h">SYNC — NO MANUAL EXPORTS</h2>
      <div className="card">
        <div className="card-head"><div><b>Sync folder</b><small>Keeps <code>ironnote.json</code>, <code>workouts.csv</code>, <code>measurements.csv</code> and <code>exercises.csv</code> up to date in a folder. Put it inside Syncthing, Nextcloud, Dropbox, iCloud Drive or a NAS share and every machine stays in step.</small></div></div>
        {sy.folderEnabled ? (<>
          <p>📁 <b>{sy.folderName}</b> · last sync {ago(sy.lastFolderSync)}</p>
          <label className="toggle"><input type="checkbox" checked={sy.writeCsv} onChange={(e) => setSync({ writeCsv: e.target.checked })} /> Also write CSV tables for spreadsheets and analytics tools</label>
          <div className="row-gap"><button className="btn soft" onClick={pickFolder}>Change folder</button><button className="btn soft" onClick={() => setSync({ folderEnabled: false })}>Turn off</button></div>
        </>) : canPickFolder() ? <button className="btn primary" onClick={pickFolder}>Choose a sync folder</button>
          : <p className="muted">This browser can’t write to folders. Use the Ironnote desktop app for Mac or Linux, or Chrome / Edge / Chromium — or use the database sync below.</p>}
      </div>

      <div className="card">
        <div className="card-head"><div><b>Your own database (MariaDB / MySQL)</b><small>Run the small Ironnote sync service next to your MariaDB (one Docker Compose file, see the Sync Guide). Every workout lands in tidy SQL tables — <code>workouts</code>, <code>workout_sets</code>, <code>exercises</code>, <code>measurements</code> — ready for Grafana, Metabase or plain SQL.</small></div></div>
        <label className="field"><span>Service address</span><input placeholder="http://my-server:8787" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <label className="field"><span>Access token</span><input type="password" placeholder="The SYNC_TOKEN you set on the server" value={token} onChange={(e) => setToken(e.target.value)} /></label>
        <div className="row-gap">
          <button className="btn soft" onClick={async () => { setTest('Testing…'); try { setTest(await testServer(url, token)); } catch (e) { setTest('✕ ' + (e as Error).message); } }}>Test connection</button>
          {sy.serverEnabled ? <button className="btn soft" onClick={() => setSync({ serverEnabled: false })}>Turn off</button>
            : <button className="btn primary" disabled={!url} onClick={() => { setSync({ serverEnabled: true, serverUrl: url, serverToken: token }); setTimeout(() => syncNow(true), 100); }}>Turn on automatic sync</button>}
          {sy.serverEnabled && (url !== sy.serverUrl || token !== sy.serverToken) && <button className="btn primary" onClick={() => setSync({ serverUrl: url, serverToken: token })}>Save</button>}
        </div>
        {test && <p className="muted">{test}</p>}
        {sy.serverEnabled && <p>🗄 Connected to <b>{sy.serverUrl}</b> · last sync {ago(sy.lastServerSync)}</p>}
      </div>
      <div className="row-gap sync-status">
        <button className="btn soft" disabled={sync.busy || (!sy.folderEnabled && !sy.serverEnabled)} onClick={() => syncNow(true)}>{sync.busy ? 'Syncing…' : 'Sync now'}</button>
        <span className={sy.lastError ? 'err' : 'muted'}>{sy.lastError || (sy.folderEnabled || sy.serverEnabled ? 'Syncs automatically after every change and once a minute.' : 'Sync is off — your notebook is saved on this computer only.')}</span>
      </div>

      <h2 className="month-h">UNITS AND LOCALISATION</h2>
      <div className="card form-grid">
        <label>Weight<select value={s.weightUnit} onChange={(e) => setSettings({ weightUnit: e.target.value as 'kg' | 'lb' })}><option value="kg">Metric (kg)</option><option value="lb">Imperial (lb)</option></select></label>
        <label>Distance<select value={s.distanceUnit} onChange={(e) => setSettings({ distanceUnit: e.target.value as 'km' | 'mi' })}><option value="km">Metric (km)</option><option value="mi">Imperial (mi)</option></select></label>
        <label>Body size<select value={s.sizeUnit} onChange={(e) => setSettings({ sizeUnit: e.target.value as 'cm' | 'in' })}><option value="cm">Metric (cm)</option><option value="in">Imperial (in)</option></select></label>
        <label>Week starts on<select value={s.weekStart} onChange={(e) => setSettings({ weekStart: +e.target.value as 0 | 1 })}><option value={1}>Monday</option><option value={0}>Sunday</option></select></label>
      </div>

      <h2 className="month-h">APPEARANCE AND LOGGING</h2>
      <div className="card form-grid">
        <label>Theme<select value={s.theme} onChange={(e) => setSettings({ theme: e.target.value as 'dark' | 'light' | 'system' }, false)}><option value="dark">Black</option><option value="light">Light</option><option value="system">Follow system</option></select></label>
        <label>Default rest timer<select value={s.defaultRest} onChange={(e) => setSettings({ defaultRest: +e.target.value })}>{[0, 30, 60, 90, 120, 150, 180, 240, 300].map((x) => <option key={x} value={x}>{x ? `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}` : 'Off'}</option>)}</select></label>
      </div>

      <h2 className="month-h">DATA</h2>
      <div className="card">
        <p className="muted">Bring your history along: import a per-set CSV export from your old tracker (Date, Workout Name, Exercise Name, Set Order, Weight, Reps… — comma or semicolon separated).</p>
        <div className="row-gap wrap">
          <button className="btn primary" onClick={() => fileIn.current?.click()}>Import workouts CSV</button>
          <button className="btn soft" onClick={() => jsonIn.current?.click()}>Merge an Ironnote JSON file</button>
          <button className="btn soft" onClick={() => download(`ironnote-${stamp}.json`, JSON.stringify(portable(db), null, 1), 'application/json')}>Download JSON</button>
          <button className="btn soft" onClick={() => download(`workouts-${stamp}.csv`, workoutsCsv(db), 'text/csv')}>Download workouts CSV</button>
          <button className="btn soft" onClick={() => download(`measurements-${stamp}.csv`, measurementsCsv(db), 'text/csv')}>Download measurements CSV</button>
          <button className="btn soft" onClick={() => download(`exercises-${stamp}.csv`, exercisesCsv(db), 'text/csv')}>Download exercises CSV</button>
        </div>
        <input ref={fileIn} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
        <input ref={jsonIn} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
      </div>
      <p className="muted small">Ironnote {native() ? `desktop (${native()!.platform})` : 'web'} · {live(db.workouts).length} workouts stored · open source under the MIT licence.</p>
    </div>
  );
}

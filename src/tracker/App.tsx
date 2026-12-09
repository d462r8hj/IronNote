import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExercisesPage, HistoryPage, MeasurePage, ProfilePage, SettingsPage, StartPage } from './pages';
import { ago, fmtClock, NotebookProvider, useNotebook } from './state';
import { live, uid } from './store';
import type { Template, Workout } from './types';
import { FocusMode, Modal, RestPicker, RestTimer, WorkoutEditor } from './workout';

type Tab = 'profile' | 'history' | 'start' | 'exercises' | 'measure' | 'settings';
const TABS: [Tab, string, string][] = [
  ['profile', 'Profile', '◉'], ['history', 'History', '◷'], ['start', 'Workout', '＋'], ['exercises', 'Exercises', '⊟'], ['measure', 'Measure', '◫'], ['settings', 'Settings', '⚙'],
];

export default function App() {
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const toast = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <NotebookProvider onToast={toast}>
      {(ready) => (
        <>
          {ready ? <Shell /> : <div className="loading">Opening your notebook…</div>}
          <div className="toasts">{toasts.map((t) => <div key={t.id} className="toast">{t.msg}</div>)}</div>
        </>
      )}
    </NotebookProvider>
  );
}

const cloneForWorkout = (t: Template): Workout['exercises'] =>
  t.exercises.map((e) => ({ ...e, id: uid(), sets: e.sets.map((s) => ({ ...s, id: uid(), done: false })) }));

function Shell() {
  const { db, update, sync, syncNow, toast } = useNotebook();
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'start');
  const [panelOpen, setPanelOpen] = useState(true);
  const [focus, setFocus] = useState(false);
  const [rest, setRest] = useState<{ end: number; total: number; label: string } | null>(null);
  const [restPicker, setRestPicker] = useState(false);
  const [draft, setDraft] = useState<{ kind: 'template'; value: Template } | { kind: 'past'; value: Workout } | null>(null);
  const [finishAsk, setFinishAsk] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => { location.hash = tab; }, [tab]);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const active = useMemo(() => live(db.workouts).find((w) => !w.finishedAt), [db.workouts]);
  const saveActive = (w: Workout) => update((d) => ({ ...d, workouts: d.workouts.map((x) => (x.id === w.id ? { ...w, updatedAt: Date.now() } : x)) }));

  // rest timer finished → gentle beep + notification
  useEffect(() => {
    if (!rest) return;
    const ms = rest.end - Date.now();
    const t = setTimeout(() => {
      try {
        const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.08; o.start(); o.stop(ctx.currentTime + 0.35);
      } catch { /* audio not available */ }
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('Rest is over', { body: rest.label });
      setRest(null);
    }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [rest]);

  const startRest = (seconds: number, label: string) => {
    setRest({ end: Date.now() + seconds * 1000, total: seconds, label });
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  };

  const start = (t?: Template) => {
    if (active) { setPanelOpen(true); return; }
    const now = Date.now();
    const hour = new Date().getHours();
    const w: Workout = {
      id: uid(), name: t?.name || (hour < 11 ? 'Morning Workout' : hour < 17 ? 'Afternoon Workout' : 'Evening Workout'),
      startedAt: now, templateId: t?.id, exercises: t ? cloneForWorkout(t) : [], updatedAt: now,
    };
    update((d) => ({ ...d, workouts: [...d.workouts, w] }));
    setPanelOpen(true);
  };

  const finish = (mode: 'complete' | 'discard' | 'check') => {
    if (!active) return;
    const open = active.exercises.some((e) => e.sets.some((s) => !s.done));
    if (mode === 'check' && open) { setFinishAsk(true); return; }
    const exercises = active.exercises
      .map((e) => ({ ...e, sets: mode === 'complete' ? e.sets.map((s) => ({ ...s, done: true })) : e.sets.filter((s) => s.done) }))
      .filter((e) => e.sets.length);
    if (!exercises.length) { if (!confirm('No completed sets. Discard this workout?')) return; cancel(true); return; }
    const done: Workout = { ...active, exercises, finishedAt: Date.now(), updatedAt: Date.now() };
    update((d) => {
      let templates = d.templates;
      if (active.templateId) {
        const t = d.templates.find((x) => x.id === active.templateId);
        if (t && confirm(`Update the “${t.name}” template with today’s exercises and numbers?`)) {
          templates = d.templates.map((x) => (x.id === t.id ? { ...x, exercises: exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: false })) })), updatedAt: Date.now() } : x));
        }
      }
      return { ...d, templates, workouts: d.workouts.map((x) => (x.id === done.id ? done : x)) };
    });
    setFinishAsk(false); setRest(null); setFocus(false);
    toast('Workout saved 💪');
    setTab('history');
  };
  const cancel = (force = false) => {
    if (!active || (!force && !confirm('Cancel this workout? Logged sets will be lost.'))) return;
    update((d) => ({ ...d, workouts: d.workouts.map((x) => (x.id === active.id ? { ...x, deleted: true, updatedAt: Date.now() } : x)) }));
    setRest(null); setFocus(false);
  };

  // keyboard shortcuts
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 6) { e.preventDefault(); setTab(TABS[n - 1][0]); }
      if (e.key.toLowerCase() === 'n' && e.shiftKey) { e.preventDefault(); start(); }
      if (e.key.toLowerCase() === 'f' && e.shiftKey && active) { e.preventDefault(); setFocus(true); }
      if (e.key.toLowerCase() === 's' && e.shiftKey) { e.preventDefault(); syncNow(true); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const syncOn = db.settings.sync.folderEnabled || db.settings.sync.serverEnabled;
  const lastSync = Math.max(db.settings.sync.lastFolderSync || 0, db.settings.sync.lastServerSync || 0);

  return (
    <div className={'shell' + (active && panelOpen ? ' with-panel' : '')}>
      <aside className="sidebar">
        <a className="side-brand" href="../" title="Ironnote website"><img className="logo-mark" src="../icon.svg" alt="" /> Ironnote</a>
        <nav>
          {TABS.map(([id, label, icon], i) => (
            <button key={id} className={'side-item' + (tab === id ? ' on' : '')} onClick={() => setTab(id)} title={`${label} (Ctrl/⌘ ${i + 1})`}>
              <span className="side-ic">{icon}</span>{label}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <button className={'sync-pill' + (db.settings.sync.lastError ? ' err' : syncOn ? ' ok' : '')} onClick={() => (syncOn ? syncNow(true) : setTab('settings'))} title={db.settings.sync.lastError || 'Sync now (Ctrl/⌘ Shift S)'}>
            {sync.busy ? 'Syncing…' : syncOn ? (db.settings.sync.lastError ? 'Sync problem' : `Synced ${ago(lastSync)}`) : 'Sync off · set up'}
          </button>
        </div>
      </aside>

      <main className="content">
        {tab === 'profile' && <ProfilePage openSettings={() => setTab('settings')} />}
        {tab === 'history' && <HistoryPage onEdit={(w) => setDraft({ kind: 'past', value: structuredClone(w) })} onSaveTemplate={(w) => setDraft({ kind: 'template', value: { id: uid(), name: w.name, exercises: w.exercises.map((e) => ({ ...e, id: uid(), sets: e.sets.map((s) => ({ ...s, id: uid(), done: false })) })), updatedAt: Date.now() } })} />}
        {tab === 'start' && <StartPage onStart={start} activeExists={!!active} onEditTemplate={(t) => setDraft({ kind: 'template', value: structuredClone(t) })} />}
        {tab === 'exercises' && <ExercisesPage />}
        {tab === 'measure' && <MeasurePage />}
        {tab === 'settings' && <SettingsPage />}
      </main>

      {active && panelOpen && (
        <section className="panel" aria-label="Current workout">
          <div className="panel-top">
            <button className="icon-btn" onClick={() => setRestPicker(true)} title="Rest timer">◷</button>
            <button className="icon-btn" onClick={() => setPanelOpen(false)} title="Minimise">⌄</button>
            <button className="btn soft sm" onClick={() => setFocus(true)} title="Focus mode (Ctrl/⌘ Shift F)">Focus</button>
            <span className="grow" />
            <button className="btn green sm" onClick={() => finish('check')}>Finish</button>
          </div>
          <input className="w-name" value={active.name} onChange={(e) => saveActive({ ...active, name: e.target.value })} aria-label="Workout name" />
          <div className="muted">🗓 {new Date(active.startedAt).toLocaleDateString()} · ⏱ {fmtClock((Date.now() - active.startedAt) / 1000)}</div>
          <textarea className="w-note" placeholder="Workout note" rows={1} value={active.note || ''} onChange={(e) => saveActive({ ...active, note: e.target.value })} />
          <WorkoutEditor value={active} onChange={saveActive} mode="live" onRestStart={startRest} />
          <button className="btn soft-red wide" onClick={() => cancel()}>Cancel workout</button>
        </section>
      )}
      {active && !panelOpen && (
        <button className="mini-bar" onClick={() => setPanelOpen(true)}><b>{active.name}</b><span>{fmtClock((Date.now() - active.startedAt) / 1000)}</span></button>
      )}
      {rest && !focus && <RestTimer end={rest.end} total={rest.total} label={rest.label} onAdjust={(d) => setRest((r) => r && { ...r, end: r.end + d * 1000, total: Math.max(1, r.total + d) })} onSkip={() => setRest(null)} />}
      {restPicker && <RestPicker onClose={() => setRestPicker(false)} onPick={(s) => { startRest(s, 'Custom timer'); setRestPicker(false); }} />}
      {focus && active && <FocusMode value={active} onChange={saveActive} onClose={() => setFocus(false)} onRestStart={startRest} onSkipRest={() => setRest(null)} rest={rest} />}
      {finishAsk && (
        <Modal title="Finish workout?" onClose={() => setFinishAsk(false)}>
          <p className="muted">Some sets in this workout are not marked as complete.</p>
          <button className="btn primary wide" onClick={() => finish('complete')}>Complete unfinished sets</button>
          <button className="btn soft-red wide" onClick={() => finish('discard')}>Discard unfinished sets</button>
        </Modal>
      )}
      {draft && <DraftEditor draft={draft} setDraft={setDraft} />}
    </div>
  );
}

function DraftEditor({ draft, setDraft }: { draft: { kind: 'template'; value: Template } | { kind: 'past'; value: Workout }; setDraft: (d: null | typeof draft) => void }) {
  const { db, update, toast } = useNotebook();
  const save = () => {
    const v = { ...draft.value, updatedAt: Date.now() };
    if (draft.kind === 'template') update((d) => ({ ...d, templates: d.templates.some((t) => t.id === v.id) ? d.templates.map((t) => (t.id === v.id ? (v as Template) : t)) : [...d.templates, v as Template] }));
    else update((d) => ({ ...d, workouts: d.workouts.map((w) => (w.id === v.id ? (v as Workout) : w)) }));
    toast(draft.kind === 'template' ? 'Template saved' : 'Workout updated');
    setDraft(null);
  };
  const asWorkout: Workout = draft.kind === 'past' ? draft.value : { ...draft.value, startedAt: Date.now() };
  const folders = live(db.folders);
  return (
    <Modal title={draft.kind === 'template' ? 'Edit template' : 'Edit workout'} onClose={() => setDraft(null)} wide actions={<button className="btn primary sm" onClick={save}>Save</button>}>
      <input className="w-name" value={draft.value.name} onChange={(e) => setDraft({ ...draft, value: { ...draft.value, name: e.target.value } } as typeof draft)} aria-label="Name" />
      {draft.kind === 'template' && (
        <label className="field inline"><span>Folder</span><select value={draft.value.folderId || ''} onChange={(e) => setDraft({ kind: 'template', value: { ...draft.value, folderId: e.target.value || undefined } })}><option value="">No folder</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      )}
      {draft.kind === 'past' && (
        <div className="row-gap">
          <label className="field inline"><span>Start</span><input type="datetime-local" value={toLocal(draft.value.startedAt)} onChange={(e) => { const t = new Date(e.target.value).getTime(); const dur = (draft.value.finishedAt || t) - draft.value.startedAt; setDraft({ kind: 'past', value: { ...draft.value, startedAt: t, finishedAt: t + dur } }); }} /></label>
          <label className="field inline"><span>Minutes</span><input type="number" min={1} value={Math.round(((draft.value.finishedAt || draft.value.startedAt) - draft.value.startedAt) / 60000)} onChange={(e) => setDraft({ kind: 'past', value: { ...draft.value, finishedAt: draft.value.startedAt + Math.max(1, +e.target.value) * 60000 } })} /></label>
        </div>
      )}
      <textarea className="w-note" placeholder="Note" rows={1} value={draft.value.note || ''} onChange={(e) => setDraft({ ...draft, value: { ...draft.value, note: e.target.value } } as typeof draft)} />
      <WorkoutEditor value={asWorkout} mode={draft.kind} onChange={(w) => setDraft(draft.kind === 'past' ? { kind: 'past', value: w } : { kind: 'template', value: { ...draft.value, exercises: w.exercises } })} />
    </Modal>
  );
}

function toLocal(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

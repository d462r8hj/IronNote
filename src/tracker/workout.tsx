import { useEffect, useMemo, useState } from 'react';
import { fmtClock, useNotebook, useUnits } from './state';
import { live, previousSets, uid } from './store';
import { BODY_PARTS, CATEGORIES, type Category, type Exercise, type SetEntry, type SetKind, type Workout, type WorkoutExercise } from './types';

// ---------------- shared bits ----------------
export function Modal({ title, onClose, children, actions, wide }: { title: string; onClose: () => void; children: React.ReactNode; actions?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-head">
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
          <h3>{title}</h3>
          <div className="modal-actions">{actions}</div>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

const kindLabel = (k: SetKind, n: number) => (k === 'warmup' ? 'W' : k === 'drop' ? 'D' : k === 'failure' ? 'F' : String(n));
const nextKind: Record<SetKind, SetKind> = { normal: 'warmup', warmup: 'drop', drop: 'failure', failure: 'normal' };

export function fieldsFor(cat: Category): ('weight' | 'reps' | 'distance' | 'seconds')[] {
  switch (cat) {
    case 'Reps Only': return ['reps'];
    case 'Cardio': return ['distance', 'seconds'];
    case 'Duration': return ['seconds'];
    case 'Assisted Bodyweight': return ['weight', 'reps'];
    default: return ['weight', 'reps'];
  }
}

export function useSetText() {
  const u = useUnits();
  return (s?: SetEntry) => {
    if (!s) return '—';
    const parts: string[] = [];
    if (s.weight) parts.push(`${u.toDisplay(s.weight)} ${u.w} × ${s.reps ?? 0}`);
    else if (s.reps) parts.push(`${s.reps} reps`);
    if (s.distance) parts.push(`${s.distance} km`);
    if (s.seconds) parts.push(fmtClock(s.seconds));
    return (parts.join(' · ') || '—') + (s.kind === 'warmup' ? ' (W)' : '');
  };
}

// ---------------- number input that keeps partial typing ----------------
function NumIn({ value, onChange, placeholder, step = 1 }: { value?: number; onChange: (v?: number) => void; placeholder?: string; step?: number }) {
  const [txt, setTxt] = useState(value === undefined ? '' : String(value));
  useEffect(() => { setTxt(value === undefined ? '' : String(value)); }, [value]);
  return (
    <input className="num-in" inputMode="decimal" value={txt} placeholder={placeholder}
      onChange={(e) => { setTxt(e.target.value); const n = parseFloat(e.target.value.replace(',', '.')); onChange(Number.isFinite(n) ? n : undefined); }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const n = (value || 0) + (e.key === 'ArrowUp' ? step : -step);
          onChange(Math.max(0, Math.round(n * 100) / 100));
        }
      }} />
  );
}

// ---------------- the workout / template editor ----------------
export type EditorMode = 'live' | 'template' | 'past';

export function WorkoutEditor({ value, onChange, mode, onRestStart }: { value: Workout; onChange: (w: Workout) => void; mode: EditorMode; onRestStart?: (seconds: number, label: string) => void }) {
  const { db } = useNotebook();
  const u = useUnits();
  const setText = useSetText();
  const [picker, setPicker] = useState<null | { replace?: string }>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const exMap = useMemo(() => new Map(db.exercises.map((e) => [e.id, e])), [db.exercises]);

  const patchEx = (id: string, fn: (e: WorkoutExercise) => WorkoutExercise) =>
    onChange({ ...value, exercises: value.exercises.map((e) => (e.id === id ? fn(e) : e)) });
  const patchSet = (exId: string, setId: string, patch: Partial<SetEntry>) =>
    patchEx(exId, (e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) }));

  const addExercises = (ids: string[], superset: boolean) => {
    const sid = superset && ids.length > 1 ? uid() : undefined;
    const added: WorkoutExercise[] = ids.map((exerciseId) => {
      const prev = previousSets(db, exerciseId).filter((s) => s.kind !== 'warmup');
      const n = Math.max(1, Math.min(prev.length || 3, 8));
      return {
        id: uid(), exerciseId, restSeconds: db.settings.defaultRest, supersetId: sid,
        sets: Array.from({ length: n }, (_, i) => ({ id: uid(), kind: 'normal' as const, weight: mode === 'template' ? undefined : prev[i]?.weight, reps: prev[i]?.reps, done: mode === 'past' })),
      };
    });
    if (picker?.replace) {
      onChange({ ...value, exercises: value.exercises.flatMap((e) => (e.id === picker.replace ? added.slice(0, 1) : [e])) });
    } else onChange({ ...value, exercises: [...value.exercises, ...added] });
    setPicker(null);
  };

  const move = (id: string, dir: -1 | 1) => {
    const i = value.exercises.findIndex((e) => e.id === id);
    const j = i + dir;
    if (j < 0 || j >= value.exercises.length) return;
    const xs = [...value.exercises];
    [xs[i], xs[j]] = [xs[j], xs[i]];
    onChange({ ...value, exercises: xs });
  };

  return (
    <div className="editor">
      {value.exercises.map((we, idx) => {
        const ex = exMap.get(we.exerciseId);
        const fields = fieldsFor(ex?.category || 'Barbell');
        const prev = previousSets(db, we.exerciseId, mode === 'past' ? value.startedAt : Infinity);
        let n = 0;
        const ssColor = we.supersetId ? `hsl(${parseInt(we.supersetId.slice(0, 6), 16) % 360} 70% 55%)` : undefined;
        return (
          <section className="ex-block" key={we.id} style={ssColor ? { borderLeft: `3px solid ${ssColor}`, paddingLeft: 12 } : undefined}>
            <div className="ex-head">
              <h4>{ex?.name || 'Unknown exercise'}{we.supersetId && <span className="tag">Superset</span>}</h4>
              <div className="row-gap">
                <button className="chip-btn" onClick={() => setMenu(menu === we.id ? null : we.id)} aria-label="Exercise options">•••</button>
                {menu === we.id && (
                  <div className="menu" onMouseLeave={() => setMenu(null)}>
                    <button onClick={() => { patchEx(we.id, (e) => ({ ...e, note: e.note ?? '' })); setMenu(null); }}>Add note</button>
                    <button onClick={() => { const v = prompt('Rest time in seconds', String(we.restSeconds)); if (v && +v >= 0) patchEx(we.id, (e) => ({ ...e, restSeconds: +v })); setMenu(null); }}>Rest timer: {fmtClock(we.restSeconds)}</button>
                    <button onClick={() => { setPicker({ replace: we.id }); setMenu(null); }}>Replace exercise</button>
                    <button disabled={idx === 0} onClick={() => { move(we.id, -1); setMenu(null); }}>Move up</button>
                    <button disabled={idx === value.exercises.length - 1} onClick={() => { move(we.id, 1); setMenu(null); }}>Move down</button>
                    {idx > 0 && <button onClick={() => { const prevEx = value.exercises[idx - 1]; const sid = prevEx.supersetId || uid(); onChange({ ...value, exercises: value.exercises.map((e) => (e.id === we.id || e.id === prevEx.id ? { ...e, supersetId: we.supersetId ? undefined : sid } : e)) }); setMenu(null); }}>{we.supersetId ? 'Remove from superset' : 'Superset with previous'}</button>}
                    <button className="danger" onClick={() => { onChange({ ...value, exercises: value.exercises.filter((e) => e.id !== we.id) }); setMenu(null); }}>Remove exercise</button>
                  </div>
                )}
              </div>
            </div>
            {we.note !== undefined && (
              <input className="ex-note" placeholder="Note for this exercise" value={we.note} onChange={(e) => patchEx(we.id, (x) => ({ ...x, note: e.target.value }))} />
            )}
            <div className={'set-grid cols-' + fields.length}>
              <span className="th">Set</span><span className="th">Previous</span>
              {fields.map((f) => <span className="th" key={f}>{f === 'weight' ? (ex?.category === 'Assisted Bodyweight' ? `−${u.w}` : u.w) : f === 'reps' ? 'Reps' : f === 'distance' ? 'km' : 'Time (s)'}</span>)}
              <span className="th">{mode === 'template' ? '' : '✓'}</span>
              {we.sets.map((s, si) => {
                if (s.kind !== 'warmup') n++;
                const p = prev.filter((x) => x.kind === s.kind)[s.kind === 'warmup' ? we.sets.slice(0, si).filter((x) => x.kind === 'warmup').length : n - 1];
                return (
                  <div className={'set-row' + (s.done && mode === 'live' ? ' done' : '')} key={s.id} style={{ display: 'contents' }}>
                    <button className={'set-no k-' + s.kind} title="Click to change set type (W warm-up, D drop, F failure)" onClick={() => patchSet(we.id, s.id, { kind: nextKind[s.kind] })}>{kindLabel(s.kind, n)}</button>
                    <button className="prev" title="Copy previous" onClick={() => p && patchSet(we.id, s.id, { weight: p.weight, reps: p.reps, distance: p.distance, seconds: p.seconds })}>{p ? setText(p) : '—'}</button>
                    {fields.map((f) => (
                      <NumIn key={f} step={f === 'weight' ? 2.5 : 1}
                        value={f === 'weight' ? u.toDisplay(s.weight) : (s[f] as number | undefined)}
                        placeholder={f === 'weight' ? String(u.toDisplay(p?.weight) ?? '') : p ? String(p[f] ?? '') : ''}
                        onChange={(v) => patchSet(we.id, s.id, { [f]: f === 'weight' ? u.fromDisplay(v) : v })} />
                    ))}
                    <span className="set-actions">
                      {mode !== 'template' && (
                        <button className={'check' + (s.done ? ' on' : '')} aria-label="Complete set" onClick={() => {
                          const done = !s.done;
                          const fill: Partial<SetEntry> = { done };
                          if (done && p) { if (s.weight === undefined && p.weight) fill.weight = p.weight; if (s.reps === undefined && p.reps) fill.reps = p.reps; }
                          patchSet(we.id, s.id, fill);
                          if (done && mode === 'live' && onRestStart && we.restSeconds > 0) onRestStart(we.restSeconds, ex?.name || '');
                        }}>✓</button>
                      )}
                      <button className="del" aria-label="Delete set" onClick={() => patchEx(we.id, (e) => ({ ...e, sets: e.sets.filter((x) => x.id !== s.id) }))}>−</button>
                    </span>
                    {mode === 'live' && s.done && we.restSeconds > 0 && si < we.sets.length - 1 && <div className="rest-line"><span>{fmtClock(we.restSeconds)}</span></div>}
                  </div>
                );
              })}
            </div>
            <button className="add-set" onClick={() => patchEx(we.id, (e) => {
              const last = e.sets[e.sets.length - 1];
              return { ...e, sets: [...e.sets, { id: uid(), kind: 'normal', weight: last?.weight, reps: last?.reps, done: mode === 'past' }] };
            })}>+ Add set ({fmtClock(we.restSeconds)})</button>
          </section>
        );
      })}
      <button className="btn soft-blue wide" onClick={() => setPicker({})}>Add exercises</button>
      {picker && <ExercisePicker single={!!picker.replace} onClose={() => setPicker(null)} onPick={addExercises} />}
    </div>
  );
}

// ---------------- exercise picker ----------------
export function useExerciseFilter(list: Exercise[]) {
  const { db } = useNotebook();
  const [q, setQ] = useState('');
  const [part, setPart] = useState('');
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState<'name' | 'frequency' | 'recent'>('name');
  const stats = useMemo(() => {
    const m = new Map<string, { n: number; last: number }>();
    for (const w of live(db.workouts)) for (const e of w.exercises) {
      const s = m.get(e.exerciseId) || { n: 0, last: 0 };
      s.n++; s.last = Math.max(s.last, w.startedAt); m.set(e.exerciseId, s);
    }
    return m;
  }, [db.workouts]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const xs = live(list).filter((e) => (!needle || e.name.toLowerCase().includes(needle)) && (!part || e.bodyPart === part) && (!cat || e.category === cat));
    if (sort === 'name') xs.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'frequency') xs.sort((a, b) => (stats.get(b.id)?.n || 0) - (stats.get(a.id)?.n || 0));
    if (sort === 'recent') xs.sort((a, b) => (stats.get(b.id)?.last || 0) - (stats.get(a.id)?.last || 0));
    return xs;
  }, [list, q, part, cat, sort, stats]);
  const controls = (
    <div className="filters">
      <input className="search" placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <select value={part} onChange={(e) => setPart(e.target.value)}><option value="">Any body part</option>{BODY_PARTS.map((b) => <option key={b}>{b}</option>)}</select>
      <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Any category</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort"><option value="name">Name</option><option value="frequency">Frequency</option><option value="recent">Last performed</option></select>
    </div>
  );
  return { filtered, controls, stats };
}

export function ExIcon({ ex }: { ex?: Exercise }) {
  const letter = (ex?.name || '?').replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase();
  const hue = [...(ex?.bodyPart || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0) * 37 % 360;
  return <span className="ex-icon" style={{ background: `hsl(${hue} 45% 32%)` }}>{letter}</span>;
}

export function ExercisePicker({ onPick, onClose, single }: { onPick: (ids: string[], superset: boolean) => void; onClose: () => void; single?: boolean }) {
  const { db, update } = useNotebook();
  const { filtered, controls } = useExerciseFilter(db.exercises);
  const [sel, setSel] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const toggle = (id: string) => (single ? onPick([id], false) : setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])));
  return (
    <Modal title="Add exercises" onClose={onClose} wide actions={<>
      <button className="link-btn" onClick={() => setCreating(true)}>New</button>
      {!single && <button className="link-btn" disabled={sel.length < 2} onClick={() => onPick(sel, true)}>Superset</button>}
      {!single && <button className="btn primary sm" disabled={!sel.length} onClick={() => onPick(sel, false)}>Add{sel.length ? ` (${sel.length})` : ''}</button>}
    </>}>
      {controls}
      <div className="ex-list">
        {filtered.map((e) => (
          <button key={e.id} className={'ex-item' + (sel.includes(e.id) ? ' sel' : '')} onClick={() => toggle(e.id)}>
            <ExIcon ex={e} /><span><b>{e.name}</b><small>{e.bodyPart} · {e.category}</small></span>{sel.includes(e.id) && <span className="tick-mark">✓</span>}
          </button>
        ))}
        {!filtered.length && <p className="muted pad">No exercise matches. Create it with “New”.</p>}
      </div>
      {creating && <NewExercise onClose={() => setCreating(false)} onCreated={(ex) => { update((d) => ({ ...d, exercises: [...d.exercises, ex] })); setCreating(false); setSel((s) => [...s, ex.id]); }} />}
    </Modal>
  );
}

export function NewExercise({ onClose, onCreated, initial }: { onClose: () => void; onCreated: (e: Exercise) => void; initial?: Exercise }) {
  const [name, setName] = useState(initial?.name || '');
  const [bodyPart, setBodyPart] = useState(initial?.bodyPart || 'Chest');
  const [category, setCategory] = useState<Category>(initial?.category || 'Barbell');
  const [instructions, setInstructions] = useState(initial?.instructions || '');
  const save = () => name.trim() && onCreated({ id: initial?.id || 'ex-c-' + uid(), name: name.trim(), bodyPart, category, instructions: instructions || undefined, custom: true, updatedAt: Date.now() });
  return (
    <Modal title={initial ? 'Edit exercise' : 'Create a new exercise'} onClose={onClose} actions={<button className="btn primary sm" disabled={!name.trim()} onClick={save}>Save</button>}>
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a name" autoFocus /></label>
      <div className="field"><span>Body part</span><div className="chips">{BODY_PARTS.map((b) => <button key={b} className={'chip' + (b === bodyPart ? ' on' : '')} onClick={() => setBodyPart(b)}>{b}</button>)}</div></div>
      <label className="field"><span>Category</span><select value={category} onChange={(e) => setCategory(e.target.value as Category)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="field"><span>Instructions (optional)</span><textarea rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></label>
    </Modal>
  );
}

// ---------------- rest timer ----------------
export function RestTimer({ end, total, label, onAdjust, onSkip }: { end: number; total: number; label: string; onAdjust: (d: number) => void; onSkip: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  const left = Math.max(0, (end - now) / 1000);
  const r = 46, c = 2 * Math.PI * r;
  return (
    <div className="rest-pop" role="timer">
      <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r={r} className="ring-bg" /><circle cx="50" cy="50" r={r} className="ring" strokeDasharray={c} strokeDashoffset={c * (1 - left / Math.max(1, total))} /></svg>
      <div className="rest-info"><small>Rest · {label}</small><b>{fmtClock(left)}</b></div>
      <div className="row-gap"><button className="chip-btn" onClick={() => onAdjust(-15)}>−15</button><button className="chip-btn" onClick={() => onAdjust(15)}>+15</button><button className="chip-btn" onClick={onSkip}>Skip</button></div>
    </div>
  );
}

export function RestPicker({ onPick, onClose }: { onPick: (s: number) => void; onClose: () => void }) {
  const [custom, setCustom] = useState('');
  return (
    <Modal title="Rest timer" onClose={onClose}>
      <p className="muted">Choose a duration below or set your own.</p>
      <div className="rest-choices">{[30, 60, 90, 120, 180, 240].map((s) => <button key={s} className="rest-choice" onClick={() => onPick(s)}>{fmtClock(s)}</button>)}</div>
      <div className="row-gap" style={{ marginTop: 16 }}>
        <input className="search" placeholder="Seconds" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button className="btn soft" disabled={!(+custom > 0)} onClick={() => onPick(+custom)}>Start custom timer</button>
      </div>
    </Modal>
  );
}

// ---------------- focus mode (watch-style, one set at a time) ----------------
export function FocusMode({ value, onChange, onClose, onRestStart, onSkipRest, rest }: { value: Workout; onChange: (w: Workout) => void; onClose: () => void; onRestStart: (s: number, l: string) => void; onSkipRest: () => void; rest: { end: number; label: string } | null }) {
  const { db } = useNotebook();
  const u = useUnits();
  const setText = useSetText();
  const flat = value.exercises.flatMap((e) => e.sets.map((s, i) => ({ e, s, i })));
  const firstOpen = flat.findIndex((x) => !x.s.done);
  const [pos, setPos] = useState(firstOpen < 0 ? Math.max(0, flat.length - 1) : firstOpen);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const cur = flat[Math.min(pos, flat.length - 1)];
  const ex = cur ? db.exercises.find((x) => x.id === cur.e.exerciseId) : undefined;
  const next = flat[pos + 1];
  const step = db.settings.weightUnit === 'lb' ? 5 : 2.5;
  const patch = (p: Partial<SetEntry>) => cur && onChange({ ...value, exercises: value.exercises.map((e) => (e.id === cur.e.id ? { ...e, sets: e.sets.map((s) => (s.id === cur.s.id ? { ...s, ...p } : s)) } : e)) });
  const complete = () => {
    if (!cur) return;
    patch({ done: true, weight: cur.s.weight ?? 0, reps: cur.s.reps ?? 0 });
    if (cur.e.restSeconds) onRestStart(cur.e.restSeconds, ex?.name || '');
    setPos((p) => Math.min(p + 1, flat.length - 1));
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 1));
      if (e.key === 'ArrowRight') setPos((p) => Math.min(flat.length - 1, p + 1));
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (rest && rest.end > Date.now()) onSkipRest(); else complete(); }
      if (e.key === '+' || e.key === '=') patch({ weight: Math.max(0, (cur?.s.weight || 0) + u.fromDisplay(step)!) });
      if (e.key === '-') patch({ weight: Math.max(0, (cur?.s.weight || 0) - u.fromDisplay(step)!) });
      if (e.key === 'ArrowUp') { e.preventDefault(); patch({ reps: (cur?.s.reps || 0) + 1 }); }
      if (e.key === 'ArrowDown') { e.preventDefault(); patch({ reps: Math.max(0, (cur?.s.reps || 0) - 1) }); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const resting = rest && rest.end > now;
  const setNo = cur ? cur.e.sets.filter((s) => s.kind !== 'warmup').indexOf(cur.s) + 1 : 0;
  const totalSets = cur ? cur.e.sets.filter((s) => s.kind !== 'warmup').length : 0;
  return (
    <div className={'focus' + (resting ? ' resting' : cur?.s.done ? ' done' : '')}>
      <div className="focus-card">
        <div className="focus-top">
          <button className="round-btn" onClick={onClose} aria-label="Close focus mode">✕</button>
          <div className="focus-clock"><b>{new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b><span>{resting ? fmtClock((rest!.end - now) / 1000) : fmtClock((now - value.startedAt) / 1000)}</span></div>
        </div>
        {!cur ? <p className="muted">Add exercises to this workout first.</p> : resting ? (
          <>
            <div className="focus-title"><span>{rest!.label}</span><span>Rest</span></div>
            <div className="focus-big">{fmtClock((rest!.end - now) / 1000)}</div>
            <p className="focus-next">Next: {ex?.name} · set {setNo || 'W'}</p>
          </>
        ) : (
          <>
            <div className="focus-title"><span>{ex?.name}</span><span className={cur.s.kind === 'warmup' ? 'warm' : ''}>{cur.s.kind === 'warmup' ? 'W' : `${setNo}/${totalSets}`}</span></div>
            <div className="stepper"><button onClick={() => patch({ weight: Math.max(0, (cur.s.weight || 0) - u.fromDisplay(step)!) })}>−</button><b>{u.toDisplay(cur.s.weight) ?? 0}</b><small>{u.w.toUpperCase()}</small><button onClick={() => patch({ weight: (cur.s.weight || 0) + u.fromDisplay(step)! })}>+</button></div>
            <div className="stepper"><button onClick={() => patch({ reps: Math.max(0, (cur.s.reps || 0) - 1) })}>−</button><b>{cur.s.reps ?? 0}</b><small>REPS</small><button onClick={() => patch({ reps: (cur.s.reps || 0) + 1 })}>+</button></div>
            <p className="focus-next"><span>Next:</span><span>{next ? (next.e.id === cur.e.id ? setText(next.s.weight || next.s.reps ? next.s : undefined) : db.exercises.find((x) => x.id === next.e.exerciseId)?.name) : 'Finish'}</span></p>
          </>
        )}
        <div className="focus-nav">
          <button onClick={() => setPos((p) => Math.max(0, p - 1))} aria-label="Previous set">‹</button>
          <button onClick={() => setPos((p) => Math.min(flat.length - 1, p + 1))} aria-label="Next set">›</button>
          {resting ? <button className="skip" onClick={onSkipRest} aria-label="Skip rest">Skip</button> : <button className="go" onClick={complete} aria-label="Complete set">✓</button>}
        </div>
        <p className="focus-keys">Keys: ← → move · + − weight · ↑ ↓ reps · Enter complete / skip rest · Esc close</p>
      </div>
    </div>
  );
}

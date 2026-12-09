// Ironnote sync service.
//
// Receives the notebook from Ironnote apps (POST /api/sync), merges it with
// what it already has (newest change per record wins), sends the merged
// notebook back, and mirrors everything into plain SQL tables in MariaDB /
// MySQL so you can run your own analytics (Grafana, Metabase, SQL...).
//
// Without DB_HOST it stores the notebook in ./data/ironnote.json instead.
//
// Environment:
//   PORT=8787  SYNC_TOKEN=<secret>  CORS_ORIGIN=*  DATA_DIR=./data (file mode)
//   DB_HOST DB_PORT=3306 DB_USER DB_PASSWORD DB_NAME=ironnote
import http from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 8787);
const TOKEN = process.env.SYNC_TOKEN || '';
const CORS = process.env.CORS_ORIGIN || '*';
const MAX_BODY = 50 * 1024 * 1024;

if (!TOKEN) {
  console.error('Set SYNC_TOKEN to a long random secret before starting the sync service.');
  process.exit(1);
}

// ---------------- merge (same rules as the app) ----------------
function mergeList(a = [], b = []) {
  const m = new Map();
  for (const r of a) m.set(r.id, r);
  for (const r of b) {
    const cur = m.get(r.id);
    if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) m.set(r.id, r);
  }
  return [...m.values()];
}
function mergeDb(mine, other) {
  if (!mine) return other;
  const theirs = (other.settingsUpdatedAt || 0) > (mine.settingsUpdatedAt || 0);
  return {
    ...mine,
    exercises: mergeList(mine.exercises, other.exercises),
    workouts: mergeList(mine.workouts, other.workouts),
    templates: mergeList(mine.templates, other.templates),
    folders: mergeList(mine.folders, other.folders),
    measurements: mergeList(mine.measurements, other.measurements),
    settings: theirs ? other.settings : mine.settings,
    settingsUpdatedAt: Math.max(mine.settingsUpdatedAt || 0, other.settingsUpdatedAt || 0),
  };
}

// ---------------- storage: MariaDB / MySQL ----------------
const SCHEMA = await readFile(resolve(here, 'schema.sql'), 'utf8');
let pool = null;

async function sqlStore() {
  const mariadb = await import('mariadb');
  pool = mariadb.createPool({
    host: process.env.DB_HOST, port: +(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME || 'ironnote', connectionLimit: 4,
    multipleStatements: true, bigIntAsNumber: true,
  });
  // wait for the database to come up (docker compose start order)
  for (let i = 0; ; i++) {
    try { const c = await pool.getConnection(); await c.query(SCHEMA); c.release(); break; }
    catch (e) { if (i > 30) throw e; console.log('Waiting for database…', e.code || e.message); await new Promise((r) => setTimeout(r, 2000)); }
  }
  const ts = (ms) => (ms ? new Date(ms) : null);
  return {
    name: 'mariadb',
    async load() {
      const rows = await pool.query('SELECT doc FROM ironnote_state WHERE id = 1');
      return rows.length ? JSON.parse(rows[0].doc) : null;
    },
    async save(doc, previous) {
      const prevW = new Map((previous?.workouts || []).map((w) => [w.id, w.updatedAt || 0]));
      const prevE = new Map((previous?.exercises || []).map((e) => [e.id, e.updatedAt || 0]));
      const prevM = new Map((previous?.measurements || []).map((m) => [m.id, m.updatedAt || 0]));
      const c = await pool.getConnection();
      try {
        await c.beginTransaction();
        await c.query('REPLACE INTO ironnote_state (id, doc, updated_at) VALUES (1, ?, NOW())', [JSON.stringify(doc)]);
        const full = !previous;
        for (const e of doc.exercises) {
          if (!full && prevE.get(e.id) === (e.updatedAt || 0)) continue;
          if (e.deleted) { await c.query('DELETE FROM exercises WHERE id = ?', [e.id]); continue; }
          await c.query('REPLACE INTO exercises (id, name, body_part, category, is_custom) VALUES (?, ?, ?, ?, ?)', [e.id, e.name, e.bodyPart, e.category, e.custom ? 1 : 0]);
        }
        for (const w of doc.workouts) {
          if (!full && prevW.get(w.id) === (w.updatedAt || 0)) continue;
          await c.query('DELETE FROM workout_sets WHERE workout_id = ?', [w.id]);
          await c.query('DELETE FROM workouts WHERE id = ?', [w.id]);
          if (w.deleted || !w.finishedAt) continue; // only finished workouts are analytics data
          let volume = 0;
          const sets = [];
          w.exercises.forEach((we, ei) => {
            let n = 0;
            we.sets.forEach((s, si) => {
              if (!s.done) return;
              if (s.kind !== 'warmup') n++;
              if (s.kind !== 'warmup') volume += (s.weight || 0) * (s.reps || 0);
              sets.push([s.id, w.id, we.exerciseId, ei + 1, si + 1, s.kind === 'warmup' ? null : n, s.kind, s.weight ?? null, s.reps ?? null, s.distance ?? null, s.seconds ?? null, s.rpe ?? null, we.note || null, ts(w.startedAt)]);
            });
          });
          await c.query('INSERT INTO workouts (id, name, started_at, finished_at, duration_s, note, template_id, volume_kg) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [w.id, w.name, ts(w.startedAt), ts(w.finishedAt), Math.round((w.finishedAt - w.startedAt) / 1000), w.note || null, w.templateId || null, volume]);
          if (sets.length) {
            await c.batch('INSERT INTO workout_sets (id, workout_id, exercise_id, exercise_order, set_order, set_number, kind, weight_kg, reps, distance_km, seconds, rpe, note, performed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', sets);
          }
        }
        for (const m of doc.measurements) {
          if (!full && prevM.get(m.id) === (m.updatedAt || 0)) continue;
          if (m.deleted) { await c.query('DELETE FROM measurements WHERE id = ?', [m.id]); continue; }
          await c.query('REPLACE INTO measurements (id, measure, value, measured_at) VALUES (?, ?, ?, ?)', [m.id, m.key, m.value, ts(m.at)]);
        }
        await c.commit();
      } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    },
    async count() { const r = await pool.query('SELECT COUNT(*) AS n FROM workouts'); return Number(r[0].n); },
  };
}

// ---------------- storage: JSON file fallback ----------------
function fileStore() {
  const file = resolve(process.env.DATA_DIR || resolve(here, 'data'), 'ironnote.json');
  return {
    name: 'json file',
    async load() { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } },
    async save(doc) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file + '.tmp', JSON.stringify(doc));
      await rename(file + '.tmp', file);
    },
    async count() { const d = await this.load(); return (d?.workouts || []).filter((w) => !w.deleted && w.finishedAt).length; },
  };
}

const store = process.env.DB_HOST ? await sqlStore() : fileStore();

// ---------------- HTTP ----------------
let queue = Promise.resolve(); // serialise syncs so merges never interleave
const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': CORS, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});
  const auth = req.headers.authorization || '';
  if (auth !== `Bearer ${TOKEN}`) return json(res, 401, { error: 'Wrong or missing access token' });
  try {
    if (req.method === 'GET' && req.url === '/api/health') return json(res, 200, { ok: true, storage: store.name, workouts: await store.count() });
    if (req.method === 'GET' && req.url === '/api/notebook') return json(res, 200, (await store.load()) || {});
    if (req.method === 'POST' && req.url === '/api/sync') {
      let size = 0;
      const chunks = [];
      for await (const ch of req) { size += ch.length; if (size > MAX_BODY) return json(res, 413, { error: 'Too large' }); chunks.push(ch); }
      const incoming = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (incoming.format !== 'ironnote') return json(res, 400, { error: 'Not an Ironnote notebook' });
      const result = await (queue = queue.then(async () => {
        const previous = await store.load();
        const merged = mergeDb(previous, incoming);
        await store.save(merged, previous);
        return merged;
      }).catch((e) => { throw e; }));
      return json(res, 200, result);
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e) {
    queue = Promise.resolve();
    console.error(e);
    return json(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, () => console.log(`Ironnote sync service on :${PORT} · storage: ${store.name}`));

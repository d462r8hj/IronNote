// End-to-end test of the Ironnote desktop app.
//
// Opens the real app (same preload and file bridge as the shipped app) with a
// fresh, empty notebook in a hidden window, drives it like a person would,
// checks the results, saves screenshots and exits.
//
//   cd desktop && npm test        (after `npm run build` in the repository root)
//
// Screenshots and the sync folder go to $IRONNOTE_E2E_OUT or a temp folder.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { registerIpc } = require('../ipc.cjs');

const OUT = process.env.IRONNOTE_E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'ironnote-e2e-'));
const SYNC_DIR = path.join(OUT, 'sync-folder');
const SERVER_DIR = path.join(OUT, 'server-data');
const PROFILE = path.join(OUT, 'profile');
for (const d of [SYNC_DIR, SERVER_DIR, PROFILE]) fs.mkdirSync(d, { recursive: true });
app.setPath('userData', PROFILE);

const PORT = 18000 + Math.floor(Math.random() * 1000);
const TOKEN = 'e2e-secret-token';
const results = [];
let win;
let server;

registerIpc({ pickFolder: async () => SYNC_DIR });

// ---------- helpers running inside the page ----------
const HELPERS = `
window.__t = {
  q: (s) => document.querySelector(s),
  qa: (s) => [...document.querySelectorAll(s)],
  byText: (s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t)),
  type(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(v));
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  },
  key(k, opts = {}) { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...opts })); },
  wait(fn, ms = 6000) {
    return new Promise((res, rej) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        let r; try { r = fn(); } catch (e) { r = null; }
        if (r) { clearInterval(iv); res(r); }
        else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error('timed out waiting: ' + fn.toString().slice(0, 120))); }
      }, 50);
    });
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  tab(name) { __t.byText('.side-item', name).click(); },
};
window.confirm = () => true;
window.__promptAnswers = [];
window.prompt = () => window.__promptAnswers.shift() ?? null;
true;
`;

const run = (code) => win.webContents.executeJavaScript(`(async () => { const t = window.__t; ${code} })()`);

async function shot(name) {
  await new Promise((r) => setTimeout(r, 250));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
}

async function step(name, code, check) {
  try {
    const value = await run(code);
    if (check) await check(value);
    results.push({ name, ok: true, value });
    console.log('  ✓', name, value !== undefined ? '→ ' + JSON.stringify(value).slice(0, 140) : '');
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log('  ✗', name, '—', e.message);
    await shot('FAIL-' + name.replace(/[^a-z0-9]+/gi, '-')).catch(() => {});
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

async function load(width = 1320, height = 860) {
  const old = win;
  win = new BrowserWindow({
    width, height, show: false, paintWhenInitiallyHidden: true, backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) console.log('    [page error]', message); });
  if (old) old.destroy(); // replace the window without quitting the app
  await win.loadFile(path.join(__dirname, '..', 'web', 'app', 'index.html'));
  await win.webContents.executeJavaScript(HELPERS);
  await run(`await t.wait(() => t.q('.sidebar'));`);
}

async function main() {
  server = spawn(process.execPath.includes('Electron') ? 'node' : process.execPath, [path.join(__dirname, '..', '..', 'server', 'server.mjs')], {
    env: { ...process.env, PORT: String(PORT), SYNC_TOKEN: TOKEN, DATA_DIR: SERVER_DIR, DB_HOST: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => process.stdout.write('    [sync service] ' + d));
  server.stderr.on('data', (d) => process.stdout.write('    [sync service] ' + d));

  console.log('Ironnote end-to-end test · output in', OUT);
  await load();

  await step('opens on the Start workout page with three starter templates', `
    await t.wait(() => t.byText('h1', 'Start workout'));
    return t.qa('.tpl').map((e) => e.querySelector('b').textContent);
  `, (v) => expect(v.length === 3, 'expected 3 templates'));
  await shot('01-start');

  await step('starts an empty workout', `
    t.byText('button', 'Start an empty workout').click();
    await t.wait(() => t.q('.panel'));
    return t.q('.w-name').value;
  `, (v) => expect(/Workout/.test(v), 'workout name missing'));

  await step('adds Bench Press via the exercise picker (search + select)', `
    t.byText('.panel button', 'Add exercises').click();
    const search = await t.wait(() => t.q('.modal .search'));
    t.type(search, 'bench press (barbell)');
    const item = await t.wait(() => t.byText('.modal .ex-item', 'Bench Press (Barbell)'));
    item.click();
    await t.wait(() => t.byText('.modal button', 'Add (1)')).then((b) => b.click());
    await t.wait(() => !t.q('.modal'));
    return t.qa('.panel .ex-block h4').map((h) => h.textContent);
  `, (v) => expect(v.some((x) => x.startsWith('Bench Press')), 'exercise not added'));

  await step('logs 3 sets (weight + reps) and completes them; rest timer starts', `
    const inputs = t.qa('.panel .num-in');
    const vals = [60, 8, 70, 6, 80, 5];
    inputs.slice(0, 6).forEach((el, i) => t.type(el, vals[i]));
    await t.sleep(100);
    for (const b of t.qa('.panel .check')) { b.click(); await t.sleep(60); }
    await t.wait(() => t.q('.rest-pop'));
    return { done: t.qa('.panel .check.on').length, rest: t.q('.rest-info b').textContent };
  `, (v) => expect(v.done === 3, 'expected 3 completed sets'));
  await shot('02-logging');

  await step('marks the first set as a warm-up by clicking its number', `
    t.q('.panel .set-no').click();
    await t.sleep(50);
    return t.q('.panel .set-no').textContent;
  `, (v) => expect(v === 'W', 'set type did not change'));

  await step('adds a 4th set and removes it again', `
    t.byText('.panel .add-set', '+ Add set').click();
    await t.sleep(50);
    const n1 = t.qa('.panel .set-no').length;
    t.qa('.panel .del').at(-1).click();
    await t.sleep(50);
    return [n1, t.qa('.panel .set-no').length];
  `, (v) => expect(v[0] === 4 && v[1] === 3, 'add/remove set failed'));

  await step('focus mode: rest screen, then current set with working +/− keys', `
    t.byText('.panel button', 'Focus').click();
    await t.wait(() => t.q('.focus.resting'));
    t.q('.focus-nav .skip').click();
    await t.wait(() => t.q('.stepper b'));
    await t.wait(() => t.q('.focus'));
    const before = t.q('.stepper b').textContent;
    t.key('+'); await t.sleep(60);
    const after = t.q('.stepper b').textContent;
    t.key('ArrowLeft'); await t.sleep(60);
    return { title: t.q('.focus-title span').textContent, before, after };
  `, (v) => expect(parseFloat(v.after) > parseFloat(v.before), 'weight did not go up with +'));
  await shot('03-focus');
  await run(`t.key('Escape'); await t.sleep(60); t.q('.rest-pop') && t.byText('.rest-pop button', 'Skip').click();`);

  await step('finishes the workout and shows it in History', `
    t.byText('.panel button', 'Finish').click();
    await t.wait(() => t.byText('h1', 'History'));
    const card = await t.wait(() => t.q('.w-card'));
    return card.textContent;
  `, (v) => expect(/Bench Press/.test(v) && /kg/.test(v), 'history card missing'));
  await shot('04-history');

  await step('starts the "Push" template, shows previous numbers, then cancels it', `
    t.tab('Workout');
    const card = await t.wait(() => t.byText('.tpl', 'Push'));
    card.click();
    await t.wait(() => t.byText('.modal button', 'Start workout')).then((b) => b.click());
    await t.wait(() => t.q('.panel'));
    const names = t.qa('.panel .ex-block h4').map((h) => h.textContent);
    const prev = t.qa('.panel .prev').map((p) => p.textContent).filter((x) => x !== '—');
    t.byText('.panel button', 'Cancel workout').click();
    await t.wait(() => !t.q('.panel'));
    return { names, prev };
  `, (v) => expect(v.names.length === 4 && v.prev.length >= 2, 'template start / previous column failed'));

  await step('creates a template with the template editor', `
    t.byText('button', '+ Template').click();
    const name = await t.wait(() => t.q('.modal .w-name'));
    t.type(name, 'E2E Upper');
    t.byText('.modal button', 'Add exercises').click();
    const s = await t.wait(() => t.qa('.modal .search').at(-1));
    t.type(s, 'pull up');
    (await t.wait(() => t.qa('.modal .ex-item').find((e) => e.textContent.includes('Pull Up') && !e.textContent.includes('Assisted')))).click();
    (await t.wait(() => t.byText('.modal button', 'Add (1)'))).click();
    await t.sleep(100);
    t.byText('.modal button', 'Save').click();
    await t.wait(() => t.byText('.tpl', 'E2E Upper'));
    return t.qa('.tpl').length;
  `, (v) => expect(v === 4, 'template not saved'));

  await step('Exercises: search, open detail, Records tab shows estimated 1RM', `
    t.tab('Exercises');
    const s = await t.wait(() => t.q('.filters .search'));
    t.type(s, 'Bench Press (Barbell)');
    (await t.wait(() => t.byText('.page-list .ex-item', 'Bench Press (Barbell)'))).click();
    await t.wait(() => t.q('.modal .seg'));
    t.byText('.modal .seg button', 'Records').click();
    await t.sleep(80);
    return t.q('.records').textContent;
  `, (v) => expect(/kg/.test(v), 'records missing'));
  await run(`t.byText('.modal .seg button', 'Charts').click();`);
  await shot('05-exercise-charts');
  await run(`t.q('.modal .icon-btn').click();`);

  await step('Measure: logs body weight 82.5 kg', `
    t.tab('Measure');
    const plus = await t.wait(() => t.q('button[aria-label="Log Body weight"]'));
    plus.click();
    const input = await t.wait(() => t.q('.modal input'));
    t.type(input, '82.5');
    t.byText('.modal button', 'Save').click();
    await t.wait(() => !t.q('.modal'));
    return t.q('.m-row').textContent;
  `, (v) => expect(/82\.5/.test(v), 'measurement not shown'));

  await step('Profile dashboard counts the workout', `
    t.tab('Profile');
    await t.wait(() => t.q('.profile-card'));
    return t.q('.profile-card .muted').textContent;
  `, (v) => expect(/^1 workouts/.test(v), 'dashboard count wrong'));
  await shot('06-profile');

  await step('Folder sync: writes ironnote.json + CSV files into the chosen folder', `
    t.tab('Settings');
    (await t.wait(() => t.byText('button', 'Choose a sync folder'))).click();
    await t.wait(() => t.byText('p', 'last sync') && !t.byText('p', 'last sync never'), 8000);
    return true;
  `, () => {
    const files = fs.readdirSync(SYNC_DIR).sort();
    expect(['exercises.csv', 'ironnote.json', 'measurements.csv', 'workouts.csv'].every((f) => files.includes(f)), 'files missing: ' + files);
    const csv = fs.readFileSync(path.join(SYNC_DIR, 'workouts.csv'), 'utf8');
    expect(/Bench Press \(Barbell\)/.test(csv) && csv.trim().split('\n').length === 4, 'workouts.csv content wrong');
  });

  await step('Folder sync: merges a workout written by "another computer"', `
    return true;
  `, async () => {
    const doc = JSON.parse(fs.readFileSync(path.join(SYNC_DIR, 'ironnote.json'), 'utf8'));
    const now = Date.now();
    doc.workouts.push({ id: 'other-pc-1', name: 'Logged on the Linux laptop', startedAt: now - 86400000, finishedAt: now - 86400000 + 3600000, updatedAt: now,
      exercises: [{ id: 'x1', exerciseId: 'ex-squat-barbell', restSeconds: 120, sets: [{ id: 's1', kind: 'normal', weight: 100, reps: 5, done: true }] }] });
    fs.writeFileSync(path.join(SYNC_DIR, 'ironnote.json'), JSON.stringify(doc));
    await run(`
      (await t.wait(() => t.byText('button', 'Sync now'))).click();
      await t.sleep(1200);
      t.tab('History');
      await t.wait(() => t.byText('.w-card', 'Logged on the Linux laptop'), 8000);
    `);
  });

  await step('Database sync service: test connection, turn on, data arrives on the server', `
    t.tab('Settings');
    const addr = await t.wait(() => t.byText('.field', 'Service address').querySelector('input'));
    t.type(addr, 'http://127.0.0.1:${PORT}');
    t.type(t.byText('.field', 'Access token').querySelector('input'), '${TOKEN}');
    t.byText('button', 'Test connection').click();
    const msg = await t.wait(() => t.byText('p', 'Connected'), 8000);
    t.byText('button', 'Turn on automatic sync').click();
    await t.wait(() => t.byText('p', 'Connected to'), 8000);
    await t.sleep(1500);
    return msg.textContent;
  `, () => {
    const file = path.join(SERVER_DIR, 'ironnote.json');
    expect(fs.existsSync(file), 'server stored nothing');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(doc.workouts.filter((w) => w.finishedAt && !w.deleted).length === 2, 'server has wrong workout count');
  });
  await shot('07-settings-sync');

  await step('CSV import: brings in a per-set export from another tracker', `
    const csv = 'Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE\\n' +
      '2026-11-02 18:00:00;Old Leg Day;55m;Squat (Barbell);W;40;8;;;;;\\n' +
      '2026-11-02 18:00:00;Old Leg Day;55m;Squat (Barbell);1;90;5;;;;;8\\n' +
      '2026-11-02 18:00:00;Old Leg Day;55m;Zercher Squat;1;70;6;;;;;\\n';
    const input = t.q('input[type=file][accept=".csv,text/csv"]');
    const dt = new DataTransfer();
    dt.items.add(new File([csv], 'export.csv', { type: 'text/csv' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const toast = await t.wait(() => t.byText('.toast', 'Imported'));
    t.tab('History');
    await t.wait(() => t.byText('.w-card', 'Old Leg Day'));
    return toast.textContent;
  `, (v) => expect(/Imported 1 workouts/.test(v), 'import failed'));

  await step('switches to the light theme', `
    t.tab('Settings');
    const sel = await t.wait(() => t.byText('.form-grid label', 'Theme').querySelector('select'));
    t.type(sel, 'light');
    await t.sleep(80);
    return document.documentElement.dataset.theme;
  `, (v) => expect(v === 'light', 'theme not applied'));
  await run(`t.tab('History');`);
  await shot('08-light-history');

  await step('everything survives a restart (saved on this computer)', `return true;`, async () => {
    await load();
    const v = await run(`t.tab('History'); await t.wait(() => t.qa('.w-card').length >= 3); return t.qa('.w-card').length;`);
    expect(v === 3, 'expected 3 workouts after reload, got ' + v);
  });

  // phone-sized window = the iPhone layout (same web code as the iPhone app)
  await step('phone layout: bottom tab bar and a full-screen workout', `return true;`, async () => {
    await load(390, 844);
    await run(`
      await t.wait(() => t.byText('h1', 'Start workout'));
      t.byText('button', 'Start an empty workout').click();
      await t.wait(() => t.q('.panel'));
    `);
    const rect = await run(`const r = t.q('.sidebar').getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height) };`);
    expect(rect.top > 700, 'tab bar is not at the bottom: ' + JSON.stringify(rect));
  });
  await shot('09-phone-workout');
  await run(`t.byText('.panel button', 'Cancel workout').click(); await t.sleep(100); t.tab('History');`);
  await shot('10-phone-history');
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let failed = 0;
  try { await main(); } catch (e) { console.log('FATAL', e); failed++; }
  failed += results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - results.filter((r) => !r.ok).length}/${results.length} checks passed · screenshots in ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  if (server) server.kill();
  app.exit(failed ? 1 : 0);
});

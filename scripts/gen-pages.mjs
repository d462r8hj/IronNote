// Generates the two static website pages (index.html and love/index.html)
// from shared header/footer pieces. Run automatically by `npm run build`.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const logo = (w, h) => `<svg viewBox="0 0 180 33" width="${w}" height="${h}" aria-hidden="true">
  <rect x="1" y="4" width="25" height="25" rx="6" fill="#35a7ff"/>
  <rect x="6" y="10" width="15" height="2.6" rx="1.3" fill="#fff"/>
  <rect x="6" y="15.2" width="15" height="2.6" rx="1.3" fill="#fff" opacity=".8"/>
  <rect x="6" y="20.4" width="9" height="2.6" rx="1.3" fill="#fff" opacity=".6"/>
  <text x="34" y="25.5" fill="#fff" font-family="Inter, sans-serif" font-size="24" font-weight="700" letter-spacing=".5">IRONNOTE</text>
</svg>`;

const head = (title, desc, prefix) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml">
<script type="module" src="${prefix}src/site/site.ts"></script>
</head>
<body>`;

const header = (prefix) => `
<div class="site-header" role="banner">
  <div class="container">
    <a class="brand" id="home" href="${prefix}" aria-label="Ironnote home">${logo(180, 33)}</a>
    <button class="menu-btn" aria-label="Open menu" aria-expanded="false"><span></span><span></span><span></span></button>
    <nav class="site-nav" role="navigation">
      <a href="${prefix}#features">Learn More</a>
      <a href="${prefix}app/">Web App</a>
      <a href="${prefix}#download">Download</a>
    </nav>
  </div>
</div>`;

const appleIcon = `<svg viewBox="0 0 32 32"><rect x="3" y="6" width="26" height="18" rx="2.5" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M11 28h10" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const linuxIcon = `<svg viewBox="0 0 32 32"><path d="M5 9l8 7-8 7" fill="none" stroke="#35a7ff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 24h11" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`;

const badges = (prefix) => `
<div class="badges" id="download">
  <a class="badge-link one" href="${prefix}app/"><span class="badge">${appleIcon}<span><small>Open in browser</small><strong>Web App</strong></span></span></a>
  <a class="badge-link two" href="https://github.com/d462r8hj/IronNote/releases"><span class="badge">${linuxIcon}<span><small>DOWNLOAD FOR</small><strong>Mac &amp; Linux</strong></span></span></a>
</div>`;

const cta = (prefix, extra = '') => `
<div class="sec cta bg-white ${extra}">
  <div class="container center">
    <h1 class="h-xl">All the tools.<br>None of the clutter.</h1>
    <p class="lead">Ironnote has the essentials. <span>Supersets, custom exercises, rest timers, warm-up sets, RPE, templates and folders, body measurements, progress charts, CSV import, dark mode, keyboard shortcuts and more.</span> You bring the effort.</p>
    ${badges(prefix)}
  </div>
</div>`;

const footer = (prefix) => `
<div class="site-footer">
  <div class="container">
    <div class="footer-grid">
      <a class="footer-brand" href="${prefix}" aria-label="Ironnote home">${logo(200, 37)}</a>
      <div class="footer-col">
        <h4>Resources</h4>
        <a href="https://github.com/d462r8hj/IronNote#readme">Documentation</a>
        <a href="https://github.com/d462r8hj/IronNote/blob/main/docs/SYNC.md">Sync Guide</a>
        <a href="https://github.com/d462r8hj/IronNote/blob/main/docs/PRIVACY.md">Privacy</a>
        <a href="${prefix}love">Wall of Love</a>
        <a href="https://github.com/d462r8hj/IronNote/issues">Contact Us</a>
      </div>
      <div class="footer-col">
        <h4>Download</h4>
        <a href="${prefix}app/">Web App</a>
        <a href="https://github.com/d462r8hj/IronNote/releases">Mac &amp; Linux</a>
      </div>
    </div>
    <p class="copyright">Ironnote is free, open-source software under the MIT licence. Made by lifters, for lifters.</p>
  </div>
</div>
</body>
</html>
`;

// ---------- Phone mockups (original artwork drawn in HTML) ----------
const workoutPhone = `
<div class="phone" role="img" aria-label="Ironnote logging a workout">
  <div class="screen">
    <div class="notch"></div>
    <div class="status"><span>07:12</span><i></i></div>
    <div class="m-wrap">
      <div class="m-top"><span class="m-ghost">◷</span><span class="m-finish">Finish</span></div>
      <div class="m-title">Early Session <span>•••</span></div>
      <div class="m-sub">38:04</div>
      <div class="m-muted">Add a note</div>
      <div class="m-ex"><b>Front Squat</b><span class="m-dots">•••</span></div>
      <div class="m-note"><span>Elbows up, brace first</span><span>✎</span></div>
      <table class="m-table">
        <tr><th>Set</th><th>Previous</th><th>kg</th><th>Reps</th><th>✓</th></tr>
        <tr class="done"><td><span class="pill">W</span></td><td class="prev">40 × 8</td><td><span class="num">40</span></td><td><span class="num">8</span></td><td>✓</td></tr>
        <tr class="done"><td><span class="pill">1</span></td><td class="prev">80 × 5</td><td><span class="num">82.5</span></td><td><span class="num">5</span></td><td>✓</td></tr>
        <tr><td><span class="pill">2</span></td><td class="prev">80 × 5</td><td><span class="num">82.5</span></td><td><span class="num">5</span></td><td>✓</td></tr>
        <tr><td><span class="pill">3</span></td><td class="prev">80 × 4</td><td><span class="num">82.5</span></td><td><span class="num">5</span></td><td>✓</td></tr>
      </table>
      <div class="m-btn grey">+ Add Set</div>
      <div class="m-btn blue">Add Exercises</div>
      <div class="m-btn red">Cancel Workout</div>
    </div>
  </div>
</div>`;

const profilePhone = `
<div class="phone" role="img" aria-label="Ironnote dashboard with weekly chart">
  <div class="screen">
    <div class="notch"></div>
    <div class="status"><span>18:30</span><i></i></div>
    <div class="m-wrap">
      <div class="m-h">Profile</div>
      <div class="m-prof"><span class="m-avatar"></span><div><b>Alex Rivera</b><div class="m-muted" style="margin:0">148 workouts</div></div></div>
      <div class="m-sub" style="margin-top:8cqw;font-weight:600">Dashboard</div>
      <div class="m-card">
        <b>Workouts per week</b><div class="m-muted" style="margin:0">Last 8 weeks</div>
        <div class="m-bars"><i style="height:55%"></i><i style="height:90%"></i><i style="height:70%"></i><i style="height:95%"></i><i style="height:60%"></i><i class="soft" style="height:35%"></i><i style="height:80%"></i><i class="soft" style="height:20%"></i></div>
        <div class="m-axis"><span>W40</span><span>W41</span><span>W42</span><span>W43</span><span>W44</span><span>W45</span><span>W46</span><span>W47</span></div>
      </div>
      <div class="m-card">
        <b>Estimated 1RM · Deadlift</b>
        <svg viewBox="0 0 100 30" style="width:100%;margin-top:3cqw"><polyline fill="none" stroke="#35a7ff" stroke-width="1.6" points="0,26 12,24 24,22 36,23 48,17 60,15 72,12 84,9 100,5"/></svg>
      </div>
    </div>
    <div class="m-tabbar"><span class="on">Profile</span><span>History</span><span>Workout</span><span>Exercises</span><span>Measure</span></div>
  </div>
</div>`;

const devicesArt = `
<div class="devices-art" role="img" aria-label="Ironnote on a laptop, a phone and a watch">
  <div class="d-laptop">
    <div class="bar"><i></i><i></i><i></i></div>
    <div class="body">
      <div class="d-side"><span class="on"></span><span></span><span></span><span></span><span></span></div>
      <div class="d-main">
        <h4>Pull Day</h4>
        <div class="d-rows">
          <div><span class="t">Set</span><span class="t">Previous</span><span class="t">kg</span><span class="t">Reps</span><span class="t">✓</span></div>
          <div><span></span><span></span><span></span><span></span><span class="ok"></span></div>
          <div><span></span><span></span><span></span><span></span><span class="ok"></span></div>
          <div><span></span><span></span><span></span><span></span><span></span></div>
        </div>
        <div class="d-chart"><i style="height:40%"></i><i style="height:55%"></i><i style="height:50%"></i><i style="height:70%"></i><i style="height:65%"></i><i style="height:85%"></i><i style="height:80%"></i><i style="height:100%"></i></div>
      </div>
    </div>
  </div>
  <div class="d-laptop-base"></div>
  <div class="d-phone phone"><div class="screen"><div class="notch"></div><div class="status"><span>9:41</span><i></i></div>
    <div class="m-wrap"><div class="m-h" style="font-size:7cqw">Romanian Deadlift</div>
    <div class="m-card"><b>History</b><div class="m-bars" style="height:24cqw"><i style="height:40%"></i><i style="height:60%"></i><i style="height:55%"></i><i style="height:80%"></i><i style="height:95%"></i></div></div>
    <div class="m-card"><b>Records</b><div class="m-muted">Best set 120 kg × 6</div><div class="m-muted">Est. 1RM 140 kg</div></div></div>
  </div></div>
  <div class="d-watch"><div class="strap"></div><div class="face"><b>Row</b>Set 2 of 4<div class="row"><span>60</span><span>10</span></div><div class="go">Done</div></div><div class="strap b"></div></div>
</div>`;

// ---------- Home page ----------
const voices = [
  ['MK', 'linear-gradient(135deg,#5b7c99,#2f4b63)', '', '“Logging used to slow me down between sets. Now it takes a tap, and I’m back under the bar.”', 'Mara K.', 'Weekend powerlifter<br>Home-gym builder'],
  ['JB', 'linear-gradient(135deg,#d08a4f,#8b4b22)', 'round', '“I keep a decade of training in plain files now. When I wanted to try a new chart, I just opened the CSV in a spreadsheet. No exports, no waiting, no permission needed from anyone.”', 'Jonas B.', 'Strength coach<br>Data nerd since day one'],
  ['PS', 'linear-gradient(135deg,#a26fd1,#5c2f8e)', '', '“Clean on the laptop, quick at the rack. It’s become the way I plan, log and look back on every session 💪”', 'Priya S.', 'Olympic lifter'],
  ['TL', 'linear-gradient(135deg,#4fa37a,#1f5e40)', '', '“The best part is that my numbers land in my own database the moment I finish.”', 'Theo L.', 'Runs his own home server'],
  ['IW', 'linear-gradient(135deg,#c95c6b,#7a2633)', '', '“I tried apps for years and always drifted back to a paper notebook. Not this time. Fast, honest, and built by people who actually train.”', 'Ines W.', 'Competitive CrossFit athlete and gym owner'],
  ['SR', 'linear-gradient(135deg,#3d8fd6,#1c4f80)', '', '“Finally a tracker that works on my Linux desktop. It is simple and calm, yet it has every feature I reach for.”', 'Sam R.', 'Software engineer,<br><a href="love">Read the full note →</a>'],
];

const voiceHtml = voices.map(([ini, bg, shape, quote, who, role]) => `
      <div class="voice">
        <div class="voice-img"><span class="${shape}" style="background:${bg}">${ini}</span></div>
        <blockquote>${quote}</blockquote>
        <div class="who">${who}</div>
        <div class="role">${role}</div>
      </div>`).join('');

const works = [
  ['JSON', '#1f6feb', '“Pick a folder and Ironnote keeps a readable copy of every workout there, always up to date.”', '- Folder sync, JSON'],
  ['CSV', '#2f8f46', '“Spreadsheet-ready tables for workouts, sets and measurements, rewritten after every change.”', '- Folder sync, CSV'],
  ['MariaDB', '#003545', '“Point it at your own server and every set arrives in tidy SQL tables.”', '- Self-hosted database'],
  ['Syncthing', '#0891b2', '“Any sync tool works: Syncthing, Nextcloud or a shared drive carry the files between machines.”', '- Works with your sync tool'],
  ['Grafana', '#e8590c', '“Build dashboards on top of your own data with the tools you already use for analytics.”', '- Personal analytics'],
  ['Docker', '#1d63ed', '“One compose file starts the database and the small sync service on any home server.”', '- Easy self-hosting'],
];
const worksHtml = works.map(([mark, color, text, by]) => `
      <a class="work" href="https://github.com/d462r8hj/IronNote/blob/main/docs/SYNC.md">
        <div class="work-mark"><span style="color:${color}">${mark}</span></div>
        <p>${text}</p>
        <p>${by}</p>
      </a>`).join('');

const home = `${head('Ironnote - Open-Source Workout Notebook for Mac, Linux & Web', 'Ironnote is a free, open-source workout tracker for Mac, Linux and the browser that syncs automatically to open files or your own MariaDB.', './')}
${header('./')}
<div class="hero">
  <div class="hero-title">Lift heavy.<br>Log light.</div>
  <p class="hero-text">Ironnote is the open-source workout notebook for Mac and Linux.<br>Your training lives in files and databases you own.</p>
  ${badges('./')}
</div>

<div class="sec feature one bg-white" id="features">
  <div class="feature-grid">
    <div class="feature-text">
      <h1 class="h-xl">Workout. Logbook. Rebuilt.</h1>
      <p class="lead">Ironnote is quicker than pen and paper, and it quietly stays out of your way.<br><br>Build routines and log every set you lift.</p>
    </div>
    ${workoutPhone}
  </div>
</div>

<div class="sec feature two bg-grey">
  <div class="feature-grid">
    ${profilePhone}
    <div class="feature-text">
      <h1 class="h-xl">Know Every Rep You've Lifted</h1>
      <p class="lead">Charts for every lift, free for everyone.<br><br>Follow best sets, estimated 1RM, body weight, body fat and more.</p>
    </div>
  </div>
</div>

<div class="sec numbers bg-yellow">
  <div class="container">
    <h1 class="h-lg">Open by Design</h1>
    <div class="num-grid">
      <div class="col"><h3>Your Files</h3><div class="big">JSON · CSV</div><p>Plain text you can read</p><p>Works with any sync folder</p></div>
      <div class="col"><h3>Your Database</h3><div class="big">MariaDB</div><p>Self-hosted analytics</p><p>Live, without manual exports</p></div>
      <div class="col"><h3>Your Desktop</h3><div class="big">macOS · Linux</div><p>Native desktop apps</p><p>Web app for everything else</p></div>
    </div>
    <p class="closing">Ironnote keeps every set in open formats, so your training history will outlive any app, including this one.</p>
  </div>
</div>

<div class="sec devices bg-white">
  <div class="container center">
    ${devicesArt}
    <h1 class="h-xl">Your Training. Every Screen.</h1>
    <p class="lead">Ironnote runs on Mac, Linux and in any modern browser.<br><br>Log at the rack, review at your desk and keep it all in step.<br>No accounts and no tracking: your data stays under your control.<br><br>Sync it anywhere, automatically.</p>
  </div>
</div>

<div class="sec everyone bg-grey">
  <div class="container">
    <h1 class="h-xl center">Made for Every Lifter</h1>
    <p class="lead center">We build Ironnote for beginners and veterans alike.<br><br>Whatever your program, level or goals, Ironnote helps you record the work and see it pay off.</p>
    <div class="voices">${voiceHtml}
    </div>
    <a class="more-link" href="love">Read more notes from lifters →</a>
  </div>
</div>

<div class="sec works bg-yellow">
  <div class="container">
    <h1 class="h-lg">Plays Well With Others</h1>
    <div class="works-grid">${worksHtml}
    </div>
    <h1 class="closing">Moving over? Ironnote imports your old CSV exports.</h1>
  </div>
</div>
${cta('./')}
${footer('./')}`;

// ---------- Love page ----------
// Original sample notes. Target line counts mirror the measured rhythm of the
// original wall so the page keeps the same shape; every word here is new.
const lines = [5,7,4,3,5,10,2,5,4,7,7,2,5,5,1,4,4,2,6,7,4,4,4,7,2,6,7,3,
  2,6,3,6,2,3,2,7,2,6,8,2,6,2,3,5,1,2,11,2,5,4,5,4,3,7,5,5,4,4,7,6,3,
  2,3,3,3,3,3,4,9,5,5,11,2,5,2,2,3,4,5,3,5,8,5,3,4,4,3,5,8,4,1,6,7,5,
  5,5,2,4,4,4,2,4,5,3,3,3,3,6,2,8,2,2,3,5,1,7,3,2,3,4,4,5,3,9,9,3,5,5];
const cols = [0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2];

const openers = ['Logging is finally quick.', 'I switched from a paper log.', 'Been using it for a few months.', 'Honestly impressed.', 'Simple and fast.', 'Exactly what I needed.', 'Clean and focused.', 'My go-to at the gym.', 'Love the desktop version.', 'No fuss, just training.'];
const highlights = ['The rest timer just works', 'my history lives in my own files', 'it remembers what I lifted last time', 'templates make every session quick to start', 'charts show my progress at a glance', 'syncing to my own database is effortless', 'it runs great on my Linux laptop', 'warm-up sets are easy to mark', 'supersets are simple to set up', 'the CSV import brought all my old workouts over', 'it never gets in the way', 'the keyboard shortcuts are brilliant'];
const fillers = ['I open it before every session and close it feeling organised.', 'Seeing the previous numbers next to each set keeps me honest.', 'It does the boring part so I can focus on lifting.', 'The layout is calm and nothing feels hidden.', 'My training partner switched after one week.', 'I like knowing the data is mine and readable forever.', 'Small details like the set numbers and timers are well thought out.', 'Even on a busy gym night it keeps up with me.', 'The measurements page replaced a messy spreadsheet.', 'Every update has made it a little better.', 'It feels like a notebook that does the maths for you.', 'Finishing a workout and seeing new records never gets old.'];
const names = ['benchbear', 'Lena Hoffmann', 'deadlift_dan', 'Rosa M.', 'kettlekid', 'Omar Haddad', 'squat_sophie', 'Tomas V.', 'liftlog42', 'Aiko Tanaka', 'Mateo Ruiz', 'ironwill', 'Grace O.', 'repcounter', 'Nils E.', 'Chloe Dubois', 'pullday_pete', 'Yara S.', 'Felix W.', 'gymnotes', 'Hana K.', 'Ravi Patel', 'platesonly', 'Sofia L.'];

function review(i, nLines) {
  // ~34 characters per line at 283px in the serif face
  const target = Math.max(28, nLines * 34 - 6);
  const parts = [];
  const hi = highlights[i % highlights.length];
  parts.push(openers[i % openers.length]);
  parts.push(`<mark>${hi}</mark>.`);
  let k = i;
  while (parts.join(' ').replace(/<[^>]+>/g, '').length < target) {
    parts.push(fillers[k % fillers.length]);
    k += 5;
  }
  let text = parts.join(' ');
  if (nLines <= 1) text = `<mark>${highlights[i % highlights.length].replace(/^./, (c) => c.toUpperCase())}</mark>.`;
  else if (nLines === 2) text = `${openers[i % openers.length]} <mark>${hi}</mark>.`;
  const name = names[i % names.length];
  const src = i % 3 === 0 ? 'Sample note · Desktop' : i % 3 === 1 ? 'Sample note · Web' : 'Sample note · Linux';
  return `<div class="review"><div class="stars">★★★★★</div><p>“${text}”</p><div class="name">${name}</div><div class="src">${src}</div></div>`;
}

function wall(start, end, colOf) {
  const columns = [[], [], []];
  for (let i = start; i < end; i++) columns[colOf(i)].push(review(i, lines[i]));
  return columns.map((c) => `<div class="wall-col">${c.join('\n')}</div>`).join('\n');
}

const love = `${head('What Lifters Say About Ironnote', 'Sample notes from people who log their training with Ironnote.', '../')}
${header('../')}
<section class="love-hero">
  <div class="container">
    <h1>What lifters say about Ironnote</h1>
    <div class="love-sub">Sample notes from people who train with it</div>
  </div>
</section>
<section class="wall first"><div class="wall-grid">
${wall(0, 28, (i) => cols[i])}
</div></section>
<section class="videos">
  <h2>Short walkthroughs from the community</h2>
  <div class="video-grid">
    <div class="video"><div class="frame"><span></span></div><a href="../app/">Logging your first workout</a></div>
    <div class="video"><div class="frame"><span></span></div><a href="https://github.com/d462r8hj/IronNote/blob/main/docs/SYNC.md">Folder sync in sixty seconds</a></div>
    <div class="video"><div class="frame"><span></span></div><a href="https://github.com/d462r8hj/IronNote/blob/main/docs/SYNC.md">MariaDB + Grafana</a></div>
    <div class="video"><div class="frame"><span></span></div><a href="../app/">Desktop focus mode</a></div>
  </div>
</section>
<section class="wall second"><div class="wall-grid">
${wall(28, 128, (i) => (i - 28 < 33 ? 0 : i - 28 < 66 ? 1 : 2))}
</div></section>
${cta('../', 'love-cta')}
${footer('../')}`;

mkdirSync(resolve(root, 'love'), { recursive: true });
writeFileSync(resolve(root, 'index.html'), home);
writeFileSync(resolve(root, 'love/index.html'), love);
console.log('pages generated');

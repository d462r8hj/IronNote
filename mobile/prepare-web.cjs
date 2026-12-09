// Copies the built web app (../dist) into ./web for the iPhone app and makes
// the workout app (not the website) the first screen.
const fs = require('node:fs');
const path = require('node:path');

const src = path.resolve(__dirname, '..', 'dist');
const dst = path.resolve(__dirname, 'web');
if (!fs.existsSync(path.join(src, 'app', 'index.html'))) {
  console.error('Build the web app first: run `npm install && npm run build` in the repository root.');
  process.exit(1);
}
fs.cpSync(src, dst, { recursive: true, force: true });
fs.writeFileSync(
  path.join(dst, 'index.html'),
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
    '<style>html{background:#000}</style><script>location.replace("app/index.html")</script>\n'
);
console.log('Copied web app into mobile/web');

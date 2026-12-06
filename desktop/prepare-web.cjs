// Copies the built web app (../dist) into ./web so it ships inside the desktop app.
const fs = require('node:fs');
const path = require('node:path');

const src = path.resolve(__dirname, '..', 'dist');
const dst = path.resolve(__dirname, 'web');
if (!fs.existsSync(path.join(src, 'app', 'index.html'))) {
  console.error('Build the web app first: run `npm install && npm run build` in the repository root.');
  process.exit(1);
}
fs.cpSync(src, dst, { recursive: true, force: true });
console.log('Copied web app into desktop/web');

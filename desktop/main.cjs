// Ironnote desktop shell (macOS + Linux). Loads the bundled web app and gives
// it real file-system access for folder sync — no browser permission prompts.
const { app, BrowserWindow, dialog, ipcMain, shell, Menu } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const ALLOWED = new Set(['ironnote.json', 'workouts.csv', 'measurements.csv', 'exercises.csv']);
const safe = (dir, name) => {
  if (!ALLOWED.has(name)) throw new Error('Not an Ironnote file: ' + name);
  return path.join(path.resolve(dir), name);
};

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 720,
    minHeight: 560,
    title: 'Ironnote',
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'web', 'app', 'index.html'));
  // external links (website, GitHub) open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file://') && url.includes('/app/')) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
}

ipcMain.handle('ironnote:pickFolder', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose your Ironnote sync folder', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('ironnote:readText', async (_e, dir, name) => {
  try {
    return await fs.readFile(safe(dir, name), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
});

ipcMain.handle('ironnote:writeText', async (_e, dir, name, text) => {
  const file = safe(dir, name);
  const tmp = file + '.tmp-' + process.pid;
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, file); // atomic replace, so sync tools never pick up half a file
});

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

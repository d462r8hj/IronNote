// File-system bridge used by the desktop app (and by the end-to-end test).
const { dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const ALLOWED = new Set(['ironnote.json', 'workouts.csv', 'measurements.csv', 'exercises.csv']);
const safe = (dir, name) => {
  if (!ALLOWED.has(name)) throw new Error('Not an Ironnote file: ' + name);
  return path.join(path.resolve(dir), name);
};

async function defaultPickFolder() {
  const r = await dialog.showOpenDialog({ title: 'Choose your Ironnote sync folder', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
}

function registerIpc({ pickFolder = defaultPickFolder } = {}) {
  ipcMain.handle('ironnote:pickFolder', () => pickFolder());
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
}

module.exports = { registerIpc };

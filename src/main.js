const { app, BrowserWindow, globalShortcut, ipcMain, Tray, Menu, nativeImage, shell, dialog, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { spawn, execFile } = require('node:child_process');

const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const CONFIG_FILE = path.join(app.getPath('userData'), 'config.json');
const THUMB_DIR = path.join(app.getPath('userData'), 'thumbs');
const VIDEO_EXT = new Set(['.mp4', '.mkv', '.webm', '.mov']);
const RECORDER = 'gpu-screen-recorder';

function defaultSettings() {
  return {
    saveFolder: path.join(__dirname, '..', 'clips'),
    clipSeconds: 30,
    fps: 60,
    monitor: '',
    audio: true,
    saveShortcut: 'Super+F10',
    toggleShortcut: 'Super+-',
    startOnLaunch: true,
    clipTwoKills: true,
    clipThreeKills: true,
    clipFourKills: true,
    clipAce: true
  };
}

let settings = defaultSettings();
let win = null;
let tray = null;
let lastKeys = { saveOk: true, toggleOk: true };
let saidStillRunning = false;
let recorder = null;
let recorderError = '';
let saving = false;
const durationCache = new Map();

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    settings = { ...defaultSettings(), ...raw };
  } catch {
    settings = defaultSettings();
  }
  if (settings.toggleShortcut === 'Super+V') settings.toggleShortcut = 'Super+-';
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  win.show();
  win.focus();
}

function hideWindow() {
  if (win && !win.isDestroyed()) win.hide();
}

function toggleWindow() {
  if (win && win.isVisible() && win.isFocused()) hideWindow();
  else showWindow();
}

function notify(title, body) {
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({ title, body, icon: ICON, silent: true });
    note.on('click', () => showWindow());
    note.show();
  } catch (err) {
    console.error('Could not show the notification:', err.message);
  }
}

function handleArgs(argv) {
  const args = argv.slice(1);
  if (args.includes('--save')) saveClip();
  else if (args.includes('--show')) showWindow();
  else if (args.includes('--hide')) hideWindow();
  else if (args.includes('--quit')) {
    app.isQuitting = true;
    app.quit();
  }
}

function notifySaved(file) {
  if (win && win.isVisible() && win.isFocused()) return;
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({
      title: 'PurrClip',
      body: 'Clip saved',
      icon: ICON,
      silent: true
    });
    note.on('click', () => {
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
      }
    });
    note.show();
  } catch (err) {
    console.error('Could not show the notification:', err.message);
  }
}

function persist() {
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('Could not save settings:', err.message);
  }
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function broadcast() {
  send('clips:changed');
  send('buffer:status', bufferStatus());
}

function bufferStatus() {
  return { running: Boolean(recorder), error: recorderError };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 15000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function listMonitors() {
  const res = await run(RECORDER, ['--list-monitors']);
  const list = [];
  for (const line of res.stdout.split('\n')) {
    const name = line.split('|')[0].trim();
    if (name) list.push(name);
  }
  return list;
}

async function resolveMonitor() {
  if (settings.monitor) return settings.monitor;
  const monitors = await listMonitors();
  return monitors[0] || 'screen';
}

function ensureFolder() {
  try {
    fs.mkdirSync(settings.saveFolder, { recursive: true });
  } catch (err) {
    console.error('Could not create the clip folder:', err.message);
  }
}

async function startBuffer() {
  if (recorder) return bufferStatus();
  ensureFolder();
  const monitor = await resolveMonitor();
  const seconds = Math.min(300, Math.max(5, Number(settings.clipSeconds) || 30));
  const fps = Number(settings.fps) === 30 ? 30 : 60;
  const args = [
    '-w', monitor,
    '-c', 'mp4',
    '-r', String(seconds),
    '-f', String(fps),
    '-k', 'h264',
    '-o', settings.saveFolder,
    '-restart-replay-on-save', 'yes'
  ];
  if (settings.audio) args.push('-a', 'default_output');

  recorderError = '';
  const child = spawn(RECORDER, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  recorder = child;

  let errText = '';
  child.stderr.on('data', (chunk) => {
    errText = (errText + String(chunk)).slice(-2000);
  });
  child.on('error', (err) => {
    recorder = null;
    recorderError = err.message.includes('ENOENT')
      ? 'gpu-screen-recorder is not installed'
      : err.message;
    broadcast();
  });
  child.on('exit', () => {
    if (recorder === child) recorder = null;
    if (errText.trim()) {
      const lines = errText.trim().split('\n').filter((l) => l.includes('error'));
      if (lines.length) recorderError = lines[lines.length - 1].replace(/^gsr error:\s*/, '');
    }
    broadcast();
  });

  await sleep(700);
  broadcast();
  return bufferStatus();
}

function stopBuffer() {
  if (!recorder) return bufferStatus();
  const child = recorder;
  recorder = null;
  try {
    child.kill('SIGTERM');
  } catch {
    child.kill();
  }
  setTimeout(broadcast, 300);
  return bufferStatus();
}

async function waitUntilStable(file) {
  let last = -1;
  for (let i = 0; i < 40; i += 1) {
    await sleep(250);
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {
      return false;
    }
    if (size > 0 && size === last) return true;
    last = size;
  }
  return true;
}

async function saveClip() {
  if (saving) return { ok: false, error: 'A clip is already saving' };
  if (!recorder) return { ok: false, error: 'The replay buffer is off. Start it first.' };
  saving = true;
  try {
    ensureFolder();
    const before = new Set(fs.readdirSync(settings.saveFolder));
    try {
      recorder.kill('SIGUSR1');
    } catch {
      return { ok: false, error: 'Could not reach the recorder' };
    }
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      await sleep(300);
      let names = [];
      try {
        names = fs.readdirSync(settings.saveFolder);
      } catch {
        continue;
      }
      const added = names.filter(
        (n) => !before.has(n) && VIDEO_EXT.has(path.extname(n).toLowerCase())
      );
      if (added.length) {
        const file = path.join(settings.saveFolder, added[0]);
        await waitUntilStable(file);
        broadcast();
        send('clip:saved', { title: path.basename(file), file });
        notifySaved(file);
        return { ok: true, file };
      }
    }
    return { ok: false, error: 'No clip came out. Check the recorder settings.' };
  } finally {
    saving = false;
  }
}

function scanClips() {
  const folder = settings.saveFolder;
  let names = [];
  try {
    names = fs.readdirSync(folder);
  } catch {
    return [];
  }
  const clips = [];
  for (const name of names) {
    if (!VIDEO_EXT.has(path.extname(name).toLowerCase())) continue;
    const file = path.join(folder, name);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) continue;
      clips.push({
        path: file,
        title: path.basename(name, path.extname(name)).replace(/_/g, ' '),
        size: stat.size,
        time: stat.mtimeMs
      });
    } catch {
      continue;
    }
  }
  clips.sort((a, b) => b.time - a.time);
  return clips;
}

function thumbPath(file) {
  let stamp = '0';
  try {
    stamp = String(Math.round(fs.statSync(file).mtimeMs));
  } catch {
    stamp = '0';
  }
  const safe = path.basename(file).replace(/[^a-zA-Z0-9.-]/g, '-');
  return path.join(THUMB_DIR, `${safe}-${stamp}.jpg`);
}

async function makeThumb(file) {
  const out = thumbPath(file);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(THUMB_DIR, { recursive: true });
  const res = await run('ffmpeg', [
    '-y',
    '-ss', '0.5',
    '-i', file,
    '-frames:v', '1',
    '-vf', 'scale=640:-2',
    '-q:v', '5',
    out
  ]);
  if (res.ok && fs.existsSync(out)) return out;
  return '';
}

async function probeDuration(file) {
  const key = `${file}:${thumbPath(file)}`;
  if (durationCache.has(key)) return durationCache.get(key);
  const res = await run('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=nw=1:nk=1',
    file
  ]);
  const value = Number(res.stdout.trim());
  const seconds = Number.isFinite(value) ? Math.round(value) : 0;
  durationCache.set(key, seconds);
  return seconds;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 820,
    minHeight: 580,
    show: false,
    title: 'PurrClip',
    icon: ICON,
    backgroundColor: '#241c26',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());

  win.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      win.hide();
      if (!saidStillRunning) {
        saidStillRunning = true;
        notify('PurrClip', `Still running in the background. Press ${settings.toggleShortcut} to open it.`);
      }
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function createTray() {
  let image = nativeImage.createFromPath(ICON);
  if (!image.isEmpty()) image = image.resize({ width: 24, height: 24 });
  tray = new Tray(image);
  tray.setToolTip('PurrClip');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Save clip now', click: () => saveClip() },
    { label: 'Show window', click: () => showWindow() },
    { label: 'Open clips folder', click: () => shell.openPath(settings.saveFolder) },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]));
  tray.on('click', () => toggleWindow());
}

const HYPR_KEYS = {
  '-': 'minus',
  '=': 'equal',
  ',': 'comma',
  '.': 'period',
  '/': 'slash',
  ';': 'semicolon',
  "'": 'apostrophe',
  '[': 'bracketleft',
  ']': 'bracketright',
  '\\': 'backslash',
  '`': 'grave'
};

function hyprParts(combo) {
  const names = { Super: 'SUPER', Control: 'CTRL', Alt: 'ALT', Shift: 'SHIFT' };
  const parts = String(combo || '').split('+').filter(Boolean);
  if (!parts.length) return null;
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1).map((part) => names[part] || part);
  return { mods: mods.join(' '), key: HYPR_KEYS[key] || key };
}

function hyprBin() {
  return path.join(app.getPath('home'), '.local', 'bin', 'purrclip');
}

function hyprLuaBlock() {
  const bin = hyprBin();
  const lines = ['-- PurrClip'];
  for (const [combo, flag] of [[settings.saveShortcut, '--save'], [settings.toggleShortcut, '--show']]) {
    const parts = hyprParts(combo);
    if (!parts) continue;
    const comboText = parts.mods ? `${parts.mods} + ${parts.key}` : parts.key;
    lines.push('hl.bind(');
    lines.push(`    "${comboText}",`);
    lines.push(`    hl.dsp.exec_cmd("${bin} ${flag}")`);
    lines.push(')');
  }
  return lines.join('\n') + '\n';
}

async function writeHyprlandKeys() {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config');
  const hyprDir = path.join(configHome, 'hypr');
  if (!fs.existsSync(hyprDir)) return false;
  const luaFile = path.join(hyprDir, 'hyprland', 'keybindings.lua');
  const bin = hyprBin();
  try {
    if (fs.existsSync(luaFile)) {
      let text = fs.readFileSync(luaFile, 'utf8');
      const cut = text.indexOf('-- PurrClip');
      if (cut >= 0) text = `${text.slice(0, cut).trimEnd()}\n`;
      fs.writeFileSync(luaFile, `${text}\n${hyprLuaBlock()}`);
      await run('hyprctl', ['reload']);
      return true;
    }
    const save = hyprParts(settings.saveShortcut);
    const show = hyprParts(settings.toggleShortcut);
    if (!save || !show) return false;
    const lines = [
      `bind = ${save.mods.replace(/ /g, '_')}, ${save.key}, exec, ${bin} --save`,
      `bind = ${show.mods.replace(/ /g, '_')}, ${show.key}, exec, ${bin} --show`
    ];
    const conf = path.join(hyprDir, 'purrclip.conf');
    fs.writeFileSync(conf, `${lines.join('\n')}\n`);
    const mainConf = path.join(hyprDir, 'hyprland.conf');
    if (fs.existsSync(mainConf) && !fs.readFileSync(mainConf, 'utf8').includes('purrclip.conf')) {
      fs.appendFileSync(mainConf, `\nsource = ${conf}\n`);
    }
    await run('hyprctl', ['reload']);
    return true;
  } catch (err) {
    console.error('Could not write the desktop keys:', err.message);
    return false;
  }
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const result = { saveOk: true, toggleOk: true };
  if (settings.saveShortcut) {
    try {
      result.saveOk = globalShortcut.register(settings.saveShortcut, () => saveClip());
    } catch {
      result.saveOk = false;
    }
  }
  if (settings.toggleShortcut) {
    try {
      result.toggleOk = globalShortcut.register(settings.toggleShortcut, () => toggleWindow());
    } catch {
      result.toggleOk = false;
    }
  }
  lastKeys = result;
  if (!result.saveOk) console.warn('The save key is taken by another app:', settings.saveShortcut);
  if (!result.toggleOk) console.warn('The show window key is taken by another app:', settings.toggleShortcut);
  return result;
}

app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => handleArgs(argv));

  app.whenReady().then(async () => {
    loadSettings();
    createWindow();
    createTray();
    const keys = registerShortcuts();
    if (!keys.saveOk) console.warn('Save key did not register:', settings.saveShortcut);
    if (!keys.toggleOk) console.warn('Show window key did not register:', settings.toggleShortcut);
    broadcast();
    if (settings.startOnLaunch) startBuffer();
    if (process.argv.includes('--save')) setTimeout(() => saveClip(), 2500);
    writeHyprlandKeys();
  });
}

app.on('window-all-closed', () => {});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopBuffer();
});

ipcMain.handle('clips:list', async () => {
  const clips = scanClips();
  return clips.map((clip) => ({ ...clip, url: pathToFileURL(clip.path).href }));
});

ipcMain.handle('clips:thumb', async (_e, file) => {
  const thumb = await makeThumb(file);
  return thumb ? pathToFileURL(thumb).href : '';
});

ipcMain.handle('clips:duration', (_e, file) => probeDuration(file));

ipcMain.handle('clips:delete', async (_e, file) => {
  if (!String(file).startsWith(settings.saveFolder)) return false;
  try {
    await shell.trashItem(file);
    broadcast();
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('clips:reveal', (_e, file) => {
  if (!fs.existsSync(file)) return false;
  shell.showItemInFolder(file);
  return true;
});

ipcMain.handle('clips:open-external', (_e, file) => shell.openPath(file));

ipcMain.handle('clips:save', () => saveClip());

ipcMain.handle('folder:open', () => shell.openPath(settings.saveFolder));

ipcMain.handle('folder:choose', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose a folder for your clips',
    properties: ['openDirectory', 'createDirectory']
  });
  if (res.canceled || !res.filePaths.length) return '';
  return res.filePaths[0];
});

ipcMain.handle('buffer:status', () => bufferStatus());
ipcMain.handle('buffer:start', () => startBuffer());
ipcMain.handle('buffer:stop', () => stopBuffer());

ipcMain.handle('monitors:list', () => listMonitors());

ipcMain.handle('settings:get', () => settings);

ipcMain.handle('settings:set', async (_e, patch) => {
  const prev = settings;
  const next = { ...settings, ...patch };
  next.clipSeconds = Math.min(300, Math.max(5, Number(next.clipSeconds) || 30));
  next.fps = Number(next.fps) === 30 ? 30 : 60;
  settings = next;
  if (next.saveFolder !== prev.saveFolder) ensureFolder();
  persist();

  const recorderChanged =
    next.monitor !== prev.monitor ||
    next.clipSeconds !== prev.clipSeconds ||
    next.fps !== prev.fps ||
    next.audio !== prev.audio ||
    next.saveFolder !== prev.saveFolder;

  let keys = { saveOk: true, toggleOk: true };
  if (next.saveShortcut !== prev.saveShortcut || next.toggleShortcut !== prev.toggleShortcut) {
    keys = registerShortcuts();
    await writeHyprlandKeys();
  }
  if (recorderChanged && recorder) {
    stopBuffer();
    await sleep(400);
    await startBuffer();
  }
  broadcast();
  return { settings, keys };
});

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  platform: process.platform,
  clipFolder: settings.saveFolder,
  keys: lastKeys
}));

ipcMain.handle('app:hide', () => {
  if (win) win.hide();
  return true;
});

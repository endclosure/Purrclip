const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let clips = [];
let settings = {};
let status = { running: false, error: '' };
let query = '';
let playerFile = '';

function prettyKey(bind) {
  if (!bind) return 'Off';
  return bind.replace(/\bControl\b/g, 'Ctrl');
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function fmtSize(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fmtDuration(seconds) {
  if (!seconds) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

let bannerTimer;
function showSavedBanner() {
  const banner = $('#saveBanner');
  banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => banner.classList.remove('show'), 3600);
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
}

function showView(name) {
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelector('.content').scrollTop = 0;
  if (name === 'clips') setTimeout(() => $('#search').focus(), 60);
}

function openPlayer(clip) {
  playerFile = clip.path;
  $('#playerTitle').textContent = clip.title;
  const video = $('#playerVideo');
  video.src = clip.url;
  $('#player').hidden = false;
  video.play().catch(() => {});
}

function closePlayer() {
  const video = $('#playerVideo');
  video.pause();
  video.removeAttribute('src');
  video.load();
  $('#player').hidden = true;
  playerFile = '';
}

const playerVideo = () => $('#playerVideo');

const CODE_KEYS = {
  Space: 'Space', Enter: 'Return', Escape: 'Esc', Backspace: 'Backspace', Tab: 'Tab',
  Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp',
  PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Minus: '-', Equal: '=', Slash: '/', Backslash: '\\', Comma: ',', Period: '.',
  Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`'
};

const MODIFIER_CODES = new Set([
  'MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight'
]);

function comboFromEvent(e) {
  const parts = [];
  if (e.metaKey) parts.push('Super');
  if (e.ctrlKey) parts.push('Control');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  let key = '';
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^F[0-9]{1,2}$/.test(e.code)) key = e.code;
  else if (CODE_KEYS[e.code]) key = CODE_KEYS[e.code];
  return { parts, key };
}

function listenForKeys(input, statusEl, onApply) {
  input.addEventListener('focus', () => {
    input.classList.add('listening');
    statusEl.textContent = 'Press the keys you want.';
  });

  input.addEventListener('blur', () => {
    input.classList.remove('listening');
    statusEl.textContent = '';
  });

  input.addEventListener('keydown', (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (MODIFIER_CODES.has(e.code)) {
      const { parts } = comboFromEvent(e);
      statusEl.textContent = parts.length ? `${parts.join('+')} + a key` : 'Press the keys you want.';
      return;
    }

    if (e.code === 'Backspace') {
      input.value = '';
      onApply('');
      return;
    }

    if (e.code === 'Escape') {
      input.blur();
      return;
    }

    const { parts, key } = comboFromEvent(e);
    if (!key) {
      statusEl.textContent = 'This key does not work. Try another one.';
      return;
    }
    input.value = [...parts, key].join('+');
    onApply(input.value);
  });
}

function buildCard(clip) {
  const card = document.createElement('article');
  card.className = 'clip-card';

  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  thumb.onclick = () => openPlayer(clip);

  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  thumb.appendChild(img);

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = '';
  thumb.appendChild(badge);

  const play = document.createElement('button');
  play.className = 'play-btn';
  play.title = 'Play';
  play.setAttribute('aria-label', 'Play clip');
  play.onclick = (e) => {
    e.stopPropagation();
    openPlayer(clip);
  };
  thumb.appendChild(play);

  window.api.clipThumb(clip.path).then((url) => {
    if (url) img.src = url;
  });
  window.api.clipDuration(clip.path).then((seconds) => {
    if (seconds) badge.textContent = fmtDuration(seconds);
  });

  const body = document.createElement('div');
  body.className = 'clip-body';

  const title = document.createElement('p');
  title.className = 'clip-title';
  title.textContent = clip.title;

  const meta = document.createElement('p');
  meta.className = 'clip-meta';
  meta.textContent = `${timeAgo(clip.time)}, ${fmtSize(clip.size)}`;

  const actions = document.createElement('div');
  actions.className = 'clip-actions';

  const folderBtn = document.createElement('button');
  folderBtn.className = 'icon-btn';
  folderBtn.textContent = 'Show file location';
  folderBtn.title = clip.path;
  folderBtn.onclick = () => window.api.revealClip(clip.path);

  const delBtn = document.createElement('button');
  delBtn.className = 'icon-btn';
  delBtn.textContent = 'Delete';
  delBtn.onclick = async () => {
    const ok = await window.api.deleteClip(clip.path);
    toast(ok ? 'Clip moved to trash' : 'Could not delete the clip');
  };

  actions.append(folderBtn, delBtn);
  body.append(title, meta, actions);
  card.append(thumb, body);
  return card;
}

function renderHome() {
  const total = clips.reduce((sum, c) => sum + c.size, 0);
  $('#statCount').textContent = String(clips.length);
  $('#statSize').textContent = fmtSize(total);
  $('#statKey').textContent = prettyKey(settings.saveShortcut);
  $('#sideHotkey').textContent = prettyKey(settings.saveShortcut);
  $('#heroSeconds').textContent = String(settings.clipSeconds || 30);

  const recent = $('#recentList');
  recent.innerHTML = '';
  if (!clips.length) {
    const p = document.createElement('p');
    p.className = 'mini-empty';
    p.textContent = 'No clips yet.';
    recent.appendChild(p);
    return;
  }
  for (const clip of clips.slice(0, 3)) {
    const item = document.createElement('button');
    item.className = 'mini-card';
    const img = document.createElement('img');
    img.alt = '';
    item.appendChild(img);
    const label = document.createElement('span');
    label.textContent = clip.title;
    item.appendChild(label);
    window.api.clipThumb(clip.path).then((url) => {
      if (url) img.src = url;
    });
    item.onclick = () => openPlayer(clip);
    recent.appendChild(item);
  }
}

function renderClips() {
  const feed = $('#feed');
  const items = clips.filter((c) =>
    query ? c.title.toLowerCase().includes(query.toLowerCase()) : true
  );

  $('#clipsSub').textContent = clips.length
    ? `${clips.length} clip${clips.length === 1 ? '' : 's'} in ${settings.saveFolder}`
    : 'No clips yet.';

  $('#feedEmpty').style.display = items.length ? 'none' : 'block';
  $('#feedEmpty').textContent = query && !items.length
    ? 'No clip matches your search.'
    : 'No clips yet. Turn the buffer on, then press your save key.';

  feed.innerHTML = '';
  for (const clip of items) feed.appendChild(buildCard(clip));
}

function renderStatus() {
  const tag = $('#recDot');
  const text = $('#recText');
  const button = $('#toggleBuffer');
  tag.classList.toggle('on', status.running);
  tag.textContent = status.running ? 'REC' : 'OFF';
  if (status.running) {
    text.textContent = `Buffer on. Last ${settings.clipSeconds || 30} seconds. ${settings.fps || 60} fps.`;
  } else {
    text.textContent = status.error ? `Buffer off. ${status.error}` : 'Replay buffer is off';
  }
  button.textContent = status.running ? 'Stop buffer' : 'Start buffer';
  document.body.classList.toggle('recording', status.running);
}

function renderSettings() {
  $('#saveFolder').value = settings.saveFolder || '';
  $('#clipSeconds').value = settings.clipSeconds ?? 30;
  $('#fps').value = String(settings.fps ?? 60);
  $('#audio').checked = settings.audio !== false;
  $('#startOnLaunch').checked = settings.startOnLaunch !== false;
  $('#clipTwoKills').checked = settings.clipTwoKills !== false;
  $('#clipThreeKills').checked = settings.clipThreeKills !== false;
  $('#clipFourKills').checked = settings.clipFourKills !== false;
  $('#clipAce').checked = settings.clipAce !== false;
  $('#saveShortcut').value = settings.saveShortcut || '';
  $('#toggleShortcut').value = settings.toggleShortcut || '';
  const select = $('#monitor');
  const current = settings.monitor || '';
  select.innerHTML = '';
  const screen = document.createElement('option');
  screen.value = '';
  screen.textContent = 'First screen (automatic)';
  select.appendChild(screen);
  for (const name of monitors) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    select.appendChild(option);
  }
  select.value = monitors.includes(current) ? current : '';
}

let monitors = [];

async function refresh() {
  clips = await window.api.listClips();
  renderHome();
  renderClips();
}

async function saveSettings(patch, statusEl, okText) {
  const res = await window.api.setSettings(patch);
  settings = res.settings;
  renderHome();
  renderStatus();
  if (statusEl) {
    const keyProblem = res.keys.saveOk === false || res.keys.toggleOk === false;
    statusEl.textContent = keyProblem
      ? 'Saved, but a key is used by another app. Try a different one.'
      : okText;
  }
  return res;
}

async function saveClipNow() {
  const button = $('#saveNow');
  button.disabled = true;
  const res = await window.api.saveClip();
  button.disabled = false;
  if (res.ok) {
    await refresh();
  } else {
    toast(res.error || 'Could not save a clip');
  }
}

function init() {
  $$('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => showView(btn.dataset.view));
  });

  $('#goClips').onclick = () => showView('clips');
  $('#goClips2').onclick = () => showView('clips');
  $('#saveNow').onclick = saveClipNow;
  $('#saveClipBtn').onclick = saveClipNow;
  $('#openFolder').onclick = () => window.api.openFolder();

  $('#toggleBuffer').onclick = async () => {
    if (status.running) {
      await window.api.stopBuffer();
    } else {
      await window.api.startBuffer();
    }
    status = await window.api.bufferStatus();
    renderStatus();
  };

  $('#search').addEventListener('input', (e) => {
    query = e.target.value.trim();
    renderClips();
  });

  const applyKey = (field, statusEl, okText, failText) => async (value) => {
    const res = await saveSettings({ [field]: value }, statusEl, okText);
    if (res.keys.saveOk === false || res.keys.toggleOk === false) statusEl.textContent = failText;
  };

  listenForKeys(
    $('#saveShortcut'),
    $('#saveKeyStatus'),
    applyKey('saveShortcut', $('#saveKeyStatus'), 'Save key saved.', 'Saved, but this desktop blocks this key. Try F9.')
  );
  listenForKeys(
    $('#toggleShortcut'),
    $('#toggleKeyStatus'),
    applyKey('toggleShortcut', $('#toggleKeyStatus'), 'Show window key saved.', 'Saved, but this desktop blocks this key. Try F9.')
  );

  $('#browseFolder').onclick = async () => {
    const folder = await window.api.chooseFolder();
    if (folder) $('#saveFolder').value = folder;
  };

  $('#saveSettings').onclick = async () => {
    await saveSettings(
      {
        saveFolder: $('#saveFolder').value.trim(),
        clipSeconds: Number($('#clipSeconds').value),
        fps: Number($('#fps').value),
        monitor: $('#monitor').value,
        audio: $('#audio').checked,
        startOnLaunch: $('#startOnLaunch').checked,
        clipTwoKills: $('#clipTwoKills').checked,
        clipThreeKills: $('#clipThreeKills').checked,
        clipFourKills: $('#clipFourKills').checked,
        clipAce: $('#clipAce').checked
      },
      $('#settingsStatus'),
      'Settings saved.'
    );
    renderSettings();
    await refresh();
  };

  $('#playerClose').onclick = closePlayer;
  $('#playerFolder').onclick = () => {
    if (playerFile) window.api.revealClip(playerFile);
  };
  $('#player').onclick = (e) => {
    if (e.target.id === 'player') closePlayer();
  };
  playerVideo().addEventListener('error', async () => {
    if (!playerFile) return;
    toast('Cannot play this clip here. Opening your video player.');
    closePlayer();
    await window.api.openExternal(playerFile);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#player').hidden) closePlayer();
      else window.api.hideWindow();
    }
    if (e.key === '1' && (e.ctrlKey || e.metaKey)) showView('home');
    if (e.key === '2' && (e.ctrlKey || e.metaKey)) showView('clips');
    if (e.key === '3' && (e.ctrlKey || e.metaKey)) showView('settings');
  });

  window.api.onClipsChanged(refresh);
  window.api.onBufferStatus((next) => {
    status = next;
    renderStatus();
  });
  window.api.onToast((message) => toast(message));
  window.api.onClipSaved(() => {
    showSavedBanner();
    refresh();
  });

  Promise.all([
    window.api.getSettings(),
    window.api.appInfo(),
    window.api.bufferStatus(),
    window.api.listMonitors()
  ]).then(([s, info, st, list]) => {
    settings = s;
    status = st;
    monitors = list;
    renderSettings();
    renderStatus();
    renderHome();
    $('#about').textContent =
      `PurrClip ${info.version}, Electron ${info.electron}, ${info.platform}\n` +
      `Clips folder: ${info.clipFolder}`;
    const broken = [];
    if (info.keys.saveOk === false) broken.push(`save key ${settings.saveShortcut}`);
    if (info.keys.toggleOk === false) broken.push(`show window key ${settings.toggleShortcut}`);
    $('#keysState').textContent = broken.length
      ? `This desktop does not allow: ${broken.join(' and ')}. Pick another key or add a desktop key that runs purrclip --show.`
      : '';
  });

  refresh();
}

init();

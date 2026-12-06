// Solo: the Electron shell. Window + menu bar icon, the API the UI calls, and the engine
// that keeps running in the background when the window is closed.
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, Notification, shell, nativeTheme } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { LLM } = require('./llm');
const { Engine, normTag } = require('./engine');
const { Guard } = require('./guard');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const HOME = process.env.SOLO_HOME || path.join(app.getPath('userData'));
const store = new Store(HOME);
const guard = new Guard(() => store.data.settings);
const llm = new LLM(() => store.data.settings, guard);
const engine = new Engine(store, llm);
const d = () => store.data;

let win = null, tray = null, quitting = false;

// ---------- views ----------
const TAU_POST = 3 * 36e5, TAU_COMMENT = 1.5 * 36e5;
function score(x, tau) {
  if (x.deleted) return 0;
  const age = Date.now() - x.created;
  return Math.round(x.q * (1 - Math.exp(-age / tau))) + (x.userVote || 0) + (x.mine ? 1 : 0);
}
function postView(p) {
  const cs = store.commentsOf(p.id);
  return {
    id: p.id, sub: p.sub, author: p.mine ? d().me.name : p.author, title: p.title, body: p.body,
    link: p.link, source: p.source, kind: p.kind, created: p.created, tags: p.tags || [],
    score: score(p, TAU_POST), userVote: p.userVote || 0, mine: !!p.mine,
    comments: cs.filter(c => !c.deleted).length,
    youCommented: cs.some(c => c.mine),
  };
}
function commentView(c) {
  return {
    id: c.id, postId: c.postId, parentId: c.parentId, author: c.deleted ? '[deleted]' : (c.mine ? d().me.name : c.author),
    body: c.body, created: c.created, score: score(c, TAU_COMMENT), userVote: c.userVote || 0,
    mine: !!c.mine, op: !!c.op, deleted: !!c.deleted,
  };
}
function hot(p) {
  const s = score(p, TAU_POST);
  return Math.sign(s) * Math.log10(Math.max(Math.abs(s), 1)) + p.created / (5 * 36e5);
}
function mutedPost(p) {
  const tags = p.tags || [];
  return tags.length && tags.some(t => d().interests[t] && d().interests[t].muted);
}

const api = {
  state() {
    const strangers = new Set();
    for (const p of d().posts) if (!p.mine) strangers.add(p.author);
    for (const c of d().comments) if (!c.mine) strangers.add(c.author);
    const interestMap = {};
    for (const [t, i] of Object.entries(d().interests)) interestMap[t] = { w: i.w, muted: !!i.muted, pinned: !!i.pinned };
    const topInterests = Object.entries(d().interests).filter(([, i]) => !i.muted)
      .sort((a, b) => b[1].w - a[1].w).slice(0, 12).map(([tag]) => ({ tag, sub: d().tagToSub[tag] || null }));
    return {
      me: d().me, settings: d().settings, status: engine.status,
      unread: d().inbox.filter(i => !i.read).length,
      subs: api.subs(), interestMap, topInterests,
      counts: { posts: d().posts.length, comments: d().comments.length, strangers: strangers.size },
    };
  },
  nudge({ sub } = {}) {
    const s = sub && d().subs[sub];
    const topic = s && (s.tags || [])[0];
    engine.urgent.push({ type: 'thread', sub: s ? s.name : undefined, topic: topic || undefined, due: Date.now() });
    engine.wake();
    return true;
  },
  subs() {
    const counts = {};
    for (const p of d().posts) counts[p.sub] = (counts[p.sub] || 0) + 1;
    const w = sub => Math.max(0, ...(sub.tags || []).map(t => (d().interests[t] && !d().interests[t].muted && d().interests[t].w) || 0));
    return Object.values(d().subs)
      .map(s => ({ name: s.name, about: s.about, created: s.created, mine: !!s.mine, tags: s.tags || [], posts: counts[s.name] || 0, weight: w(s) }))
      .sort((a, b) => b.weight - a.weight || b.posts - a.posts);
  },
  feed({ sub, sort = 'hot', author, q, limit = 30, offset = 0 } = {}) {
    let list = d().posts;
    if (sub) list = list.filter(p => p.sub === sub);
    else if (!author && !q) list = list.filter(p => !mutedPost(p));
    if (author) list = list.filter(p => (p.mine ? d().me.name : p.author) === author);
    if (q) { const s = q.toLowerCase(); list = list.filter(p => (p.title + ' ' + (p.body || '') + ' ' + p.sub).toLowerCase().includes(s)); }
    const key = sort === 'new' ? p => p.created : sort === 'top' ? p => score(p, TAU_POST) : hot;
    list = [...list].sort((a, b) => key(b) - key(a));
    return { total: list.length, posts: list.slice(offset, offset + limit).map(postView) };
  },
  post(id) {
    const p = store.postById.get(id);
    if (!p) return null;
    return { post: postView(p), comments: store.commentsOf(id).map(commentView), sub: d().subs[p.sub] || { name: p.sub } };
  },
  user(name) {
    const isMe = name === d().me.name;
    const posts = d().posts.filter(p => isMe ? p.mine : p.author === name && !p.mine).sort((a, b) => b.created - a.created).map(postView);
    const comments = d().comments.filter(c => !c.deleted && (isMe ? c.mine : c.author === name && !c.mine))
      .sort((a, b) => b.created - a.created).slice(0, 200)
      .map(c => ({ ...commentView(c), postTitle: (store.postById.get(c.postId) || {}).title, sub: (store.postById.get(c.postId) || {}).sub }));
    const karma = posts.reduce((s, p) => s + p.score, 0) + comments.reduce((s, c) => s + c.score, 0);
    const first = Math.min(...[...posts, ...comments].map(x => x.created), Date.now());
    return { name, isMe, posts, comments, karma, first };
  },
  inbox() {
    return d().inbox.slice().reverse().slice(0, 300).map(i => {
      const c = store.commentById.get(i.commentId), p = store.postById.get(i.postId);
      if (!c || !p) return null;
      const parent = c.parentId && store.commentById.get(c.parentId);
      return { ...i, comment: commentView(c), postTitle: p.title, sub: p.sub, context: parent ? parent.body : p.title };
    }).filter(Boolean);
  },
  markRead(id) {
    for (const i of d().inbox) if (!id || i.id === id) i.read = true;
    store.save(); updateTray(); push({ type: 'unread', unread: api.state().unread });
  },
  submitPost({ sub, newSub, title, body, link }) {
    title = (title || '').trim();
    if (!title) throw new Error('A title is required');
    if (newSub) {
      const name = newSub.name.replace(/^s\//i, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 21);
      if (!name) throw new Error('Community name needs letters or numbers');
      if (!d().subs[name]) d().subs[name] = { name, about: (newSub.about || '').trim(), tags: [], created: Date.now(), mine: true };
      sub = name;
    }
    if (!d().subs[sub]) throw new Error('Pick a community');
    const post = store.addPost({
      id: store.id('p'), sub, author: d().me.name, mine: true, title, body: (body || '').trim(),
      link: (link || '').trim() || null, kind: 'yours', tags: [...(d().subs[sub].tags || [])],
      created: Date.now(), q: engine.qMine(true), userVote: 0,
    });
    engine.onUserPost(post);
    push({ type: 'post', post: postView(post) });
    return postView(post);
  },
  submitComment({ postId, parentId, body }) {
    body = (body || '').trim();
    if (!body || !store.postById.get(postId)) throw new Error('Nothing to post');
    const c = store.addComment({
      id: store.id('c'), postId, parentId: parentId || null, author: d().me.name, mine: true, body,
      created: Date.now(), q: engine.qMine(false), userVote: 0, op: !!store.postById.get(postId).mine,
    });
    engine.onUserComment(c);
    return commentView(c);
  },
  editComment({ id, body }) {
    const c = store.commentById.get(id);
    if (c && c.mine && body.trim()) { c.body = body.trim(); c.edited = Date.now(); store.save(); }
    return c && commentView(c);
  },
  vote({ kind, id, dir }) {
    const item = kind === 'post' ? store.postById.get(id) : store.commentById.get(id);
    if (!item) return null;
    const prev = item.userVote || 0;
    item.userVote = dir;
    if (!item.mine) engine.learnFromVote(kind, item, dir, prev);
    store.save();
    return { score: score(item, kind === 'post' ? TAU_POST : TAU_COMMENT), userVote: dir };
  },
  deletePost(id) { const p = store.postById.get(id); if (p && p.mine) store.removePost(id); return true; },
  deleteComment(id) { const c = store.commentById.get(id); if (c && c.mine) store.removeComment(id); return true; },
  interests() {
    return Object.entries(d().interests).map(([tag, i]) => ({ tag, ...i, sub: d().tagToSub[tag] || null }))
      .sort((a, b) => (a.muted - b.muted) || b.w - a.w);
  },
  setInterest({ tag, patch }) {
    const i = d().interests[tag];
    if (!i) return;
    if ('pinned' in patch) i.pinned = !!patch.pinned;
    if ('muted' in patch) i.muted = !!patch.muted;
    if ('w' in patch) i.w = Math.max(0, Math.min(10, +patch.w));
    if (patch.muted === false && i.w < 1) i.w = 1;
    store.save();
    return api.interests();
  },
  addInterest(tag) {
    tag = normTag(tag);
    if (!tag) return api.interests();
    if (!d().interests[tag]) d().interests[tag] = { w: 3, source: 'manual', added: Date.now() };
    else { d().interests[tag].muted = false; d().interests[tag].w = Math.max(3, d().interests[tag].w); }
    engine.subFor(tag);
    store.save();
    return api.interests();
  },
  removeInterest(tag) { delete d().interests[tag]; store.save(); return api.interests(); },
  createSub({ name, about }) {
    name = (name || '').replace(/^s\//i, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 21);
    if (!name) throw new Error('Community name needs letters or numbers');
    if (!d().subs[name]) {
      const tag = normTag(name.replace(/([a-z])([A-Z])/g, '$1 $2'));
      d().subs[name] = { name, about: (about || '').trim(), tags: [tag], created: Date.now(), mine: true };
      d().tagToSub[tag] = name;
      if (!d().interests[tag]) d().interests[tag] = { w: 3, source: 'manual', added: Date.now() };
      store.save();
      engine.urgent.push({ type: 'thread', sub: name, topic: tag, due: Date.now() + 1000 });
      engine.urgent.push({ type: 'thread', sub: name, topic: tag, due: Date.now() + 8000 });
      engine.wake();
    }
    return name;
  },
  setSettings(patch) {
    Object.assign(d().settings, patch);
    if ('openAtLogin' in patch) setLogin(!!patch.openAtLogin);
    store.save();
    engine.wake();
    updateTray();
    return d().settings;
  },
  onboard({ name, interests, openAtLogin }) {
    name = (name || '').replace(/^u\//i, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20);
    if (!name) throw new Error('Pick a username');
    d().me.name = name;
    for (const t of interests || []) {
      const tag = normTag(t);
      if (!tag) continue;
      d().interests[tag] = { w: 3, source: 'pick', added: Date.now() };
      engine.subFor(tag);
    }
    d().me.onboarded = true;
    d().settings.openAtLogin = !!openAtLogin;
    setLogin(!!openAtLogin);
    store.save();
    engine.nextBackground = 0;
    engine.wake();
    return api.state();
  },
  async ollama() {
    const st = await llm.status();
    return { ...st, model: d().settings.model };
  },
  async pull() {
    await llm.ensureServer();
    llm.pull(p => push({ type: 'pull', pulling: p })).then(() => engine.wake()).catch(e => push({ type: 'pull', error: e.message }));
    return true;
  },
  reset() {
    engine.urgent = []; engine.jobs = [];
    store.reset();
    updateTray();
    return true;
  },
  openExternal(url) { if (/^https?:\/\//.test(url)) shell.openExternal(url); },
};

ipcMain.handle('solo', async (_e, name, args) => {
  if (!api[name]) throw new Error('unknown call ' + name);
  return api[name](...(args || []));
});

function push(ev) {
  if (win && !win.isDestroyed()) win.webContents.send('solo:event', ev);
}

engine.on('status', st => { push({ type: 'status', status: st }); updateTray(); });
engine.on('post', p => push({ type: 'post', post: postView(p) }));
engine.on('comment', c => push({ type: 'comment', comment: commentView(c) }));
engine.on('interests', () => push({ type: 'interests' }));
engine.on('subs', () => push({ type: 'subs' }));
engine.on('inbox', ({ item, comment, post }) => {
  const unread = d().inbox.filter(i => !i.read).length;
  push({ type: 'unread', unread });
  updateTray();
  const focused = win && !win.isDestroyed() && win.isVisible() && win.isFocused();
  if (d().settings.notify && !focused && Notification.isSupported()) {
    const what = item.type === 'post_reply' ? 'your post' : item.type === 'mention' ? 'a thread (mentioned you)' : 'your comment';
    const n = new Notification({ title: `u/${comment.author} replied to ${what}`, subtitle: `s/${post.sub}`, body: comment.body.slice(0, 180), silent: false });
    n.on('click', () => { showWindow(); push({ type: 'navigate', hash: `#/p/${post.id}?c=${comment.id}` }); });
    n.show();
  }
});

// ---------- window / tray ----------
function setLogin(on) {
  try { app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true }); } catch { /* dev builds */ }
}

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1220, height: 860, minWidth: 760, minHeight: 520, show: false,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 17 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#101112' : '#eceef0',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '../ui/index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { api.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); api.openExternal(url); } });
  win.once('ready-to-show', () => { if (show) showWindow(); });
  win.on('close', e => {
    if (quitting) return;
    e.preventDefault();          // keep running in the menu bar
    win.hide();
    if (app.dock) app.dock.hide();
    engine.visible = false;
  });
  win.on('show', () => { engine.visible = true; });
}

function showWindow() {
  if (!win || win.isDestroyed()) createWindow(true);
  if (app.dock) app.dock.show();
  win.show(); win.focus();
  engine.visible = true;
}

function statusLine() {
  const st = engine.status;
  switch (st.state) {
    case 'writing': return `u/${st.author} is writing in s/${st.sub}`;
    case 'learning': return 'Learning what you like';
    case 'offline': return 'Ollama is not running';
    case 'no-model': return `Model ${d().settings.model} not downloaded`;
    case 'pulling': return 'Downloading model…';
    case 'paused': return 'Paused';
    case 'setup': return 'Waiting for setup';
    case 'error': return 'Last write failed, retrying';
    case 'waiting': return st.message || 'Waiting';
    default: return 'Idle, more soon';
  }
}

let trayTimer = null;
function updateTray() {
  if (!tray) return;
  clearTimeout(trayTimer);
  trayTimer = setTimeout(() => {
    const unread = d().inbox.filter(i => !i.read).length;
    tray.setTitle(unread ? ' ' + unread : '');
    tray.setToolTip('Solo: ' + statusLine());
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Solo', click: showWindow },
      { label: unread ? `Inbox (${unread} new)` : 'Inbox', click: () => { showWindow(); push({ type: 'navigate', hash: '#/inbox' }); } },
      { type: 'separator' },
      { label: statusLine(), enabled: false },
      { label: d().settings.paused ? 'Resume AI users' : 'Pause AI users', click: () => api.setSettings({ paused: !d().settings.paused }) },
      { type: 'separator' },
      { label: 'Quit Solo', accelerator: 'Cmd+Q', click: () => { quitting = true; app.quit(); } },
    ]));
  }, 150);
}

app.on('second-instance', showWindow);
app.on('activate', showWindow);
app.on('before-quit', () => { quitting = true; store.flush(); });
app.on('window-all-closed', () => { /* stay alive in the menu bar */ });

app.whenReady().then(() => {
  guard.power = require('electron').powerMonitor;
  const icon = nativeImage.createFromPath(path.join(__dirname, '../assets/trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.on('click', () => tray.popUpContextMenu());
  updateTray();

  const login = app.getLoginItemSettings();
  const hidden = login.wasOpenedAsHidden || login.wasOpenedAtLogin || process.argv.includes('--hidden');
  createWindow(!hidden);
  if (hidden && app.dock) { app.dock.hide(); engine.visible = false; }
  engine.start();
  setInterval(() => updateTray(), 60000);
});

// Solo: the Electron shell. Window + menu bar icon, the API the UI calls, and the engine
// that keeps running in the background when the window is closed.
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, Notification, shell, nativeTheme } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { LLM } = require('./llm');
const { Engine, normTag } = require('./engine');
const { Guard } = require('./guard');
const { CloudLink } = require('./cloud');
const { Pfps } = require('./pfp');

// a test copy with its own data folder (SOLO_HOME) can run next to the real app
if (process.env.SOLO_HOME) app.setPath('userData', process.env.SOLO_HOME);
else if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const HOME = process.env.SOLO_HOME || path.join(app.getPath('userData'));
const store = new Store(HOME);
const guard = new Guard(() => store.data.settings);
const llm = new LLM(() => store.data.settings, guard);
const engine = new Engine(store, llm);
const d = () => store.data;
const pfps = new Pfps(store);
// test copies and screenshot runs never talk to the real server
const cloud = new CloudLink(store, engine, (got, awayFrom) => welcomeBack(got, awayFrom));
const cloudAllowed = !process.env.SOLO_HOME && !process.env.SOLO_SHOTS;

let win = null, tray = null, quitting = false;

// ---------- views ----------
const TAU_POST = 3 * 36e5, TAU_COMMENT = 1.5 * 36e5;
function score(x, tau) {
  if (x.deleted) return 0;
  const age = Date.now() - x.created;
  return Math.round(x.q * (1 - Math.exp(-age / tau))) + (x.userVote || 0) + (x.mine ? 1 : 0);
}
const FLAIRS = { question: 'Question', discussion: 'Discussion', story: 'Story', 'hot take': 'Hot take', recommendation: 'Recommendation', news: 'News', 'shower thought': 'Shower thought', rant: 'Rant', poll: 'Poll', pic: 'Pic', meme: 'Meme', screenshot: 'Screenshot', til: 'TIFO', tip: 'Tip' };
function ratio(x) {
  const h = [...x.id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7) >>> 0;
  return x.q < 0 ? 28 + h % 30 : x.q < 20 ? 72 + h % 20 : 86 + h % 13;
}
function pollView(p, s) {
  if (!p.poll) return null;
  const total = Math.max(2, Math.round(Math.abs(s) * 1.6 + store.commentsOf(p.id).length * 2));
  const sum = p.poll.options.reduce((a, o) => a + o.w, 0);
  const options = p.poll.options.map((o, i) => ({ text: o.text, votes: Math.round(total * o.w / sum) + (p.poll.choice === i ? 1 : 0) }));
  return { options, choice: p.poll.choice, total: options.reduce((a, o) => a + o.votes, 0) };
}
const AWARDS = { gold: 'Gold', helpful: 'Helpful', wholesome: 'Wholesome', lol: 'LOL', fire: 'Fire' };
const awardsOf = x => (x.awards || []).reduce((m, a) => { m[a.k] = (m[a.k] || 0) + 1; return m; }, {});
function postView(p) {
  const cs = store.commentsOf(p.id);
  const sc = score(p, TAU_POST);
  return {
    flair: p.flair || FLAIRS[p.kind] || null, thumb: p.thumb || null, image: p.image || null, meme: p.meme || null, shot: p.shot || null, ratio: ratio(p), poll: pollView(p, sc),
    saved: !!(d().saved || {})[p.id], edited: p.edited || null,
    id: p.id, sub: p.sub, author: p.mine ? d().me.name : p.author, title: p.title, body: p.body,
    link: p.link, source: p.source, kind: p.kind, created: p.created, tags: p.tags || [],
    score: sc, userVote: p.userVote || 0, mine: !!p.mine,
    comments: cs.filter(c => !c.deleted && !c.mod).length,
    youCommented: cs.some(c => c.mine), awards: awardsOf(p), pfp: p.mine ? null : pfps.of(p.author, p.sub),
  };
}
function commentView(c) {
  return {
    id: c.id, postId: c.postId, parentId: c.parentId, author: c.deleted ? '[deleted]' : (c.mine ? d().me.name : c.author),
    body: c.body, created: c.created, score: score(c, TAU_COMMENT), userVote: c.userVote || 0,
    mine: !!c.mine, op: !!c.op, deleted: !!c.deleted, mod: !!c.mod, sticky: !!c.sticky, edited: c.edited || null, awards: awardsOf(c),
    pfp: c.mine || c.deleted ? null : pfps.of(c.author, (store.postById.get(c.postId) || {}).sub),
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
      chatUnread: chatUnread(),
      subs: api.subs(), interestMap, topInterests, pfps: pfps.map(),
      counts: { posts: d().posts.length, comments: d().comments.length, strangers: strangers.size },
      recent: Object.entries(d().visits || {}).sort((a, b) => b[1] - a[1]).map(([id]) => store.postById.get(id)).filter(Boolean).slice(0, 5).map(postView),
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
      .map(s => ({ name: s.name, about: s.about, created: s.created, mine: !!s.mine, classic: !!s.classic, tags: s.tags || [], posts: counts[s.name] || 0, weight: w(s), mods: ((d().regulars || {})[s.name] || []).filter(r => r.mod).map(r => (pfps.of(r.name, s.name), r.name)) }))
      .sort((a, b) => b.weight - a.weight || b.posts - a.posts);
  },
  feed({ sub, sort = 'hot', author, q, flair, mode, limit = 30, offset = 0 } = {}) {
    let list = d().posts;
    const hidden = d().hidden || {};
    if (mode === 'saved') list = list.filter(p => (d().saved || {})[p.id]);
    else if (!author) list = list.filter(p => !hidden[p.id]);
    if (sub) list = list.filter(p => p.sub === sub);
    else if (!author && !q && mode !== 'saved') list = list.filter(p => !mutedPost(p));
    if (flair) list = list.filter(p => (p.flair || FLAIRS[p.kind]) === flair);
    if (author) list = list.filter(p => (p.mine ? d().me.name : p.author) === author);
    if (q) { const s = q.toLowerCase(); list = list.filter(p => (p.title + ' ' + (p.body || '') + ' ' + p.sub).toLowerCase().includes(s)); }
    // Home is "for you": hot, boosted by how much you like each thread's topics. Popular is plain hot.
    const boost = p => Math.log1p(Math.max(0, ...(p.tags || []).map(t => (d().interests[t] && d().interests[t].w) || 0))) * 0.45;
    const key = sort === 'new' ? p => p.created : sort === 'top' ? p => score(p, TAU_POST)
      : sort === 'rising' ? p => score(p, TAU_POST) / Math.pow((Date.now() - p.created) / 36e5 + 2, 1.5)
      : (!sub && !author && !q && mode === 'home') ? p => hot(p) + boost(p) : hot;
    list = [...list].sort((a, b) => key(b) - key(a));
    return { total: list.length, posts: list.slice(offset, offset + limit).map(postView) };
  },
  post(id, { visit } = {}) {
    const p = store.postById.get(id);
    if (!p) return null;
    d().visits = d().visits || {};
    const lastVisit = d().visits[id] || 0;
    if (visit) { d().visits[id] = Date.now(); store.save(); }
    const related = d().posts.filter(x => x.id !== id && x.sub === p.sub).sort((a, b) => hot(b) - hot(a)).slice(0, 5).map(postView);
    return { post: postView(p), comments: store.commentsOf(id).map(commentView), sub: d().subs[p.sub] || { name: p.sub }, lastVisit, related, facts: (p.facts || []).map(f => ({ title: f.title, url: f.url })) };
  },
  trending() {
    const cut = Date.now() - 864e5;
    return d().posts.filter(p => p.created > cut && !mutedPost(p) && !(d().hidden || {})[p.id])
      .sort((a, b) => (b.thumb ? 1 : 0) - (a.thumb ? 1 : 0) || score(b, TAU_POST) - score(a, TAU_POST)).slice(0, 4).map(postView);
  },
  save(id) { d().saved = d().saved || {}; if (d().saved[id]) delete d().saved[id]; else d().saved[id] = Date.now(); store.save(); return !!d().saved[id]; },
  hide(id) { d().hidden = d().hidden || {}; if (d().hidden[id]) delete d().hidden[id]; else d().hidden[id] = Date.now(); store.save(); return !!d().hidden[id]; },
  votePoll({ id, choice }) {
    const p = store.postById.get(id);
    if (!p || !p.poll || p.poll.choice != null) return null;
    p.poll.choice = choice;
    if (!p.mine) for (const t of p.tags || []) engine.bump(t, 0.3, 'vote');
    store.save();
    return postView(p).poll;
  },
  async bio(name) { try { return await engine.bio(name); } catch { return null; } },
  editPost({ id, body }) {
    const p = store.postById.get(id);
    if (p && p.mine) { p.body = (body || '').trim(); p.edited = Date.now(); store.save(); }
    return p && postView(p);
  },
  user(name) {
    const isMe = name === d().me.name;
    const posts = d().posts.filter(p => isMe ? p.mine : p.author === name && !p.mine).sort((a, b) => b.created - a.created).map(postView);
    const comments = d().comments.filter(c => !c.deleted && (isMe ? c.mine : c.author === name && !c.mine))
      .sort((a, b) => b.created - a.created).slice(0, 200)
      .map(c => ({ ...commentView(c), postTitle: (store.postById.get(c.postId) || {}).title, sub: (store.postById.get(c.postId) || {}).sub }));
    const karma = posts.reduce((s, p) => s + p.score, 0) + comments.reduce((s, c) => s + c.score, 0);
    const first = Math.min(...[...posts, ...comments].map(x => x.created), Date.now());
    const bio = isMe ? null : (d().bios || {})[name] || null;
    return { name, isMe, posts, comments, karma, first, bio, postKarma: posts.reduce((s, p) => s + p.score, 0), commentKarma: comments.reduce((s, c) => s + c.score, 0) };
  },
  chats() {
    return Object.values(d().chats || {}).filter(c => c.msgs.length).map(c => ({ name: c.name, unread: c.unread || 0, last: c.msgs[c.msgs.length - 1], bio: (d().bios || {})[c.name] || null }))
      .sort((a, b) => b.last.at - a.last.at);
  },
  chat(name) {
    const c = (d().chats || {})[name];
    if (c && c.unread) { c.unread = 0; store.save(); push({ type: 'chatUnread', n: chatUnread() }); updateTray(); }
    const typing = engine.status.state === 'writing' && engine.status.what === 'dm' && engine.status.author === name;
    return { name, msgs: c ? c.msgs : [], typing, bio: (d().bios || {})[name] || null, known: engine.usedNames().has(name) };
  },
  award({ kind, id, type }) {
    if (!AWARDS[type]) throw new Error('Unknown award');
    const x = kind === 'post' ? store.postById.get(id) : store.commentById.get(id);
    if (!x || x.mine || x.mod) throw new Error("Can't award that");
    x.awards = x.awards || [];
    if (x.awards.some(a => a.from === 'me')) throw new Error('You already gave this an award');
    x.awards.push({ k: type, from: 'me', at: Date.now() });
    // the classic: they edit to say thanks (no model call, just how people do it)
    if (Math.random() < 0.55 && !/\n\n\*\*Edit/.test(x.body || '')) {
      const lines = { gold: ['thanks for the gold kind stranger', 'wow my first gold, thank you', 'thank you for the gold, did not expect this to blow up'],
        helpful: ['thanks for the award, glad it helped', 'appreciate the award!'], wholesome: ['aw thank you for the wholesome', 'this made my day, thanks'],
        lol: ['thanks for the award lol', 'glad someone laughed'], fire: ['thanks for the award!', 'appreciate it stranger'] }[type];
      const line = lines[Math.floor(Math.random() * lines.length)];
      x.body = (x.body || '') + `\n\n**Edit:** ${line}`;
      x.edited = Date.now();
    }
    store.save();
    return kind === 'post' ? postView(x) : commentView(x);
  },
  sendDM(name, body) {
    body = (body || '').trim();
    if (!body) throw new Error('Empty message');
    if (name === d().me.name) throw new Error("That's you");
    const ch = engine.chat(name);
    const m = { id: store.id('m'), from: 'me', body: body.slice(0, 4000), at: Date.now() };
    ch.msgs.push(m);
    store.save();
    engine.onUserDM(name);
    return m;
  },
  inbox() {
    return d().inbox.slice().reverse().slice(0, 300).map(i => {
      const c = i.commentId && store.commentById.get(i.commentId), p = store.postById.get(i.postId);
      if (!p || (i.commentId && !c)) return null;
      if (i.type === 'milestone' || i.type === 'award') return { ...i, comment: c ? commentView(c) : null, postTitle: p.title, sub: p.sub, context: c ? c.body : p.title };
      const parent = c.parentId && store.commentById.get(c.parentId);
      return { ...i, comment: commentView(c), postTitle: p.title, sub: p.sub, context: parent ? parent.body : p.title };
    }).filter(Boolean);
  },
  markRead(id) {
    for (const i of d().inbox) if (!id || i.id === id) i.read = true;
    store.save(); updateTray(); push({ type: 'unread', unread: api.state().unread });
  },
  submitPost({ sub, newSub, title, body, link, flair, pollOptions }) {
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
      link: (link || '').trim() || null, kind: pollOptions && pollOptions.length >= 2 ? 'poll' : 'yours', flair: flair || null, tags: [...(d().subs[sub].tags || [])],
      poll: pollOptions && pollOptions.length >= 2 ? { options: pollOptions.slice(0, 6).map(text => ({ text: String(text).slice(0, 80), w: 0.2 + Math.random() })), choice: null } : null,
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
  cloudStatus() { return cloudAllowed ? cloud.status() : { configured: false }; },
  awaySummary() { const a = d().away; return a && !a.seen ? a : null; },
  dismissAway() { if (d().away) { d().away.seen = true; store.save(); } return true; },
  setSettings(patch) {
    Object.assign(d().settings, patch);
    if (cloudAllowed && ('cloud' in patch || 'cloudUrl' in patch || 'cloudKey' in patch)) cloud.ping();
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

const MILESTONES = [25, 100, 250, 500, 1000, 2500, 5000, 10000, 25000];
function checkMilestones() {
  if (!d().me || !d().me.onboarded) return;
  const names = [...engine.usedNames()].filter(n => n !== d().me.name && n !== 'AutoModerator');
  const out = [];
  const check = (x, kind) => {
    if (x.deleted) return;
    const sc = score(x, kind === 'post' ? TAU_POST : TAU_COMMENT);
    const m = MILESTONES.filter(v => sc >= v).pop();
    if (!m || m <= (x.milestone || 0)) return;
    x.milestone = m;
    const postId = kind === 'post' ? x.id : x.postId;
    out.push({ id: store.id('i'), type: 'milestone', n: m, kind, postId, commentId: kind === 'comment' ? x.id : null, at: Date.now(), read: false });
    // strangers hand out awards to things that do well
    if (names.length && Math.random() < (m >= 250 ? 0.6 : m >= 100 ? 0.35 : 0.12)) {
      const keys = Object.keys(AWARDS), k = m >= 1000 && Math.random() < 0.5 ? 'gold' : keys[Math.floor(Math.random() * keys.length)];
      const from = names[Math.floor(Math.random() * names.length)];
      x.awards = x.awards || [];
      x.awards.push({ k, from, at: Date.now() });
      out.push({ id: store.id('i'), type: 'award', award: k, from, kind, postId, commentId: kind === 'comment' ? x.id : null, at: Date.now() + 1, read: false });
    }
  };
  for (const p of d().posts) if (p.mine) check(p, 'post');
  for (const c of d().comments) if (c.mine) check(c, 'comment');
  if (!out.length) return;
  d().inbox.push(...out);
  store.save();
  push({ type: 'unread', unread: d().inbox.filter(i => !i.read).length });
  updateTray();
  const focused = win && !win.isDestroyed() && win.isVisible() && win.isFocused();
  if (d().settings.notify && !focused && Notification.isSupported()) {
    const top = out.find(i => i.type === 'award') || out[out.length - 1];
    const n = new Notification(top.type === 'award'
      ? { title: `u/${top.from} gave your ${top.kind} ${AWARDS[top.award]}`, body: (store.postById.get(top.postId) || {}).title || '' }
      : { title: `Your ${top.kind} passed ${top.n.toLocaleString()} upvotes`, body: (store.postById.get(top.postId) || {}).title || '' });
    n.on('click', () => { showWindow(); push({ type: 'navigate', hash: `#/p/${top.postId}${top.commentId ? '?c=' + top.commentId : ''}` }); });
    n.show();
  }
}
setInterval(() => { try { checkMilestones(); } catch (e) { console.error('milestones', e); } }, 45000);

function chatUnread() { return Object.values(d().chats || {}).reduce((n, c) => n + (c.unread || 0), 0); }

function push(ev) {
  if (win && !win.isDestroyed()) win.webContents.send('solo:event', ev);
}

engine.on('status', st => { push({ type: 'status', status: st }); updateTray(); });
engine.on('post', p => push({ type: 'post', post: postView(p) }));
engine.on('comment', c => push({ type: 'comment', comment: commentView(c) }));
engine.on('interests', () => push({ type: 'interests' }));
engine.on('dm', ({ name, msg }) => {
  push({ type: 'dm', name, msg });
  push({ type: 'chatUnread', n: chatUnread() });
  updateTray();
  const focused = win && !win.isDestroyed() && win.isVisible() && win.isFocused();
  if (d().settings.notify && !focused && Notification.isSupported()) {
    const n = new Notification({ title: `u/${name}`, subtitle: 'Chat', body: msg.body.slice(0, 180) });
    n.on('click', () => { showWindow(); push({ type: 'navigate', hash: '#/chat/' + encodeURIComponent(name) }); });
    n.show();
  }
});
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
    const unread = d().inbox.filter(i => !i.read).length, chats = chatUnread();
    tray.setTitle(unread + chats ? ' ' + (unread + chats) : '');
    tray.setToolTip('Solo: ' + statusLine());
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Solo', click: showWindow },
      { label: unread ? `Inbox (${unread} new)` : 'Inbox', click: () => { showWindow(); push({ type: 'navigate', hash: '#/inbox' }); } },
      { label: chats ? `Chats (${chats} new)` : 'Chats', click: () => { showWindow(); push({ type: 'navigate', hash: '#/chat' }); } },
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
app.on('before-quit', e => {
  quitting = true; store.flush();
  // hand the board to the server before going (at most a few seconds)
  if (cloudAllowed && cloud.on && !cloud.leaving) {
    e.preventDefault(); cloud.leaving = true;
    cloud.ping({ away: true, ms: 4000 }).finally(() => app.quit());
  }
});

// coming back: what the server wrote while you were gone
function welcomeBack(got, awayFrom) {
  const replies = got.inbox.filter(i => ['comment_reply', 'post_reply', 'mention'].includes(i.type)).length;
  const prev = d().away && !d().away.seen ? d().away : null;
  const a = {
    from: prev ? prev.from : awayFrom || Date.now(), to: Date.now(), seen: false,
    threads: (prev ? prev.threads : 0) + got.posts.length,
    comments: (prev ? prev.comments : 0) + got.comments.length,
    replies: (prev ? prev.replies : 0) + replies,
    dms: (prev ? prev.dms : 0) + got.msgs.length,
    people: [...new Set([...(prev ? prev.people : []), ...got.msgs.map(m => m.from)])].slice(0, 6),
    top: [...got.posts.map(p => ({ id: p.id, title: p.title, sub: p.sub })), ...(prev ? prev.top : [])].slice(0, 4),
  };
  d().away = a; store.save();
  push({ type: 'away' }); push({ type: 'unread', unread: d().inbox.filter(i => !i.read).length }); push({ type: 'chatUnread', n: chatUnread() }); push({ type: 'subs' });
  updateTray();
  const bits = [a.replies && plural(a.replies, 'reply', 'replies'), a.dms && plural(a.dms, 'DM'), a.comments && plural(a.comments, 'new comment'), a.threads && plural(a.threads, 'new thread')].filter(Boolean);
  if (d().settings.notify && bits.length && Notification.isSupported()) {
    const n = new Notification({ title: 'While you were away', body: bits.join(', ') });
    n.on('click', () => { showWindow(); push({ type: 'navigate', hash: '#/' }); });
    n.show();
  }
}
function plural(n, one, many) { return `${n} ${n === 1 ? one : many || one + 's'}`; }
app.on('window-all-closed', () => { /* stay alive in the menu bar */ });

async function shots(dir) {
  const fs = require('fs');
  fs.mkdirSync(dir, { recursive: true });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[renderer]', msg); });
  await new Promise(r => win.webContents.once('did-finish-load', r));
  win.setSize(1440, 960); win.showInactive(); win.webContents.setBackgroundThrottling(false);
  checkMilestones();
  if (process.env.SOLO_PRE) { try { console.log('pre:', await win.webContents.executeJavaScript(process.env.SOLO_PRE)); } catch (e) { console.log('pre failed', e.message); } }
  const first = d().posts.slice().sort((a, b) => store.commentsOf(b.id).length - store.commentsOf(a.id).length)[0];
  const thumbPost = d().posts.find(p => p.thumb);
  const sub = Object.keys(d().subs)[0];
  const pages = (process.env.SOLO_PAGES || `home=#/,popular=#/popular,explore=#/explore,sub=#/s/${sub},post=#/p/${first && first.id},thumb=#/p/${thumbPost && thumbPost.id},user=#/u/${d().me.name},inbox=#/inbox,submit=#/submit?type=poll`).split(',');
  for (const pg of pages) {
    const i = pg.indexOf('='), name = pg.slice(0, i), [hash, scroll] = pg.slice(i + 1).split('@');
    await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`);
    await wait(2500);
    if (scroll) { await win.webContents.executeJavaScript(`document.getElementById('view').scrollTop = ${+scroll}`); await wait(300); }
    win.webContents.invalidate(); await wait(400);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(require('path').join(dir, name + '.png'), img.toPNG());
  }
  console.log('shots done');
}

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
  if (!process.env.SOLO_SHOTS) engine.start(); // screenshot runs never touch the model
  if (!process.env.SOLO_SHOTS || process.env.SOLO_PFP) pfps.warm();
  if (cloudAllowed) {
    cloud.start();
    const pm = require('electron').powerMonitor;
    const leave = () => { if (cloud.on) cloud.ping({ away: true, ms: 4000 }); };
    pm.on('suspend', leave); pm.on('shutdown', leave);
    pm.on('resume', () => setTimeout(() => cloud.ping(), 4000));   // give the network a moment
  }
  setInterval(() => updateTray(), 60000);
  // SOLO_SHOTS=/dir: render each page and save a PNG (for checking the UI without a screen)
  if (process.env.SOLO_SHOTS) shots(process.env.SOLO_SHOTS).catch(e => console.error('shots', e));
});

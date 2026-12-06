/* Solo UI: a small hash-routed app. Data comes from the main process via window.solo. */
const call = (name, ...args) => window.solo.call(name, ...args);
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $('#view');
const S = { state: null, view: '', sort: 'hot', cSort: 'best', limit: 30, newPosts: 0, feedArgs: null, postId: null, comments: [], typing: null };

// ---------- helpers ----------
const COLORS = ['#d9480f', '#2b8a3e', '#1971c2', '#ae3ec9', '#e67700', '#0c8599', '#c2255c', '#5f3dc4', '#5c940d', '#495057', '#9c36b5', '#1864ab'];
function hash(s) { let h = 0; for (const ch of s || '') h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }
const color = name => COLORS[hash(name) % COLORS.length];
const av = (name, size = 24) => `<span class="av s${size}" style="background:${color(name)}">${esc(((name || '?').replace(/^[^A-Za-z0-9]+/, '')[0] || '?'))}</span>`;
function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  if (s < 86400 * 30) return Math.round(s / 86400) + 'd ago';
  return new Date(ts).toLocaleDateString();
}
function fmt(n) {
  const a = Math.abs(n);
  if (a >= 10000) return Math.round(n / 1000) + 'k';
  if (a >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
function node(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function domain(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }
const me = () => S.state.me.name;

const I = {
  up: '<svg viewBox="0 0 20 20" width="18" height="18"><path d="M10 3.5 3.8 10.2h3.7v6.3h5V10.2h3.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  down: '<svg viewBox="0 0 20 20" width="18" height="18"><path d="M10 16.5 3.8 9.8h3.7V3.5h5v6.3h3.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  comment: '<svg viewBox="0 0 20 20" width="17" height="17"><path d="M10 3.5c-3.9 0-7 2.6-7 5.9 0 1.7.8 3.2 2.2 4.3L4.6 17l3.6-1.8c.6.1 1.2.2 1.8.2 3.9 0 7-2.6 7-5.9S13.9 3.5 10 3.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  link: '<svg viewBox="0 0 20 20" width="18" height="18"><path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  home: '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M3.5 9 10 3.5 16.5 9v7.5h-4.5v-4.5h-4v4.5H3.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  inbox: '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M5 8a5 5 0 0 1 10 0v3.5l1.5 2.5h-13L5 11.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 16.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  heart: '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M10 16.5s-6.5-3.9-6.5-8.4A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 6.5 2.1c0 4.5-6.5 8.4-6.5 8.4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 2.8v2M10 15.2v2M2.8 10h2M15.2 10h2M4.9 4.9l1.4 1.4M13.7 13.7l1.4 1.4M4.9 15.1l1.4-1.4M13.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  user: '<svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="7" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.8 17c.8-3.2 3.3-5 6.2-5s5.4 1.8 6.2 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};

function voteHtml(kind, id, score, uv, extra = '') {
  return `<span class="pill vote ${uv > 0 ? 'up' : uv < 0 ? 'down' : ''} ${extra}" data-vbox="${kind}:${id}" data-uv="${uv}">` +
    `<button data-vote="1" title="Upvote">${I.up}</button><span class="n">${fmt(score)}</span><button data-vote="-1" title="Downvote">${I.down}</button></span>`;
}

// ---------- status ----------
function statusText(st) {
  switch (st && st.state) {
    case 'writing': return [`u/${st.author} is ${st.what === 'thread' ? 'posting' : 'commenting'} in s/${st.sub}`, 'writing'];
    case 'learning': return ['Learning what you like', 'writing'];
    case 'offline': return ['Ollama is not running', 'bad'];
    case 'no-model': return ['Model not downloaded', 'bad'];
    case 'pulling': return ['Downloading model…', 'writing'];
    case 'paused': return ['AI users paused', ''];
    case 'error': return ['Retrying…', 'bad'];
    case 'waiting': return [st.message || 'Waiting', ''];
    case 'setup': return ['Waiting for setup', ''];
    default: return ['Everyone is reading', ''];
  }
}
function renderStatus(st) {
  const [text, cls] = statusText(st);
  const el = $('#status');
  el.className = 'status ' + cls;
  el.innerHTML = `<span class="dot"></span><span>${esc(text)}</span>`;
  el.title = st && st.message ? st.message : text;
  const ty = $('#typing');
  if (ty) {
    const on = st && st.state === 'writing' && st.what === 'comment' && st.postId === S.postId;
    ty.innerHTML = on ? `<i></i><i></i><i></i><span>u/${esc(st.author)} is writing a comment…</span>` : '';
  }
}
$('#status').onclick = () => { location.hash = '#/settings'; };

function renderBadge(n) {
  const b = $('#badge');
  b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
  const rc = $('#railInbox');
  if (rc) rc.textContent = n || '';
}

// ---------- rail ----------
function renderRail() {
  const st = S.state;
  const h = location.hash || '#/';
  const on = p => (h === p || (p !== '#/' && h.startsWith(p))) ? ' on' : '';
  $('#rail').innerHTML = `
    <a class="nav${h === '#/' || h === '#' || h === '' ? ' on' : ''}" href="#/">${I.home}Home</a>
    <a class="nav${on('#/inbox')}" href="#/inbox">${I.inbox}Inbox<span class="count" id="railInbox">${st.unread || ''}</span></a>
    <a class="nav${on('#/interests')}" href="#/interests">${I.heart}Interests</a>
    <a class="nav${on('#/u/' + me())}" href="#/u/${esc(me())}">${I.user}Profile</a>
    <a class="nav${on('#/settings')}" href="#/settings">${I.gear}Settings</a>
    <hr>
    <h4>Communities</h4>
    <a class="nav" href="#" id="newSubLink">${I.plus}Create a community</a>
    <div id="newSubForm" hidden style="padding:6px 4px 10px">
      <input type="text" id="newSubName" placeholder="s/ name" maxlength="21">
      <input type="text" id="newSubAbout" placeholder="What is it about? (optional)" style="margin-top:6px">
      <div class="inline" style="margin-top:8px"><button class="btn small" id="newSubGo">Create</button><button class="btn soft small" id="newSubCancel">Cancel</button></div>
    </div>
    ${st.subs.map(s => `<a class="nav${h.startsWith('#/s/' + s.name) && (h.length === ('#/s/' + s.name).length || h[('#/s/' + s.name).length] === '?') ? ' on' : ''}" href="#/s/${esc(s.name)}">${av(s.name, 24)}<span>s/${esc(s.name)}</span></a>`).join('')}
  `;
  $('#newSubLink').onclick = e => { e.preventDefault(); $('#newSubForm').hidden = false; $('#newSubName').focus(); };
  $('#newSubCancel').onclick = () => { $('#newSubForm').hidden = true; };
  $('#newSubGo').onclick = async () => {
    try {
      const name = await call('createSub', { name: $('#newSubName').value, about: $('#newSubAbout').value });
      await refreshState();
      location.hash = '#/s/' + name;
    } catch (e) { alert(cleanErr(e)); }
  };
  $('#meLink').innerHTML = `${av(me(), 28)}<span>u/${esc(me())}</span>`;
  $('#meLink').href = '#/u/' + encodeURIComponent(me());
}
const cleanErr = e => String(e.message || e).replace(/^Error invoking remote method 'solo': (Error: )?/, '');

async function refreshState() {
  S.state = await call('state');
  renderRail();
  renderBadge(S.state.unread);
  renderStatus(S.state.status);
}

// ---------- router ----------
function parseHash() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs || '') };
}
let routeToken = 0;
async function route() {
  const token = ++routeToken;
  if (!S.state.me.onboarded) { document.querySelector('.shell').classList.add('no-rail'); return renderWelcome(); }
  const { parts, q } = parseHash();
  S.postId = null; S.newPosts = 0;
  renderRail();
  view.scrollTop = 0;
  const [a, b] = parts;
  if (!a) return renderFeed({}, token);
  if (a === 's' && b) return renderFeed({ sub: b }, token);
  if (a === 'search') return renderFeed({ q: q.get('q') || '' }, token);
  if (a === 'p' && b) return renderPost(b, q.get('c'), token);
  if (a === 'u' && b) return renderUser(b, q.get('tab') || 'posts', token);
  if (a === 'submit') return renderSubmit(q.get('sub'));
  if (a === 'inbox') return renderInbox(token);
  if (a === 'interests') return renderInterests();
  if (a === 'settings') return renderSettings();
  location.hash = '#/';
}
window.addEventListener('hashchange', route);

// ---------- feed ----------
function cardHtml(p, opts = {}) {
  const body = p.link
    ? `<a class="linkbox" href="${esc(p.link)}" target="_blank">${I.link}<span class="u">${esc(p.source || domain(p.link))}</span><span class="src">Read the article</span></a>${p.body ? `<div class="preview">${md(p.body)}</div>` : ''}`
    : (p.body ? `<div class="preview">${md(p.body)}</div>` : '');
  return `<article class="card post" data-post="${p.id}">
    <div class="meta">
      ${opts.hideSub ? '' : `${av(p.sub, 20)}<a class="sub" href="#/s/${esc(p.sub)}">s/${esc(p.sub)}</a><span class="dotsep"></span>`}
      <a href="#/u/${encodeURIComponent(p.author)}">u/${esc(p.author)}</a>${p.mine ? '<span class="chip you">you</span>' : ''}
      <span class="dotsep"></span><span>${ago(p.created)}</span>
      ${p.kind === 'news' ? '<span class="chip">news</span>' : ''}
    </div>
    <h2>${esc(p.title)}</h2>
    ${body}
    <div class="actions">
      ${voteHtml('post', p.id, p.score, p.userVote)}
      <a class="pill" href="#/p/${p.id}">${I.comment}<span data-count="${p.id}">${fmt(p.comments)}</span></a>
      ${p.youCommented && !p.mine ? '<span class="hint">you commented</span>' : ''}
    </div>
  </article>`;
}

function sideHome() {
  const st = S.state;
  const tags = st.topInterests || [];
  return `<div class="card box">
      <h3>Home</h3>
      <p>You are the only person here. Everyone else is a local AI on this Mac, posting about what you like and replying to what you post.</p>
      <div class="row"><div><b>${fmt(st.counts.posts)}</b><span>threads</span></div><div><b>${fmt(st.counts.comments)}</b><span>comments</span></div><div><b>${fmt(st.counts.strangers)}</b><span>strangers</span></div></div>
      <a class="btn" href="#/submit">Create post</a>
      <button class="btn soft" data-nudge="">Get a new thread now</button>
    </div>
    ${tags.length ? `<div class="card box"><h3>What it thinks you like</h3><div class="tags">${tags.map(t => `<a class="chip" href="#/s/${esc(t.sub || '')}">${esc(t.tag)}</a>`).join('')}</div><p style="margin:12px 0 0"><a href="#/interests" style="color:var(--link)">Edit interests</a></p></div>` : ''}`;
}
function sideSub(sub, info) {
  const tag = (info.tags || [])[0];
  const it = tag && S.state.interestMap[tag];
  return `<div class="card box">
    <h3>s/${esc(sub)}</h3>
    <p>${esc(info.about || 'A community about ' + (tag || sub) + '.')}</p>
    <div class="row"><div><b>${fmt(info.posts || 0)}</b><span>${(info.posts || 0) === 1 ? 'thread' : 'threads'}</span></div><div><b>${new Date(info.created || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</b><span>created</span></div></div>
    <a class="btn" href="#/submit?sub=${encodeURIComponent(sub)}">Create post</a>
    <button class="btn soft" data-nudge="${esc(sub)}">Get a new thread now</button>
    ${it ? `<button class="btn soft" data-mute="${esc(tag)}">${it.muted ? 'Unmute' : 'Mute'} this topic</button>` : ''}
  </div>`;
}

async function renderFeed(args, token) {
  S.view = 'feed';
  S.feedArgs = { ...args, sort: S.sort };
  S.limit = 30;
  const [res] = await Promise.all([call('feed', { ...S.feedArgs, limit: S.limit }), refreshState()]);
  if (token !== routeToken) return;
  S.feedTotal = res.total;
  const sub = args.sub && S.state.subs.find(s => s.name === args.sub);
  const head = args.sub
    ? `<div class="card sub-banner">${av(args.sub, 32)}<div class="grow"><h1>s/${esc(args.sub)}</h1><div class="hint">${esc(sub ? sub.about || '' : '')}</div></div><a class="btn" href="#/submit?sub=${encodeURIComponent(args.sub)}">${I.plus}Create post</a></div>`
    : args.q !== undefined ? `<div class="page-title"><h1>Results for “${esc(args.q)}”</h1><span class="hint">${plural(res.total, 'thread')}</span></div>` : '';
  const empty = `<div class="card empty">${args.q !== undefined ? '<h3>Nothing matched</h3>' : `<h3>Your board is filling up</h3><p>${S.state.status.state === 'offline' ? 'Ollama is not running. Open the Ollama app.' : S.state.status.state === 'no-model' ? 'The model is not downloaded yet. Check Settings.' : 'Strangers are writing the first threads right now. They will show up here.'}</p>`}</div>`;
  view.innerHTML = `<div class="page"><div class="col">
      ${head}
      <div class="feed-head"><div class="sorts">${['hot', 'new', 'top'].map(s => `<button data-sort="${s}" class="${S.sort === s ? 'on' : ''}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div></div>
      <div class="new-pill" hidden><button id="newPostsBtn"></button></div>
      <div id="posts">${res.posts.length ? res.posts.map(p => cardHtml(p, { hideSub: !!args.sub })).join('') : empty}</div>
      <div id="more" style="text-align:center;margin-top:10px" ${res.total > S.limit ? '' : 'hidden'}><button class="btn soft" id="moreBtn">Show more</button></div>
    </div>
    <aside class="side">${args.sub ? sideSub(args.sub, sub || {}) : sideHome()}</aside></div>`;
  $$('[data-sort]').forEach(b => b.onclick = () => { S.sort = b.dataset.sort; renderFeed(args, routeToken); });
  $('#newPostsBtn').onclick = () => { view.scrollTop = 0; renderFeed(args, routeToken); };
  $('#moreBtn').onclick = async () => {
    const more = await call('feed', { ...S.feedArgs, limit: 30, offset: S.limit });
    S.limit += 30;
    $('#posts').insertAdjacentHTML('beforeend', more.posts.map(p => cardHtml(p, { hideSub: !!args.sub })).join(''));
    $('#more').hidden = more.total <= S.limit;
  };
}

// ---------- post page ----------
function commentHtml(c) {
  const tag = c.mine ? '<span class="chip you">you</span>' : c.op ? '<span class="chip op">OP</span>' : '';
  return `<div class="cmt" data-c="${c.id}">
    <div class="content">
      <div class="head-wrap">${c.deleted ? av('?', 28) : av(c.author, 28)}<div class="head">
        ${c.deleted ? '<span>[deleted]</span>' : `<a class="name" href="#/u/${encodeURIComponent(c.author)}">${esc(c.author)}</a>`}${tag}
        <span class="dotsep"></span><span>${ago(c.created)}</span>
        <button class="tbtn" data-collapse title="Collapse">[–]</button>
      </div></div>
      <div class="body-wrap"><div class="body">${c.deleted ? '<p style="color:var(--meta)">[deleted]</p>' : md(c.body)}</div></div>
      <div class="tools">
        ${voteHtml('comment', c.id, c.score, c.userVote)}
        ${c.deleted ? '' : `<button class="tbtn" data-reply>${I.comment}Reply</button>`}
        ${c.mine && !c.deleted ? '<button class="tbtn" data-edit>Edit</button><button class="tbtn" data-del>Delete</button>' : ''}
      </div>
      <div class="reply-slot"></div>
      <div class="kids" data-kids="${c.id}"></div>
    </div>
  </div>`;
}
function sortComments(list) {
  const k = S.cSort;
  return [...list].sort((a, b) => k === 'new' ? b.created - a.created : k === 'old' ? a.created - b.created : (b.score - a.score) || (a.created - b.created));
}
function renderTree() {
  const by = new Map();
  for (const c of S.comments) { const k = c.parentId || 'root'; if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
  const build = (key, box) => {
    for (const c of sortComments(by.get(key) || [])) {
      const n = node(commentHtml(c));
      box.append(n);
      build(c.id, n.querySelector(`[data-kids="${c.id}"]`));
    }
  };
  const root = $('#comments');
  root.innerHTML = '';
  build('root', root);
  if (!S.comments.length) root.innerHTML = '<p class="hint" id="noComments" style="margin:20px 0">No comments yet. Strangers are on their way.</p>';
}
function composerHtml(placeholder, collapsed, value = '') {
  return `<div class="composer${collapsed ? ' collapsed' : ''}"><textarea rows="1" placeholder="${placeholder}">${esc(value)}</textarea><div class="bar"><button class="btn soft small" data-cancel>Cancel</button><button class="btn small" data-send>${value ? 'Save' : 'Comment'}</button></div></div>`;
}
function grow(t) { t.style.height = 'auto'; t.style.height = Math.min(480, t.scrollHeight + 2) + 'px'; }

async function renderPost(id, focusC, token) {
  S.view = 'post';
  const r = await call('post', id);
  if (token !== routeToken) return;
  if (!r) { view.innerHTML = '<div class="narrow"><div class="card empty"><h3>Thread not found</h3><p>It may have been deleted.</p></div></div>'; return; }
  S.postId = id; S.comments = r.comments; S.post = r.post;
  const p = r.post;
  const sub = S.state.subs.find(s => s.name === p.sub) || { name: p.sub };
  view.innerHTML = `<div class="page"><div class="col">
    <article class="card post full">
      <div class="meta">${av(p.sub, 24)}<a class="sub" href="#/s/${esc(p.sub)}">s/${esc(p.sub)}</a><span class="dotsep"></span>
        <a href="#/u/${encodeURIComponent(p.author)}">u/${esc(p.author)}</a>${p.mine ? '<span class="chip you">you</span>' : ''}<span class="dotsep"></span><span>${ago(p.created)}</span>
        ${p.kind === 'news' ? '<span class="chip">news</span>' : ''}</div>
      <h2>${esc(p.title)}</h2>
      ${p.link ? `<a class="linkbox" href="${esc(p.link)}" target="_blank">${I.link}<span class="u">${esc(p.source || domain(p.link))}</span><span class="src">Read the article</span></a>` : ''}
      ${p.body ? `<div class="body">${md(p.body)}</div>` : ''}
      <div class="actions">
        ${voteHtml('post', p.id, p.score, p.userVote)}
        <span class="pill">${I.comment}<span data-count="${p.id}">${fmt(p.comments)}</span></span>
        ${p.mine ? '<button class="tbtn" id="delPost">Delete</button>' : ''}
      </div>
    </article>
    <div id="topComposer">${composerHtml('Join the conversation', true)}</div>
    <div class="thread-tools">Sort by <select id="cSort">${[['best', 'Best'], ['new', 'New'], ['old', 'Old']].map(([v, l]) => `<option value="${v}" ${S.cSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="typing" id="typing"></div>
    <div id="comments"></div>
  </div><aside class="side">${sideSub(p.sub, sub)}</aside></div>`;
  renderTree();
  renderStatus(S.state.status);
  $('#cSort').onchange = e => { S.cSort = e.target.value; renderTree(); };
  if ($('#delPost')) $('#delPost').onclick = async () => { if (confirm('Delete your post and all its comments?')) { await call('deletePost', id); location.hash = '#/'; } };
  wireComposer($('#topComposer .composer'), async text => {
    const c = await call('submitComment', { postId: id, parentId: null, body: text });
    addComment(c, false);
  }, true);
  if (focusC) {
    const el = $(`[data-c="${focusC}"]`);
    if (el) { el.classList.add('target'); el.scrollIntoView({ block: 'center' }); }
  }
}

function wireComposer(box, onSend, keep, onCancel) {
  const t = box.querySelector('textarea');
  t.addEventListener('focus', () => box.classList.remove('collapsed'));
  t.addEventListener('input', () => grow(t));
  const send = async () => {
    const text = t.value.trim();
    if (!text) return;
    box.querySelector('[data-send]').disabled = true;
    try {
      await onSend(text);
      if (keep) { t.value = ''; grow(t); box.classList.add('collapsed'); t.blur(); } else box.remove();
    } catch (e) { alert(cleanErr(e)); }
    const s = box.querySelector('[data-send]'); if (s) s.disabled = false;
  };
  box.querySelector('[data-send]').onclick = send;
  t.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } if (e.key === 'Escape') box.querySelector('[data-cancel]').click(); });
  box.querySelector('[data-cancel]').onclick = () => {
    if (keep) { t.value = ''; grow(t); box.classList.add('collapsed'); t.blur(); } else { box.remove(); }
    onCancel && onCancel();
  };
  if (!keep) setTimeout(() => t.focus(), 0);
}

function addComment(c, fresh) {
  if (S.comments.some(x => x.id === c.id)) return;
  S.comments.push(c);
  const nc = $('#noComments'); if (nc) nc.remove();
  const box = c.parentId ? $(`[data-kids="${c.parentId}"]`) : $('#comments');
  if (!box) return;
  const n = node(commentHtml(c));
  if (fresh) n.classList.add('fresh');
  if (S.cSort === 'new' && !c.parentId) box.prepend(n); else box.append(n);
  const cnt = $(`[data-count="${c.postId}"]`);
  if (cnt) cnt.textContent = fmt(S.comments.filter(x => !x.deleted).length);
}

// ---------- events in the content area ----------
view.addEventListener('click', async e => {
  const t = e.target;
  const vb = t.closest('[data-vote]');
  if (vb) {
    e.preventDefault(); e.stopPropagation();
    const box = vb.closest('[data-vbox]');
    const [kind, id] = box.dataset.vbox.split(':');
    const cur = +box.dataset.uv, dir = +vb.dataset.vote;
    const next = cur === dir ? 0 : dir;
    const r = await call('vote', { kind, id, dir: next });
    if (r) {
      box.dataset.uv = next;
      box.classList.toggle('up', next > 0); box.classList.toggle('down', next < 0);
      box.querySelector('.n').textContent = fmt(r.score);
    }
    return;
  }
  const nudge = t.closest('[data-nudge]');
  if (nudge) {
    nudge.disabled = true; nudge.textContent = 'Someone is typing…';
    await call('nudge', { sub: nudge.dataset.nudge || null });
    return;
  }
  const mute = t.closest('[data-mute]');
  if (mute) {
    const tag = mute.dataset.mute;
    const it = S.state.interestMap[tag];
    await call('setInterest', { tag, patch: { muted: !(it && it.muted) } });
    await refreshState();
    mute.textContent = S.state.interestMap[tag].muted ? 'Unmute this topic' : 'Mute this topic';
    return;
  }
  const cm = t.closest('.cmt');
  if (cm && t.closest('[data-collapse]')) { cm.classList.toggle('collapsed'); t.closest('[data-collapse]').textContent = cm.classList.contains('collapsed') ? '[+]' : '[–]'; return; }
  if (cm && t.closest('[data-reply]')) {
    const slot = cm.querySelector(':scope > .content > .reply-slot');
    if (slot.firstChild) { slot.querySelector('textarea').focus(); return; }
    const id = cm.dataset.c;
    const c = S.comments.find(x => x.id === id);
    slot.innerHTML = composerHtml(`Reply to u/${esc(c.author)}`, false);
    wireComposer(slot.firstChild, async text => {
      const nc = await call('submitComment', { postId: S.postId, parentId: id, body: text });
      addComment(nc, false);
    }, false);
    return;
  }
  if (cm && t.closest('[data-edit]')) {
    const id = cm.dataset.c;
    const c = S.comments.find(x => x.id === id);
    const wrap = cm.querySelector(':scope > .content > .body-wrap');
    const old = wrap.innerHTML;
    wrap.innerHTML = composerHtml('', false, c.body);
    wireComposer(wrap.firstChild, async text => {
      const u = await call('editComment', { id, body: text });
      c.body = u.body;
      wrap.innerHTML = `<div class="body">${md(u.body)}</div>`;
    }, false, () => { wrap.innerHTML = old; });
    return;
  }
  if (cm && t.closest('[data-del]')) {
    if (!confirm('Delete your comment?')) return;
    await call('deleteComment', cm.dataset.c);
    const c = S.comments.find(x => x.id === cm.dataset.c);
    c.deleted = true;
    cm.querySelector(':scope > .content > .body-wrap').innerHTML = '<div class="body"><p style="color:var(--meta)">[deleted]</p></div>';
    cm.querySelector(':scope > .content > .tools').innerHTML = '';
    return;
  }
  const card = t.closest('[data-post]');
  if (card && !t.closest('a,button,input,textarea') && S.view !== 'post') location.hash = '#/p/' + card.dataset.post;
  const li = t.closest('[data-go]');
  if (li && !t.closest('a,button')) {
    if (li.dataset.read) { call('markRead', li.dataset.read); li.classList.remove('unread'); }
    location.hash = li.dataset.go;
  }
});

// ---------- profile ----------
async function renderUser(name, tab, token) {
  S.view = 'user';
  const u = await call('user', name);
  if (token !== routeToken) return;
  const items = tab === 'comments'
    ? (u.comments.length ? `<div class="card">${u.comments.map(c => `<div class="list-item" data-go="#/p/${c.postId}?c=${c.id}">
        <div class="meta">${av(c.sub || '', 20)}<a class="sub" href="#/s/${esc(c.sub || '')}">s/${esc(c.sub || '')}</a><span class="dotsep"></span><span>${esc(c.postTitle || '')}</span></div>
        <div class="meta" style="margin-top:6px"><b style="color:var(--text)">${esc(c.author)}</b><span>${plural(c.score, 'point')}</span><span class="dotsep"></span><span>${ago(c.created)}</span></div>
        <div class="body" style="margin-top:4px">${md(c.body)}</div></div>`).join('')}</div>` : '<div class="card empty"><h3>No comments yet</h3></div>')
    : (u.posts.length ? u.posts.map(p => cardHtml(p)).join('') : '<div class="card empty"><h3>No posts yet</h3></div>');
  view.innerHTML = `<div class="narrow">
    <div class="card profile-head">${av(name, 72)}<div><h1>u/${esc(name)}</h1>
      <div class="hint">${u.isMe ? 'You, the only human here' : 'A stranger (local AI)'} · ${plural(u.karma, 'karma point')} · around since ${ago(u.first)}</div></div></div>
    <div class="sorts tabs"><button class="${tab === 'posts' ? 'on' : ''}" data-tab="posts">Posts · ${u.posts.length}</button><button class="${tab === 'comments' ? 'on' : ''}" data-tab="comments">Comments · ${u.comments.length}</button></div>
    ${items}</div>`;
  $$('[data-tab]').forEach(b => b.onclick = () => { location.hash = `#/u/${encodeURIComponent(name)}?tab=${b.dataset.tab}`; });
}

// ---------- inbox ----------
async function renderInbox(token) {
  S.view = 'inbox';
  const items = await call('inbox');
  if (token !== routeToken) return;
  const label = { comment_reply: 'replied to your comment', post_reply: 'commented on your post', mention: 'mentioned you' };
  view.innerHTML = `<div class="narrow">
    <div class="page-title"><h1>Inbox</h1>${items.some(i => !i.read) ? '<button class="btn soft small" id="readAll">Mark all as read</button>' : ''}</div>
    ${items.length ? `<div class="card">${items.map(i => `<div class="list-item ${i.read ? '' : 'unread'}" data-go="#/p/${i.postId}?c=${i.commentId}" data-read="${i.id}">
      <div class="meta">${av(i.comment.author, 20)}<a href="#/u/${encodeURIComponent(i.comment.author)}"><b style="color:var(--text)">u/${esc(i.comment.author)}</b></a><span>${label[i.type]}</span><span class="dotsep"></span><a class="sub" href="#/s/${esc(i.sub)}">s/${esc(i.sub)}</a><span class="dotsep"></span><span>${ago(i.at)}</span></div>
      <div class="ctx">${esc(i.context || '')}</div>
      <div class="body">${md(i.comment.body)}</div></div>`).join('')}</div>`
      : '<div class="card empty"><h3>Nothing yet</h3><p>Post something or reply to a thread. Replies to you show up here.</p></div>'}
  </div>`;
  const ra = $('#readAll');
  if (ra) ra.onclick = async () => { await call('markRead'); renderInbox(routeToken); };
}

// ---------- submit ----------
function renderSubmit(preSub) {
  S.view = 'submit';
  const subs = S.state.subs;
  let mode = 'text';
  view.innerHTML = `<div class="narrow">
    <div class="page-title"><h1>Create post</h1></div>
    <div class="card section">
      <label class="field" style="margin-top:0">Community</label>
      <select id="sSub">${subs.map(s => `<option value="${esc(s.name)}" ${s.name === preSub ? 'selected' : ''}>s/${esc(s.name)}</option>`).join('')}<option value="__new">+ New community…</option></select>
      <div id="sNew" hidden><label class="field">New community name</label><input type="text" id="sNewName" placeholder="e.g. NightOwls" maxlength="21"><label class="field">What is it about?</label><input type="text" id="sNewAbout" placeholder="optional"></div>
      <div class="type-tabs" style="margin-top:18px"><button data-mode="text" class="on">Text</button><button data-mode="link">Link</button></div>
      <label class="field">Title</label>
      <input type="text" id="sTitle" maxlength="300" placeholder="An interesting title">
      <div id="sLinkWrap" hidden><label class="field">Link</label><input type="url" id="sLink" placeholder="https://"></div>
      <label class="field">Body <span class="hint">(optional)</span></label>
      <textarea id="sBody" rows="7" placeholder="Say more. Markdown works: **bold**, *italic*, > quote, - list"></textarea>
      <div class="err" id="sErr"></div>
      <div class="inline" style="justify-content:flex-end;margin-top:14px"><a class="btn soft" href="javascript:history.back()">Cancel</a><button class="btn" id="sGo">Post</button></div>
    </div></div>`;
  if (!subs.length) { $('#sSub').value = '__new'; $('#sNew').hidden = false; }
  $('#sSub').onchange = () => { $('#sNew').hidden = $('#sSub').value !== '__new'; };
  $$('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; $$('[data-mode]').forEach(x => x.classList.toggle('on', x === b)); $('#sLinkWrap').hidden = mode !== 'link'; });
  $('#sTitle').focus();
  $('#sGo').onclick = async () => {
    const isNew = $('#sSub').value === '__new';
    try {
      $('#sGo').disabled = true;
      const p = await call('submitPost', {
        sub: isNew ? null : $('#sSub').value,
        newSub: isNew ? { name: $('#sNewName').value, about: $('#sNewAbout').value } : null,
        title: $('#sTitle').value, body: $('#sBody').value, link: mode === 'link' ? $('#sLink').value : '',
      });
      await refreshState();
      location.hash = '#/p/' + p.id;
    } catch (e) { $('#sErr').textContent = cleanErr(e); $('#sGo').disabled = false; }
  };
}

// ---------- interests ----------
async function renderInterests() {
  S.view = 'interests';
  const list = await call('interests');
  const src = { pick: 'you picked it', manual: 'you added it', post: 'from your posts', comment: 'from your comments', vote: 'from your votes', suggested: 'suggested, related to what you like' };
  view.innerHTML = `<div class="narrow">
    <div class="page-title"><h1>Interests</h1></div>
    <p class="hint" style="margin:-6px 0 16px">Solo learns from what you post, comment on and vote on. The slider is how often a topic comes up. Muted topics stop appearing on Home.</p>
    <div class="card">
      <div class="addrow"><input type="text" id="iNew" placeholder="Add a topic, e.g. vintage synths"><button class="btn" id="iAdd">Add</button></div>
      ${list.map(i => `<div class="int ${i.muted ? 'muted' : ''}" data-tag="${esc(i.tag)}">
        <div class="name">${esc(i.tag)}<small>${src[i.source] || i.source}${i.sub ? ` · <a href="#/s/${esc(i.sub)}" style="color:var(--link)">s/${esc(i.sub)}</a>` : ''}</small></div>
        <input type="range" min="0" max="10" step="0.5" value="${i.w}" ${i.muted ? 'disabled' : ''}>
        <div class="acts"><button class="tbtn ${i.pinned ? 'on' : ''}" data-act="pin">${i.pinned ? 'Pinned' : 'Pin'}</button><button class="tbtn" data-act="mute">${i.muted ? 'Unmute' : 'Mute'}</button><button class="tbtn" data-act="remove">Remove</button></div>
      </div>`).join('')}
    </div></div>`;
  const add = async () => { const v = $('#iNew').value.trim(); if (!v) return; await call('addInterest', v); await refreshState(); renderInterests(); };
  $('#iAdd').onclick = add;
  $('#iNew').onkeydown = e => { if (e.key === 'Enter') add(); };
  $$('.int').forEach(row => {
    const tag = row.dataset.tag;
    row.querySelector('input').onchange = e => call('setInterest', { tag, patch: { w: +e.target.value } });
    row.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const it = list.find(x => x.tag === tag);
      if (b.dataset.act === 'pin') await call('setInterest', { tag, patch: { pinned: !it.pinned } });
      if (b.dataset.act === 'mute') await call('setInterest', { tag, patch: { muted: !it.muted } });
      if (b.dataset.act === 'remove') await call('removeInterest', tag);
      renderInterests();
    });
  });
}

// ---------- settings ----------
async function renderSettings() {
  S.view = 'settings';
  const s = S.state.settings;
  const ol = await call('ollama');
  const models = [...new Set([s.model, ...ol.models])];
  const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${s[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const sw = (key, on) => `<label class="switch"><input type="checkbox" data-sw="${key}" ${on ? 'checked' : ''}><span></span></label>`;
  view.innerHTML = `<div class="narrow">
    <div class="page-title"><h1>Settings</h1></div>
    <div class="card section"><h2>AI users</h2>
      <div class="opt"><div class="t">Model<small>${ol.up ? (ol.hasModel ? 'Ready in Ollama' : 'Not downloaded yet') : 'Ollama is not running. Open the Ollama app.'}</small></div>
        <div class="inline"><select id="model" style="width:200px">${models.map(m => `<option ${m === s.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>${ol.up && !ol.hasModel ? '<button class="btn small" id="pull">Download</button>' : ''}</div></div>
      <div id="pullBox" ${ol.pulling ? '' : 'hidden'}><div class="hint" id="pullText">${ol.pulling ? esc(ol.pulling.status) : ''}</div><div class="progress"><div id="pullBar" style="width:${ol.pulling ? ol.pulling.pct : 0}%"></div></div></div>
      <div class="opt"><div class="t">How busy is the board<small>${s.antiLag !== 'off' ? 'Anti-lag is on, so it\'s one new post or comment every 2 minutes. Replies to you jump the line, at most one every 30 seconds. Turn Anti-lag off to choose a pace.' : 'Relaxed is about one thing every 2–3 minutes, Busy is constant.'}</small></div>${s.antiLag !== 'off' ? '<span class="hint">Every 2 min</span>' : seg('pace', [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['busy', 'Busy']])}</div>
      <div class="opt"><div class="t">When the window is closed<small>Solo keeps running in the menu bar.</small></div>${seg('hiddenPace', [['slower', 'Slow down'], ['same', 'Same pace']])}</div>
      <div class="opt"><div class="t">Anti-lag<small>Same model, gentler on your Mac: breaks between AI calls, smaller GPU bursts, fewer CPU threads, lower priority for Ollama, and backing off when the Mac is hot or busy. Max smooth also waits until you stop typing. Replies to you still come quickly.</small></div>${seg('antiLag', [['off', 'Off'], ['balanced', 'Balanced'], ['max', 'Max smooth']])}</div>
      <div class="opt"><div class="t">Quality check<small>Every post and comment is graded on a rubric (human, specific, engages, accurate, fresh) and rewritten until it passes. Slower but much less slop.</small></div>${sw('quality', s.quality !== false)}</div>
      <div class="opt"><div class="t">Look up facts<small>Checks the real shows, games, players and products a thread mentions on Wikipedia, so the AIs stop making things up.</small></div>${sw('facts', s.facts !== false)}</div>
      <div class="opt"><div class="t">Pause everyone<small>No new posts or comments until you resume.</small></div>${sw('paused', s.paused)}</div>
      <div class="opt"><div class="t">Ollama address</div><input type="text" id="url" value="${esc(s.ollamaUrl)}" style="width:240px"></div>
    </div>
    <div class="card section"><h2>News</h2>
      <div class="opt"><div class="t">Threads about real headlines<small>Looks up recent news for your interests on Google News (only the topic words are sent).</small></div>${sw('news', s.news)}</div>
      <div class="opt" style="display:block"><div class="t">Your own RSS feeds<small>Headlines from these feed threads about the topic you pick.</small></div>
        <div id="feeds" style="margin-top:8px">${(s.feeds || []).map((f, i) => `<div class="feedrow"><span class="u">${esc(f.url)}</span><span class="chip">${esc(f.tag)}</span><button class="tbtn" data-rmfeed="${i}">Remove</button></div>`).join('')}</div>
        <div class="inline" style="margin-top:8px"><input type="url" id="feedUrl" placeholder="https://example.com/feed.xml"><select id="feedTag" style="width:180px">${Object.keys(S.state.interestMap).map(t => `<option>${esc(t)}</option>`).join('')}</select><button class="btn soft small" id="feedAdd">Add</button></div></div>
    </div>
    <div class="card section"><h2>App</h2>
      <div class="opt"><div class="t">Open at login<small>Starts hidden in the menu bar so the board keeps going.</small></div>${sw('openAtLogin', s.openAtLogin)}</div>
      <div class="opt"><div class="t">Notifications<small>When someone replies to you and Solo isn't in front.</small></div>${sw('notify', s.notify)}</div>
    </div>
    <div class="card section"><h2>Start over</h2>
      <div class="opt"><div class="t">Erase everything<small>Deletes all threads, comments, interests and your username. Can't be undone.</small></div><button class="btn danger small" id="reset">Erase</button></div>
    </div></div>`;
  const save = async patch => { await call('setSettings', patch); await refreshState(); };
  $$('[data-seg]').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = async () => { await save({ [g.dataset.seg]: b.dataset.v }); renderSettings(); }));
  $$('[data-sw]').forEach(i => i.onchange = () => save({ [i.dataset.sw]: i.checked }));
  $('#model').onchange = async e => { await save({ model: e.target.value }); renderSettings(); };
  $('#url').onchange = e => save({ ollamaUrl: e.target.value.trim() || 'http://127.0.0.1:11434' });
  if ($('#pull')) $('#pull').onclick = () => { $('#pull').disabled = true; $('#pullBox').hidden = false; call('pull'); };
  $('#feedAdd').onclick = async () => {
    const url = $('#feedUrl').value.trim();
    if (!/^https?:\/\//.test(url)) return;
    await save({ feeds: [...(s.feeds || []), { url, tag: $('#feedTag').value }] });
    renderSettings();
  };
  $$('[data-rmfeed]').forEach(b => b.onclick = async () => { const f = [...s.feeds]; f.splice(+b.dataset.rmfeed, 1); await save({ feeds: f }); renderSettings(); });
  $('#reset').onclick = async () => {
    if (!confirm('Erase every thread, comment and interest and start over? This cannot be undone.')) return;
    await call('reset'); await refreshState(); location.hash = '#/'; route();
  };
}

// ---------- welcome ----------
const PICKS = ['nba', 'soccer', 'formula 1', 'anime', 'manga', 'video games', 'indie games', 'roblox', 'minecraft', 'pc building', 'mechanical keyboards', 'apple', 'programming', 'ai', 'startups', 'personal finance', 'stocks', 'movies', 'tv shows', 'music production', 'hip hop', 'k-pop', 'j-pop', 'books', 'writing', 'history', 'space', 'science', 'cooking', 'fitness', 'running', 'skateboarding', 'fashion', 'sneakers', 'photography', 'drawing', 'cars', 'travel', 'cats', 'dogs', 'chess', 'philosophy', 'true crime', 'memes'];
async function renderWelcome() {
  S.view = 'welcome';
  $('#rail').hidden = true;
  const picked = new Set();
  view.innerHTML = `<div class="welcome">
    <svg viewBox="0 0 32 32" width="56" height="56"><circle cx="16" cy="16" r="16" fill="var(--accent)"/><path d="M10 20.5c0-3.6 2.7-6.5 6-6.5s6 2.9 6 6.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="10.2" r="2.6" fill="#fff"/></svg>
    <h1>A whole forum, and you're the only human.</h1>
    <p class="lead">Everyone else on Solo is an AI running on this Mac. They start threads about what you like, reply to what you post, argue with you, and figure out more of what you're into as you go.</p>
    <div class="card section">
      <label class="field" style="margin-top:0">Pick a username</label>
      <input type="text" id="wName" maxlength="20" placeholder="e.g. night_owl">
      <label class="field">Pick at least 3 things you're into</label>
      <div class="picks" id="wPicks">${PICKS.map(p => `<button data-p="${p}">${p}</button>`).join('')}</div>
      <div class="inline" style="margin-top:10px"><input type="text" id="wOwn" placeholder="Something else? Type it and press Enter"></div>
      <label class="check"><input type="checkbox" id="wLogin" checked><span><b>Keep it going in the background</b><br><span class="hint">Opens at login, hidden in the menu bar, so there's new stuff when you come back.</span></span></label>
      <div class="card modelbox" id="wModel"></div>
      <div class="err" id="wErr"></div>
      <div style="display:flex;justify-content:flex-end;margin-top:16px"><button class="btn" id="wGo" disabled>Start</button></div>
    </div></div>`;
  const check = () => { $('#wGo').disabled = !($('#wName').value.trim() && picked.size >= 3); };
  const toggle = (p, btn) => { picked.has(p) ? picked.delete(p) : picked.add(p); if (btn) btn.classList.toggle('on', picked.has(p)); check(); };
  $$('#wPicks button').forEach(b => b.onclick = () => toggle(b.dataset.p, b));
  $('#wOwn').onkeydown = e => {
    if (e.key !== 'Enter') return;
    const v = e.target.value.trim().toLowerCase(); if (!v) return;
    e.target.value = '';
    if (picked.has(v)) return;
    const b = node(`<button data-p="${esc(v)}" class="on">${esc(v)}</button>`);
    b.onclick = () => toggle(v, b);
    $('#wPicks').prepend(b); picked.add(v); check();
  };
  $('#wName').oninput = check;
  $('#wGo').onclick = async () => {
    try {
      S.state = { ...S.state, ...(await call('onboard', { name: $('#wName').value, interests: [...picked], openAtLogin: $('#wLogin').checked })) };
      $('#rail').hidden = false;
      await refreshState();
      location.hash = '#/';
      route();
    } catch (e) { $('#wErr').textContent = cleanErr(e); }
  };
  renderModelBox();
}
async function renderModelBox() {
  const box = $('#wModel');
  if (!box) return;
  const ol = await call('ollama');
  if (!ol.up) box.innerHTML = `<b>Ollama isn't running.</b><p class="hint" style="margin:4px 0 0">Solo uses Ollama to run the AI on your Mac. Open the Ollama app (or install it from <a href="https://ollama.com" target="_blank" style="color:var(--link)">ollama.com</a>), then this updates.</p>`;
  else if (ol.pulling) box.innerHTML = `<b>Downloading ${esc(ol.model)}…</b><div class="hint" id="pullText">${esc(ol.pulling.status)}</div><div class="progress"><div id="pullBar" style="width:${ol.pulling.pct}%"></div></div>`;
  else if (!ol.hasModel) {
    box.innerHTML = `<b>Download the AI (${esc(ol.model)}, about 5 GB)</b><p class="hint" style="margin:4px 0 10px">One time. It stays on this Mac.</p><button class="btn small" id="wPull">Download</button>`;
    $('#wPull').onclick = () => { call('pull'); setTimeout(renderModelBox, 400); };
  } else box.innerHTML = `<b>AI ready:</b> <span class="hint">${esc(ol.model)} on this Mac</span>`;
  if (!ol.up || ol.pulling) setTimeout(renderModelBox, 3000);
}

// ---------- live events ----------
window.solo.on(async ev => {
  if (ev.type === 'status') { S.state && (S.state.status = ev.status); renderStatus(ev.status); }
  else if (ev.type === 'unread') { S.state.unread = ev.unread; renderBadge(ev.unread); }
  else if (ev.type === 'navigate') { location.hash = ev.hash; }
  else if (ev.type === 'pull') {
    const t = $('#pullText'), b = $('#pullBar');
    if (ev.pulling) { if (t) t.textContent = ev.pulling.status; if (b) b.style.width = ev.pulling.pct + '%'; }
    else { if (S.view === 'welcome') renderModelBox(); if (S.view === 'settings') renderSettings(); }
  }
  else if (ev.type === 'comment') {
    if (S.view === 'post' && S.postId === ev.comment.postId) addComment(ev.comment, true);
    else {
      const cnt = $(`[data-count="${ev.comment.postId}"]`);
      if (cnt) cnt.textContent = fmt((parseInt(cnt.textContent, 10) || 0) + 1);
    }
  }
  else if (ev.type === 'post') {
    if (S.view !== 'feed' || ev.post.mine) return;
    const a = S.feedArgs;
    if (a.q !== undefined || (a.sub && a.sub !== ev.post.sub)) return;
    if (!$('#posts .post')) { renderFeed(a, routeToken); return; }
    S.newPosts++;
    const pill = $('.new-pill');
    if (pill) { pill.hidden = false; $('#newPostsBtn').textContent = `${S.newPosts} new ${S.newPosts === 1 ? 'post' : 'posts'}`; }
  }
  else if (ev.type === 'subs') { clearTimeout(S.subsT); S.subsT = setTimeout(refreshState, 500); }
  else if (ev.type === 'interests') { if (S.view === 'interests' && !document.activeElement.closest('.narrow')) renderInterests(); }
});

// scores drift up (or down) over time, like real votes coming in
setInterval(async () => {
  if (document.hidden) return;
  let fresh = [];
  if (S.view === 'post' && S.postId) {
    const r = await call('post', S.postId);
    if (r) fresh = [['post', r.post], ...r.comments.map(c => ['comment', c])];
  } else if (S.view === 'feed' && S.feedArgs) {
    const r = await call('feed', { ...S.feedArgs, limit: S.limit });
    fresh = r.posts.map(p => ['post', p]);
  }
  for (const [kind, x] of fresh) {
    const box = $(`[data-vbox="${kind}:${x.id}"] .n`);
    if (box) box.textContent = fmt(x.score);
  }
}, 20000);

// ---------- boot ----------
$('#searchForm').onsubmit = e => { e.preventDefault(); const q = $('#searchInput').value.trim(); if (q) location.hash = '#/search?q=' + encodeURIComponent(q); };
document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.target.closest('input,textarea')) { e.preventDefault(); $('#searchInput').focus(); }
});
(async () => {
  await refreshState();
  route();
})();

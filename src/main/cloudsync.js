// Hand-off between the Mac and the cloud server. Things the server writes get ids with an
// underscore (c_1a), so they never clash with the Mac's ids and are easy to pick out later.
const isCloud = id => typeof id === 'string' && id.includes('_');

// everything the server wrote that the Mac doesn't have yet (`known`: ids the Mac already has)
function collectDelta(data, known) {
  const fresh = x => isCloud(x.id) && !known.has(x.id);
  const msgs = [];
  for (const ch of Object.values(data.chats || {})) {
    for (const m of ch.msgs || []) if (fresh(m)) msgs.push({ name: ch.name, persona: ch.persona, openedAt: ch.openedAt, msg: m });
  }
  return {
    posts: data.posts.filter(fresh),
    comments: data.comments.filter(fresh),
    inbox: (data.inbox || []).filter(fresh),
    msgs,
    subs: data.subs || {}, tagToSub: data.tagToSub || {}, regulars: data.regulars || {}, bios: data.bios || {},
  };
}
const deltaIds = d => [...d.posts, ...d.comments, ...d.inbox, ...d.msgs.map(x => x.msg)].map(x => x.id);

// add a delta to a board's data (keys that already exist are left alone). Returns what was added.
function mergeDelta(data, delta) {
  const has = (list, id) => list.some(x => x.id === id);
  const got = { posts: [], comments: [], inbox: [], msgs: [] };
  for (const p of delta.posts) if (!has(data.posts, p.id)) { data.posts.push(p); got.posts.push(p); }
  for (const c of delta.comments) if (!has(data.comments, c.id)) { data.comments.push(c); got.comments.push(c); }
  data.inbox = data.inbox || [];
  for (const i of delta.inbox) if (!has(data.inbox, i.id)) { data.inbox.push(i); got.inbox.push(i); }
  data.chats = data.chats || {};
  for (const { name, persona, openedAt, msg } of delta.msgs) {
    const ch = data.chats[name] || (data.chats[name] = { name, msgs: [], unread: 0, created: msg.at });
    if (has(ch.msgs, msg.id)) continue;
    ch.msgs.push(msg); ch.msgs.sort((a, b) => a.at - b.at);
    ch.unread = (ch.unread || 0) + 1;
    if (persona && !ch.persona) ch.persona = persona;
    if (openedAt && !ch.openedAt) ch.openedAt = openedAt;
    got.msgs.push(msg);
  }
  for (const [k, field] of [['subs', 'subs'], ['tagToSub', 'tagToSub'], ['regulars', 'regulars'], ['bios', 'bios']]) {
    data[field] = data[field] || {};
    for (const [n, v] of Object.entries(delta[k] || {})) if (!(n in data[field])) data[field][n] = v;
  }
  return got;
}

module.exports = { isCloud, collectDelta, mergeDelta, deltaIds };

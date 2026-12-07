// The board's data and indexes, in memory. Store (store.js) saves it to solo.json on the Mac;
// the cloud server (server/worker.js) keeps it in a Durable Object.

const DEFAULT_SETTINGS = {
  model: 'qwen3:8b',
  ollamaUrl: 'http://127.0.0.1:11434',
  pace: 'normal',          // relaxed | normal | busy
  hiddenPace: 'slower',    // same | slower  (when the window is closed)
  news: true,              // pull real headlines from RSS for some threads
  facts: true,             // look up real things on Wikipedia so the AIs get facts right
  antiLag: 'balanced',     // off | balanced | max  (src/main/guard.js)
  quality: true,           // every post and comment must pass the rubric (src/main/rubric.js)
  feeds: [],               // [{ url, tag }] extra RSS feeds
  openAtLogin: false,
  notify: true,
  paused: false,
  webPfps: true,           // bots get profile pictures from around the internet (src/main/pfp.js)
  cloud: true,             // keep the board alive on a server while the Mac sleeps (src/main/cloud.js)
  cloudUrl: '',            // e.g. https://solo-sync.example.com (your own deploy of server/)
  cloudKey: '',
};

function fresh() {
  return {
    version: 1,
    me: { name: '', created: Date.now(), onboarded: false },
    settings: { ...DEFAULT_SETTINGS },
    interests: {},   // tag -> { w, source, pinned, muted, added }
    tagToSub: {},    // tag -> sub name
    subs: {},        // name -> { name, about, tags, created, mine }
    posts: [],
    comments: [],
    inbox: [],
    seenNews: {},    // url -> ts
    nextId: 1,
  };
}

class Board {
  constructor(raw) {
    this.load(raw);
    this.timer = null;
    this.rev = 0;
  }
  load(raw) {
    this.data = raw ? { ...fresh(), ...raw, settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) } } : fresh();
    this.index();
  }

  index() {
    this.postById = new Map(this.data.posts.map(p => [p.id, p]));
    this.commentById = new Map(this.data.comments.map(c => [c.id, c]));
    this.commentsByPost = new Map();
    for (const c of this.data.comments) this.addToPostIndex(c);
  }
  addToPostIndex(c) {
    let list = this.commentsByPost.get(c.postId);
    if (!list) this.commentsByPost.set(c.postId, (list = []));
    list.push(c);
  }

  id(prefix) { return prefix + (this.data.nextId++).toString(36); }

  save() {
    this.rev++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }
  flush() { clearTimeout(this.timer); }

  addPost(p) {
    this.data.posts.push(p);
    this.postById.set(p.id, p);
    this.save();
    return p;
  }
  addComment(c) {
    this.data.comments.push(c);
    this.commentById.set(c.id, c);
    this.addToPostIndex(c);
    this.save();
    return c;
  }
  commentsOf(postId) { return this.commentsByPost.get(postId) || []; }

  removePost(id) {
    const p = this.postById.get(id);
    if (!p) return;
    this.data.posts = this.data.posts.filter(x => x.id !== id);
    this.data.comments = this.data.comments.filter(c => c.postId !== id);
    this.data.inbox = this.data.inbox.filter(i => i.postId !== id);
    this.index();
    this.save();
  }
  removeComment(id) {
    const c = this.commentById.get(id);
    if (!c) return;
    // keep the slot so replies under it still make sense, like Reddit's [deleted]
    c.deleted = true; c.body = '';
    this.save();
  }

  // Keep the file from growing forever: drop the oldest AI-only threads.
  prune(maxPosts = 2500) {
    const posts = this.data.posts;
    if (posts.length <= maxPosts) return;
    const touched = new Set(this.data.comments.filter(c => c.mine).map(c => c.postId));
    const drop = new Set();
    for (const p of [...posts].sort((a, b) => a.created - b.created)) {
      if (posts.length - drop.size <= maxPosts * 0.9) break;
      if (!p.mine && !touched.has(p.id) && !p.userVote) drop.add(p.id);
    }
    if (!drop.size) return;
    this.data.posts = posts.filter(p => !drop.has(p.id));
    this.data.comments = this.data.comments.filter(c => !drop.has(c.postId));
    this.data.inbox = this.data.inbox.filter(i => !drop.has(i.postId));
    const cut = Date.now() - 14 * 864e5;
    for (const [u, t] of Object.entries(this.data.seenNews)) if (t < cut) delete this.data.seenNews[u];
    this.index();
    this.save();
  }

  reset() {
    this.data = fresh();
    this.index();
    this.flush();
  }
}

module.exports = { Board, fresh, DEFAULT_SETTINGS };

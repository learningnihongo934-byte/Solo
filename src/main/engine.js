// The engine: a single loop that decides what the AI users do next, writes it with the
// local model, and learns what you like from your posts, comments and votes.
const { EventEmitter } = require('events');
const { Names } = require('./names');
const { factsFor, factsBlock } = require('./facts');
const rubric = require('./rubric');
const feeds = require('./feeds');

const rand = Math.random;
const pick = a => a[Math.floor(rand() * a.length)];
const num = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const clip = (s, n) => (s || '').length > n ? s.slice(0, n).trimEnd() + '…' : (s || '');
function weighted(items, w) {
  let total = 0; const ws = items.map(i => { const x = Math.max(0, w(i)); total += x; return x; });
  if (!total) return null;
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}
const normTag = t => (t || '').toLowerCase().replace(/^(#|\/?[rsu]\/)+/, '').replace(/[^a-z0-9+&' -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);

const SYSTEM = `You write posts and comments for Solo, a Reddit-style forum. Every account is a different random person with their own life, opinions and way of typing.
Write exactly like real Reddit users:
- casual, specific and opinionated; short far more often than long
- concrete details from your own life: what you bought, where you were, what happened to you (made-up personal experiences are fine)
- about real things (shows, games, players, products, events) only state facts you are sure of or that you are given. If you're not sure, don't give numbers, dates, episode counts or stats. Being vague beats being wrong.
- people disagree, joke, nitpick, go off on tangents, are sometimes wrong, sometimes rude, sometimes wholesome
- plain text with light markdown at most (italics, bold, > quotes, a short list only if this person would). No headings.
- never emoji, never hashtags, never sign your name, never start with the username you reply to
- never sound like an assistant: no "Great question", no "As an AI", no balanced summaries, no "it depends on your needs", no "I hope this helps"
- don't repeat what the comment you reply to already said`;

const PERSONAS = [
  'a teenager who types fast, mostly lowercase, little punctuation',
  'a retired engineer who writes careful full sentences',
  'a tired working parent typing on their phone',
  'a grad student who over-explains',
  'someone extremely online who uses reddit slang (ngl, tbh, lmao, "this")',
  'a non-native English speaker, a few small grammar slips',
  'a professional who actually works in this field',
  'a total beginner who is a bit embarrassed to ask',
  'a long-time hobbyist with strong opinions and pet peeves',
  'a dry, sarcastic person',
  'a genuinely wholesome, encouraging person',
  'a contrarian who enjoys pushing back',
  'a lurker who almost never posts',
  'someone from the UK', 'someone from Australia', 'someone from Canada', 'someone from India', 'someone from Germany',
  'a college student on a budget', 'a nurse working night shifts', 'a software developer', 'a high-school teacher',
  'a skeptic who asks for sources', 'someone who tells a slightly too long personal story',
];

const THREAD_KINDS = [
  ['question', 0.20, 'a genuine question asking the community for help or answers'],
  ['discussion', 0.18, 'an open discussion prompt that invites opinions'],
  ['story', 0.11, 'a personal story or experience, told casually'],
  ['hot take', 0.10, 'an unpopular opinion or hot take, stated confidently'],
  ['recommendation', 0.10, 'asking for or giving specific recommendations'],
  ['news', 0.20, 'a link post about a real headline'],
  ['shower thought', 0.05, 'a short funny observation, the title is the whole joke, body usually empty'],
  ['rant', 0.06, 'a mildly angry rant about something annoying in this hobby/topic'],
];

const STANCES = [
  [0.16, 'agree and add a specific detail or experience of your own'],
  [0.13, 'disagree, and say why'],
  [0.05, 'disagree bluntly, a bit rude'],
  [0.12, 'make a joke or pun about it (a short one)'],
  [0.11, 'ask a follow-up question'],
  [0.09, 'share a related personal anecdote'],
  [0.07, 'correct or nitpick one detail (be a bit of a pedant)'],
  [0.10, 'a quick reaction, a few words'],
  [0.06, 'give an expert, detailed answer'],
  [0.05, 'go off on a loosely related tangent'],
  [0.06, 'give a practical tip or recommendation'],
];
const LENGTHS = [[0.38, 'one short sentence'], [0.34, 'two or three sentences'], [0.2, 'one paragraph'], [0.08, 'a long comment, a few paragraphs']];
const pickW = list => weighted(list, x => x[0])[1];

// hidden "how popular will this get" numbers; the visible score grows toward them over time
const qPost = news => rand() < 0.07 ? -num(1, 9) : Math.round(Math.exp(rand() * (news ? 7.6 : 7))) + 1;
const qComment = top => rand() < 0.1 ? -num(1, 14) : Math.round(Math.exp(rand() * (top ? 5.5 : 4))) + 1;
const qMine = post => {
  const r = rand();
  if (r < 0.06) return -num(2, 20);
  if (r < 0.18) return num(1, 4);
  return Math.round(Math.exp(rand() * (post ? 6.4 : 4.6))) + 2;
};

class Engine extends EventEmitter {
  constructor(store, llm) {
    super();
    this.store = store;
    this.llm = llm;
    this.urgent = [];     // { due, type:'reply'|'thread', postId, parentId, author }
    this.jobs = [];       // learning jobs, run first: { type:'extract'|'suggest', ... }
    this.visible = true;
    this.status = { state: 'starting' };
    this.nextBackground = 0;
    this.threadsSinceSuggest = 0;
    this.running = false;
    this.names = new Names(llm, () => this.usedNames());
    if (llm.guard) llm.guard.onWait = reason => {
      if (reason) { if (!this._held) this._held = this.status; if (this.status.message !== reason) this.setStatus({ state: 'waiting', message: reason }); }
      else if (this._held) { const h = this._held; this._held = null; this.setStatus(h); }
    };
  }
  usedNames() {
    if (!this._used || this._usedAt !== this.d.posts.length + this.d.comments.length) {
      this._used = new Set([...this.d.posts.map(p => p.author), ...this.d.comments.map(c => c.author), this.d.me.name]);
      this._usedAt = this.d.posts.length + this.d.comments.length;
    }
    return this._used;
  }
  get d() { return this.store.data; }
  get s() { return this.d.settings; }

  setStatus(st) {
    this.status = st;
    this.emit('status', st);
  }

  // ---------- loop ----------
  start() {
    if (this.running) return;
    this.running = true;
    this.loop().catch(e => console.error('engine died', e));
  }
  sleep(ms) {
    return new Promise(r => { this._wake = r; this._t = setTimeout(r, ms); });
  }
  wake() { clearTimeout(this._t); if (this._wake) this._wake(); }

  async loop() {
    let failures = 0;
    while (this.running) {
      if (!this.d.me.onboarded) { this.setStatus({ state: 'setup' }); await this.sleep(3000); continue; }
      if (this.s.paused) { this.setStatus({ state: 'paused' }); await this.sleep(5000); continue; }
      const st = await this.llm.status();
      if (!st.up) {
        this.setStatus({ state: 'offline' });
        if (!(await this.llm.ensureServer())) { await this.sleep(10000); continue; }
        continue;
      }
      if (!st.hasModel) { this.setStatus({ state: st.pulling ? 'pulling' : 'no-model', pulling: st.pulling }); await this.sleep(3000); continue; }

      const job = this.nextJob();
      if (!job) {
        if (this.status.state !== 'idle') this.setStatus({ state: 'idle' });
        let nextUrgent = this.urgent.length ? Math.min(...this.urgent.map(u => u.due)) : Infinity;
        if (this.guarded && nextUrgent !== Infinity) nextUrgent = Math.max(nextUrgent, (this.lastItemEnd || 0) + 30000);
        await this.sleep(Math.max(300, Math.min(nextUrgent, this.nextBackground) - Date.now()));
        continue;
      }
      try {
        await this.run(job);
        failures = 0;
        if (!job.learning) {
          this.lastItemEnd = Date.now();
          if (this.guarded) this.nextBackground = Math.max(this.nextBackground, this.lastItemEnd + this.interval());
        }
      } catch (e) {
        console.error('job failed', job.type, e.message);
        failures++;
        job.tries = (job.tries || 0) + 1;
        if (job.tries < 2 && job.urgent) this.urgent.push({ ...job, due: Date.now() + 2000 });
        if (job.tries < 2 && job.learning) this.jobs.push(job);
        this.setStatus({ state: 'error', message: e.message });
        await this.sleep(Math.min(30000, 2000 * failures));
      }
    }
  }

  get guarded() { return (this.s.antiLag || 'balanced') !== 'off'; }

  interval() {
    if (this.guarded) {   // anti-lag: one post or comment every 2 minutes
      const hidden = !this.visible && this.s.hiddenPace === 'slower' ? 1.5 : 1;
      return 120000 * hidden * (0.92 + rand() * 0.16);
    }
    const base = { relaxed: 150, normal: 40, busy: 12 }[this.s.pace] || 40;
    const hidden = !this.visible && this.s.hiddenPace === 'slower' ? 3 : 1;
    return base * hidden * 1000 * (0.7 + rand() * 0.6);
  }

  nextJob() {
    if (this.jobs.length) return this.jobs.shift();
    const now = Date.now();
    const urgentOk = !this.guarded || now >= (this.lastItemEnd || 0) + 30000;
    const due = urgentOk && this.urgent.filter(u => u.due <= now).sort((a, b) => a.due - b.due)[0];
    if (due) { this.urgent.splice(this.urgent.indexOf(due), 1); return { ...due, urgent: true }; }
    if (now < this.nextBackground) return null;
    const aiPosts = this.d.posts.filter(p => !p.mine).length;
    // seed the board quickly on first run
    this.nextBackground = now + (aiPosts < 10 ? (this.guarded ? 20000 : 1500) : this.interval());
    if (aiPosts < 10) return { type: 'thread' };
    if (this.threadsSinceSuggest >= 12 || Object.keys(this.activeInterests()).length < 6 && this.threadsSinceSuggest >= 4) {
      this.threadsSinceSuggest = 0;
      return { type: 'suggest', learning: true };
    }
    const r = rand();
    if (r < 0.28) return { type: 'thread' };
    if (r < 0.40) { const op = this.opReplyTarget(); if (op) return op; }
    return this.commentTarget() || { type: 'thread' };
  }

  async run(job) {
    this.llm.urgent = !!job.urgent;
    if (job.type === 'thread') return this.writeThread(job);
    if (job.type === 'reply') return this.writeComment(job);
    if (job.type === 'extract') return this.extract(job);
    if (job.type === 'suggest') return this.suggest();
  }

  // ---------- interests ----------
  activeInterests() {
    const out = {};
    for (const [t, i] of Object.entries(this.d.interests)) if (!i.muted && i.w > 0.15) out[t] = i;
    return out;
  }
  bump(tag, by, source) {
    tag = normTag(tag);
    if (!tag) return;
    const cur = this.d.interests[tag];
    if (!cur) {
      if (by <= 0) return;
      this.d.interests[tag] = { w: Math.min(10, by), source, added: Date.now() };
    } else {
      cur.w = Math.max(0, Math.min(10, cur.w + by));
    }
    this.store.save();
    this.emit('interests');
  }
  postTags(p) {
    const sub = this.d.subs[p.sub];
    return [...new Set([...(p.tags || []), ...((sub && sub.tags) || [])])];
  }
  // votes nudge interests right away, no model needed
  learnFromVote(kind, item, dir, prev) {
    const post = kind === 'post' ? item : this.store.postById.get(item.postId);
    if (!post) return;
    const scale = kind === 'post' ? 1 : 0.4;
    const delta = (dir - prev);
    for (const t of this.postTags(post)) this.bump(t, delta > 0 ? 0.6 * scale * delta : 0.8 * scale * delta, 'vote');
  }

  pickTopic() {
    const act = Object.entries(this.activeInterests());
    if (!act.length) return 'random interesting stuff';
    return weighted(act, ([, i]) => Math.pow(i.w, 1.2) * (i.pinned ? 1.6 : 1))[0];
  }

  subName(tag) {
    let name = tag.split(/[^a-z0-9]+/i).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('').slice(0, 21) || 'General';
    let n = name, i = 2;
    while (this.d.subs[n] && !(this.d.subs[n].tags || []).includes(tag)) n = name + i++;
    return n;
  }
  subFor(tag) {
    let name = this.d.tagToSub[tag];
    if (name && this.d.subs[name]) return this.d.subs[name];
    name = this.subName(tag);
    if (!this.d.subs[name]) this.d.subs[name] = { name, about: '', tags: [tag], created: Date.now() };
    this.d.tagToSub[tag] = name;
    this.store.save();
    this.emit('subs');
    return this.d.subs[name];
  }

  async extract({ text, postId, commentId, weight }) {
    this.setStatus({ state: 'learning' });
    const known = Object.keys(this.d.interests).slice(0, 80).join(', ');
    const res = await this.llm.json(
      'You tag forum posts with topics. Reply with JSON only.',
      `Someone wrote this on a forum:\n"""${clip(text, 1500)}"""\n\ntags: 1 to 3 topics this shows they are interested in, as short lowercase tags (1-3 words) like "mechanical keyboards", "nba", "sourdough". Prefer specific, reusable topics. If one of these existing tags fits, reuse it exactly: ${known || '(none yet)'}\nentities: real specific things it names (shows, games, people, teams, products, places), written as Wikipedia article titles with a hint in brackets when needed, e.g. "Monster (manga)". Empty list if none.`,
      { type: 'object', properties: { tags: { type: 'array', items: { type: 'string' } }, entities: { type: 'array', items: { type: 'string' } } }, required: ['tags', 'entities'] },
      { temperature: 0.2, maxTokens: 140 });
    const tags = (res.tags || []).map(normTag).filter(Boolean).slice(0, 3);
    for (const t of tags) this.bump(t, weight, postId && !commentId ? 'post' : 'comment');
    const post = postId && this.store.postById.get(postId);
    if (post && this.s.facts !== false && (res.entities || []).length) {
      const have = new Set((post.facts || []).map(f => f.title));
      const add = (await factsFor(res.entities, 3, text)).filter(f => !have.has(f.title));
      post.facts = [...(post.facts || []), ...add].slice(0, 4);
      this.store.save();
    }
    if (post && !commentId) {
      post.tags = [...new Set([...(post.tags || []), ...tags])];
      const sub = this.d.subs[post.sub];
      if (sub && sub.mine && !(sub.tags || []).length) { sub.tags = tags.slice(0, 2); for (const t of sub.tags) this.d.tagToSub[t] = this.d.tagToSub[t] || sub.name; }
      this.store.save();
    }
  }

  async suggest() {
    const act = Object.entries(this.activeInterests()).sort((a, b) => b[1].w - a[1].w).slice(0, 15).map(([t]) => t);
    if (!act.length) return;
    this.setStatus({ state: 'learning' });
    const muted = Object.entries(this.d.interests).filter(([, i]) => i.muted).map(([t]) => t);
    const res = await this.llm.json(
      'You suggest interests. Reply with JSON only.',
      `A person likes: ${act.join(', ')}.${muted.length ? ` They do NOT want: ${muted.join(', ')}.` : ''}\nSuggest 3 specific related topics they would probably also enjoy reading about, which are not already listed. Short lowercase tags, 1-3 words.`,
      { type: 'object', properties: { topics: { type: 'array', items: { type: 'string' } } }, required: ['topics'] },
      { temperature: 0.8, maxTokens: 80 });
    for (const t of (res.topics || []).map(normTag).filter(t => t && !this.d.interests[t]).slice(0, 2)) {
      this.d.interests[t] = { w: 1, source: 'suggested', added: Date.now() };
    }
    this.store.save();
    this.emit('interests');
  }

  // ---------- writing ----------
  // Draft -> lint -> rubric judge -> rewrite with the editor's note. Returns the first draft that
  // passes, or (if mustReturn) the best one, or null so weak background content is just dropped.
  async drafted(kind, { write, lintCtx, judgeCtx, mustReturn }) {
    const strict = this.s.quality !== false;
    let feedback = '', best = null;
    for (let i = 0; i < (strict ? (mustReturn ? 2 : 3) : 1); i++) {
      const draft = await write(feedback);
      if (!draft) { feedback = 'it came out empty'; continue; }
      if (!strict) return draft;
      const problems = rubric.lint(kind, draft, lintCtx());
      if (problems.length) {
        if (!best) best = { draft, avg: 0 };
        feedback = problems.join('; ');
        continue;
      }
      const g = await rubric.judge(this.llm, kind, draft, judgeCtx());
      draft.grade = g;
      if (g.pass) return draft;
      if (!best || g.avg > best.avg) best = { draft, avg: g.avg };
      feedback = g.fix || `scored too low (${Object.entries(g.scores).map(([k, v]) => k + ' ' + v).join(', ')})`;
    }
    if (best && (mustReturn || best.avg >= 3.2)) return best.draft;
    console.log(`dropped a ${kind} that failed the rubric: ${feedback}`);
    return null;
  }

  async writeThread(job = {}) {
    const sub0 = job.sub && this.d.subs[job.sub];
    const topic = job.topic || (sub0 ? ((sub0.tags || [])[0] || sub0.name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()) : this.pickTopic());
    const sub = sub0 || this.subFor(topic);
    let [kind, , kindDesc] = job.kind ? THREAD_KINDS.find(k => k[0] === job.kind) : weighted(THREAD_KINDS, k => k[1] * (k[0] === 'news' && !this.s.news ? 0 : 1));
    let news = null;
    if (kind === 'news') {
      news = await feeds.headline(topic, this.s.feeds || [], this.d.seenNews).catch(() => null);
      if (!news) { kind = 'discussion'; kindDesc = THREAD_KINDS[1][2]; }
    }
    const author = await this.names.get(sub.name, topic);
    const persona = pick(PERSONAS);
    this.setStatus({ state: 'writing', what: 'thread', sub: sub.name, author });

    const recentTitles = this.d.posts.filter(p => p.sub === sub.name).slice(-15).map(p => p.title);
    const needAbout = !sub.about;
    const props = { title: { type: 'string' }, body: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, entities: { type: 'array', items: { type: 'string' } } };
    const required = ['title', 'body', 'tags', 'entities'];
    if (needAbout) { props.about = { type: 'string' }; required.push('about'); }
    let facts = [];
    const head = () => {
      let t = `Community: s/${sub.name}${sub.about ? ' (' + sub.about + ')' : ''}\nTopic: ${topic}\n`;
      if (news) t += `Real headline being shared:\nTitle: ${news.title}\nSource: ${news.source || 'unknown'}\n${news.desc ? 'Snippet: ' + clip(news.desc, 400) + '\n' : ''}`;
      return t + factsBlock(facts);
    };

    const draft = await this.drafted('thread', {
      mustReturn: !!job.urgent,
      lintCtx: () => ({ recentTitles }),
      judgeCtx: () => head(),
      write: async feedback => {
        let prompt = head() + `Post type: ${kind}: ${kindDesc}\nYou are ${persona}.\n`;
        if (news) prompt += `Title the post like a redditor sharing a link (usually the headline as-is, sometimes with a short take). Body: empty, or one or two lines of your own reaction. Do not invent facts beyond the headline.\n`;
        if (recentTitles.length) prompt += `\nRecent posts here, don't repeat them:\n${recentTitles.map(t => '- ' + t).join('\n')}\n`;
        prompt += '\n' + rubric.brief('thread');
        if (feedback) prompt += `\nYour last draft was rejected by the editor: ${feedback}\nWrite a new, better one.\n`;
        prompt += `\nReturn JSON: title (under 120 characters, written like a sentence, not Title Case), body (can be empty for link posts and shower thoughts), tags (2-4 short lowercase topics), entities (real specific things the post names, as Wikipedia article titles with a hint in brackets when needed, e.g. "Berserk (manga)"; [] if none)${needAbout ? `, about (one short line describing what s/${sub.name} is for)` : ''}.`;
        const res = await this.llm.json(SYSTEM, prompt, { type: 'object', properties: props, required }, { maxTokens: kind === 'story' || kind === 'rant' ? 900 : 600 });
        const title = clip((res.title || '').replace(/^["']|["']$/g, '').trim(), 300);
        if (!title) return null;
        if (this.s.facts !== false && (res.entities || []).length) {
          const more = (await factsFor(res.entities, 3, `${title} ${res.body || ''}`)).filter(f => f.title.toLowerCase() !== topic);
          for (const f of more) if (!facts.some(x => x.title === f.title)) facts.push(f);
          facts = facts.slice(0, 4);
        }
        return { title, body: (res.body || '').trim(), tags: res.tags || [], about: res.about };
      },
    });
    if (!draft) return null;
    if (needAbout && draft.about) sub.about = clip(draft.about.trim(), 160);
    const now = Date.now();
    const post = this.store.addPost({
      id: this.store.id('p'), sub: sub.name, author, title: draft.title, body: draft.body,
      link: news ? news.link : null, source: news ? news.source : null, snippet: news ? clip(news.desc, 400) : null,
      tags: [...new Set([normTag(topic), ...draft.tags.map(normTag).filter(Boolean)])].slice(0, 5),
      facts, grade: draft.grade ? draft.grade.scores : null,
      kind, created: now, q: qPost(!!news), userVote: 0,
    });
    if (news) this.d.seenNews[news.link] = now;
    this.threadsSinceSuggest++;
    if (this.d.posts.length % 50 === 0) this.store.prune();
    this.emit('post', post);
    return post;
  }

  chainOf(comment) {
    const chain = [];
    let c = comment;
    while (c && chain.length < 5) { chain.unshift(c); c = c.parentId && this.store.commentById.get(c.parentId); }
    return chain;
  }

  async writeComment({ postId, parentId, author: forced, urgent }) {
    const post = this.store.postById.get(postId);
    if (!post) return;
    const parent = parentId ? this.store.commentById.get(parentId) : null;
    if (parentId && (!parent || parent.deleted)) return;
    const me = this.d.me.name;
    const sub = this.d.subs[post.sub] || { name: post.sub };
    const opName = post.mine ? me : post.author;
    const author = forced || await this.names.get(sub.name, (post.tags && post.tags[0]) || sub.name);
    const isOP = author === post.author && !post.mine;
    const persona = pick(PERSONAS);
    let stance = pickW(STANCES);
    let length = pickW(LENGTHS);
    const parentWords = parent ? (parent.body.match(/\S+/g) || []).length : 99;
    if (parentWords < 12) length = rand() < 0.6 ? LENGTHS[0][1] : LENGTHS[1][1];
    else if (parentWords < 40 && length.startsWith('a long')) length = LENGTHS[2][1];
    if (isOP) stance = pick(['reply as the OP: thank them, answer, or push back', 'reply as the OP with a bit more context about your situation', 'reply as the OP, a short reaction']);
    if (parent && parent.mine && forced) stance = pick(['answer them directly and keep the conversation going', 'push back on what they said', 'answer, then ask them something back', 'react to what they said, briefly']);
    this.setStatus({ state: 'writing', what: 'comment', sub: sub.name, author, postId });

    const name = c => c.mine ? me : c.author;
    const tagged = c => `u/${name(c)}${!c.mine && c.author === author ? ' (you)' : ''}`;
    const all = this.store.commentsOf(postId).filter(c => !c.deleted);
    const siblings = all.filter(c => (c.parentId || null) === (parentId || null)).map(c => c.body);
    let context = `Community: s/${sub.name}\nThread by u/${opName}: "${post.title}"\n`;
    if (post.body) context += `${clip(post.body, 1400)}\n`;
    if (post.link) context += `(Link post: ${post.source || ''} article. ${post.snippet ? 'Snippet: ' + clip(post.snippet, 300) : ''})\n`;
    context += factsBlock(post.facts);
    const tops = all.filter(c => !c.parentId && c.id !== parentId).slice(-6);
    if (tops.length) context += `\nOther comments already in the thread:\n${tops.map(c => `- ${tagged(c)}: ${clip(c.body, 160)}`).join('\n')}\n`;
    if (parent) {
      const chain = this.chainOf(parent);
      context += `\nComment chain being replied to:\n${chain.map((c, i) => `${'  '.repeat(i)}${tagged(c)}: ${clip(c.body, 500)}`).join('\n')}\n`;
      if (chain.some(c => !c.mine && c.author === author)) context += `Lines marked (you) are what YOU (u/${author}) said earlier. Stay consistent with them and never argue with or quote your own words as if someone else said them.\n`;
    }

    const draft = await this.drafted('comment', {
      mustReturn: !!urgent,
      lintCtx: () => ({ postBody: post.body, parentBody: parent && parent.body, siblings, length }),
      judgeCtx: () => context + (parent ? `\nThe draft replies to u/${name(parent)}'s last comment.` : '\nThe draft is a top-level comment.'),
      write: async feedback => {
        let prompt = context + (parent ? `\nWrite your reply to u/${name(parent)}'s last comment.\n` : `\nWrite a top-level comment on the thread.\n`);
        prompt += `You are ${isOP ? `u/${author}, the OP of this thread` : persona}.\nYour angle: ${stance}.\nLength: ${length}.\nWrite only your own new words. Never quote or copy the post or other comments.\n`;
        prompt += rubric.brief('comment');
        if (feedback) prompt += `\nYour last draft was rejected by the editor: ${feedback}\nWrite a new, better one.\n`;
        prompt += `Return JSON: {"body": "..."}`;
        const res = await this.llm.json(SYSTEM, prompt,
          { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] },
          { maxTokens: length.startsWith('a long') ? 700 : 350 });
        const body = (res.body || '').trim()
          .replace(/^(u\/[\w-]+|@[\w-]+)[:,]\s*/i, '')
          .replace(/^"([\s\S]*)"$/, '$1').trim();
        return body.length >= 2 ? { body } : null;
      },
    });
    if (!draft) return null;
    const body = draft.body;

    const c = this.store.addComment({
      id: this.store.id('c'), postId, parentId: parentId || null, author, body,
      created: Date.now(), q: qComment(!parentId), userVote: 0, op: author === opName,
      grade: draft.grade ? draft.grade.scores : null,
    });
    this.emit('comment', c);

    // your inbox: replies to you and mentions
    let type = null;
    if (parent && parent.mine) type = 'comment_reply';
    else if (!parent && post.mine) type = 'post_reply';
    else if (me && new RegExp(`u/${me.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(body)) type = 'mention';
    if (type) {
      const item = { id: this.store.id('i'), type, commentId: c.id, postId, at: c.created, read: false };
      this.d.inbox.push(item);
      this.store.save();
      this.emit('inbox', { item, comment: c, post });
    }
    return c;
  }

  // ---------- who talks next ----------
  commentTarget() {
    const now = Date.now();
    const posts = this.d.posts.filter(p => now - p.created < 3 * 864e5);
    if (!posts.length) return null;
    const act = this.activeInterests();
    const post = weighted(posts, p => {
      const n = this.store.commentsOf(p.id).length;
      const target = Math.max(4, Math.min(70, Math.abs(p.q) / 12));
      const age = (now - p.created) / 36e5;
      const youThere = this.store.commentsOf(p.id).some(c => c.mine);
      const tagW = Math.max(0.5, ...((p.tags || []).map(t => (act[t] && act[t].w) || 0)));
      return (n < target ? 1 : 0.15) * Math.exp(-age / 14) * (p.mine ? 4 : 1) * (youThere ? 2.5 : 1) * (p.userVote > 0 ? 1.5 : 1) * Math.sqrt(tagW);
    });
    if (!post) return null;
    const cs = this.store.commentsOf(post.id).filter(c => !c.deleted);
    if (!cs.length || rand() < 0.42) return { type: 'reply', postId: post.id, parentId: null };
    const depth = c => this.chainOf(c).length;
    const parent = weighted(cs, c => (c.mine ? 3 : 1) * Math.exp(-(now - c.created) / 6 / 36e5) * (1 + Math.max(0, c.q) / 40) * (depth(c) < 7 ? 1 : 0));
    if (!parent) return { type: 'reply', postId: post.id, parentId: null };
    // sometimes the person you're replying to is the one who replied to you (back-and-forth)
    const grand = parent.parentId && this.store.commentById.get(parent.parentId);
    const author = grand && !grand.mine && rand() < 0.3 ? grand.author : null;
    return { type: 'reply', postId: post.id, parentId: parent.id, author };
  }

  opReplyTarget() {
    const now = Date.now();
    const cands = this.d.comments.filter(c => {
      if (c.parentId || c.deleted || now - c.created > 864e5) return false;
      const p = this.store.postById.get(c.postId);
      return p && !p.mine && c.author !== p.author && !this.store.commentsOf(c.postId).some(r => r.parentId === c.id && r.author === p.author);
    });
    const c = cands.length && pick(cands);
    if (!c) return null;
    return { type: 'reply', postId: c.postId, parentId: c.id, author: this.store.postById.get(c.postId).author };
  }

  // ---------- your actions ----------
  onUserPost(post) {
    const now = Date.now();
    const offsets = [3, 12, 25, 45, 75, 120, 200, 360, 600, 900].slice(0, num(4, 9));
    for (const s of offsets) this.urgent.push({ type: 'reply', postId: post.id, parentId: null, due: now + s * 1000 * (0.8 + rand() * 0.4) });
    this.jobs.push({ type: 'extract', learning: true, text: post.title + '\n' + (post.body || ''), postId: post.id, weight: 2 });
    this.wake();
  }

  onUserComment(c) {
    const now = Date.now();
    const post = this.store.postById.get(c.postId);
    const parent = c.parentId && this.store.commentById.get(c.parentId);
    // whoever you answered always answers back
    if (parent && !parent.mine) this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, author: parent.author, due: now + num(3, 10) * 1000 });
    else if (!parent && post && !post.mine) this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, author: post.author, due: now + num(3, 10) * 1000 });
    else this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, due: now + num(5, 15) * 1000 });
    // and sometimes other people pile on
    if (rand() < 0.45) this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, due: now + num(25, 90) * 1000 });
    if (rand() < 0.2) this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, due: now + num(90, 300) * 1000 });
    if (c.body.length > 30) this.jobs.push({ type: 'extract', learning: true, text: c.body, postId: c.postId, commentId: c.id, weight: 1 });
    this.wake();
  }

  qMine(post) { return qMine(post); }
}

module.exports = { Engine, normTag };

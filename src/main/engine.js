// The engine: a single loop that decides what the AI users do next, writes it with the
// local model, and learns what you like from your posts, comments and votes.
const { EventEmitter } = require('./emitter');
const { Names } = require('./names');
const { factsFor, factsBlock, factsInText } = require('./facts');
const rubric = require('./rubric');
const feeds = require('./feeds');
const crowd = require('./crowd');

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
  ['poll', 0.07, 'a poll: ask the community to pick one of 2 to 5 options, with a line of context in the body'],
  ['pic', 0.10, 'an image post sharing a picture of one specific real thing (a show, game, character, player, team, product, place). The title reacts to it like a redditor would. Body empty. entities must name that exact thing'],
  ['meme', 0.08, 'a meme image post: a relatable joke about this topic that people in the community will get. The title is a short caption or "me when..." style line. Body empty'],
  ['screenshot', 0.05, 'a screenshot image post: a funny or relatable short social post, text-message exchange or note about this topic. Title is a short reaction ("this is so me", "found this lol"). Body empty'],
];
const MEME_TEMPLATES = {
  react: 'one big reaction face with a top line and a bottom line of text (texts: [top, bottom])',
  'nah-yeah': 'two panels: a face rejecting the first thing, then a happy face approving the second (texts: [rejected thing, approved thing])',
  chart: 'a silly bar chart (texts: [chart title, label 1, label 2, label 3], the last bar is huge)',
  levels: 'four rows getting more and more enlightened, the last is the most absurd (texts: [level 1, level 2, level 3, level 4])',
  versus: 'two faces side by side, labelled, with a caption on top (texts: [caption, left label, right label])',
};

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

// "nba" -> "NBA", "f1" -> "F1", "anime" -> "Anime": short non-words read as acronyms
const PLAIN = new Set('and the for of to in on at by art car cat dog pet war fun pop rap bad big new old men mom dad sex gym run tea ice oil sea sky day web app job tip bar box bus pie jam hip hop fit kit mod pro top cup fan law tax ink pen toy bed van fly fox owl bee'.split(' '));
const capWord = w => (w.length <= 3 && !PLAIN.has(w.toLowerCase())) || /\d/.test(w) && w.length <= 4 || /^(diy|jrpg|mmo|ufc|nfl|nhl|mlb|wwe|fps|moba|mmorpg|kpop|jpop|ai|edm|lofi|rpg)$/i.test(w)
  ? (/^(kpop|jpop)$/i.test(w) ? w[0].toUpperCase() + w.slice(1, 2).toUpperCase() + w.slice(2) : /^lofi$/i.test(w) ? 'LoFi' : w.toUpperCase())
  : w[0].toUpperCase() + w.slice(1);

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
    this.SYSTEM = SYSTEM;
    this.qComment = qComment;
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
    try { this.fixSubCase(); this.ensureClassics(); } catch (e) { console.error(e); }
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
  // nobody has touched the keyboard or mouse for a while: heavy work is fine
  away() {
    const g = this.llm.guard;
    return g ? g.idleSeconds() >= 90 : false;
  }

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
    // an empty board fills up in bursts first, then settles into the normal pace
    const away = this.away();
    const filling = this.backfilling() && (away || !this.guarded);
    this.nextBackground = now + (filling ? (this.guarded ? 8000 : 1500) : this.interval());
    this.filling = filling;
    if (aiPosts < 10) return this.threadJob();
    if (filling) return rand() < 0.3 ? this.threadJob() : (this.crowdTarget() || this.threadJob());
    if (this.threadsSinceSuggest >= 12 || Object.keys(this.activeInterests()).length < 6 && this.threadsSinceSuggest >= 4) {
      this.threadsSinceSuggest = 0;
      return { type: 'suggest', learning: true };
    }
    const r = rand();
    if (r < 0.22) return this.threadJob();
    if (r < 0.28) { const op = this.opReplyTarget(); if (op) return op; }
    if (r < 0.33) { const dm = this.dmOpener(); if (dm) return dm; }
    if (r < 0.40) return this.commentTarget() || this.threadJob();
    return this.crowdTarget() || this.commentTarget() || this.threadJob();
  }
  // about a third of new threads go to the general communities
  threadJob() {
    if (rand() < 0.32) { const c = pick(crowd.CLASSICS); return { type: 'thread', sub: c.name, kind: c.kind, kindDesc: c.desc, classic: true }; }
    return { type: 'thread' };
  }

  async run(job) {
    this.llm.urgent = !!job.urgent;
    if (job.type === 'thread') return this.writeThread(job);
    if (job.type === 'reply') return this.writeComment(job);
    if (job.type === 'dm') return this.writeDM(job);
    if (job.type === 'crowd') return this.writeCrowd(job);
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
    let name = tag.split(/[^a-z0-9]+/i).filter(Boolean).map(capWord).join('').slice(0, 21) || 'General';
    let n = name, i = 2;
    while (this.d.subs[n] && !(this.d.subs[n].tags || []).includes(tag)) n = name + i++;
    return n;
  }
  // older builds named s/Nba; rename auto-made subs to the new casing and move their threads
  fixSubCase() {
    let changed = false;
    for (const sub of Object.values(this.d.subs)) {
      if (sub.mine || !(sub.tags || []).length) continue;
      const want = sub.tags[0].split(/[^a-z0-9]+/i).filter(Boolean).map(capWord).join('').slice(0, 21);
      if (!want || want === sub.name || want.toLowerCase() !== sub.name.toLowerCase() || this.d.subs[want]) continue;
      const old = sub.name;
      delete this.d.subs[old]; sub.name = want; this.d.subs[want] = sub;
      for (const p of this.d.posts) if (p.sub === old) p.sub = want;
      for (const [t, n] of Object.entries(this.d.tagToSub)) if (n === old) this.d.tagToSub[t] = want;
      for (const x of this.d.inbox || []) if (x.sub === old) x.sub = want;
      changed = true;
    }
    if (changed) { this.store.save(); this.emit('subs'); }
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
      if (!post.thumb) post.thumb = (post.facts.find(f => f.thumb) || {}).thumb || null;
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
  async drafted(kind, { write, lintCtx, judgeCtx, mustReturn, facts }) {
    const strict = this.s.quality !== false;
    let feedback = '', best = null;
    for (let i = 0; i < (strict ? 3 : 1); i++) {
      let draft = null;
      try { draft = await write(feedback); } catch (e) { feedback = 'the last draft broke (' + String(e.message).slice(0, 60) + '), keep it shorter'; continue; }
      if (!draft) { feedback = 'it came out empty'; continue; }
      // facts: shows, games and people the draft names get looked up, and a draft that gets one wrong never posts
      if (facts && this.s.facts !== false) {
        const have = facts();
        const text = `${draft.title || ''}\n${draft.body || ''}\n${draft.meme ? draft.meme.alt : ''}\n${draft.shot ? draft.shot.alt : ''}`;
        try {
          for (const f of await factsInText(text, have)) if (have.length < 5) have.push(f);
          const fc = await rubric.factCheck(this.llm, [text], have);
          if (fc.bad.length) { feedback = 'it gets a real fact wrong: ' + fc.why + '. Fix it or leave that detail out'; continue; }
        } catch { /* offline or the check broke: the judge still grades accuracy */ }
      }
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
    const topic = job.topic || (job.classic ? 'anything at all from everyday life' : sub0 ? ((sub0.tags || [])[0] || sub0.name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()) : this.pickTopic());
    const sub = sub0 || this.subFor(topic);
    let [kind, , kindDesc] = job.kindDesc ? [job.kind, 0, job.kindDesc] : job.kind ? THREAD_KINDS.find(k => k[0] === job.kind) : weighted(THREAD_KINDS, k => k[1] * (k[0] === 'news' && !this.s.news ? 0 : 1));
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
    if (kind === 'poll') { props.options = { type: 'array', items: { type: 'string' } }; required.push('options'); }
    if (kind === 'meme') { props.template = { type: 'string', enum: Object.keys(MEME_TEMPLATES) }; props.texts = { type: 'array', items: { type: 'string', maxLength: 90 }, maxItems: 4 }; required.push('template', 'texts'); }
    if (kind === 'screenshot') {
      props.style = { type: 'string', enum: ['chirp', 'texts', 'notes'] }; props.name = { type: 'string', maxLength: 40 }; props.handle = { type: 'string', maxLength: 24 }; props.text = { type: 'string', maxLength: 320 };
      props.lines = { type: 'array', maxItems: 7, items: { type: 'object', properties: { from: { type: 'string', enum: ['me', 'them'] }, text: { type: 'string', maxLength: 160 } }, required: ['from', 'text'] } };
      required.push('style', 'name', 'handle', 'text', 'lines');
    }
    let facts = [];
    const head = () => {
      let t = `Community: s/${sub.name}${sub.about ? ' (' + sub.about + ')' : ''}\nTopic: ${topic}\n`;
      if (news) t += `Real headline being shared:\nTitle: ${news.title}\nSource: ${news.source || 'unknown'}\n${news.desc ? 'Snippet: ' + clip(news.desc, 400) + '\n' : ''}`;
      return t + factsBlock(facts);
    };

    const draft = await this.drafted('thread', {
      mustReturn: !!job.urgent,
      facts: () => facts,
      lintCtx: () => ({ recentTitles }),
      judgeCtx: () => head(),
      write: async feedback => {
        let prompt = head() + `Post type: ${kind}: ${kindDesc}\nYou are ${persona}.\n`;
        if (news) prompt += `Title the post like a redditor sharing a link (usually the headline as-is, sometimes with a short take). Body: empty, or one or two lines of your own reaction. Do not invent facts beyond the headline.\n`;
        if (recentTitles.length) prompt += `\nRecent posts here, don't repeat them:\n${recentTitles.map(t => '- ' + t).join('\n')}\n`;
        prompt += '\n' + rubric.brief('thread');
        if (feedback) prompt += `\nYour last draft was rejected by the editor: ${feedback}\nWrite a new, better one.\n`;
        if (kind === 'meme') prompt += `\nMeme templates (all original, drawn by the app):\n${Object.entries(MEME_TEMPLATES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\nPick one, and write its texts: short (under 60 characters each), punchy, lowercase is fine, a real joke for people into ${topic}.\n`;
        if (kind === 'screenshot') prompt += `\nScreenshot styles: "chirp" (a short social media post: made-up display name, @handle, text under 260 characters), "texts" (a text-message exchange of 3-7 lines between me and them; name is the contact name), "notes" (a phone note: name is the note title, text is the note). Invent names; never real people.\n`;
        prompt += `\nReturn JSON: title (under 120 characters, written like a sentence, not Title Case), body (can be empty for link posts and shower thoughts), tags (2-4 short lowercase topics), entities (real specific things the post names, as Wikipedia article titles with a hint in brackets when needed, e.g. "Berserk (manga)"; [] if none)${needAbout ? `, about (one short line describing what s/${sub.name} is for)` : ''}${kind === 'poll' ? ', options (2 to 5 short poll choices, the actual things people pick between)' : ''}.`;
        const res = await this.llm.json(SYSTEM, prompt, { type: 'object', properties: props, required }, { maxTokens: kind === 'story' || kind === 'rant' ? 900 : 600 });
        const title = clip((res.title || '').replace(/^["']|["']$/g, '').trim(), 300);
        if (!title) return null;
        if (this.s.facts !== false && (res.entities || []).length) {
          const more = (await factsFor(res.entities, 3, `${title} ${res.body || ''}`)).filter(f => f.title.toLowerCase() !== topic);
          for (const f of more) if (!facts.some(x => x.title === f.title)) facts.push(f);
          facts = facts.slice(0, 4);
        }
        let meme = null, shot = null;
        if (kind === 'meme') {
          const texts = (res.texts || []).map(t => clip(String(t).trim(), 90)).filter(Boolean);
          if (!MEME_TEMPLATES[res.template] || texts.length < 2) return null;
          meme = { template: res.template, texts: texts.slice(0, 4), seed: Math.floor(rand() * 1e9), alt: `${res.template} meme: ${texts.join(' / ')}` };
        }
        if (kind === 'screenshot') {
          const lines = (res.lines || []).map(l => ({ from: l.from === 'me' ? 'me' : 'them', text: clip(String(l.text || '').trim(), 200) })).filter(l => l.text).slice(0, 8);
          shot = { style: ['chirp', 'texts', 'notes'].includes(res.style) ? res.style : 'chirp', name: clip(res.name || '', 40), handle: clip(String(res.handle || '').replace(/^@/, ''), 24), text: clip(res.text || '', 600), lines, likes: Math.round(Math.exp(rand() * 10)), at: Date.now() - num(1, 72) * 36e5 };
          if (shot.style === 'texts' && lines.length < 2) shot.style = 'chirp';
          if (shot.style !== 'texts' && !shot.text) return null;
          shot.alt = shot.style === 'texts' ? 'text messages: ' + lines.map(l => `${l.from}: ${l.text}`).join(' / ') : `${shot.style} by ${shot.name}: ${shot.text}`;
        }
        const options = kind === 'poll' ? [...new Set((res.options || []).map(o => clip(String(o).trim(), 80)).filter(Boolean))].slice(0, 5) : null;
        if (kind === 'poll' && (!options || options.length < 2)) return null;
        return { title, body: kind === 'meme' || kind === 'screenshot' || kind === 'pic' ? '' : (res.body || '').trim(), tags: res.tags || [], about: res.about, options, meme, shot };
      },
    });
    if (!draft) return null;
    if (needAbout && draft.about) sub.about = clip(draft.about.trim(), 160);
    const now = Date.now();
    const post = this.store.addPost({
      id: this.store.id('p'), sub: sub.name, author, title: draft.title, body: draft.body,
      link: news ? news.link : null, source: news ? news.source : null, snippet: news ? clip(news.desc, 400) : null,
      tags: [...new Set([normTag(topic), ...draft.tags.map(normTag).filter(Boolean)])].slice(0, 5),
      facts, thumb: (facts.find(f => f.thumb) || {}).thumb || null, grade: draft.grade ? draft.grade.scores : null,
      poll: draft.options ? { options: draft.options.map(text => ({ text, w: 0.2 + rand() })), choice: null } : null,
      meme: draft.meme || null, shot: draft.shot || null,
      kind, created: now, q: qPost(!!news), userVote: 0,
    });
    if (kind === 'pic') {
      const img = (facts.find(f => f.image) || {}).image;
      if (img) { post.image = img; post.thumb = null; } else post.kind = 'discussion';
    }
    if (news) this.d.seenNews[news.link] = now;
    if (news || kind === 'poll' || rand() < 0.04) this.autoMod(post, news ? 'news' : kind === 'poll' ? 'poll' : 'general');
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
    const all = this.store.commentsOf(postId).filter(c => !c.deleted && !c.mod);
    const siblings = all.filter(c => (c.parentId || null) === (parentId || null)).map(c => c.body);
    let context = `Community: s/${sub.name}\nThread by u/${opName}: "${post.title}"\n`;
    if (post.body) context += `${clip(post.body, 1400)}\n`;
    if (post.link) context += `(Link post: ${post.source || ''} article. ${post.snippet ? 'Snippet: ' + clip(post.snippet, 300) : ''})\n`;
    if (post.meme) context += `(Image post, a meme: ${post.meme.alt})\n`;
    if (post.shot) context += `(Image post, a screenshot: ${post.shot.alt})\n`;
    if (post.image) context += `(Image post: a picture of ${(post.facts || []).map(f => f.title)[0] || 'the thing in the title'})\n`;
    if (post.poll) context += `(This is a poll. Options: ${post.poll.options.map(o => o.text).join(' / ')}. You can say what you voted for and why.)\n`;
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
      facts: () => (post.facts = post.facts || []),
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
    this.notifyReply(c, parent, post);
    return c;
  }

  // your inbox: replies to you and mentions
  notifyReply(c, parent, post) {
    const me = this.d.me.name, postId = post.id, body = c.body;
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


  // ---------- direct messages ----------
  chat(name) {
    this.d.chats = this.d.chats || {};
    return this.d.chats[name] || (this.d.chats[name] = { name, msgs: [], unread: 0, created: Date.now() });
  }
  // strangers who've talked with you in threads sometimes slide into your DMs
  dmOpener() {
    const chats = this.d.chats || {};
    const lastOpen = Math.max(0, ...Object.values(chats).map(c => c.openedAt || 0));
    if (Date.now() - lastOpen < 40 * 60000) return null;
    const me = this.d.me.name;
    const talked = this.d.comments.filter(c => !c.mine && !c.mod && !c.deleted && Date.now() - c.created < 3 * 86400000 && (() => {
      const parent = c.parentId && this.store.commentById.get(c.parentId);
      const post = this.store.postById.get(c.postId);
      return (parent && parent.mine) || (!parent && post && post.mine);
    })()).map(c => c.author).filter(n => n !== me && !(chats[n] && chats[n].msgs.length));
    if (!talked.length) return null;
    return { type: 'dm', name: pick(talked), opener: true };
  }
  // the last place you and this stranger crossed paths
  metContext(name) {
    const mine = this.d.comments.filter(c => c.author === name && !c.mine && !c.deleted).sort((a, b) => b.created - a.created);
    for (const c of mine) {
      const parent = c.parentId && this.store.commentById.get(c.parentId);
      const post = this.store.postById.get(c.postId);
      if (!post) continue;
      if ((parent && parent.mine) || (!parent && post.mine)) {
        return factsBlock(post.facts) + `Where you two talked: thread "${post.title}" in s/${post.sub}.\n${parent ? `They (u/${this.d.me.name}) wrote: ${clip(parent.body, 300)}\n` : `Their post: ${clip(post.body || post.title, 300)}\n`}You replied: ${clip(c.body, 300)}\n`;
      }
    }
    const any = mine[0] && this.store.postById.get(mine[0].postId);
    return any ? `You last commented in "${any.title}" (s/${any.sub}): ${clip(mine[0].body, 200)}\n` : '';
  }
  onUserDM(name) {
    this.urgent = this.urgent.filter(u => !(u.type === 'dm' && u.name === name));
    this.urgent.push({ type: 'dm', name, due: Date.now() + num(3, 9) * 1000 });
    const ch = this.chat(name);
    const last = ch.msgs[ch.msgs.length - 1];
    if (last && last.body.length > 30) this.jobs.push({ type: 'extract', learning: true, text: last.body, weight: 1 });
    this.wake();
  }
  async writeDM({ name, opener, urgent }) {
    const me = this.d.me.name;
    const ch = this.chat(name);
    if (!opener && (!ch.msgs.length || ch.msgs[ch.msgs.length - 1].from !== 'me')) return null;
    this.setStatus({ state: 'writing', what: 'dm', author: name });
    const bio = (this.d.bios || {})[name];
    const theirs = this.d.comments.filter(c => c.author === name && !c.mine).slice(-4).map(c => `- ${clip(c.body, 160)}`).join('\n');
    const persona = ch.persona || (ch.persona = pick(PERSONAS));
    let context = `You are u/${name}, ${persona}, chatting privately in Solo's DMs with u/${me}.\n`;
    if (bio) context += `Your profile bio: ${bio.bio}${bio.from ? ` (from ${bio.from})` : ''}\n`;
    if (theirs) context += `Some things you've posted lately:\n${theirs}\n`;
    context += this.metContext(name);
    const hist = ch.msgs.slice(-14);
    if (hist.length) context += `\nThe chat so far (oldest first):\n${hist.map(m => `${m.from === 'me' ? 'u/' + me : 'you'}: ${clip(m.body, 400)}`).join('\n')}\n`;
    const lastMine = [...hist].reverse().find(m => m.from === 'me');
    const lastWords = lastMine ? (lastMine.body.match(/\S+/g) || []).length : 20;
    const length = lastWords < 10 ? 'one short line' : lastWords < 40 ? 'one to three short sentences' : 'a few sentences';
    const ask = opener
      ? `Send them a first DM about the thread you talked in: follow up on it, recommend them something specific, ask them something, or share a related thing that happened to you. Don't say hi and nothing else.`
      : `Reply to their last message like a real person texting: answer what they asked, react, and keep it going if it's natural.`;
    const draft = await this.drafted('comment', {
      mustReturn: !opener,
      lintCtx: () => ({ parentBody: lastMine && lastMine.body, siblings: hist.filter(m => m.from !== 'me').map(m => m.body), length }),
      judgeCtx: () => context + '\nThe draft is a private chat message' + (opener ? ' starting the conversation.' : ' replying to their last message.'),
      write: async feedback => {
        let prompt = context + `\n${ask}\nLength: ${length}. Casual texting style, lowercase is fine, no greetings like "Dear", no sign-off, no markdown headings.\n` + rubric.brief('comment');
        if (feedback) prompt += `\nYour last draft was rejected by the editor: ${feedback}\nWrite a new, better one.\n`;
        prompt += `Return JSON: {"body": "..."}`;
        const res = await this.llm.json(SYSTEM, prompt, { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] }, { maxTokens: 260 });
        const body = (res.body || '').trim().replace(/^(u\/[\w-]+|you)[:,]\s*/i, '').replace(/^"([\s\S]*)"$/, '$1').trim();
        return body.length >= 2 ? { body } : null;
      },
    });
    if (!draft) return null;
    // long replies arrive as a couple of separate texts, like people actually send them
    const parts = draft.body.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).slice(0, 3);
    for (const body of parts) {
      const m = { id: this.store.id('m'), from: name, body, at: Date.now() };
      ch.msgs.push(m); ch.unread = (ch.unread || 0) + 1;
      if (opener) ch.openedAt = Date.now();
      this.emit('dm', { name, msg: m });
    }
    this.store.save();
    return ch;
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
    const cs = this.store.commentsOf(post.id).filter(c => !c.deleted && !c.mod);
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
      if (c.parentId || c.deleted || c.mod || now - c.created > 864e5) return false;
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
    // then the crowd arrives: bursts of comments and arguments under your post
    post.target = num(60, 260);
    for (const s of [70, 200, 420]) this.urgent.push({ type: 'crowd', postId: post.id, due: now + s * 1000 });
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
    // u/name in your comment summons that person
    const known = this.usedNames();
    for (const m of new Set((c.body.match(/\bu\/([A-Za-z0-9_-]{3,20})/g) || []).map(x => x.slice(2)))) {
      if (known.has(m) && m !== this.d.me.name && m !== 'AutoModerator') this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, author: m, due: now + num(4, 12) * 1000 });
    }
    // and sometimes other people pile on
    if (rand() < 0.45) this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, due: now + num(25, 90) * 1000 });
    if (rand() < 0.2) this.urgent.push({ type: 'reply', postId: c.postId, parentId: c.id, due: now + num(90, 300) * 1000 });
    if (c.body.length > 30) this.jobs.push({ type: 'extract', learning: true, text: c.body, postId: c.postId, commentId: c.id, weight: 1 });
    this.wake();
  }

  qMine(post) { return qMine(post); }

  // AutoModerator: a pinned house-rules comment, no model call
  autoMod(post, kind) {
    const sub = post.sub;
    const text = kind === 'news'
      ? `Reminder for s/${sub}: discuss the article, not just the headline. Read it before you comment, link sources for claims, and keep it civil.\n\n*I am a bot, and this action was performed automatically.*`
      : kind === 'poll'
        ? `Poll threads: vote first, then explain your pick. Low-effort "this" comments get removed.\n\n*I am a bot, and this action was performed automatically.*`
        : `Welcome to s/${sub}! Use spoiler tags (>!like this!<) for anything recent and be nice to newcomers.\n\n*I am a bot, and this action was performed automatically.*`;
    const c = this.store.addComment({ id: this.store.id('c'), postId: post.id, parentId: null, author: 'AutoModerator', body: text, created: post.created + 1000, q: 1, userVote: 0, mod: true, sticky: true });
    this.emit('comment', c);
  }

  // a one-line profile bio for a stranger, made the first time you open their profile
  async bio(name) {
    if (this.d.bios && this.d.bios[name]) return this.d.bios[name];
    const posts = this.d.posts.filter(p => p.author === name && !p.mine).slice(-5).map(p => `- post in s/${p.sub}: ${p.title}`);
    const cs = this.d.comments.filter(c => c.author === name && !c.mine).slice(-6).map(c => `- comment: ${clip(c.body, 140)}`);
    const res = await this.llm.json(SYSTEM, `Here is what u/${name} has written on the forum:\n${[...posts, ...cs].join('\n') || '(nothing yet)'}\n\nWrite their short Reddit profile bio (under 90 characters, how a real person would write it: a joke, a fact about them, or a few words) and where they say they're from (a city or region, or "" if they wouldn't say). Return JSON.`,
      { type: 'object', properties: { bio: { type: 'string' }, from: { type: 'string' } }, required: ['bio', 'from'] }, { temperature: 1, maxTokens: 80 });
    this.d.bios = this.d.bios || {};
    this.d.bios[name] = { bio: clip((res.bio || '').replace(/^["']|["']$/g, ''), 120), from: clip(res.from || '', 40) };
    this.store.save();
    return this.d.bios[name];
  }
}

crowd.install(Engine);

module.exports = { Engine, normTag };

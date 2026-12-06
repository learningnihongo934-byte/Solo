// The crowd: one model call writes a whole burst of comments (10-16) with a cast of people,
// so threads grow to hundreds of comments with real back-and-forth chains, while the anti-lag
// pace stays at one model call every couple of minutes.
// Also: each community's regulars (recurring names with running bits) and the classic general subs.
const rubric = require('./rubric');

const rand = Math.random;
const pick = a => a[Math.floor(rand() * a.length)];
const num = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const clip = (s, n) => (s || '').length > n ? s.slice(0, n).trimEnd() + '…' : (s || '');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// general communities everyone has, original names and rules
const CLASSICS = [
  { name: 'AskSolo', about: 'Ask the crowd anything. Questions only, answers in the comments.', kind: 'question', desc: 'an open question to everyone, the kind that gets hundreds of personal answers ("what\'s a ...", "people who ..., what ...", "what is something ..."). Title is the whole question, body empty.' },
  { name: 'Showerthinks', about: 'Little realizations that hit you out of nowhere.', kind: 'shower thought', desc: 'a clever, true-ish observation about everyday life. The title is the whole post, body empty.' },
  { name: 'AmIWrongHere', about: 'Tell us what happened. We tell you if you were wrong.', kind: 'story', desc: 'a first-person story about a conflict with a friend, partner, roommate, coworker or family member, asking if they were wrong. Title starts with "AIWH for" or "AIWH if". Body: the story with specific details, 120-260 words, ends asking for a verdict. Commenters answer with a verdict: "YW" (you\'re wrong), "NW" (not wrong), "EW" (everyone\'s wrong), then why.' },
  { name: 'TodayIFoundOut', about: 'Interesting true facts you just learned. Sources welcome.', kind: 'til', desc: 'a well-known, verifiable fact. Title starts with "TIFO" and states it. Body empty. Only use facts you are certain are true.' },
  { name: 'KindaInteresting', about: 'Not amazing. Just kinda interesting.', kind: 'story', desc: 'a short post about a mildly interesting thing you noticed (an odd object, a coincidence, a weird label). Title describes it plainly. Body: one or two lines.' },
  { name: 'NoDumbQuestions', about: 'Ask the thing you were too embarrassed to ask anywhere else.', kind: 'question', desc: 'a simple question an adult is embarrassed not to know. Title is the question. Body: a line or two of context.' },
  { name: 'HotTakes', about: 'Opinions people will fight you over. Upvote if you disagree.', kind: 'hot take', desc: 'an unpopular opinion stated confidently in the title, with a few lines of reasoning in the body.' },
  { name: 'LifeTips', about: 'Small tips that make life easier.', kind: 'tip', desc: 'one practical everyday tip. Title starts with "LT:" and gives the tip. Body: a line on why it works.' },
  { name: 'PetPeeves', about: 'The small stuff that drives you up the wall.', kind: 'rant', desc: 'a short, funny rant about a small everyday annoyance.' },
  { name: 'Memeyard', about: 'Memes about anything. Original content only.', kind: 'meme', desc: 'a meme about everyday life, work, school, the internet or getting older that anyone would get. The title is a short caption. Body empty' },
  { name: 'Screengrabs', about: 'Funny screenshots of texts, posts and notes.', kind: 'screenshot', desc: 'a screenshot of a funny text-message exchange, social post or phone note about everyday life. Title is a short reaction. Body empty' },
  { name: 'TodayIMessedUp', about: 'Tell us how you messed up. Today (or recently).', kind: 'story', desc: 'a funny first-person story about a small disaster you caused. Title starts with "TIMU by". Body: the story, 100-220 words, casual.' },
];

const QUIRKS = [
  'always brings up their cat somehow', 'answers everything with a personal story from their old job', 'is a pedant about word usage',
  'posts very short, dry one-liners', 'is relentlessly positive', 'thinks everything was better ten years ago',
  'always asks for a source', 'writes long, carefully argued comments', 'makes the same kind of pun every time',
  'is a bit of a know-it-all but often right', 'plays devil\'s advocate', 'types in all lowercase and never uses periods',
  'is a newcomer who is very excited about everything', 'gives practical, no-nonsense advice', 'is grumpy but secretly kind',
];
const PERSONAS = [
  'a teenager who types fast, mostly lowercase', 'a retired engineer', 'a tired working parent', 'a grad student who over-explains',
  'someone extremely online who uses reddit slang', 'a non-native English speaker', 'a professional in the field', 'a total beginner',
  'a long-time hobbyist with strong opinions', 'a dry, sarcastic person', 'a wholesome, encouraging person', 'a contrarian',
  'someone from the UK', 'someone from Australia', 'someone from India', 'a nurse on night shifts', 'a software developer', 'a teacher',
];

function install(Engine) {
  const P = Engine.prototype;

  P.ensureClassics = function () {
    let changed = false;
    for (const c of CLASSICS) {
      if (this.d.subs[c.name]) continue;
      this.d.subs[c.name] = { name: c.name, about: c.about, tags: [], classic: true, created: Date.now() };
      changed = true;
    }
    if (changed) { this.store.save(); this.emit('subs'); }
  };
  P.classic = name => CLASSICS.find(c => c.name === name);

  // a sub's regulars: 5 recurring names, first two are its mods
  P.regulars = async function (subName, topic) {
    this.d.regulars = this.d.regulars || {};
    let r = this.d.regulars[subName];
    if (r && r.length >= 5) return r;
    r = r || [];
    while (r.length < 5) {
      const name = await this.names.get(subName, topic);
      if (r.some(x => x.name === name)) continue;
      r.push({ name, persona: pick(PERSONAS), quirk: pick(QUIRKS), mod: r.length < 2 });
    }
    this.d.regulars[subName] = r;
    this.store.save();
    return r;
  };

  // how big a thread will get: most stay small, a few blow up to hundreds of comments
  P.targetOf = function (p) {
    if (p.target) return p.target;
    const r = rand();
    p.target = r < 0.55 ? num(12, 45) : r < 0.85 ? num(45, 140) : num(200, 500);
    if (p.q < 0) p.target = num(3, 12);
    return p.target;
  };

  P.backfilling = function () {
    const ai = this.d.comments.filter(c => !c.mine).length;
    return this.d.posts.filter(p => !p.mine).length < 18 || ai < 350;
  };

  // pick a thread that wants more comments
  P.crowdTarget = function () {
    const now = Date.now();
    const posts = this.d.posts.filter(p => now - p.created < 4 * 864e5);
    if (!posts.length) return null;
    const act = this.activeInterests();
    const counts = new Map();
    for (const c of this.d.comments) if (!c.mod && !c.deleted) counts.set(c.postId, (counts.get(c.postId) || 0) + 1);
    let best = null, bestW = 0;
    for (const p of posts) {
      const n = counts.get(p.id) || 0, target = this.targetOf(p);
      if (n >= target) continue;
      const age = (now - p.created) / 36e5;
      const youThere = this.store.commentsOf(p.id).some(c => c.mine);
      const tagW = Math.max(0.5, ...((p.tags || []).map(t => (act[t] && act[t].w) || 0)));
      const w = (1 - n / target) * Math.exp(-age / 20) * (p.mine ? 5 : 1) * (youThere ? 3 : 1) * Math.sqrt(tagW) * (0.5 + rand());
      if (w > bestW) { bestW = w; best = p; }
    }
    return best && { type: 'crowd', postId: best.id };
  };

  // the comments a batch can see, labelled #1..#N
  P.threadView = function (post) {
    const all = this.store.commentsOf(post.id).filter(c => !c.deleted && !c.mod);
    const now = Date.now();
    const depthOf = c => this.chainOf(c).length;
    const leaves = all.filter(c => !all.some(k => k.parentId === c.id) && depthOf(c) < 10);
    const pickSet = new Set();
    const add = c => { if (c && pickSet.size < 18) pickSet.add(c); };
    // the user's comments and anything replying to them first, then hot chains, then top comments
    all.filter(c => c.mine).slice(-4).forEach(c => { this.chainOf(c).slice(-3).forEach(add); });
    shuffle(leaves.filter(c => now - c.created < 6 * 36e5)).slice(0, 6).forEach(c => this.chainOf(c).slice(-3).forEach(add));
    all.filter(c => !c.parentId).sort((a, b) => b.q - a.q).slice(0, 6).forEach(add);
    shuffle(all).slice(0, 4).forEach(add);
    const shown = [...pickSet].sort((a, b) => a.created - b.created);
    const label = new Map(shown.map((c, i) => [c.id, '#' + (i + 1)]));
    return { all, shown, label, depthOf };
  };

  P.writeCrowd = async function ({ postId }) {
    const post = this.store.postById.get(postId);
    if (!post) return null;
    const me = this.d.me.name;
    const sub = this.d.subs[post.sub] || { name: post.sub };
    const classic = this.classic(sub.name);
    const topic = (post.tags && post.tags[0]) || sub.name;
    const { all, shown, label } = this.threadView(post);
    this.setStatus({ state: 'writing', what: 'crowd', sub: sub.name, postId });

    // the cast: some regulars, some people already in the thread, the OP sometimes, new strangers
    const regs = shuffle([...(await this.regulars(sub.name, topic))]).slice(0, num(1, 3));
    const inThread = shuffle([...new Set(all.filter(c => !c.mine).map(c => c.author))]).filter(n => !regs.some(r => r.name === n) && n !== post.author).slice(0, num(1, 4));
    const fresh = [];
    for (let i = 0, k = num(3, 5); i < k; i++) { const n = await this.names.get(sub.name, topic); if (!fresh.includes(n) && !inThread.includes(n) && !regs.some(r => r.name === n)) fresh.push(n); }
    const cast = [];
    const L = 'ABCDEFGHIJKLMNOP';
    const castLine = (name, desc) => { cast.push(name); return `${L[cast.length - 1]} = u/${name}: ${desc}`; };
    const lines = [];
    for (const r of regs) lines.push(castLine(r.name, `a regular here, ${r.persona}, ${r.quirk}`));
    for (const n of inThread) lines.push(castLine(n, 'already commented in this thread (their earlier comments are above, stay consistent with them)'));
    if (!post.mine && rand() < 0.5) lines.push(castLine(post.author, 'the OP of this thread (replies as OP: answers questions, adds context, pushes back)'));
    for (const n of fresh) lines.push(castLine(n, pick(PERSONAS)));

    let context = `Community: s/${sub.name}${sub.about ? ' (' + sub.about + ')' : ''}\nThread by u/${post.mine ? me : post.author}: "${post.title}"\n`;
    if (post.body) context += clip(post.body, 1500) + '\n';
    if (post.link) context += `(Link post from ${post.source || 'a news site'}. ${post.snippet ? 'Snippet: ' + clip(post.snippet, 300) : ''})\n`;
    if (post.poll) context += `(Poll. Options: ${post.poll.options.map(o => o.text).join(' / ')}. People say what they picked.)\n`;
    if (post.meme) context += `(Image post: a meme. ${post.meme.alt || ''})\n`;
    if (post.image) context += `(Image post: a picture of ${(post.facts || []).map(f => f.title)[0] || 'the thing in the title'})\n`;
    if (post.shot) context += `(Image post: a screenshot. ${post.shot.alt || ''})\n`;
    if (classic && classic.name === 'AmIWrongHere') context += 'Top-level comments start with a verdict: YW, NW, EW or "need more info", then explain.\n';
    context += require('./facts').factsBlock(post.facts);
    const name = c => c.mine ? me : c.author;
    if (shown.length) {
      context += `\nComments so far (${all.length} total, some shown). Each has an id; "re #n" means it replies to #n:\n`;
      for (const c of shown) context += `${label.get(c.id)} u/${name(c)}${c.parentId && label.get(c.parentId) ? ' re ' + label.get(c.parentId) : c.parentId ? ' (reply)' : ''}: ${clip(c.body, 200).replace(/\n+/g, ' ')}\n`;
    } else context += '\nNo comments yet.\n';
    const mineOpen = shown.filter(c => c.mine && !all.some(k => k.parentId === c.id));

    // while you're using the Mac, bursts stay small so generation stays short
    const busy = this.guarded && !this.away();
    const want = busy ? num(5, 7) : num(9, 13);
    let prompt = context + `\nThe people commenting now:\n${lines.join('\n')}\n\n`;
    prompt += `Write the next ${want} comments of this thread, the way a busy Reddit thread grows. Mostly real discussion: opinions with reasons, disagreements, experiences, corrections, follow-up questions, answers, a few jokes.\n`;
    prompt += `- Each item in "comments" is either a new top-level comment ("to": "post") or a reply to a comment above ("to": "#n"). Put replies to it inside its "replies", and replies to those inside theirs, so people argue back and forth.\n`;
    prompt += `- Mix new top-level comments with replies to the comments above. Build at least one chain 4 deep where two people go back and forth. A reply answers exactly the comment it sits under.\n`;
    if (mineOpen.length) prompt += `- u/${me}'s comments ${mineOpen.map(c => label.get(c.id)).join(', ')} have no replies yet: reply to each of them.\n`;
    prompt += `- Every comment adds something not already said above: a new point, a specific detail, a question, a counterexample, a recommendation, a joke. Don't reuse the same comparison or metaphor as another comment.\n`;
    prompt += `- Lengths vary: many 1-3 sentences, some a short paragraph, one or two longer effort comments. Never write the same opener twice.\n`;
    prompt += `- Each person keeps their own voice. Never copy text from other comments. No emoji, no hashtags, no signatures, don't start with the username.\n`;
    prompt += `Return JSON: {"comments":[{"who":"A","to":"post","body":"...","replies":[{"who":"B","body":"...","replies":[{"who":"A","body":"...","replies":[]}]}]}]}`;

    // nested replies, 4 levels per burst (deeper chains grow over later bursts)
    const node = depth => {
      const props = { who: { type: 'string', maxLength: 2 }, body: { type: 'string', maxLength: 900 } };
      if (depth < 4) props.replies = { type: 'array', items: node(depth + 1), maxItems: 4 };
      return { type: 'object', properties: props, required: depth < 4 ? ['who', 'body', 'replies'] : ['who', 'body'] };
    };
    const top = node(1); top.properties.to = { type: 'string' }; top.required = [...top.required, 'to'];
    const schema = { type: 'object', properties: { comments: { type: 'array', items: top } }, required: ['comments'] };
    const res = await this.llm.json(this.SYSTEM, prompt, schema, { maxTokens: busy ? 1100 : 2400, temperature: 0.95 });
    // flatten the tree into a list where each entry knows its parent ("to" or the index of the entry it sits under)
    const out = [];
    const walk = (x, parentIdx) => {
      if (!x || out.length >= 22) return;
      const i = out.length;
      out.push({ who: x.who, body: x.body, to: parentIdx == null ? (x.to || 'post') : '@' + (parentIdx + 1) });
      for (const r of x.replies || []) walk(r, i);
    };
    for (const c of res.comments || []) walk(c, null);

    // fact check the whole burst in one call; wrong comments are dropped (their replies go with them below)
    if (this.s.facts !== false && out.length) {
      try {
        const have = (post.facts = post.facts || []);
        for (const f of await require('./facts').factsInText(out.map(o => o.body).join('\n'), have)) if (have.length < 5) have.push(f);
        const fc = await rubric.factCheck(this.llm, out.map(o => String(o.body || '')), have);
        for (const k of fc.bad) out[k].body = '';
        if (fc.bad.length) console.log(`crowd: dropped ${fc.bad.length} comment(s) with wrong facts: ${fc.why}`);
      } catch { /* offline: keep going */ }
    }

    // turn the list into real comments, oldest first; drop slop and anything replying to a dropped comment
    const byLabel = new Map([...label].map(([id, l]) => [l, id]));
    const made = [];
    const now = Date.now();
    const span = Math.min(110000, Math.max(30000, now - post.created));
    const siblings = all.map(c => c.body);
    for (let i = 0; i < out.length; i++) {
      const o = out[i];
      const idx = L.indexOf(String(o.who || '').trim().toUpperCase()[0]);
      const author = cast[idx];
      let body = String(o.body || '').trim().replace(/\bu\/([A-P])\b/g, (m, l) => cast[L.indexOf(l)] ? 'u/' + cast[L.indexOf(l)] : m).replace(/\s*—\s*/g, () => pick([', ', ' - ', '. ', '... '])).replace(/^(u\/[\w-]+|@[\w-]+)[:,]\s*/i, '').replace(/^"([\s\S]*)"$/, '$1').trim();
      if (!author || body.length < 2) { made.push(null); continue; }
      const to = String(o.to || 'post').trim();
      let parentId = null;
      if (/^#\d+/.test(to)) parentId = byLabel.get(to.match(/^#\d+/)[0]) || null;
      else if (/^@\d+/.test(to)) { const k = parseInt(to.slice(1), 10) - 1; const m = made[k]; if (k >= i || !m) { made.push(null); continue; } parentId = m.id; }
      else if (to !== 'post') parentId = null;
      const parent = parentId && this.store.commentById.get(parentId);
      if (parent && !parent.mine && parent.author === author) { made.push(null); continue; } // no replying to yourself
      const problems = rubric.lint('comment', { body }, { postBody: post.title + '\n' + (post.body || ''), parentBody: parent && parent.body, siblings, length: '' });
      if (problems.length) { made.push(null); continue; }
      const c = this.store.addComment({
        id: this.store.id('c'), postId, parentId, author, body,
        created: now - span + Math.round(span * (i + 1) / (out.length + 1)), q: this.qComment(!parentId), userVote: 0,
        op: !post.mine && author === post.author, crowd: true,
      });
      siblings.push(body);
      made.push(c);
      this.emit('comment', c);
      this.notifyReply(c, parent, post);
    }
    this.store.save();
    return made.filter(Boolean).length;
  };
}

module.exports = { install, CLASSICS };

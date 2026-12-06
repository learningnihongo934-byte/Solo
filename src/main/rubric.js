// The quality rubric every thread and comment has to pass before it goes on the board.
// Two stages: a fast lint for known slop (no model call), then the model grades the draft
// against the rubric. Failing drafts are rewritten with the judge's note (up to 3 tries).

// ---------- stage 1: lint ----------
const SLOP = [
  [/\bgreat (question|point|post)\b/i, 'assistant-style praise ("great question")'],
  [/\bas an ai\b|\blanguage model\b/i, 'mentions being an AI'],
  [/\b(i )?hope (this|that) helps\b/i, '"hope this helps" sign-off'],
  [/\bit'?s (also )?worth (noting|mentioning)\b/i, '"it\'s worth noting"'],
  [/\bdelve\b|\btapestry\b|\btestament to\b|\brealm of\b|\bnavigat(e|ing) the (world|landscape)\b/i, 'AI vocabulary (delve, tapestry, testament, realm)'],
  [/\bgame[- ]?changer\b|\bnext level\b|\bunleash\b|\belevate\b/i, 'marketing words'],
  [/\b(in conclusion|to summari[sz]e|overall,|ultimately,|at the end of the day)\b/i, 'summary phrasing'],
  [/\bboth (have|has) (their|its) (own )?(pros|merits|strengths)\b|\bit (really )?depends on (your|what you)\b/i, 'fence-sitting ("both have their merits")'],
  [/\bthat being said\b|\bhaving said that\b/i, '"that being said"'],
  [/\bhappy (watching|gaming|reading|listening|cooking|building|hunting|shopping)\b/i, '"happy watching!" sign-off'],
  [/\b(fellow|dear) (redditors?|members)\b|\bhey (everyone|guys),? /i, 'forum-greeting opener'],
  [/\bjourney\b.*\b(embark|begin)/i, '"journey" cliché'],
  [/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, 'emoji'],
  [/(^|\s)#[A-Za-z]\w+/, 'hashtag'],
];

const words = s => (s || '').toLowerCase().match(/[a-z0-9']+/g) || [];
function ngrams(s, n) {
  const w = words(s), out = new Set();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
}
function copies(a, b, n = 6) {
  const B = ngrams(b, n);
  if (!B.size) return false;
  for (const g of ngrams(a, n)) if (B.has(g)) return true;
  return false;
}
const firstWords = (s, n = 3) => words(s).slice(0, n).join(' ');

// returns a list of problems (empty = clean)
function lint(kind, draft, ctx = {}) {
  const p = [];
  const text = kind === 'thread' ? `${draft.title}\n${draft.body || ''}` : draft.body;
  for (const [re, why] of SLOP) if (re.test(text)) p.push(why);
  if ((text.match(/—/g) || []).length > 1) p.push('too many em dashes');
  if (kind === 'thread') {
    const t = draft.title || '';
    if (t.length < 8) p.push('title too short to mean anything');
    if (/^(the )?(ultimate|complete|definitive)\b|: a (guide|look|journey)|\bunpopular opinion:?\s*$/i.test(t)) p.push('blog-post title');
    const caps = t.split(/\s+/).filter(w => /^[A-Z][a-z]/.test(w)).length;
    if (t.split(/\s+/).length >= 6 && caps / t.split(/\s+/).length > 0.8) p.push('Title Case Like A Headline (redditors write titles like sentences)');
    for (const o of ctx.recentTitles || []) if (copies(t, o, 4) || t.toLowerCase() === o.toLowerCase()) { p.push('same as an existing thread: ' + o); break; }
  } else {
    const w = words(text).length;
    if (/one short sentence|few words/.test(ctx.length || '') && w > 45) p.push(`too long (${w} words) for a quick reply`);
    if (/two or three/.test(ctx.length || '') && w > 110) p.push(`too long (${w} words)`);
    if (/one paragraph/.test(ctx.length || '') && w > 170) p.push(`too long (${w} words) for one paragraph`);
    for (const src of [ctx.postBody, ctx.parentBody]) if (src && copies(text, src, 8)) { p.push('copies text from the post/comment it replies to'); break; }
    const open = firstWords(text, 2);
    const sib = (ctx.siblings || []).filter(s => firstWords(s, 2) === open).length;
    if (open && sib >= 1 && /^(honestly|ngl|tbh|bro|lol|lmao|yeah|yes|no|i mean|as someone|this is|i think|same)/.test(open)) p.push(`starts like another comment ("${open}...")`);
    for (const s of ctx.siblings || []) if (copies(text, s, 7)) { p.push('repeats another comment'); break; }
    if (/^\s*[-*]\s/m.test(text) && w < 60) p.push('bullet list in a short casual comment');
  }
  return p;
}

// ---------- stage 2: graded rubric ----------
const CRITERIA = {
  human: 'Reads like a real person typing on Reddit: casual, has a voice, not an assistant, not a press release or blog.',
  specific: 'Says something concrete and particular to this thread. Fails if it is generic filler that could be pasted under any post.',
  engages: { thread: 'Fits the community and gives people a real reason to reply (a question, a take, a story, news).', comment: 'Actually responds to what it replies to and adds something new: info, a take, a joke, a question. Not just agreeing in other words.' },
  accurate: 'No false or invented claims about real things (episode counts, release dates, stats, prices, who did what). Made-up personal experiences are fine. Anything in the provided facts must not be contradicted. Vague is better than wrong.',
  fresh: 'Not a cliché, and does not repeat the other comments or titles shown.',
};

function rubricText(kind) {
  return Object.entries(CRITERIA).map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v : v[kind]}`).join('\n');
}

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    human: { type: 'integer' }, specific: { type: 'integer' }, engages: { type: 'integer' },
    accurate: { type: 'integer' }, fresh: { type: 'integer' }, fix: { type: 'string' },
  },
  required: ['human', 'specific', 'engages', 'accurate', 'fresh', 'fix'],
};

async function judge(llm, kind, draft, context) {
  const shown = kind === 'thread' ? `Title: ${draft.title}\nBody: ${draft.body || '(empty)'}` : draft.body;
  const r = await llm.json(
    'You are a strict editor for a Reddit-style forum. You grade drafts honestly against a rubric. Most AI drafts deserve 2s and 3s; give 5 only to writing that is indistinguishable from a good real comment. Reply with JSON only.',
    `${context}\n\nDraft ${kind}:\n"""\n${shown}\n"""\n\nGrade 1-5 on each:\n${rubricText(kind)}\n\nfix: the single most important change to make it better, in one sentence (empty if none).`,
    JUDGE_SCHEMA, { temperature: 0.1, maxTokens: 120 });
  const s = ['human', 'specific', 'engages', 'accurate', 'fresh'].map(k => Math.max(1, Math.min(5, +r[k] || 1)));
  const avg = s.reduce((a, b) => a + b, 0) / s.length;
  const pass = Math.min(...s) >= 3 && s[3] >= 4 && avg >= 3.6;
  return { pass, avg, scores: Object.fromEntries(['human', 'specific', 'engages', 'accurate', 'fresh'].map((k, i) => [k, s[i]])), fix: (r.fix || '').trim() };
}

// The short version handed to the writer up front, so drafts aim for the rubric.
function brief(kind) {
  return `It will be graded on this rubric and rejected if it fails:\n${rubricText(kind)}\n`;
}

// ---------- stage 3: fact check ----------
// texts: drafts to check; facts: Wikipedia notes. Returns the indexes of texts that get a real thing wrong.
async function factCheck(llm, texts, facts) {
  if (!facts || !facts.length || !texts.length) return { bad: [], why: '' };
  const notes = facts.map(f => `- ${f.title}${f.desc ? ' (' + f.desc + ')' : ''}: ${f.text.slice(0, 900)}`).join('\n');
  const list = texts.map((t, i) => `[${i + 1}] ${String(t).slice(0, 900)}`).join('\n\n');
  const r = await llm.json(
    'You are a fact checker for a forum. You compare posts against reference notes from Wikipedia and flag real factual mistakes. Reply with JSON only.',
    `Reference notes (true):\n${notes}\n\nPosts:\n${list}\n\nFor each post, does it say something about the things in the notes that is false or clearly not what the notes describe? That includes a wrong plot, premise, genre, main character, setting, creator, team, year or number. Opinions, jokes and personal stories are fine. Being vague is fine. Only flag clear mistakes.\nReturn {"wrong": [{"n": post number, "why": "the false claim and what's true, one short line"}]} with [] if none are wrong.`,
    { type: 'object', properties: { wrong: { type: 'array', maxItems: 12, items: { type: 'object', properties: { n: { type: 'integer' }, why: { type: 'string', maxLength: 200 } }, required: ['n', 'why'] } } }, required: ['wrong'] },
    { temperature: 0, maxTokens: 260 });
  const wrong = (r.wrong || []).filter(w => w.n >= 1 && w.n <= texts.length && String(w.why || '').trim());
  return { bad: [...new Set(wrong.map(w => w.n - 1))], why: wrong.map(w => w.why.trim()).join('; ') };
}

module.exports = { lint, judge, brief, factCheck, CRITERIA };

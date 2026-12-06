// Ground threads in real facts: look up the real things a thread names (shows, games, players,
// products) on Wikipedia, so the AI users stop making up episode counts and stats.
const cache = new Map(); // query -> { title, text, url } | null

async function lookup(query) {
  const key = query.toLowerCase().trim();
  if (cache.has(key)) return cache.get(key);
  const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=1' +
    '&prop=extracts|info|pageimages|pageprops&ppprop=wikibase-shortdesc&piprop=thumbnail&pithumbsize=960&pilicense=any&inprop=url&exintro=1&explaintext=1&exchars=1400&redirects=1&gsrsearch=' + encodeURIComponent(query);
  let hit = null;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Solo/1.0 (local desktop app)' }, signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    const page = j.query && Object.values(j.query.pages || {})[0];
    if (page && page.extract && !/may refer to:/.test(page.extract) && !/^(Glossary|List|Lists|Outline|Index|Timeline|History) of\b/i.test(page.title)) {
      const desc = (page.pageprops && page.pageprops['wikibase-shortdesc']) || '';
      // only use the picture when the page is about a specific thing (a show, game, person, team, product), not a concept
      const specific = /\b(series|film|movie|video game|game|manga|anime|novel|album|song|single|band|player|footballer|basketball|baseball|athlete|team|club|company|fictional character|book|franchise|singer|rapper|actor|actress|musician|director|console|smartphone|laptop|car|automobile|brand|television|tv|show|studio|youtuber|streamer|comic|webtoon|designer|label|restaurant|city|stadium|tournament|league)s?\b/i.test(desc.split(/\s+/).slice(0, 5).join(' '));
      hit = { specific, title: page.title, desc, text: page.extract.replace(/\s+/g, ' ').trim(), url: page.fullurl, thumb: page.thumbnail && specific ? page.thumbnail.source : null, image: page.thumbnail ? page.thumbnail.source : null };
    }
  } catch { /* offline: no facts, the rubric still asks for caution */ }
  cache.set(key, hit);
  return hit;
}

// entities: ["Monster (manga)", "Berserk (manga)"] -> [{ title, text, url }]
// `text` (optional): only keep pages whose name actually appears in it, so vague posts don't pull junk
async function factsFor(entities, max = 3, text = '') {
  const out = [];
  const hay = text.toLowerCase();
  for (const e of [...new Set((entities || []).map(s => String(s).trim()).filter(Boolean))].slice(0, max)) {
    const f = await lookup(e);
    const base = f && f.title.replace(/\s*\(.*\)$/, '').toLowerCase();
    if (f && hay && (!hay.includes(base) || base.length < 3)) continue;
    if (f && !out.some(x => x.title === f.title)) out.push(f);
  }
  return out;
}

// Names a draft mentions without listing them: 'quoted titles' and Capitalised Multi Word names.
// Only pages about a specific thing (a show, game, person...) count, so common phrases don't pull junk.
const SKIP = /^(i|im|i'm|the|a|an|and|but|so|my|me|we|you|it|this|that|lol|tbh|imo|edit|update|op|reddit|solo|mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/i;
function namedIn(text) {
  const t = String(text || '');
  const quoted = [], multi = [], single = [];
  for (const m of t.matchAll(/(?:^|[\s(])['"‘“]([^'"‘’“”\n]{3,40}?)[.,!?]?['"’”]/g)) if (m[1].split(/\s+/).length <= 5) quoted.push(m[1].trim());
  const CAP = `[A-Z0-9][\\w'’:!-]*`;
  const re = new RegExp(`(^|[.!?\\n]\\s*|\\s)(${CAP}(?:\\s+(?:of|on|the|no|in|a|to|and|&|vs\\.?|${CAP}))*)`, 'g');
  for (const m of t.matchAll(re)) {
    const atStart = /[.!?\n]|^$/.test(m[1].trim() || (m.index === 0 ? '' : ' '));
    for (const part of m[2].split(/\s+(?:and|&|vs\.?)\s+/)) {
      const w = part.replace(/[:'’!-]+$/, '').split(/\s+/);
      while (w.length && (SKIP.test(w[0]) || w[0] === 'I')) w.shift();
      while (w.length && /^(of|on|the|no|in|a|to|I)$/.test(w[w.length - 1])) w.pop();
      if (w.length >= 2) multi.push(w.join(' '));
      else if (w.length === 1 && w[0].length >= 4 && !(atStart && w[0] === part.split(/\s+/)[0])) single.push(w[0]);
    }
  }
  return [...new Set([...quoted, ...multi, ...single])].slice(0, 4);
}
// facts for names the text mentions that aren't in `have` yet
async function factsInText(text, have = [], max = 2) {
  const names = namedIn(text).filter(n => !have.some(f => f.title.toLowerCase().startsWith(n.toLowerCase())));
  if (!names.length) return [];
  const found = (await factsFor(names, 4, text)).filter(f => f.specific && !have.some(h => h.title === f.title));
  return found.slice(0, max);
}

function factsBlock(facts) {
  if (!facts || !facts.length) return '';
  return `\nBackground facts (private notes only you can see; nobody in the thread posted them, so never mention or cite them, just don't contradict them):\n${facts.map(f => `- ${f.title}: ${f.text.slice(0, 700)}`).join('\n')}\n`;
}

module.exports = { factsFor, factsBlock, factsInText, namedIn };

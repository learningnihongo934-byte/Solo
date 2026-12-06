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
      hit = { title: page.title, desc, text: page.extract.replace(/\s+/g, ' ').trim(), url: page.fullurl, thumb: page.thumbnail && specific ? page.thumbnail.source : null, image: page.thumbnail ? page.thumbnail.source : null };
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

function factsBlock(facts) {
  if (!facts || !facts.length) return '';
  return `\nBackground facts (private notes only you can see; nobody in the thread posted them, so never mention or cite them, just don't contradict them):\n${facts.map(f => `- ${f.title}: ${f.text.slice(0, 700)}`).join('\n')}\n`;
}

module.exports = { factsFor, factsBlock };

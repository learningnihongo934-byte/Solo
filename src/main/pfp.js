// Profile pictures for the AI users: random pictures from around the internet, the way real
// Reddit pfps are (an anime character, someone's dog, a meme template, an album cover, a player).
// Each bot keeps its picture forever (data.pfps). Pools are filled in the background from free,
// keyless sources, so picking one never waits on the network.
const UA = { 'User-Agent': 'Solo/1.0 (local desktop app)' };
const rand = Math.random;
const num = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const get = async (url, opts = {}) => {
  const r = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(url.split('/')[2] + ' ' + r.status);
  return r.json();
};
const ALBUM_WORDS = ['lofi', 'midnight', 'summer', 'neon', 'blue', 'dreams', 'city', 'love', 'rain', 'gold', 'vol 2', 'deluxe', 'live', 'sessions', 'night drive', 'tokyo', 'ocean', 'fire', 'paradise', 'echo'];

// each returns a list of image URLs
const FETCH = {
  async anime() {
    const j = await get('https://graphql.anilist.co', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: 'query($p:Int){Page(page:$p,perPage:50){characters(sort:FAVOURITES_DESC){image{medium}}}}', variables: { p: num(1, 80) } }),
    });
    return j.data.Page.characters.map(c => c.image && c.image.medium).filter(u => u && !/default/.test(u));
  },
  async dog() { return (await get('https://dog.ceo/api/breeds/image/random/40')).message; },
  async cat() { return (await get(`https://cataas.com/api/cats?limit=40&skip=${num(0, 1500)}`)).filter(c => /jpe?g|png/.test(c.mimetype || '')).map(c => `https://cataas.com/cat/${c.id}?width=240`); },
  async meme() { return shuffle((await get('https://api.imgflip.com/get_memes')).data.memes.map(m => m.url)).slice(0, 50); },
  async album(topic) {
    const term = topic && rand() < 0.5 ? topic : ALBUM_WORDS[num(0, ALBUM_WORDS.length - 1)];
    const j = await get(`https://itunes.apple.com/search?entity=album&limit=50&term=${encodeURIComponent(term)}`);
    return j.results.map(r => r.artworkUrl100 && r.artworkUrl100.replace(/100x100bb/, '240x240bb')).filter(Boolean);
  },
  async pokemon() { return Array.from({ length: 30 }, () => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${num(1, 1025)}.png`); },
  async wiki(topic) {
    const j = await get('https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=40&prop=pageimages&piprop=thumbnail&pithumbsize=240&pilicense=any&gsroffset=' + num(0, 60) + '&gsrsearch=' + encodeURIComponent(topic));
    return Object.values((j.query && j.query.pages) || {}).map(p => p.thumbnail && p.thumbnail.source)
      .filter(u => u && !/\.svg|logo|map|flag|seal|emblem|coat_of_arms|icon|diagram|chart/i.test(u));
  },
};

// what kind of community a bot hangs out in decides where its picture comes from
const KINDS = [
  ['anime', /anime|manga|manhwa|webtoon|jjk|jujutsu|naruto|one ?piece|ghibli|isekai|waifu|shonen|seinen|berserk|cosplay/i],
  ['sports', /nba|nfl|nhl|mlb|wnba|soccer|football|basketball|baseball|hockey|\bf1\b|formula|ufc|mma|wwe|tennis|golf|cricket|sport|draft/i],
  ['music', /music|\brap\b|hip ?hop|k-?pop|j-?pop|album|song|band|lofi|edm|guitar|soundtrack|metal|jazz|indie/i],
  ['games', /game|gaming|nintendo|pokemon|minecraft|elden|zelda|fps|rpg|esports|valorant|fortnite|roblox|playstation|xbox|steam/i],
];
const WEIGHTS = {
  general: { dog: 14, cat: 16, meme: 12, album: 10, anime: 12, pokemon: 8, wiki: 8, none: 10 },
  anime: { anime: 52, cat: 9, dog: 5, meme: 8, pokemon: 7, album: 5, wiki: 4, none: 10 },
  sports: { wiki: 40, meme: 12, dog: 10, cat: 8, album: 8, anime: 6, none: 16 },
  music: { album: 50, cat: 10, dog: 6, meme: 8, anime: 10, wiki: 6, none: 10 },
  games: { pokemon: 22, wiki: 22, anime: 14, meme: 12, cat: 8, dog: 6, none: 16 },
};
const HINT = { sports: ' player', games: ' video game', music: ' musician', anime: ' anime', general: '' };

class Pfps {
  constructor(store) {
    this.store = store;
    this.loading = new Set();
    this.failed = new Map();   // pool -> time it last failed
  }
  get d() { return this.store.data; }
  get on() { return this.d.settings.webPfps !== false; }

  kindOf(sub) {
    const s = this.d.subs[sub] || {};
    const text = [sub, ...(s.tags || [])].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');
    const k = KINDS.find(([, re]) => re.test(text));
    return { kind: k ? k[0] : 'general', topic: (s.tags || [])[0] || (s.classic ? null : sub.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()) };
  }
  pool(key) { const p = (this.d.pfpPool = this.d.pfpPool || {}); return p[key] || (p[key] = []); }

  refill(key, src, topic) {
    if (this.loading.has(key) || Date.now() - (this.failed.get(key) || 0) < 10 * 60000) return;
    this.loading.add(key);
    FETCH[src](topic).then(urls => {
      const used = new Set(Object.values(this.d.pfps || {}));
      const pool = this.pool(key);
      for (const u of shuffle(urls)) if (!used.has(u) && !pool.includes(u)) pool.push(u);
      if (pool.length > 120) pool.splice(0, pool.length - 120);
      this.store.save();
    }).catch(() => this.failed.set(key, Date.now())).finally(() => this.loading.delete(key));
  }

  // the picture for this bot (URL), or null for the generated default avatar
  of(name, sub) {
    if (!name || !this.on || name === this.d.me.name || name === 'AutoModerator' || name === '[deleted]') return null;
    const all = (this.d.pfps = this.d.pfps || {});
    if (name in all) return all[name];
    const { kind, topic } = this.kindOf(sub || '');
    const w = Object.entries(WEIGHTS[kind]);
    const keyOf = src => src === 'wiki' ? 'wiki:' + (topic || 'internet meme') + HINT[kind] : src === 'album' && topic && kind === 'music' ? 'album:' + topic : src;
    // try the weighted pick first, then anything that has pictures ready
    const order = [];
    let total = w.reduce((a, [, x]) => a + x, 0), r = rand() * total;
    for (const [src, x] of w) { if ((r -= x) <= 0) { order.push(src); break; } }
    if (order[0] === 'none') { all[name] = null; this.store.save(); return null; }
    for (const [src] of shuffle(w.filter(([s]) => s !== 'none' && s !== order[0]))) order.push(src);
    for (const [i, src] of order.entries()) {
      const key = keyOf(src);
      const pool = this.pool(key);
      if (pool.length < 10) this.refill(key, src, key.includes(':') ? key.split(':')[1] : topic);
      // the right kind of picture is still loading: show the default for now, pick again next time
      if (i === 0 && !pool.length && this.loading.has(key)) return null;
      if (pool.length) {
        const url = pool.shift();
        all[name] = url; this.store.save();
        return url;
      }
    }
    return null;   // nothing loaded yet (or offline): ask again next time
  }

  // warm the general pools on start, so the first screens already have pictures
  warm() { if (this.on) for (const src of ['anime', 'dog', 'cat', 'meme', 'album', 'pokemon']) if (this.pool(src).length < 10) this.refill(src, src, null); }

  map() {
    const out = {};
    for (const [n, u] of Object.entries(this.d.pfps || {})) if (u) out[n] = u;
    return this.on ? out : {};
  }
}

module.exports = { Pfps };

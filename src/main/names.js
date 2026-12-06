// Usernames. Most come from a pool the model invents per community (varied, in-jokes, random
// handles), the rest copy Reddit's own auto-generated style (Sad-Construction-847).
const ADJ = ['Sad', 'Ok', 'Lazy', 'Ambitious', 'Hungry', 'Quiet', 'Spare', 'Brief', 'Formal', 'Plastic', 'Weekly', 'Low', 'Unhappy', 'Ancient', 'Massive', 'Necessary', 'Fluffy', 'Stunning', 'Disastrous', 'Electronic', 'Accomplished', 'Late', 'Odd', 'Dry', 'Remarkable', 'Psychological', 'Dangerous', 'Glittering', 'Silly', 'Admirable', 'Inside', 'Hot', 'Tasty', 'Upbeat', 'Calm', 'Glass', 'Several', 'Responsible', 'Mean', 'Wooden', 'Agreeable', 'Fit', 'Grand', 'Wise', 'Aggressive', 'Puzzled', 'Present', 'Lonely', 'Material', 'Visual', 'Front', 'Square', 'Reasonable', 'Due', 'Natural', 'Opposite', 'Physical', 'Sudden', 'Willing', 'Cheap'];
const NOUN = ['Construction', 'Abbreviations', 'Mouse', 'Ad', 'Cucumber', 'Lemon', 'Session', 'Wave', 'Garden', 'Resolution', 'Tradition', 'Mud', 'Funny', 'Dot', 'Interview', 'Rain', 'Opinion', 'Painting', 'Ganache', 'Pomelo', 'Peanut', 'Bobcat', 'Hamster', 'Dimension', 'Explanation', 'Bit', 'Ratio', 'Pumpkin', 'Assignment', 'Assist', 'Promotion', 'Branch', 'Pie', 'Hall', 'Guidance', 'Chair', 'Fly', 'Phase', 'Flower', 'Expert', 'Bed', 'Stomach', 'Crew', 'Tooth', 'Lab', 'Profession', 'Arm', 'Department', 'Box', 'Sock', 'Tie', 'Ice', 'Sense', 'Comb', 'Cicada', 'Cow', 'Squirrel', 'Ostrich', 'Weather', 'Plum'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const num = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const VALID = /^[A-Za-z0-9_-]{3,20}$/;

function redditDefault() {
  const sep = Math.random() < 0.55 ? '-' : '_';
  const n = Math.random() < 0.5 ? num(1, 99) : Math.random() < 0.6 ? num(100, 9999) : '';
  return `${pick(ADJ)}${sep}${pick(NOUN)}${n === '' ? '' : sep + n}`;
}

const SHAPES = {
  mashed: [5, 'lowercase words mashed together, no separators (shape: ilikemysoupcold)'],
  camel: [5, 'a CamelCase phrase (shape: NotMyFirstRodeo)'],
  snake: [4, 'a snake_case phrase or in-joke from the topic (shape: guts_did_nothing_wrong)'],
  handle: [5, 'a real-looking personal handle: name, initials, maybe a short number (shapes: danielk_, mkovacs, jen-t, rob_h87)'],
  pun: [3, 'a pun or joke on the topic'],
  odd: [4, 'a random noun pair or object, unrelated to the topic (shape: lamp-goblin)'],
  gamer: [3, 'a gamer tag or an old internet meme reference'],
  throwaway: [1, 'a throwaway account'],
};
const EXAMPLES = new Set(['ilikemysoupcold', 'notmyfirstrodeo', 'gutsdidnothingwrong', 'danielk', 'mkovacs', 'jent', 'robh87', 'lampgoblin', 'tiredofwaitingfors2', 'probablyatworkrn', 'dontspoilch1100', 'soupwizard']);
const key = n => n.toLowerCase().replace(/[^a-z0-9]/g, '');
const SCHEMA = { type: 'object', properties: Object.fromEntries(Object.keys(SHAPES).map(k => [k, { type: 'array', items: { type: 'string' } }])), required: Object.keys(SHAPES) };

class Names {
  constructor(llm, used) {
    this.llm = llm;
    this.used = used;          // () => Set of names already on the board
    this.pools = new Map();    // sub -> [names]
  }

  async refill(sub, topic) {
    const res = await this.llm.json(
      'You invent believable, varied Reddit usernames. Reply with JSON only.',
      `Invent Reddit usernames for different people who post in s/${sub} (topic: ${topic}). Each list is a different style; the shapes are only examples of the style, never reuse them:\n${Object.entries(SHAPES).map(([k, [n, d]]) => `- ${k}: ${n} names, ${d}`).join('\n')}\nRules: 3 to 20 characters, only letters, digits, _ and -. Never "Character + numbers" like Naruto123. No "enjoyer", "lover", "fan", "official" or "the_real". Every name different.`,
      SCHEMA, { temperature: 1.05, maxTokens: 500 });
    const used = this.used();
    const seen = new Set();
    const fresh = [];
    for (const k of Object.keys(SHAPES)) {
      for (let n of res[k] || []) {
        n = String(n).trim().replace(/^u\//, '');
        if (!VALID.test(n) || used.has(n) || EXAMPLES.has(key(n)) || seen.has(key(n)) || /(enjoyer|lover|official|the_real)/i.test(n)) continue;
        seen.add(key(n)); fresh.push(n);
      }
    }
    // keep the ones that end in numbers to about a quarter, like real Reddit
    const plain = fresh.filter(n => !/\d{2,}$/.test(n)), numbered = fresh.filter(n => /\d{2,}$/.test(n));
    const mixed = [...plain, ...numbered.slice(0, Math.ceil(plain.length / 3))];
    const pool = this.pools.get(sub) || [];
    pool.push(...mixed.sort(() => Math.random() - 0.5));
    this.pools.set(sub, pool);
  }

  // one fresh stranger for this community
  async get(sub, topic) {
    if (Math.random() < 0.3) return this.unique(redditDefault);
    let pool = this.pools.get(sub) || [];
    if (pool.length < 3) {
      try { await this.refill(sub, topic); } catch { /* fall back below */ }
      pool = this.pools.get(sub) || [];
    }
    const used = this.used();
    while (pool.length) {
      const n = pool.shift();
      if (!used.has(n)) return n;
    }
    return this.unique(redditDefault);
  }

  unique(gen) {
    const used = this.used();
    for (let i = 0; i < 20; i++) { const n = gen(); if (!used.has(n)) return n; }
    return gen() + num(10, 99);
  }
}

module.exports = { Names, redditDefault };

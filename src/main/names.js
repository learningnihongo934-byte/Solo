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

const SCHEMA = { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } }, required: ['names'] };

class Names {
  constructor(llm, used) {
    this.llm = llm;
    this.used = used;          // () => Set of names already on the board
    this.pools = new Map();    // sub -> [names]
  }

  async refill(sub, topic) {
    const res = await this.llm.json(
      'You invent believable Reddit usernames. Reply with JSON only.',
      `Invent 30 Reddit usernames for 30 different people who post in s/${sub} (topic: ${topic}).
Real usernames are all over the place, so mix it up:
- about a third reference the topic, a niche in-joke, a character, a player or a piece of gear from it
- some have nothing to do with the topic at all: hobbies, food, jobs, old memes, random words
- some look like real names or handles: firstname + numbers, initials, a gamer tag
- some are lowercase mashups, some CamelCase, some use underscores, a couple are throwaways
- a few are puns or jokes
3 to 20 characters, only letters, digits, _ and -. All different. No "enjoyer", "lover", "fan", "official" or "the_real".`,
      SCHEMA, { temperature: 1.05, maxTokens: 500 });
    const used = this.used();
    const fresh = [...new Set((res.names || []).map(n => String(n).trim().replace(/^u\//, '')))]
      .filter(n => VALID.test(n) && !used.has(n) && !/(enjoyer|lover|official|the_real)/i.test(n));
    const pool = this.pools.get(sub) || [];
    pool.push(...fresh.sort(() => Math.random() - 0.5));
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

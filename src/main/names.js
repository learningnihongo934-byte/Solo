// Endless random Reddit-style usernames. Every AI account is a stranger.
const ADJ = ['Hungry','Quiet','Salty','Feral','Lazy','Brave','Sleepy','Crispy','Rusty','Spicy','Fuzzy','Grumpy','Odd','Witty','Late','Loud','Soggy','Tired','Lucky','Cold','Bitter','Gentle','Polite','Tiny','Massive','Honest','Curious','Clumsy','Moody','Secret','Frugal','Smooth','Anxious','Reasonable','Unusual','Retired','Proper','Wild','Humble','Damp'];
const NOUN = ['Lettuce','Walrus','Toaster','Pigeon','Badger','Noodle','Kettle','Moose','Cactus','Muffin','Goose','Lamp','Otter','Turnip','Penguin','Spatula','Raccoon','Pancake','Ferret','Anvil','Biscuit','Heron','Pickle','Sock','Crow','Mango','Lobster','Gravy','Hamster','Radish','Wombat','Teapot','Beetle','Bagel','Weasel','Pebble','Squid','Donut','Parsnip','Owl'];
const WORDS = ['throwaway','lurker','dad','mom','guy','enjoyer','fan','nerd','haver','skeptic','hater','believer','main','gremlin','wizard','goblin','apprentice','veteran','tourist','intern'];
const FIRST = ['mike','sarah','dan','jess','tom','priya','kev','alex','chris','nate','emma','raj','luis','kim','ben','olu','yuki','sam','lena','omar'];

const pick = a => a[Math.floor(Math.random() * a.length)];
const num = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const low = s => s.toLowerCase();

function topicWord(topic) {
  const w = (topic || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').filter(Boolean);
  return w.length ? w[w.length - 1].slice(0, 12) : low(pick(NOUN));
}

function username(topic) {
  const t = topicWord(topic);
  const r = Math.random();
  if (r < 0.30) return `${pick(ADJ)}_${pick(NOUN)}_${num(1000, 9999)}`;            // reddit default
  if (r < 0.40) return `${low(pick(ADJ))}${low(pick(NOUN))}${num(1, 99)}`;
  if (r < 0.50) return `${t}_${pick(WORDS)}`;                                     // topic flavoured
  if (r < 0.57) return `${pick(FIRST)}${num(1975, 2008)}`;
  if (r < 0.63) return `throwaway${num(10000, 999999)}`;
  if (r < 0.70) return `not_a_${low(pick(NOUN))}`;
  if (r < 0.76) return `${pick(['the', 'just', 'some', 'its'])}_${pick(FIRST)}_${pick(['again', 'irl', 'tbh', 'here', 'lol'])}`;
  if (r < 0.82) return `${pick(['Big', 'Lil', 'Uncle', 'Captain', 'Doctor', 'Sir'])}${pick(NOUN)}${pick(['', '', 'Prime', 'Jr', '42', 'XL'])}`;
  if (r < 0.88) return `${low(pick(NOUN))}${pick(['_', '', '.'])}${t}${pick(['', 's', '_irl', num(2, 9)])}`;
  if (r < 0.93) return `${pick(['xX_', '', '__'])}${pick(NOUN)}${pick(['_Xx', '', '__'])}${num(0, 1) ? num(10, 99) : ''}`;
  return `${pick(['ok', 'meh', 'uh', 'fine', 'sure'])}${pick(['_', ''])}${low(pick(NOUN))}${pick(['', 'ish', 'ery'])}`;
}

module.exports = { username };

// Smoke test without Electron: runs the engine against your local Ollama in a temp folder
// and prints a thread, comments, a reply to "you", and the interests it learned.
//   node tools/smoke.js [topic]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');
const { LLM } = require('../src/main/llm');
const { Engine } = require('../src/main/engine');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-smoke-'));
  const store = new Store(dir);
  const llm = new LLM(() => store.data.settings);
  const engine = new Engine(store, llm);
  const st = await llm.status();
  if (!st.up || !st.hasModel) { console.error('Ollama not ready', st); process.exit(1); }

  const topic = process.argv[2] || 'mechanical keyboards';
  store.data.me = { name: 'tester', onboarded: true, created: Date.now() };
  store.data.interests[topic] = { w: 3, source: 'pick' };
  const t0 = Date.now();
  const lap = label => console.log(`  (${label}: ${((Date.now() - t0) / 1000).toFixed(1)}s)`);

  for (const kind of ['question', 'news', 'hot take']) {
    const p = await engine.writeThread({ topic, kind });
    console.log(`\n[${p.kind}] s/${p.sub} u/${p.author}\n# ${p.title}\n${p.body}${p.link ? '\n-> ' + p.link + ' (' + p.source + ')' : ''}`);
    lap('thread');
  }
  const post = store.data.posts[0];
  for (let i = 0; i < 3; i++) {
    const c = await engine.writeComment({ postId: post.id });
    console.log(`\n  u/${c.author}: ${c.body}`);
    lap('comment');
  }
  const mine = store.addComment({ id: store.id('c'), postId: post.id, parentId: store.data.comments[0].id, author: 'tester', mine: true, body: 'honestly I think lubing switches is overrated, I can barely hear a difference', created: Date.now(), q: 3, userVote: 0 });
  const r = await engine.writeComment({ postId: post.id, parentId: mine.id });
  console.log(`\n  u/tester: ${mine.body}\n    u/${r.author}: ${r.body}`);
  lap('reply');
  await engine.extract({ text: mine.body, postId: post.id, commentId: mine.id, weight: 1 });
  console.log('\ninterests:', Object.keys(store.data.interests).join(', '));
  console.log('inbox items:', store.data.inbox.length, '| subs:', Object.keys(store.data.subs).join(', '));
  store.flush();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });

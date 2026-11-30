import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateCommand, parseGeminiResponse, buildGeminiSystemPrompt } from '../public/brain.mjs';
import { pickTriviaRound, playRps } from '../public/games.mjs';
import { createRelayServer } from '../server.mjs';

test('Rusty 2.0 extended commands validate properly and reject malformed inputs', () => {
  assert.equal(validateCommand({ action: 'speak', text: 'Welcome to Xenith!', emotion: 'happy' }), true);
  assert.equal(validateCommand({ action: 'speak', text: '' }), false);
  assert.equal(validateCommand({ action: 'overlay', overlay: 'qr' }), true);
  assert.equal(validateCommand({ action: 'overlay', overlay: 'invalid' }), false);
  assert.equal(validateCommand({ action: 'game', game: 'trivia' }), true);
  assert.equal(validateCommand({ action: 'game', game: 'chess' }), false);
  assert.equal(validateCommand({ action: 'voice', voiceEngine: 'gemini', geminiVoice: 'Puck', pitch: 1.1, rate: 0.95 }), true);
  assert.equal(validateCommand({ action: 'voice', pitch: 5 }), false);
  assert.equal(validateCommand({ action: 'gesture', gesture: 'wave' }), true);
});

test('Gemini prompt builder and JSON response parser handle fenced JSON and plain text safely', () => {
  const prompt = buildGeminiSystemPrompt({ instagramHandle: '@xenith.test' });
  assert.match(prompt, /@xenith\.test/);
  const parsed = parseGeminiResponse('```json\n{"reply":"Hey Xenith!","emotion":"love","gesture":"wave","overlay":"qr"}\n```');
  assert.deepEqual(parsed, { reply: 'Hey Xenith!', emotion: 'love', gesture: 'wave', overlay: 'qr' });
  const fallback = parseGeminiResponse('Plain friendly reply!');
  assert.equal(fallback.reply, 'Plain friendly reply!');
  assert.equal(fallback.emotion, 'happy');
});

test('Offline mini-games return valid rounds and outcomes', () => {
  const round = pickTriviaRound(3);
  assert.equal(round.length, 3);
  const rps = playRps('rock');
  assert.ok(['win', 'lose', 'draw'].includes(rps.outcome));
  assert.ok(rps.speech.length > 0);
});

test('Visitor API persists and lists entries cleanly', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rusty-visitors-'));
  const app = createRelayServer({ visitorsFile: join(dir, 'visitors.json') });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  const postRes = await fetch(`${base}/api/visitors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Aarav', college: "St. Xavier's", instagram: '@aarav', followed: true, gameScore: 3 })
  });
  assert.equal(postRes.status, 201);
  const list = await (await fetch(`${base}/api/visitors`)).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Aarav');
  assert.equal(list[0].followed, true);
});

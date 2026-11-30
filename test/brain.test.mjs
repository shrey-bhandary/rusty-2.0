import test from 'node:test';
import assert from 'node:assert/strict';
const brain = await import('../public/brain.mjs').catch(() => ({}));
test('matching normalizes case and punctuation but never substrings or unknown input', () => {
  assert.equal(typeof brain.matchPhrase, 'function');
  assert.equal(brain.matchPhrase('HI!!!')?.id, 'hi');
  assert.equal(brain.matchPhrase('Hello, robot!')?.id, 'hello');
  assert.equal(brain.matchPhrase('this shiny thing'), null);
  assert.equal(brain.matchPhrase('nothing recognized'), null);
  for (const input of [null, undefined, 12, {}, '', '   ']) assert.equal(brain.matchPhrase(input), null);
});
test('more specific phrases win over generic greetings and every trigger resolves', () => {
  assert.equal(typeof brain.matchPhrase, 'function');
  assert.equal(brain.matchPhrase('hi how are you doing')?.id, 'howareyou');
  assert.equal(brain.matchPhrase('hello I love you')?.id, 'love');
  for (const phrase of brain.PHRASES) for (const trigger of phrase.triggers) assert.equal(brain.matchPhrase(trigger)?.id, phrase.id);
});
test('commands accept only catalog IDs and tightly bounded settings', () => {
  assert.equal(typeof brain.validateCommand, 'function');
  for (const phrase of brain.PHRASES) assert.equal(brain.validateCommand({action:'say',phraseId:phrase.id}), true);
  for (const emotion of brain.EMOTIONS) assert.equal(brain.validateCommand({action:'emotion',emotion}), true);
  assert.equal(brain.validateCommand({action:'stop'}), true);
  assert.equal(brain.validateCommand({action:'settings',volume:0.5,listening:true,idleMinutes:5,idleEnabled:false}), true);
  for (const cmd of [null,{}, {action:'toString'}, {action:'constructor'}, {action:'settings'}, {action:'say',phraseId:'evil'}, {action:'say',phraseId:'hi',text:'arbitrary'}, {action:'emotion',emotion:'evil'}, {action:'settings',volume:2}, {action:'settings',volume:NaN}, {action:'settings',idleMinutes:0}, {action:'settings',idleMinutes:61}, {action:'settings',listening:'yes'}, {action:'settings',idleEnabled:1}, {action:'settings',foo:1}]) assert.equal(brain.validateCommand(cmd), false, JSON.stringify(cmd));
});
test('hardcoded phrase catalog has required unique IDs and valid expressions', () => {
  const ids = ['hi','howareyou','name','love','joke','bored','happy','sad','angry','thanks','bye','morning','night','dance','wow','hello','ready','lonely'];
  assert.ok(Array.isArray(brain.PHRASES), 'PHRASES must exist');
  assert.equal(new Set(brain.PHRASES.map(p => p.id)).size, brain.PHRASES.length);
  for (const id of ids) {
    const p = brain.PHRASES.find(p => p.id === id);
    assert.ok(p, id); assert.ok(p.text.length > 0); assert.ok(brain.EMOTIONS.includes(p.emotion));
    assert.ok(p.triggers.length > 0); assert.ok(p.triggers.every(t => typeof t === 'string' && t.length));
  }
});

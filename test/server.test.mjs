import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import WebSocket from 'ws';

async function fixture(t, options = {}) {
  const { createRelayServer } = await import('../server.mjs');
  const publicDir = await mkdtemp(join(tmpdir(), 'robot-relay-'));
  await writeFile(join(publicDir, 'index.html'), '<h1>Robot fixture</h1>');
  await writeFile(join(publicDir, 'app.js'), 'console.log("robot")');
  const app = createRelayServer({ publicDir, ...options });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const sockets = [];
  t.after(async () => {
    for (const ws of sockets) ws.terminate();
    await app.close();
    await rm(publicDir, { recursive: true, force: true });
  });
  async function connect(headers) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws', { headers });
    const queue = []; const waiters = [];
    ws.on('message', data => {
      const msg = JSON.parse(data);
      if (waiters.length) waiters.shift()(msg); else queue.push(msg);
    });
    ws.next = () => queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('message timeout')), 2000);
      waiters.push(msg => { clearTimeout(timer); resolve(msg); });
    });
    ws.sendJSON = data => ws.send(JSON.stringify(data));
    sockets.push(ws);
    await once(ws, 'open');
    return ws;
  }
  return { base, connect };
}

async function pair(t, options) {
  const app = await fixture(t, options);
  const robot = await app.connect(); robot.sendJSON({ type: 'create' });
  const room = await robot.next();
  const controller = await app.connect(); controller.sendJSON({ type: 'join', code: room.code });
  assert.equal((await controller.next()).type, 'joined'); await robot.next();
  return { ...app, robot, controller, room };
}

test('validated commands roundtrip and robot state is sanitized and cached for next controller', async t => {
  const { robot, controller, connect, room } = await pair(t);
  const commands = [
    ...['hi','howareyou','name','love','joke','bored','happy','sad','angry','thanks','bye','morning','night','dance','wow','hello','ready','lonely'].map(phraseId => ({ action: 'say', phraseId })),
    ...['happy','angry','sad','smirk','love','surprised','sleepy','neutral'].map(emotion => ({ action: 'emotion', emotion })),
    { action: 'settings', volume: 0.6, listening: true, idleMinutes: 3, idleEnabled: false }, { action: 'stop' }
  ];
  for (const command of commands) {
    controller.sendJSON({ type: 'command', command });
    assert.deepEqual(await robot.next(), { type: 'command', command });
  }
  for (const command of [{ action: 'say', phraseId: 'injected text' }, { action: 'emotion', emotion: 'evil' }, { action: 'settings', volume: 2 }, { action: 'settings', idleMinutes: -1 }, { action: 'settings', listening: 'yes' }, { action: 'settings', idleEnabled: 1 }, { action: 'settings', secret: true }, { action: 'stop', extra: 1 }, { action: 'run' }, null]) {
    controller.sendJSON({ type: 'command', command }); assert.equal((await controller.next()).type, 'error');
  }
  robot.sendJSON({ type: 'command', command: { action: 'stop' } });
  assert.equal((await robot.next()).type, 'error');
  controller.sendJSON({ type: 'state', state: { status: 'bad' } });
  assert.equal((await controller.next()).type, 'error');
  const state = { emotion: 'happy', listening: true, status: 'Ready', volume: 0.6, idleMinutes: 3, idleEnabled: false, lastPhrase: 'hi' };
  robot.sendJSON({ type: 'state', state: { ...state, secret: 'never forward' } });
  assert.deepEqual(await controller.next(), { type: 'state', state });
  controller.close(); await once(controller, 'close');
  assert.deepEqual(await robot.next(), { type: 'controller', connected: false });
  const replacement = await connect(); replacement.sendJSON({ type: 'join', code: room.code });
  assert.equal((await replacement.next()).type, 'joined');
  assert.deepEqual(await replacement.next(), { type: 'state', state });
});

test('robot reconnect requires its token and preserves controller and cached room during grace', async t => {
  const { robot, controller, connect, room } = await pair(t);
  const thief = await connect(); thief.sendJSON({ type: 'create', token: 'a'.repeat(64) });
  assert.equal((await thief.next()).type, 'error');
  const duplicate = await connect(); duplicate.sendJSON({ type: 'create', token: room.token });
  assert.equal((await duplicate.next()).type, 'error');
  robot.close(); await once(robot, 'close');
  controller.sendJSON({ type: 'command', command: { action: 'stop' } });
  assert.equal((await controller.next()).type, 'error');
  const replacement = await connect(); replacement.sendJSON({ type: 'create', token: room.token });
  assert.deepEqual(await replacement.next(), room);
  assert.deepEqual(await replacement.next(), { type: 'controller', connected: true });
  controller.sendJSON({ type: 'command', command: { action: 'stop' } });
  assert.deepEqual(await replacement.next(), { type: 'command', command: { action: 'stop' } });
});

test('robot rooms expire after disconnect grace and stale tokens cannot restore them', async t => {
  const { robot, controller, connect, room } = await pair(t, { disconnectGraceMs: 35 });
  robot.close(); await once(robot, 'close');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.notEqual(controller.readyState, WebSocket.OPEN);
  const replacement = await connect(); replacement.sendJSON({ type: 'create', token: room.token });
  assert.equal((await replacement.next()).type, 'error');
  replacement.sendJSON({ type: 'join', code: room.code });
  assert.equal((await replacement.next()).type, 'error');
});

test('WebSocket origin must match request host and malformed origins are rejected', async t => {
  const { base, connect } = await fixture(t);
  await connect({ Origin: base });
  for (const Origin of ['https://evil.example', 'null', 'not a URL', base + '.evil.example']) {
    await assert.rejects(connect({ Origin }), /403/);
  }
});

test('oversized WebSocket payloads are closed without crashing the relay', { timeout: 3000 }, async t => {
  const { connect, base } = await fixture(t);
  const ws = await connect();
  const closed = once(ws, 'close'); ws.send('x'.repeat(20_000));
  const [code] = await closed;
  assert.equal(code, 1009);
  assert.equal((await fetch(base + '/health')).status, 200);
});

test('pair attempts are throttled across sockets by real peer IP and recover after window', async t => {
  const { connect } = await fixture(t, { pairingLimit: 3, pairingWindowMs: 80 });
  const robot = await connect(); robot.sendJSON({ type: 'create' }); const room = await robot.next();
  const a = await connect();
  a.sendJSON({ type: 'join', code: 'XXXXXXXX' }); assert.equal((await a.next()).type, 'error');
  a.sendJSON({ type: 'join', code: 'YYYYYYYY' }); assert.equal((await a.next()).type, 'error');
  const b = await connect({ 'X-Forwarded-For': 'spoofed' });
  b.sendJSON({ type: 'join', code: room.code });
  assert.match((await b.next()).message, /Too many/);
  await new Promise(resolve => setTimeout(resolve, 100));
  b.sendJSON({ type: 'join', code: room.code }); assert.equal((await b.next()).type, 'joined');
});

test('pairing creates random credentials and blocks unpaired or invalid clients', async t => {
  const { connect } = await fixture(t);
  const outsider = await connect();
  outsider.sendJSON({ type: 'command', command: { action: 'stop' } });
  assert.equal((await outsider.next()).type, 'error');
  outsider.sendJSON({ type: 'join', code: 'XXXXXXXX' });
  assert.equal((await outsider.next()).type, 'error');
  const robot = await connect();
  robot.sendJSON({ type: 'create' });
  const room = await robot.next();
  assert.equal(room.type, 'created');
  assert.match(room.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.match(room.token, /^[a-f0-9]{64}$/);
  outsider.sendJSON({ type: 'join', code: room.code });
  assert.deepEqual(await outsider.next(), { type: 'joined' });
  assert.deepEqual(await robot.next(), { type: 'controller', connected: true });
  const second = await connect();
  second.sendJSON({ type: 'join', code: room.code });
  assert.equal((await second.next()).type, 'error');
});

test('HTTP serves the PWA routes and assets safely, with health and no directory traversal', async t => {
  const { base } = await fixture(t);
  for (const path of ['/', '/control']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(await res.text(), /Robot fixture/);
  }
  assert.equal((await fetch(base + '/app.js')).status, 200);
  assert.deepEqual(await (await fetch(base + '/health')).json(), { ok: true });
  assert.equal((await fetch(base + '/missing')).status, 404);
  assert.notEqual((await fetch(base + '/%2e%2e%2fpackage.json')).status, 200);
});

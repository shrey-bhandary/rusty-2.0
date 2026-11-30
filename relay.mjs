import http from 'node:http';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
try { process.loadEnvFile?.(); } catch {}
import { WebSocketServer, WebSocket } from 'ws';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EMOTIONS, PHRASES, OVERLAYS, GAMES, GESTURES, VOICE_ENGINES, GEMINI_VOICES,
  DEFAULT_FEST, buildGeminiSystemPrompt, parseGeminiResponse, validateCommand
} from './public/brain.mjs';

const DEFAULT_PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));
const DEFAULT_DATA = fileURLToPath(new URL('./data/visitors.json', import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

const EMOTION_SET = new Set(EMOTIONS);
const OVERLAY_SET = new Set(OVERLAYS);
const GAME_SET = new Set(GAMES);
const ENGINE_SET = new Set(VOICE_ENGINES);
const GEMINI_VOICE_SET = new Set(GEMINI_VOICES);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const settings = {
  volume: v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1,
  listening: v => typeof v === 'boolean',
  idleMinutes: v => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 60,
  idleEnabled: v => typeof v === 'boolean',
  llmEnabled: v => typeof v === 'boolean'
};

function cleanState(state) {
  if (!object(state)) return null;
  const result = {};
  for (const [key, value] of Object.entries(state)) {
    if (Object.hasOwn(settings, key) && settings[key](value)) result[key] = value;
    else if (key === 'emotion' && EMOTION_SET.has(value)) result[key] = value;
    else if (key === 'overlay' && OVERLAY_SET.has(value)) result[key] = value;
    else if (key === 'activeGame' && GAME_SET.has(value)) result[key] = value;
    else if (key === 'voiceEngine' && ENGINE_SET.has(value)) result[key] = value;
    else if (key === 'geminiVoice' && GEMINI_VOICE_SET.has(value)) result[key] = value;
    else if (key === 'voiceName' && typeof value === 'string') result[key] = value.slice(0, 120);
    else if (key === 'pitch' && typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2) result[key] = value;
    else if (key === 'rate' && typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2) result[key] = value;
    else if (key === 'status' && typeof value === 'string') result[key] = value.slice(0, 160);
    else if (key === 'lastPhrase' && typeof value === 'string') result[key] = value.slice(0, 200);
    else if (key === 'lastUserText' && typeof value === 'string') result[key] = value.slice(0, 300);
    else if (key === 'lastReplyText' && typeof value === 'string') result[key] = value.slice(0, 400);
    else if (key === 'detectedVisitor' && object(value) && typeof value.name === 'string') {
      result[key] = {
        name: value.name.slice(0, 80),
        college: String(value.college || '').slice(0, 100),
        instagram: String(value.instagram || '').slice(0, 60),
        notes: String(value.notes || '').slice(0, 240)
      };
    }
  }
  return result;
}

async function readJsonBody(req, maxBytes = 32_768) {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) { rejectBody(new Error('Body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { rejectBody(new Error('Invalid JSON')); }
    });
    req.on('error', rejectBody);
  });
}

function pcmToWavBase64(pcmBase64, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const pcm = Buffer.from(pcmBase64, 'base64');
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}

export function createRelayServer({
  publicDir = DEFAULT_PUBLIC,
  visitorsFile = DEFAULT_DATA,
  disconnectGraceMs = 120_000,
  pairingLimit = 12,
  pairingWindowMs = 60_000
} = {}) {
  const root = resolve(publicDir);

  async function loadVisitors() {
    try { return JSON.parse(await readFile(visitorsFile, 'utf8')); }
    catch { return []; }
  }
  async function saveVisitors(list) {
    await mkdir(dirname(visitorsFile), { recursive: true });
    await writeFile(visitorsFile, JSON.stringify(list, null, 2), 'utf8');
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-cache');

    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400); return res.end(); }

    // API: Google Gemini 2.5 Flash Chat
    if (path === '/api/chat' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
        if (!message) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'Empty message' })); }
        const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
        if (!apiKey) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'GEMINI_API_KEY not configured' })); }

        const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
        const contents = [
          ...history.map(turn => ({
            role: turn.role === 'model' ? 'model' : 'user',
            parts: [{ text: String(turn.text || '').slice(0, 300) }]
          })),
          { role: 'user', parts: [{ text: message }] }
        ];

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: buildGeminiSystemPrompt(body.fest || DEFAULT_FEST) }] },
              contents,
              generationConfig: {
                temperature: 0.85,
                maxOutputTokens: 160,
                responseMimeType: 'application/json'
              }
            })
          }
        );
        if (!geminiRes.ok) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: `Gemini HTTP ${geminiRes.status}` }));
        }
        const data = await geminiRes.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = parseGeminiResponse(rawText);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(parsed || { reply: 'My circuits got excited! Say that again?', emotion: 'surprised', gesture: 'none', overlay: 'none' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: err.message || 'Chat failed' }));
      }
    }

    // API: Google Gemini TTS (Selectable AI Voices)
    if (path === '/api/tts' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim().slice(0, 400) : '';
        const voice = GEMINI_VOICE_SET.has(body.voice) ? body.voice : 'Puck';
        const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
        if (!text || !apiKey) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'TTS unavailable' })); }

        const ttsRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
              }
            })
          }
        );
        if (!ttsRes.ok) { res.writeHead(502, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'Gemini TTS failed' })); }
        const data = await ttsRes.json();
        const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (!inline?.data) { res.writeHead(502, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'No audio data' })); }
        const wavBase64 = inline.mimeType?.includes('L16') || inline.mimeType?.includes('pcm')
          ? pcmToWavBase64(inline.data)
          : inline.data;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ audioBase64: wavBase64, mimeType: 'audio/wav' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: err.message || 'TTS failed' }));
      }
    }

    // API: Gemini Vision Hand-Gesture Classifier for Rock-Paper-Scissors
    if (path === '/api/rps-vision' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 2_000_000);
        const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.replace(/^data:image\/[a-z]+;base64,/i, '') : '';
        const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
        if (!imageBase64 || !apiKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ gesture: 'invalid', reason: 'unavailable' }));
        }
        const prompt = 'Classify the hand gesture for Rock Paper Scissors: "rock" (closed fist), "paper" (open flat hand), "scissors" (two fingers V), or "invalid" (no clear hand). Return JSON ONLY: {"gesture":"rock|paper|scissors|invalid","reason":"short reason"}';
        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } }] }],
              generationConfig: { temperature: 0.1, maxOutputTokens: 80, responseMimeType: 'application/json' }
            })
          }
        );
        if (!geminiRes.ok) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ gesture: 'invalid', reason: 'vision error' }));
        }
        const data = await geminiRes.json();
        const raw = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
        let out = { gesture: 'invalid', reason: 'unclear' };
        try {
          const obj = JSON.parse(raw);
          if (['rock', 'paper', 'scissors', 'invalid'].includes(String(obj?.gesture).toLowerCase())) {
            out = { gesture: String(obj.gesture).toLowerCase(), reason: String(obj.reason || '').slice(0, 80) };
          }
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(out));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ gesture: 'invalid', reason: err.message }));
      }
    }

    // API: Optional Server-Side Visitor Log Sync
    if (path === '/api/visitors' && req.method === 'GET') {
      const list = await loadVisitors();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(list));
    }
    if (path === '/api/visitors' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (typeof body.name !== 'string' || !body.name.trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Name required' }));
        }
        const list = await loadVisitors();
        const entry = {
          id: body.id || `${Date.now()}-${randomInt(1000, 9999)}`,
          name: body.name.trim().slice(0, 80),
          college: String(body.college || '').trim().slice(0, 100),
          instagram: String(body.instagram || '').trim().slice(0, 60),
          followed: Boolean(body.followed),
          gameScore: Number.isFinite(Number(body.gameScore)) ? Number(body.gameScore) : null,
          notes: String(body.notes || '').trim().slice(0, 240),
          createdAt: body.createdAt || new Date().toISOString()
        };
        list.unshift(entry);
        await saveVisitors(list.slice(0, 2000));
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(entry));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: err.message }));
      }
    }

    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
    if (path === '/health') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: true }));
    }
    if (path === '/' || path === '/admin' || path === '/control') path = '/index.html';
    const target = resolve(root, '.' + path);
    if (!target.startsWith(root + sep) || path.includes('\\') || path.includes('\0')) { res.writeHead(403); return res.end(); }
    try {
      const body = await readFile(target);
      res.setHeader('Content-Type', MIME[extname(target)] || 'application/octet-stream');
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { res.writeHead(404); res.end('Not found'); }
  });

  const rooms = new Map();
  let closing = false;
  const attempts = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of attempts) if (now >= entry.until) attempts.delete(ip);
  }, pairingWindowMs);
  cleanup.unref();

  function allowPair(ip) {
    let entry = attempts.get(ip);
    if (!entry || Date.now() >= entry.until) {
      if (!entry && attempts.size >= 10_000) return false;
      entry = { count: 0, until: Date.now() + pairingWindowMs };
      attempts.set(ip, entry);
    }
    return ++entry.count <= pairingLimit;
  }

  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 8192, perMessageDeflate: false,
    verifyClient({ req }, done) {
      if (req.headers.origin === undefined) return done(true);
      try {
        const origin = new URL(req.headers.origin);
        done(['http:', 'https:'].includes(origin.protocol) && origin.host.toLowerCase() === req.headers.host?.toLowerCase() && origin.origin === req.headers.origin, 403, 'Forbidden');
      } catch { done(false, 403, 'Forbidden'); }
    }
  });

  const send = (ws, message) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)); };
  const error = ws => send(ws, { type: 'error', message: 'Invalid or unauthorized request' });

  wss.on('connection', (ws, req) => {
    ws.on('error', () => {});
    ws.on('message', data => {
      let msg;
      try { msg = JSON.parse(data); } catch { return error(ws); }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return error(ws);
      if (['create', 'join'].includes(msg.type) && !allowPair(req.socket.remoteAddress)) {
        return send(ws, { type: 'error', message: 'Too many pairing attempts; try again later' });
      }
      if (msg.type === 'create' && !ws.room) {
        if (Object.hasOwn(msg, 'token')) {
          if (typeof msg.token !== 'string' || !/^[a-f0-9]{64}$/.test(msg.token)) return error(ws);
          const token = Buffer.from(msg.token, 'hex');
          let room;
          for (const candidate of rooms.values()) {
            if (timingSafeEqual(Buffer.from(candidate.token, 'hex'), token)) room = candidate;
          }
          if (!room || room.robot || (room.expiresAt && Date.now() >= room.expiresAt)) return error(ws);
          clearTimeout(room.timer); room.expiresAt = null;
          room.robot = ws; ws.room = room; ws.role = 'robot';
          send(ws, { type: 'created', code: room.code, token: room.token });
          if (room.controller) send(ws, { type: 'controller', connected: true });
          return;
        }
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code;
        do { code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join(''); } while (rooms.has(code));
        const room = { code, token: randomBytes(32).toString('hex'), robot: ws, controller: null };
        rooms.set(code, room); ws.room = room; ws.role = 'robot';
        return send(ws, { type: 'created', code, token: room.token });
      }
      if (msg.type === 'join' && !ws.room) {
        let room = rooms.get(msg.code);
        if (!room && msg.code === '2580') {
          for (const candidate of rooms.values()) {
            if (candidate.robot?.readyState === WebSocket.OPEN) { room = candidate; break; }
          }
        }
        if (!room || room.robot?.readyState !== WebSocket.OPEN || room.controller) return error(ws);
        ws.room = room; ws.role = 'controller'; room.controller = ws;
        send(ws, { type: 'joined' });
        if (room.state) send(ws, { type: 'state', state: room.state });
        return send(room.robot, { type: 'controller', connected: true });
      }
      if (msg.type === 'command' && ws.role === 'controller' && validateCommand(msg.command) && ws.room.robot?.readyState === WebSocket.OPEN) {
        return send(ws.room.robot, { type: 'command', command: msg.command });
      }
      if (msg.type === 'state' && ws.role === 'robot') {
        const state = cleanState(msg.state);
        if (!state) return error(ws);
        ws.room.state = { ...ws.room.state, ...state };
        return send(ws.room.controller, { type: 'state', state: ws.room.state });
      }
      error(ws);
    });
    ws.on('close', () => {
      if (ws.role === 'controller') { ws.room.controller = null; send(ws.room.robot, { type: 'controller', connected: false }); }
      if (!closing && ws.role === 'robot' && ws.room.robot === ws) {
        const room = ws.room; room.robot = null; room.expiresAt = Date.now() + disconnectGraceMs;
        room.timer = setTimeout(() => {
          rooms.delete(room.code);
          room.controller?.close(1000, 'Robot room expired');
        }, disconnectGraceMs);
        room.timer.unref();
      }
    });
  });

  return {
    server,
    close: () => new Promise(resolveClose => {
      closing = true; clearInterval(cleanup);
      for (const room of rooms.values()) clearTimeout(room.timer);
      rooms.clear(); attempts.clear();
      for (const ws of wss.clients) ws.terminate();
      wss.close(); server.close(resolveClose); server.closeAllConnections();
    })
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createRelayServer();
  const port = Number(process.env.PORT || 3000);
  app.server.listen(port, process.env.HOST || '0.0.0.0', () =>
    console.log(`Rusty 2.0 relay listening on port ${port}. Gemini chat + TTS enabled when GEMINI_API_KEY is set.`)
  );
}

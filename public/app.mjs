import {
  PHRASES, EMOTIONS, OVERLAYS, GAMES, VOICE_ENGINES, GEMINI_VOICES,
  DEFAULT_FEST, JOKES, ROASTS, matchPhrase, randomItem, validateCommand,
  buildGeminiSystemPrompt, parseGeminiResponse, extractVisitorFromSpeech
} from './brain.mjs';
import {
  listSystemVoices, speakWithEngine, stopActiveAudio,
  saveCustomClip, listCustomClips, deleteCustomClip, recordVoiceClip
} from './voice.mjs';
import { createBleController } from './ble.mjs';
import {
  loadVisitors, addVisitor, upsertVisitor, toggleFollowed, deleteVisitor, getVisitorStats, exportVisitorsCSV
} from './visitors.mjs';
import { pickTriviaRound, playRps, matchSpokenTriviaAnswer, WHEEL_SLICES } from './games.mjs';

const $ = selector => document.querySelector(selector);
const isNativeApp = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
const API_BASE = isNativeApp ? 'https://rusty.xenithfest.in' : '';
const nativeRole = (() => {
  if (!isNativeApp) return null;
  try {
    const saved = localStorage.getItem('rusty-native-role');
    if (saved === 'admin' || saved === 'face') return saved;
  } catch { }
  return window.innerWidth < 740 ? 'admin' : 'face';
})();
const controller = isNativeApp ? nativeRole === 'admin' : /^\/(?:admin|control)(?:\/|$)/.test(location.pathname);

const ADMIN_PIN = '2580';
let adminUnlocked = (() => {
  try { return sessionStorage.getItem('rusty-pin-ok') === '1'; } catch { return false; }
})();

const store = {
  get(key, fallback = '') {
    try { return localStorage.getItem(`rusty-${key}`) ?? localStorage.getItem(`miso-${key}`) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`rusty-${key}`, value); } catch { }
  }
};

const state = {
  emotion: 'neutral',
  listening: false,
  status: 'Tap Start robot',
  volume: 0.85,
  pitch: Number(store.get('pitch', '1.08')) || 1.08,
  rate: Number(store.get('rate', '0.94')) || 0.94,
  voiceName: store.get('voiceName', ''),
  voiceEngine: store.get('voiceEngine', 'system'),
  geminiVoice: store.get('geminiVoice', 'Puck'),
  idleMinutes: 5,
  idleEnabled: true,
  llmEnabled: store.get('llmEnabled', 'true') !== 'false',
  overlay: 'none',
  activeGame: 'none',
  lastPhrase: null,
  lastUserText: '',
  lastReplyText: ''
};

let started = false, socket, reconnectTimer, retry = 0, paired = false, code = '', joinedCode = store.get('code'), remoteReady = false;
let recognition, recognizing = false, micBlocked = false, micFailures = 0, micTimer, resumeAt = 0;
let speechGeneration = 0, speechTimer, idleTimer, wakeLock, lastActivity = Date.now(), speaking = false;
let listeningWanted = true, idlePhraseIndex = 0, jokeIdx = -1, roastIdx = -1;
let chatHistory = [];
let activeTab = isNativeApp ? 'drive' : 'face';
let ble = null;
let bleSpeedCap = 0.7;

const paths = {
  neutral: 'M430 375 Q500 400 570 375',
  happy: 'M410 365 Q500 465 590 365',
  angry: 'M440 410 Q500 370 560 410',
  sad: 'M425 415 Q500 340 575 415',
  smirk: 'M430 390 Q520 425 585 355',
  love: 'M420 365 Q500 445 580 365',
  surprised: 'M475 385 a25 35 0 1 0 50 0 a25 35 0 1 0 -50 0',
  sleepy: 'M465 395 L535 395',
  dizzy: 'M435 390 Q468 360 500 390 T565 390',
  thinking: 'M445 390 Q500 380 555 398'
};

const names = {
  hi: 'Welcome Hi', hello: 'Hello Human', howareyou: 'How are you?', name: 'Meet Rusty',
  love: 'Robot Hug', joke: 'Tell a Joke', bored: 'Play a Game', happy: 'Feeling Happy',
  sad: 'Cheer Up', angry: 'Deep Breath', thanks: 'Thank You', bye: 'Goodbye',
  morning: 'Good Morning', night: 'Good Night', dance: 'Dance Mode', wow: 'Whoa!',
  ready: 'Ready!', lonely: 'Company', xenith: 'About Xenith', instagram: 'Follow Insta QR',
  photo: 'Photo Pose', roast: 'Friendly Roast', play: 'Start Trivia'
};

const title = text => text[0].toUpperCase() + text.slice(1);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function describeVoiceSource(s = state) {
  if (s.voiceEngine === 'custom') return 'MY RECORDED VOICE (Offline · falls back to Device)';
  if (s.voiceEngine === 'gemini') return `GEMINI AI VOICE · ${s.geminiVoice || 'Puck'} (Online · falls back offline)`;
  return `DEVICE VOICE · ${s.voiceName || 'System Auto'} (100% Offline)`;
}
const brand = '<div class="brand"><span class="brand-mark" aria-hidden="true"></span>rusty 2.0<span class="eyebrow">xenith fest</span></div>';
const gear = '<svg viewBox="0 0 24 24"><path d="m9 3-.6 2.3-2 .9-2.1-.6-2 3.4L4 10.7v2.6l-1.7 1.7 2 3.4 2.1-.6 2 .9L9 21h4l.6-2.3 2-.9 2.1.6 2-3.4-1.7-1.7v-2.6l1.7-1.7-2-3.4-2.1.6-2-.9L13 3Z"/><circle cx="11" cy="12" r="3"/></svg>';
const closeSvg = '<svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>';

function getFestConfig() {
  const handle = store.get('instaHandle', DEFAULT_FEST.instagramHandle);
  const clean = handle.replace(/^@*/, '');
  return {
    ...DEFAULT_FEST,
    instagramHandle: clean ? `@${clean}` : DEFAULT_FEST.instagramHandle,
    instagramUrl: clean ? `https://instagram.com/${clean}` : DEFAULT_FEST.instagramUrl,
    customQrDataUrl: store.get('customQr', '')
  };
}

const settingFields = prefix => `
  <div class="field">
    <label class="volume-label" for="${prefix}volume">Voice volume <output id="${prefix}volumeValue">${Math.round(state.volume * 100)}%</output></label>
    <input id="${prefix}volume" type="range" min="0" max="1" step=".05" value="${state.volume}">
  </div>
  <label class="setting" for="${prefix}listening">Listen for voice<input id="${prefix}listening" type="checkbox" checked></label>
  <label class="setting" for="${prefix}llmEnabled">Gemini AI conversations<input id="${prefix}llmEnabled" type="checkbox" ${state.llmEnabled ? 'checked' : ''}></label>
  <label class="setting" for="${prefix}idleEnabled">Occasional idle chatter<input id="${prefix}idleEnabled" type="checkbox" checked></label>
  <label class="setting" for="${prefix}idleMinutes">Idle interval (min) <input id="${prefix}idleMinutes" aria-label="Idle interval in minutes" type="number" min="1" max="60" value="5"></label>
`;

// ============================================================================
// CONTROLLER MODE (/control) — 4-Tab Mobile Admin Center + BLE + Visitor DB
// ============================================================================
if (controller) {
  document.title = 'Rusty 2.0 — Admin';
  $('#app').innerHTML = `
    <div class="start-overlay" id="pinGate" ${adminUnlocked ? 'hidden' : ''}>
      <div class="welcome">
        ${brand}
        <h1>Enter Security Code</h1>
        <p>Enter PIN to unlock Bluetooth Drive, Face Control & Visitors.</p>
        <form id="pinForm" style="display:grid;gap:10px">
          <input id="pinInput" type="password" inputmode="numeric" maxlength="8" placeholder="PIN" autocomplete="off" style="text-align:center;font-size:1.3rem;letter-spacing:.35em" required>
          <button class="primary" type="submit">Unlock</button>
        </form>
        <p class="error" id="pinError" style="margin-top:8px"></p>
      </div>
    </div>
    <main class="remote">
      <header class="remote-header">
        ${brand}
        <div class="status-strip">
          <span class="pill" id="blePill"><i class="dot"></i>BT OFF</span>
          <span class="pill" id="connection"><i class="dot"></i>CONNECTING</span>
          <button class="small-btn" id="lockAdminBtn">Lock</button>
          ${isNativeApp ? '<button class="small-btn" id="switchRoleBtn">Face Mode</button>' : ''}
        </div>
      </header>

      <!-- TAB 1: DRIVE (OFFLINE BLUETOOTH SERIAL / BLE) -->
      <div id="tab-drive" class="tab-panel" hidden>
        <section class="card">
          <div class="section-title"><h2>Bluetooth Drive</h2><span class="eyebrow">OFFLINE SERIAL / BLE</span></div>
          <div class="button-row" style="margin-bottom:10px">
            <button id="bleConnectBtn" class="primary" style="flex:1">Auto-Connect ESP32</button>
            <button id="bleRefreshBtn">Paired List</button>
            <button id="bleDisconnectBtn" hidden>Disconnect</button>
          </div>
          <p class="help" id="bleStatusText">Direct offline Bluetooth link to ESP32 (Classic Serial SPP & BLE).</p>
          <div id="pairedDevicesList" style="margin-top:8px"></div>
          <div class="joystick-wrap">
            <div class="joystick-pad" id="joystickPad" aria-label="Robot drive joystick">
              <div class="joystick-knob" id="joystickKnob"></div>
            </div>
            <div class="help" id="driveReadout">L: 0 · R: 0</div>
          </div>
          <div class="field">
            <label for="btProtocol">Command Format</label>
            <select id="btProtocol">
              <option value="fblrs">F / B / L / R / S (Serial BT)</option>
              <option value="diff">D:left,right (PWM)</option>
            </select>
          </div>
          <div class="field">
            <label class="volume-label" for="speedCap">Speed limit <output id="speedCapVal">70%</output></label>
            <input id="speedCap" type="range" min="0.25" max="1" step="0.05" value="0.7">
          </div>
          <div class="button-row" style="margin:10px 0">
            <button class="ble-gesture" data-gesture="wave" style="flex:1">Wave</button>
            <button class="ble-gesture" data-gesture="celebrate" style="flex:1">Celebrate</button>
            <button class="ble-gesture" data-gesture="shrug" style="flex:1">Shrug</button>
          </div>
          <div class="button-row" style="margin-bottom:12px">
            <button class="ble-mode" data-mode="remote" style="flex:1">Remote</button>
            <button class="ble-mode" data-mode="wander" style="flex:1">Wander</button>
            <button class="ble-mode" data-mode="idle" style="flex:1">Idle</button>
          </div>
          <button id="estopBtn" class="estop-btn">STOP</button>
        </section>
        <section class="card">
          <div class="section-title"><h2>Serial Terminal Send</h2><span class="eyebrow">TEST RAW</span></div>
          <form id="rawSerialForm" class="pair-form">
            <input id="rawSerialInput" type="text" placeholder="e.g. F, S, W, 1" style="text-transform:none;letter-spacing:0" required>
            <button class="primary" type="submit">Send</button>
          </form>
          <p class="help" id="serialRxLog">Incoming ESP32 serial: none</p>
        </section>
        <section class="card">
          <div class="section-title"><h2>Bluetooth Settings</h2><span class="eyebrow">ESP32</span></div>
          <div class="field"><label for="blePrefix">Device Name Filter</label><input id="blePrefix" type="text" placeholder="Rusty"></div>
          <div class="field"><label for="bleService">BLE Service UUID (if using BLE)</label><input id="bleService" type="text"></div>
          <div class="field"><label for="bleTx">BLE Write (TX) UUID</label><input id="bleTx" type="text"></div>
          <button id="saveBleCfg" style="width:100%">Save Config</button>
        </section>
      </div>

      <!-- TAB 2: FACE & TALK -->
      <div id="tab-face" class="tab-panel">
        <section class="card pair-card">
          <div class="section-title"><h2>Pair Face</h2><span class="eyebrow">LINK</span></div>
          <form id="joinForm">
            <div class="pair-form">
              <input id="pairCode" type="text" maxlength="12" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="CODE" required>
              <button class="primary" type="submit">Connect</button>
            </div>
          </form>
          <p class="help" id="pairHelp">Double-tap the iPad face to view its pairing code.</p>
          <p class="error" id="remoteError" role="alert"></p>
          <div class="status-box">
            <span id="preview" class="mini-face neutral" aria-hidden="true"></span>
            <div class="status-copy">
              <strong id="robotStatus">Not connected</strong>
              <span id="lastPhrase">Idle</span>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="section-title"><h2>Speak</h2><span class="eyebrow">MANUAL</span></div>
          <form id="customSpeakForm" style="display:grid;gap:8px">
            <input id="customSpeakInput" type="text" maxlength="380" placeholder="Type message for Rusty to speak…">
            <div class="row">
              <select id="customSpeakEmotion" style="flex:1">
                ${EMOTIONS.map(e => `<option value="${e}">${title(e)}</option>`).join('')}
              </select>
              <button class="primary" type="submit">Speak</button>
            </div>
          </form>
          <div class="status-box" style="margin-top:10px">
            <div class="status-copy">
              <strong>Transcript</strong>
              <span id="liveChatFeed">No messages yet.</span>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="section-title"><h2>Expressions</h2><span class="eyebrow">10</span></div>
          <div class="expression-grid">
            ${EMOTIONS.map(e => `<button class="emotion-button" data-emotion="${e}" aria-pressed="${e === 'neutral'}"><span class="mini-face ${e}" aria-hidden="true"></span>${title(e)}</button>`).join('')}
          </div>
        </section>

        <section class="card">
          <div class="section-title"><h2>Phrases</h2><span class="eyebrow">PRESETS</span></div>
          <div class="phrase-grid">
            ${PHRASES.map(p => `<button class="phrase-button" data-phrase="${p.id}" title="${esc(p.text)}"><span>${names[p.id] || p.id}</span></button>`).join('')}
          </div>
          <p id="commandNote" class="live-note" role="status"></p>
        </section>

        <section class="card">
          <div class="section-title"><h2>Voice Source</h2><button class="small-btn primary" id="remoteTestVoice">Test Voice</button></div>
          <div class="status-box" style="margin-top:0;margin-bottom:12px">
            <div class="status-copy">
              <strong>ACTIVE VOICE SOURCE</strong>
              <span id="remoteVoiceBanner">${esc(describeVoiceSource())}</span>
            </div>
          </div>
          <div class="button-row" style="margin-bottom:12px">
            <button class="remote-engine-btn ${state.voiceEngine === 'system' ? 'primary' : ''}" data-r-engine="system" style="flex:1">Device (Offline)</button>
            <button class="remote-engine-btn ${state.voiceEngine === 'custom' ? 'primary' : ''}" data-r-engine="custom" style="flex:1">My Voice (Offline)</button>
            <button class="remote-engine-btn ${state.voiceEngine === 'gemini' ? 'primary' : ''}" data-r-engine="gemini" style="flex:1">Gemini AI (Online)</button>
          </div>
          <div id="remoteGeminiPicker" class="field" ${state.voiceEngine !== 'gemini' ? 'hidden' : ''}>
            <label>Gemini AI Voice</label>
            <div class="button-row">
              ${GEMINI_VOICES.map(v => `<button type="button" class="small-btn remote-gvoice-btn ${state.geminiVoice === v ? 'primary' : ''}" data-r-gvoice="${v}">${v}</button>`).join('')}
            </div>
          </div>
          <div id="remoteSystemPitchBox" ${state.voiceEngine !== 'system' ? 'hidden' : ''}>
            <div class="field">
              <label class="volume-label" for="remotePitch">Pitch <output id="remotePitchVal">1.08</output></label>
              <input id="remotePitch" type="range" min="0.5" max="1.8" step="0.04" value="1.08">
            </div>
            <div class="field">
              <label class="volume-label" for="remoteRate">Speed <output id="remoteRateVal">0.94</output></label>
              <input id="remoteRate" type="range" min="0.6" max="1.5" step="0.04" value="0.94">
            </div>
          </div>
          ${settingFields('remote')}
          <button class="stop" id="stop">Stop Speaking</button>
        </section>
      </div>

      <!-- TAB 3: GAMES & PR -->
      <div id="tab-pr" class="tab-panel" hidden>
        <section class="card">
          <div class="section-title"><h2>Screen Overlays</h2><span class="eyebrow">PR</span></div>
          <div class="stage-grid">
            <button class="primary" data-overlay="qr">Instagram QR</button>
            <button data-overlay="photo">Photo Pose (3-2-1)</button>
            <button data-overlay="schedule">Fest Schedule</button>
            <button data-overlay="none">Clear Screen</button>
          </div>
        </section>
        <section class="card">
          <div class="section-title"><h2>Games & Jokes</h2><span class="eyebrow">OFFLINE</span></div>
          <div class="stage-grid">
            <button data-game="trivia">Trivia</button>
            <button data-game="rps">Rock Paper Scissors</button>
            <button data-game="reaction">Reaction Tap</button>
            <button data-game="wheel">Spin Wheel</button>
            <button id="randomJokeBtn">Random Joke</button>
            <button id="randomRoastBtn">Friendly Roast</button>
            <button data-game="none">Close Game</button>
          </div>
        </section>
        <section class="card">
          <div class="section-title"><h2>Visitor Shoutout</h2><span class="eyebrow">NAME</span></div>
          <form id="shoutoutForm" class="pair-form">
            <input id="shoutoutName" type="text" placeholder="Visitor name" style="text-transform:none;letter-spacing:0" required>
            <button class="primary" type="submit">Shoutout</button>
          </form>
        </section>
      </div>

      <!-- TAB 4: VISITORS DB -->
      <div id="tab-visitors" class="tab-panel" hidden>
        <div class="stats-grid">
          <div class="stat-box"><div class="stat-num" id="statTotal">0</div><div class="stat-lbl">Visitors</div></div>
          <div class="stat-box"><div class="stat-num" id="statFollowers">0</div><div class="stat-lbl">Follows</div></div>
          <div class="stat-box"><div class="stat-num" id="statTopScore">0</div><div class="stat-lbl">Top Score</div></div>
        </div>
        <section class="card">
          <div class="section-title"><h2>Log Visitor</h2><span class="eyebrow">LOCAL DB</span></div>
          <form id="visitorForm" style="display:grid;gap:8px">
            <input id="vName" type="text" placeholder="Name *" required>
            <div class="row">
              <input id="vCollege" type="text" placeholder="College / Dept">
              <input id="vInsta" type="text" placeholder="@instagram">
            </div>
            <div class="row">
              <input id="vScore" type="number" placeholder="Score (opt)" style="max-width:140px">
              <label class="setting" style="margin:0;flex:1" for="vFollowed">Followed Insta<input id="vFollowed" type="checkbox"></label>
            </div>
            <input id="vNotes" type="text" placeholder="Notes">
            <button class="primary" type="submit">Save Visitor</button>
          </form>
        </section>
        <section class="card">
          <div class="section-title">
            <h2>Visitor Log</h2>
            <button id="exportCsvBtn" class="small-btn primary">Export CSV</button>
          </div>
          <input id="visitorSearch" type="text" placeholder="Search…">
          <div id="visitorList" style="margin-top:8px"></div>
        </section>
      </div>
    </main>

    <nav class="tab-bar" aria-label="Admin sections">
      <button class="tab-btn" data-tab="drive">Drive</button>
      <button class="tab-btn active" data-tab="face">Face</button>
      <button class="tab-btn" data-tab="pr">Games / PR</button>
      <button class="tab-btn" data-tab="visitors">Visitors</button>
    </nav>
  `;

  // Tab switching
  const switchTab = tab => {
    activeTab = tab;
    document.querySelectorAll('.tab-panel').forEach(p => { p.hidden = p.id !== `tab-${tab}`; });
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  };
  document.querySelectorAll('.tab-btn').forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });
  switchTab(activeTab);
  if ($('#switchRoleBtn')) {
    $('#switchRoleBtn').onclick = () => { localStorage.setItem('rusty-native-role', 'face'); location.reload(); };
  }

  // Security PIN gate (2580)
  $('#pinForm').addEventListener('submit', e => {
    e.preventDefault();
    if ($('#pinInput').value.trim() === ADMIN_PIN) {
      adminUnlocked = true;
      try { sessionStorage.setItem('rusty-pin-ok', '1'); } catch { }
      $('#pinGate').hidden = true;
      $('#pinError').textContent = '';
      $('#pinInput').value = '';
      ble?.autoDetect();
    } else {
      $('#pinError').textContent = 'Wrong security code.';
      $('#pinInput').value = '';
    }
  });
  $('#lockAdminBtn').onclick = () => {
    adminUnlocked = false;
    try { sessionStorage.removeItem('rusty-pin-ok'); } catch { }
    ble?.disconnect();
    $('#pinGate').hidden = false;
    $('#pinInput').focus();
  };

  // Pairing (defaults to fixed security code 2580)
  $('#pairCode').value = new URLSearchParams(location.search).get('code') || joinedCode || ADMIN_PIN;
  joinedCode = $('#pairCode').value.trim().toUpperCase();
  store.set('code', joinedCode);
  $('#joinForm').addEventListener('submit', event => {
    event.preventDefault();
    const nextCode = $('#pairCode').value.trim().toUpperCase();
    if (paired && nextCode === joinedCode) { $('#pairHelp').textContent = 'Already connected to Rusty.'; return; }
    const switchRobot = paired;
    joinedCode = nextCode; store.set('code', joinedCode); paired = false; remoteReady = false; $('#remoteError').textContent = '';
    if (switchRobot) { socket.close(); $('#pairHelp').textContent = 'Switching robots…'; return; }
    if (!send({ type: 'join', code: joinedCode })) $('#remoteError').textContent = 'Relay unavailable. Check your connection and try again.';
    else $('#pairHelp').textContent = 'Connecting to Rusty…';
  });

  // Face & Talk controls
  document.querySelectorAll('[data-emotion]').forEach(b => { b.onclick = () => command({ action: 'emotion', emotion: b.dataset.emotion }); });
  document.querySelectorAll('[data-phrase]').forEach(b => { b.onclick = () => command({ action: 'say', phraseId: b.dataset.phrase }); });
  $('#stop').onclick = () => { stopActiveAudio(); command({ action: 'stop' }); };
  bindSettings('remote', command);

  $('#customSpeakForm').addEventListener('submit', e => {
    e.preventDefault();
    const text = $('#customSpeakInput').value.trim();
    if (!text) return;
    const emotion = $('#customSpeakEmotion').value;
    command({ action: 'speak', text, emotion });
    $('#customSpeakInput').value = '';
  });

  // 1-Tap Voice Switcher sync from /admin
  function syncRemoteVoiceUI() {
    if ($('#remoteVoiceBanner')) $('#remoteVoiceBanner').textContent = describeVoiceSource();
    document.querySelectorAll('.remote-engine-btn').forEach(b => b.classList.toggle('primary', b.dataset.rEngine === state.voiceEngine));
    document.querySelectorAll('.remote-gvoice-btn').forEach(b => b.classList.toggle('primary', b.dataset.rGvoice === state.geminiVoice));
    if ($('#remoteGeminiPicker')) $('#remoteGeminiPicker').hidden = state.voiceEngine !== 'gemini';
    if ($('#remoteSystemPitchBox')) $('#remoteSystemPitchBox').hidden = state.voiceEngine !== 'system';
  }
  document.querySelectorAll('.remote-engine-btn').forEach(b => {
    b.onclick = () => {
      state.voiceEngine = b.dataset.rEngine;
      syncRemoteVoiceUI();
      command({ action: 'voice', voiceEngine: state.voiceEngine });
    };
  });
  document.querySelectorAll('.remote-gvoice-btn').forEach(b => {
    b.onclick = () => {
      state.geminiVoice = b.dataset.rGvoice;
      syncRemoteVoiceUI();
      command({ action: 'voice', geminiVoice: state.geminiVoice });
    };
  });
  $('#remoteTestVoice').onclick = () => command({ action: 'speak', text: 'Hey! Testing Rusty voice right now.', emotion: 'happy' });
  $('#remotePitch').oninput = () => {
    const val = Number($('#remotePitch').value);
    $('#remotePitchVal').textContent = val.toFixed(2);
    command({ action: 'voice', pitch: val });
  };
  $('#remoteRate').oninput = () => {
    const val = Number($('#remoteRate').value);
    $('#remoteRateVal').textContent = val.toFixed(2);
    command({ action: 'voice', rate: val });
  };

  // PR & Games triggers
  document.querySelectorAll('[data-overlay]').forEach(b => {
    b.onclick = () => command({ action: 'overlay', overlay: b.dataset.overlay });
  });
  document.querySelectorAll('[data-game]').forEach(b => {
    b.onclick = () => command({ action: 'game', game: b.dataset.game });
  });
  $('#randomJokeBtn').onclick = () => {
    const pick = randomItem(JOKES, jokeIdx); jokeIdx = pick.index;
    command({ action: 'speak', text: pick.item, emotion: 'smirk' });
  };
  $('#randomRoastBtn').onclick = () => {
    const pick = randomItem(ROASTS, roastIdx); roastIdx = pick.index;
    command({ action: 'speak', text: pick.item, emotion: 'smirk' });
  };
  const doShoutout = name => {
    const clean = name.trim();
    if (!clean) return;
    ble?.sendGesture('celebrate');
    command({
      action: 'speak',
      text: `Huge shoutout to ${clean} for hanging out with Rusty and following Xenith on Instagram!`,
      emotion: 'love',
      overlay: 'qr'
    });
  };
  $('#shoutoutForm').addEventListener('submit', e => {
    e.preventDefault();
    doShoutout($('#shoutoutName').value);
    $('#shoutoutName').value = '';
  });

  // BLE ESP32 Controller
  ble = createBleController({
    onStatus: s => {
      $('#bleStatusText').textContent = s.message;
      $('#blePill').classList.toggle('online', Boolean(s.connected));
      $('#blePill').innerHTML = `<i class="dot"></i>${s.connected ? 'BT ON' : 'BT OFF'}`;
      $('#bleConnectBtn').hidden = Boolean(s.connected);
      $('#bleDisconnectBtn').hidden = !s.connected;
    },
    onTelemetry: t => {
      if (t.battV) $('#bleStatusText').textContent = `ESP32 Connected · Battery ${t.battV}V`;
      if (t.raw && $('#serialRxLog')) $('#serialRxLog').textContent = `ESP32: ${t.raw}`;
    },
    onPairedList: (devices, activeAddr) => {
      const box = $('#pairedDevicesList');
      if (!box) return;
      if (!devices.length) { box.innerHTML = ''; return; }
      box.innerHTML = devices.map(d => `
        <div class="visitor-row" style="margin-top:6px">
          <div>
            <strong>${esc(d.name)}</strong>
            <div class="visitor-meta">${esc(d.address)}</div>
          </div>
          <button class="small-btn ${d.address === activeAddr ? 'primary' : ''}" data-bt-addr="${esc(d.address)}" data-bt-name="${esc(d.name)}">${d.address === activeAddr ? 'Connected' : 'Connect'}</button>
        </div>`).join('');
      box.querySelectorAll('[data-bt-addr]').forEach(btn => {
        btn.onclick = () => ble.connectClassicAddress(btn.dataset.btAddr, btn.dataset.btName);
      });
    }
  });
  if (adminUnlocked) ble.autoDetect();
  const cfg = ble.getConfig();
  $('#blePrefix').value = cfg.devicePrefix;
  $('#bleService').value = cfg.serviceUuid;
  $('#bleTx').value = cfg.txCharUuid;
  $('#btProtocol').value = cfg.protocol || 'fblrs';
  $('#btProtocol').onchange = () => ble.saveConfig({ protocol: $('#btProtocol').value });
  $('#bleRefreshBtn').onclick = () => ble.listPairedDevices();
  $('#rawSerialForm').addEventListener('submit', e => {
    e.preventDefault();
    const txt = $('#rawSerialInput').value;
    if (!txt) return;
    ble.writeRaw(`${txt}\n`, true);
    $('#rawSerialInput').value = '';
  });
  $('#saveBleCfg').onclick = () => {
    ble.saveConfig({
      devicePrefix: $('#blePrefix').value.trim(),
      serviceUuid: $('#bleService').value.trim(),
      txCharUuid: $('#bleTx').value.trim()
    });
    $('#bleStatusText').textContent = 'BLE config saved locally.';
  };
  $('#bleConnectBtn').onclick = () => ble.connect();
  $('#bleDisconnectBtn').onclick = () => ble.disconnect();
  $('#speedCap').oninput = () => {
    bleSpeedCap = Number($('#speedCap').value);
    $('#speedCapVal').textContent = `${Math.round(bleSpeedCap * 100)}%`;
  };
  document.querySelectorAll('.ble-gesture').forEach(b => {
    b.onclick = () => { ble.sendGesture(b.dataset.gesture); command({ action: 'gesture', gesture: b.dataset.gesture }); };
  });
  document.querySelectorAll('.ble-mode').forEach(b => {
    b.onclick = () => ble.sendMode(b.dataset.mode);
  });
  $('#estopBtn').onclick = () => { ble.emergencyStop(); $('#driveReadout').textContent = 'STOPPED (0 · 0)'; };

  // Touch Virtual Joystick + Keyboard WASD
  const pad = $('#joystickPad'), knob = $('#joystickKnob');
  let dragging = false;
  const updateJoy = (clientX, clientY) => {
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const maxR = rect.width / 2 - 34;
    let dx = clientX - cx, dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const x = +(dx / maxR).toFixed(2);
    const y = +(-dy / maxR).toFixed(2);
    ble.sendDrive(x, y, bleSpeedCap);
    $('#driveReadout').textContent = `Turn: ${x} · Drive: ${y}`;
  };
  const resetJoy = () => {
    dragging = false;
    knob.style.transform = 'translate(0, 0)';
    ble.sendDrive(0, 0, bleSpeedCap);
    $('#driveReadout').textContent = 'L: 0 · R: 0';
  };
  pad.addEventListener('pointerdown', e => { dragging = true; pad.setPointerCapture(e.pointerId); updateJoy(e.clientX, e.clientY); });
  pad.addEventListener('pointermove', e => { if (dragging) updateJoy(e.clientX, e.clientY); });
  pad.addEventListener('pointerup', resetJoy);
  pad.addEventListener('pointercancel', resetJoy);

  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); ble.emergencyStop(); $('#driveReadout').textContent = 'STOPPED'; }
    if (activeTab !== 'drive') return;
    if (e.key === 'w' || e.key === 'ArrowUp') ble.sendDrive(0, 1, bleSpeedCap);
    if (e.key === 's' || e.key === 'ArrowDown') ble.sendDrive(0, -1, bleSpeedCap);
    if (e.key === 'a' || e.key === 'ArrowLeft') ble.sendDrive(-0.8, 0, bleSpeedCap);
    if (e.key === 'd' || e.key === 'ArrowRight') ble.sendDrive(0.8, 0, bleSpeedCap);
  });
  document.addEventListener('keyup', e => {
    if (activeTab === 'drive' && ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      ble.sendDrive(0, 0, bleSpeedCap);
    }
  });

  // Visitors Offline DB UI
  function renderVisitors() {
    const query = ($('#visitorSearch').value || '').trim().toLowerCase();
    const all = loadVisitors();
    const stats = getVisitorStats(all);
    $('#statTotal').textContent = stats.total;
    $('#statFollowers').textContent = stats.followers;
    $('#statTopScore').textContent = stats.topScore;
    const filtered = query
      ? all.filter(v => `${v.name} ${v.college} ${v.instagram} ${v.notes}`.toLowerCase().includes(query))
      : all;
    $('#visitorList').innerHTML = filtered.length
      ? filtered.map(v => `
          <div class="visitor-row">
            <div>
              <strong>${esc(v.name)}</strong> ${v.followed ? '<span class="pill online" style="padding:2px 7px;font-size:.65rem">Followed ✓</span>' : ''}
              <div class="visitor-meta">${[v.college, v.instagram, v.gameScore !== null ? `Score: ${v.gameScore}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
              ${v.notes ? `<div class="visitor-meta">${esc(v.notes)}</div>` : ''}
            </div>
            <div class="visitor-actions">
              <button class="small-btn" data-toggle-follow="${v.id}" title="Toggle Instagram follow">${v.followed ? 'Followed' : '+IG'}</button>
              <button class="small-btn primary" data-shout="${esc(v.name)}" title="Shoutout on Rusty">Shout</button>
              <button class="small-btn danger" data-del-visitor="${v.id}" title="Delete">X</button>
            </div>
          </div>`).join('')
      : '<p class="help">No visitors logged yet. Add your first Xenith visitor above!</p>';

    document.querySelectorAll('[data-toggle-follow]').forEach(b => {
      b.onclick = () => { toggleFollowed(b.dataset.toggleFollow); renderVisitors(); };
    });
    document.querySelectorAll('[data-shout]').forEach(b => {
      b.onclick = () => doShoutout(b.dataset.shout);
    });
    document.querySelectorAll('[data-del-visitor]').forEach(b => {
      b.onclick = () => { deleteVisitor(b.dataset.delVisitor); renderVisitors(); };
    });
  }
  $('#visitorForm').addEventListener('submit', e => {
    e.preventDefault();
    const added = addVisitor({
      name: $('#vName').value,
      college: $('#vCollege').value,
      instagram: $('#vInsta').value,
      followed: $('#vFollowed').checked,
      gameScore: $('#vScore').value,
      notes: $('#vNotes').value
    });
    if (added) {
      $('#visitorForm').reset();
      renderVisitors();
    }
  });
  $('#visitorSearch').oninput = renderVisitors;
  $('#exportCsvBtn').onclick = () => exportVisitorsCSV();
  window._refreshVisitors = renderVisitors;
  renderVisitors();
}

// ============================================================================
// ROBOT FACE MODE (/) — iPad Face + Gemini + Voice Studio + PR + Mini-Games
// ============================================================================
else {
  document.title = 'Rusty 2.0 — Xenith Fest Robot';
  $('#app').innerHTML = `
    <main class="robot" id="robotRoot">
      <div class="face" id="face" data-emotion="neutral" role="img" aria-label="Rusty 2.0, Xenith mascot robot with a neutral expression">
        <svg class="face-art" viewBox="0 0 1000 540" aria-hidden="true">
          <g class="eyes">
            <g class="eye-normal">
              <rect class="eye eye-left" x="205" y="100" width="160" height="220" rx="65"/>
              <rect class="eye eye-right" x="635" y="100" width="160" height="220" rx="65"/>
            </g>
            <g class="eye-happy"><path d="M215 230 Q285 110 355 230 M645 230 Q715 110 785 230"/></g>
            <g class="eye-sleepy"><path d="M215 230 Q285 265 355 230 M645 230 Q715 265 785 230"/></g>
            <g class="eye-love"><path d="M285 295 200 195 C155 130 230 90 285 150 C340 90 415 130 370 195Z M715 295 630 195 C585 130 660 90 715 150 C770 90 845 130 800 195Z"/></g>
            <g class="eye-dizzy">
              <circle cx="285" cy="210" r="62" stroke-dasharray="140 50"/>
              <circle cx="715" cy="210" r="62" stroke-dasharray="140 50"/>
            </g>
          </g>
          <g class="think-dots" fill="currentColor">
            <circle cx="810" cy="85" r="10"/><circle cx="845" cy="70" r="14"/><circle cx="888" cy="52" r="18"/>
          </g>
          <path class="tear" d="M790 290 Q760 330 790 337 Q820 330 790 290Z"/>
          <path class="mouth" id="mouth" d="${paths.neutral}"/>
        </svg>
      </div>

      <section class="face-stage hidden" id="faceStage"></section>
      <div class="photo-frame hidden" id="photoFrame">
        <span class="photo-badge">#XENITHFEST · #RUSTY2</span>
        <div class="photo-count" id="photoCount"></div>
        <span class="photo-badge" style="align-self:flex-end" id="photoHandle">@xenith.xaviers</span>
      </div>
      <span id="faceStatus" hidden></span>
      <button id="openSettings" hidden aria-label="Open robot settings"></button>
    </main>

    <aside class="drawer" id="settings" hidden aria-label="Robot settings">
      <div class="row"><h2>Rusty 2.0 Settings</h2><button class="icon-btn" id="closeSettings" aria-label="Close settings">${closeSvg}</button></div>

      <section>
        <span class="eyebrow">PAIR ADMIN PANEL</span>
        <div class="code" id="pairingCode">— — —</div>
        <p class="help" id="relayStatus">Connecting to relay… The face works 100% offline.</p>
        <a id="controlLink" href="/admin" target="_blank" rel="noopener">Open /admin panel ↗</a>
        ${isNativeApp ? '<button id="switchToAdminBtn" style="width:100%;margin-top:8px">Switch Device to Admin Mode</button>' : ''}
        <p class="help" style="margin-top:6px">Admin URL: <span id="controlAddress"></span></p>
      </section>

      <section>
        <div class="row" style="margin-bottom:10px">
          <h2 style="margin:0">Voice Source</h2>
          <button class="small-btn primary" id="localTestVoice">Test Voice</button>
        </div>
        <div class="status-box" style="margin-top:0;margin-bottom:10px">
          <div class="status-copy">
            <strong>ACTIVE VOICE SOURCE</strong>
            <span id="localVoiceBanner">${esc(describeVoiceSource())}</span>
            <span id="lastVoiceUsed" class="help" style="display:block;margin-top:2px"></span>
          </div>
        </div>
        <div class="button-row" style="margin-bottom:10px">
          <button type="button" class="local-engine-btn ${state.voiceEngine === 'system' ? 'primary' : ''}" data-l-engine="system" style="flex:1">Device (Offline)</button>
          <button type="button" class="local-engine-btn ${state.voiceEngine === 'custom' ? 'primary' : ''}" data-l-engine="custom" style="flex:1">My Voice (Offline)</button>
          <button type="button" class="local-engine-btn ${state.voiceEngine === 'gemini' ? 'primary' : ''}" data-l-engine="gemini" style="flex:1">Gemini AI</button>
        </div>
        <div class="field" id="localSystemVoiceBox" ${state.voiceEngine !== 'system' ? 'hidden' : ''}>
          <label for="localVoiceSelect">Device Voice (Built-in on iPad/Phone)</label>
          <select id="localVoiceSelect"><option value="">Auto (Recommended)</option></select>
          <div class="field">
            <label class="volume-label" for="localPitch">Pitch <output id="localPitchVal">${state.pitch.toFixed(2)}</output></label>
            <input id="localPitch" type="range" min="0.5" max="1.8" step="0.04" value="${state.pitch}">
          </div>
          <div class="field">
            <label class="volume-label" for="localRate">Speed <output id="localRateVal">${state.rate.toFixed(2)}</output></label>
            <input id="localRate" type="range" min="0.6" max="1.5" step="0.04" value="${state.rate}">
          </div>
        </div>
        <div class="field" id="localGeminiVoiceBox" ${state.voiceEngine !== 'gemini' ? 'hidden' : ''}>
          <label>Gemini AI Voice (Online)</label>
          <div class="button-row">
            ${GEMINI_VOICES.map(v => `<button type="button" class="small-btn local-gvoice-btn ${state.geminiVoice === v ? 'primary' : ''}" data-l-gvoice="${v}">${v}</button>`).join('')}
          </div>
        </div>
        <div class="field" id="localCustomVoiceBox" ${state.voiceEngine !== 'custom' ? 'hidden' : ''} style="margin-top:8px">
          <label for="recordPhraseSelect">Record or Upload Your Own Voice (100% Offline)</label>
          <select id="recordPhraseSelect">
            ${PHRASES.map(p => `<option value="${p.id}">${names[p.id] || p.id}</option>`).join('')}
          </select>
          <div class="button-row" style="margin-top:6px">
            <button id="recordClipBtn" class="primary" style="flex:1">Record (4s)</button>
            <label style="flex:1;display:grid"><input id="uploadClipInput" type="file" accept="audio/*" hidden><span class="button-row" style="width:100%"><button type="button" id="uploadClipBtn" style="width:100%">Upload Audio</button></span></label>
          </div>
          <p class="help" id="customClipStatus"></p>
          <div id="customClipList"></div>
        </div>
      </section>

      <section>
        <h2>Fest PR</h2>
        <div class="field">
          <label for="instaHandleInput">Fest Instagram Handle</label>
          <input id="instaHandleInput" type="text" value="${esc(getFestConfig().instagramHandle)}">
        </div>
        <div class="field">
          <label for="qrUploadInput">Upload Offline Instagram QR Image (optional)</label>
          <input id="qrUploadInput" type="file" accept="image/*">
        </div>
        <button id="saveFestBtn" class="primary" style="width:100%">Save PR Settings</button>
      </section>

      <section>
        <h2>Microphone & Preferences</h2>
        <p class="help" id="micStatus" role="status">Tap Start robot to enable voice.</p>
        <p class="help" id="micEvent" role="status">Microphone event: not started.</p>
        <p class="help" id="lastHeard" role="status">Last heard: nothing yet.</p>
        <button id="retryMic" style="margin-top:8px">Restart microphone</button>
        ${settingFields('local')}
        <div class="button-row">
          <button id="stop">Stop speaking</button>
          <button id="fullscreen">Enter fullscreen</button>
        </div>
        <p id="wakeStatus" class="help" style="margin-top:10px"></p>
      </section>

      <section>
        <h2>Quick Test Phrase</h2>
        <select id="demoPhrase">${PHRASES.map(p => `<option value="${p.id}">${names[p.id] || p.id}</option>`).join('')}</select>
        <button id="demoSpeak" class="primary" style="width:100%;margin-top:8px">Say it</button>
      </section>
    </aside>

    <div class="start-overlay" id="onboarding">
      <div class="welcome">
        <h1>Hey! I'm Rusty</h1>
        <p>Your friendly fest robot with Gemini conversations, custom voices, mini-games, and offline Bluetooth control.</p>
        <button class="primary" id="start">Start robot</button>
        <div class="help">Tap once to unlock audio & microphone on iPad.</div>
      </div>
    </div>
  `;

  $('#controlAddress').textContent = `${location.origin}/admin`;
  const openSettings = () => { $('#settings').hidden = false; $('#closeSettings').focus(); refreshVoiceLists(); };
  $('#openSettings').onclick = openSettings;
  $('#closeSettings').onclick = () => { $('#settings').hidden = true; };
  if ($('#switchToAdminBtn')) {
    $('#switchToAdminBtn').onclick = () => { localStorage.setItem('rusty-native-role', 'admin'); location.reload(); };
  }

  let previousTap = 0;
  $('#face').addEventListener('pointerup', () => {
    activity();
    const now = Date.now();
    if (now - previousTap < 350) openSettings();
    previousTap = now;
  });
  $('#face').addEventListener('dblclick', openSettings);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') $('#settings').hidden = true;
    if ((e.key === 's' || e.key === 'S') && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) openSettings();
  });

  $('#start').onclick = () => {
    started = true;
    $('#onboarding').hidden = true;
    state.status = 'Starting microphone';
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch { }
    }
    refreshVoiceLists();
    startListening();
    requestWake();
    activity();
  };
  $('#stop').onclick = stopSpeech;
  $('#demoSpeak').onclick = () => {
    if (!started) { $('#micStatus').textContent = 'Tap Start robot first to enable sound.'; return; }
    const p = PHRASES.find(x => x.id === $('#demoPhrase').value);
    if (p) speakText(p.text, { emotion: p.emotion, phraseId: p.id, overlay: p.overlay, game: p.game });
  };
  $('#retryMic').onclick = () => {
    if (!started) { started = true; $('#onboarding').hidden = true; }
    stopSpeech();
    if (recognition) {
      for (const ev of ['onstart', 'onend', 'onerror', 'onresult', 'onaudiostart', 'onspeechstart', 'onnomatch']) recognition[ev] = null;
      try { recognition.abort(); } catch { }
    }
    recognizing = false; micBlocked = false; micFailures = 0; listeningWanted = true;
    $('#locallistening').checked = true; resumeAt = 0; startListening();
  };
  $('#fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else $('#wakeStatus').textContent = 'In Safari, tap Share → Add to Home Screen for fullscreen.';
    } catch { $('#wakeStatus').textContent = 'Could not enter fullscreen.'; }
  };
  bindSettings('local', applyCommand);

  // Voice Studio bindings
  function syncLocalVoiceUI() {
    if ($('#localVoiceBanner')) $('#localVoiceBanner').textContent = describeVoiceSource();
    document.querySelectorAll('.local-engine-btn').forEach(b => b.classList.toggle('primary', b.dataset.lEngine === state.voiceEngine));
    document.querySelectorAll('.local-gvoice-btn').forEach(b => b.classList.toggle('primary', b.dataset.lGvoice === state.geminiVoice));
    if ($('#localSystemVoiceBox')) $('#localSystemVoiceBox').hidden = state.voiceEngine !== 'system';
    if ($('#localGeminiVoiceBox')) $('#localGeminiVoiceBox').hidden = state.voiceEngine !== 'gemini';
    if ($('#localCustomVoiceBox')) $('#localCustomVoiceBox').hidden = state.voiceEngine !== 'custom';
  }
  async function refreshVoiceLists() {
    const sel = $('#localVoiceSelect');
    const voices = listSystemVoices();
    sel.innerHTML = `<option value="">Auto (Recommended)</option>` +
      voices.map(v => `<option value="${esc(v.name)}" ${v.name === state.voiceName ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    syncLocalVoiceUI();

    const clips = await listCustomClips();
    $('#customClipList').innerHTML = clips.length
      ? clips.map(c => `<div class="row" style="margin-top:6px"><span class="help">${esc(names[c.id] || c.id)}</span><button class="small-btn danger" data-del-clip="${esc(c.id)}">Remove</button></div>`).join('')
      : '<p class="help">No custom recordings yet.</p>';
    document.querySelectorAll('[data-del-clip]').forEach(b => {
      b.onclick = async () => { await deleteCustomClip(b.dataset.delClip); refreshVoiceLists(); };
    });
  }
  if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = refreshVoiceLists;

  document.querySelectorAll('.local-engine-btn').forEach(b => {
    b.onclick = () => {
      state.voiceEngine = b.dataset.lEngine;
      store.set('voiceEngine', state.voiceEngine);
      syncLocalVoiceUI();
      publish();
    };
  });
  document.querySelectorAll('.local-gvoice-btn').forEach(b => {
    b.onclick = () => {
      state.geminiVoice = b.dataset.lGvoice;
      store.set('geminiVoice', state.geminiVoice);
      syncLocalVoiceUI();
      publish();
    };
  });
  $('#localVoiceSelect').onchange = () => { state.voiceName = $('#localVoiceSelect').value; store.set('voiceName', state.voiceName); syncLocalVoiceUI(); publish(); };
  $('#localTestVoice').onclick = () => {
    if (!started) { started = true; $('#onboarding').hidden = true; }
    speakText('Hey! Testing Rusty voice right now.', { emotion: 'happy' });
  };
  $('#localPitch').oninput = () => {
    state.pitch = Number($('#localPitch').value);
    $('#localPitchVal').textContent = state.pitch.toFixed(2);
    store.set('pitch', String(state.pitch)); publish();
  };
  $('#localRate').oninput = () => {
    state.rate = Number($('#localRate').value);
    $('#localRateVal').textContent = state.rate.toFixed(2);
    store.set('rate', String(state.rate)); publish();
  };

  $('#recordClipBtn').onclick = async () => {
    const phraseId = $('#recordPhraseSelect').value;
    $('#customClipStatus').textContent = 'Recording for 4 seconds… speak now!';
    $('#recordClipBtn').disabled = true;
    try {
      pauseListening();
      const blob = await recordVoiceClip(4000);
      await saveCustomClip(phraseId, blob, names[phraseId] || phraseId);
      state.voiceEngine = 'custom'; store.set('voiceEngine', 'custom');
      $('#customClipStatus').textContent = `Saved your voice for "${names[phraseId] || phraseId}"!`;
      refreshVoiceLists();
    } catch (err) {
      $('#customClipStatus').textContent = err?.message || 'Recording failed.';
    } finally {
      $('#recordClipBtn').disabled = false;
      if (started && listeningWanted) startListening();
    }
  };
  $('#uploadClipBtn').onclick = () => $('#uploadClipInput').click();
  $('#uploadClipInput').onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const phraseId = $('#recordPhraseSelect').value;
    await saveCustomClip(phraseId, file, file.name);
    state.voiceEngine = 'custom'; store.set('voiceEngine', 'custom');
    $('#customClipStatus').textContent = `Uploaded "${file.name}" for ${names[phraseId] || phraseId}!`;
    refreshVoiceLists();
  };

  // Gemini & Fest PR settings
  $('#qrUploadInput').onchange = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { store.set('customQr', String(reader.result || '')); };
    reader.readAsDataURL(file);
  };
  $('#saveFestBtn').onclick = () => {
    store.set('instaHandle', $('#instaHandleInput').value.trim());
    $('#customClipStatus').textContent = 'Saved PR settings.';
    if (state.overlay === 'qr') renderOverlay('qr');
  };
}

// ============================================================================
// OVERLAYS & INTERACTIVE MINI-GAMES ON IPAD FACE
// ============================================================================
function showCaption() {
  // Pure face screen: no text captions shown on the face
}

function setSplitMode(on) {
  if (controller) return;
  $('#robotRoot').classList.toggle('split-mode', on);
  $('#faceStage').classList.toggle('hidden', !on);
}

let selfieStream = null;
let selfieTimer = null;

function stopSelfieCamera() {
  clearInterval(selfieTimer);
  selfieTimer = null;
  if (selfieStream) {
    try { selfieStream.getTracks().forEach(t => t.stop()); } catch {}
    selfieStream = null;
  }
}

function drawRustyBadgeOnCanvas(ctx, w, h, fest) {
  const pad = Math.round(w * 0.025);
  const barH = Math.round(h * 0.16);
  const barY = h - barH;

  // Clean photo frame border
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(4, Math.round(w * 0.006));
  ctx.strokeRect(pad / 2, pad / 2, w - pad, h - pad);

  // Bottom monochrome stamp bar
  ctx.fillStyle = 'rgba(0, 0, 0, 0.84)';
  ctx.fillRect(0, barY, w, barH);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, barY, w, 2);

  // Cute small Rusty 2.0 robot head icon on bottom-left
  const rSize = Math.round(barH * 0.68);
  const rx = pad * 1.4;
  const ry = barY + Math.round((barH - rSize) / 2) + 4;
  // Antenna
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2, Math.round(rSize * 0.055));
  ctx.beginPath();
  ctx.moveTo(rx + rSize / 2, ry);
  ctx.lineTo(rx + rSize / 2, ry - rSize * 0.16);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(rx + rSize / 2, ry - rSize * 0.2, Math.max(3, rSize * 0.065), 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  // Rounded robot head
  const rad = Math.round(rSize * 0.22);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2.5, Math.round(rSize * 0.06));
  ctx.beginPath();
  ctx.roundRect(rx, ry, rSize, rSize * 0.82, rad);
  ctx.fill();
  ctx.stroke();
  // Happy arc eyes
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2.5, Math.round(rSize * 0.065));
  ctx.beginPath();
  ctx.arc(rx + rSize * 0.33, ry + rSize * 0.38, rSize * 0.1, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(rx + rSize * 0.67, ry + rSize * 0.38, rSize * 0.1, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  // Happy smile
  ctx.beginPath();
  ctx.arc(rx + rSize * 0.5, ry + rSize * 0.52, rSize * 0.14, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  // Text: RUSTY 2.0 + Xenith Instagram handle
  const tx = rx + rSize + Math.round(pad * 0.9);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(barH * 0.26)}px -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillText(`RUSTY 2.0  ·  ${fest.festName.toUpperCase()}`, tx, barY + barH * 0.36);
  ctx.fillStyle = '#d4d4d4';
  ctx.font = `600 ${Math.round(barH * 0.22)}px ui-monospace, Menlo, monospace`;
  ctx.fillText(`IG: ${fest.instagramHandle}   |   ${fest.collegeName}`, tx, barY + barH * 0.68);
}

async function startSelfieBooth(fest) {
  stopSelfieCamera();
  setSplitMode(true);
  setEmotion('love');
  $('#faceStage').innerHTML = `
    <div class="stage-head">
      <span class="eyebrow">RUSTY SELFIE BOOTH · ${esc(fest.instagramHandle)}</span>
      <button class="small-btn" id="closeStage">Close</button>
    </div>
    <div id="selfieWrap" style="position:relative;border-radius:8px;overflow:hidden;background:#000;border:1px solid #333">
      <video id="selfieVideo" autoplay playsinline muted style="width:100%;max-height:36dvh;object-fit:cover;transform:scaleX(-1);display:block"></video>
      <img id="selfiePreview" hidden style="width:100%;max-height:36dvh;object-fit:contain;display:block;background:#000" alt="Rusty selfie">
      <div id="selfieCounter" style="position:absolute;inset:0;display:grid;place-items:center;font-size:4.5rem;font-weight:800;color:#fff;text-shadow:0 2px 18px #000;pointer-events:none"></div>
    </div>
    <div class="button-row" id="selfieActions" style="margin-top:10px">
      <button class="primary" id="selfieSnapBtn" style="flex:1">Take Selfie (3-2-1)</button>
      <a id="selfieDownload" class="small-btn primary" hidden download="rusty-xenith-selfie.png" style="flex:1;display:grid;place-items:center;text-decoration:none;min-height:42px;border-radius:6px">Save Photo</a>
      <button id="selfieRetakeBtn" hidden style="flex:1">Retake</button>
    </div>
    <p class="help" id="selfieStatus" style="margin-top:6px"></p>`;
  $('#closeStage').onclick = () => renderOverlay('none');

  const video = $('#selfieVideo');
  const preview = $('#selfiePreview');
  const counter = $('#selfieCounter');
  const dlLink = $('#selfieDownload');
  const snapBtn = $('#selfieSnapBtn');
  const retakeBtn = $('#selfieRetakeBtn');

  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable in this browser.');
    selfieStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    video.srcObject = selfieStream;
    await video.play();
  } catch (err) {
    $('#selfieStatus').textContent = err?.message || 'Allow camera permission to take selfies.';
    return;
  }

  const runCountdown = () => {
    clearInterval(selfieTimer);
    preview.hidden = true;
    video.hidden = false;
    dlLink.hidden = true;
    retakeBtn.hidden = true;
    snapBtn.disabled = true;
    let count = 3;
    counter.textContent = String(count);
    speakText('Selfie time! Three, two, one, cheese!', { emotion: 'love' });
    selfieTimer = setInterval(() => {
      count--;
      if (count > 0) {
        counter.textContent = String(count);
      } else {
        clearInterval(selfieTimer);
        selfieTimer = null;
        counter.textContent = '';
        const flash = document.createElement('div');
        flash.className = 'photo-flash';
        document.body.appendChild(flash);
        setTimeout(() => flash.remove(), 500);

        const vw = video.videoWidth || 960;
        const vh = video.videoHeight || 540;
        const canvas = document.createElement('canvas');
        canvas.width = vw;
        canvas.height = vh;
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.translate(vw, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, vw, vh);
        ctx.restore();
        drawRustyBadgeOnCanvas(ctx, vw, vh, fest);

        const dataUrl = canvas.toDataURL('image/png');
        preview.src = dataUrl;
        preview.hidden = false;
        video.hidden = true;
        dlLink.href = dataUrl;
        dlLink.hidden = false;
        retakeBtn.hidden = false;
        snapBtn.hidden = true;
        snapBtn.disabled = false;
        $('#selfieStatus').textContent = `Captured with Rusty 2.0 & ${fest.instagramHandle}! Tap Save Photo.`;
      }
    }, 950);
  };

  snapBtn.onclick = runCountdown;
  retakeBtn.onclick = () => { snapBtn.hidden = false; runCountdown(); };
  runCountdown();
}

function renderOverlay(overlay) {
  if (controller || !OVERLAYS.includes(overlay)) return;
  stopSelfieCamera();
  state.overlay = overlay;
  if (overlay !== 'none') state.activeGame = 'none';
  $('#photoFrame').classList.add('hidden');

  if (overlay === 'none') {
    setSplitMode(false);
    $('#faceStage').innerHTML = '';
    publish();
    return;
  }

  const fest = getFestConfig();
  if (overlay === 'qr') {
    setEmotion('love');
    setSplitMode(true);
    const qrSrc = fest.customQrDataUrl ||
      `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(fest.instagramUrl)}`;
    $('#faceStage').innerHTML = `
      <div class="stage-head">
        <span class="eyebrow">FOLLOW XENITH FEST</span>
        <button class="small-btn" id="closeStage">Close</button>
      </div>
      <div class="qr-card">
        <div class="qr-box"><img src="${esc(qrSrc)}" alt="Instagram QR code for ${esc(fest.instagramHandle)}"></div>
        <div class="qr-copy">
          <div class="qr-handle">${esc(fest.instagramHandle)}</div>
          <p class="help">Scan to follow ${esc(fest.festName)} on Instagram, then show our volunteer for a live shoutout from Rusty!</p>
        </div>
      </div>`;
    $('#closeStage').onclick = () => renderOverlay('none');
  } else if (overlay === 'schedule') {
    setEmotion('happy');
    setSplitMode(true);
    $('#faceStage').innerHTML = `
      <div class="stage-head">
        <span class="eyebrow">${esc(fest.festName)} SCHEDULE</span>
        <button class="small-btn" id="closeStage">Close</button>
      </div>
      <div style="display:grid;gap:8px">
        ${fest.schedule.map(item => `<div class="visitor-row" style="margin:0"><span>${esc(item)}</span></div>`).join('')}
      </div>`;
    $('#closeStage').onclick = () => renderOverlay('none');
  } else if (overlay === 'photo') {
    startSelfieBooth(fest);
  }
  publish();
}

let activeGameVoiceHandler = null;
let rpsStream = null;
let rpsTimer = null;

function stopRpsCamera() {
  clearInterval(rpsTimer);
  rpsTimer = null;
  if (rpsStream) {
    try { rpsStream.getTracks().forEach(t => t.stop()); } catch {}
    rpsStream = null;
  }
}

function openGame(game) {
  if (controller || !GAMES.includes(game)) return;
  stopSelfieCamera();
  stopRpsCamera();
  activeGameVoiceHandler = null;
  state.activeGame = game;
  if (game !== 'none') { state.overlay = 'none'; $('#photoFrame').classList.add('hidden'); }
  if (game === 'none') {
    setSplitMode(false);
    $('#faceStage').innerHTML = '';
    publish();
    return;
  }

  setSplitMode(true);
  const nav = `
    <div class="stage-head">
      <div class="button-row">
        <button class="small-btn ${game === 'trivia' ? 'primary' : ''}" data-sw-game="trivia">Voice Quiz</button>
        <button class="small-btn ${game === 'rps' ? 'primary' : ''}" data-sw-game="rps">Camera RPS</button>
        <button class="small-btn ${game === 'wheel' ? 'primary' : ''}" data-sw-game="wheel">Voice Wheel</button>
      </div>
      <button class="small-btn" id="closeStage">Close</button>
    </div>`;

  const bindNav = () => {
    $('#closeStage').onclick = () => openGame('none');
    document.querySelectorAll('[data-sw-game]').forEach(b => { b.onclick = () => openGame(b.dataset.swGame); });
  };

  // ================= 1. VOICE-DRIVEN QUIZ (SPEAKS Q + OPTIONS, LISTENS FOR ANSWER) =================
  if (game === 'trivia') {
    const questions = pickTriviaRound(3);
    const letters = ['A', 'B', 'C', 'D'];
    let idx = 0, score = 0, locked = false;

    const renderQ = () => {
      locked = false;
      if (idx >= questions.length) {
        activeGameVoiceHandler = spoken => {
          if (/\b(again|replay|yes|one more)\b/i.test(spoken)) { openGame('trivia'); return true; }
          if (/\b(stop|exit|quit|close|no)\b/i.test(spoken)) { openGame('none'); return true; }
          return false;
        };
        const mood = score >= 2 ? 'love' : 'happy';
        setEmotion(mood);
        speakText(`Quiz finished! You scored ${score} out of ${questions.length}! Say again to play another round, or stop to exit.`, { emotion: mood });
        $('#faceStage').innerHTML = `${nav}
          <div class="wheel-result">FINAL SCORE: ${score} / ${questions.length}</div>
          <p class="help" style="text-align:center">Say "Again" to replay or "Stop" to close.</p>`;
        bindNav();
        return;
      }

      const q = questions[idx];
      $('#faceStage').innerHTML = `${nav}
        <p style="font-size:1.05rem;font-weight:700;margin-bottom:10px">Q${idx + 1}/3: ${esc(q.q)}</p>
        <div class="stage-grid">
          ${q.options.map((opt, i) => `<div class="big-choice" data-opt="${i}" style="display:flex;align-items:center;padding:12px 14px;border:1px solid #2c2c2c;border-radius:6px"><strong>${letters[i]}.</strong>&nbsp;${esc(opt)}</div>`).join('')}
        </div>
        <p class="help" id="quizVoiceHint" style="margin-top:10px">Listening… say A, B, C, D or speak your answer aloud.</p>`;
      bindNav();

      const spokenPrompt = `Question ${idx + 1}. ${q.q} Option A: ${q.options[0]}. Option B: ${q.options[1]}. Option C: ${q.options[2]}. Option D: ${q.options[3]}. Say your answer!`;
      speakText(spokenPrompt, { emotion: 'happy' });

      const submitAnswer = picked => {
        if (locked) return;
        locked = true;
        const right = picked === q.answer;
        const card = document.querySelector(`[data-opt="${picked}"]`);
        if (card) card.classList.add(right ? 'correct' : 'wrong');
        const rightCard = document.querySelector(`[data-opt="${q.answer}"]`);
        if (!right && rightCard) rightCard.classList.add('correct');
        if (right) {
          score++;
          speakText(`Correct! ${q.options[q.answer]}!`, { emotion: 'happy' });
        } else {
          speakText(`Close! The right answer was Option ${letters[q.answer]}, ${q.options[q.answer]}.`, { emotion: 'dizzy' });
        }
        idx++;
        setTimeout(renderQ, 3800);
      };

      activeGameVoiceHandler = spoken => {
        if (/\b(stop|exit|quit|close)\b/i.test(spoken)) { openGame('none'); return true; }
        if (/\b(repeat|again)\b/i.test(spoken)) { speakText(spokenPrompt, { emotion: 'happy' }); return true; }
        const matched = matchSpokenTriviaAnswer(spoken, q);
        if (matched >= 0) {
          submitAnswer(matched);
          return true;
        }
        if ($('#quizVoiceHint')) $('#quizVoiceHint').textContent = `Heard "${spoken}" — say A, B, C, or D!`;
        speakText('Say option A, B, C, or D!', { emotion: 'thinking' });
        return true;
      };
    };
    renderQ();
  }

  // ================= 2. CAMERA HAND-GESTURE ROCK PAPER SCISSORS =================
  else if (game === 'rps') {
    let wins = 0, losses = 0, draws = 0;
    let roundActive = false;

    $('#faceStage').innerHTML = `${nav}
      <div class="wheel-result" id="rpsHeadline">SHOW YOUR HAND TO THE CAMERA · YOU 0 · RUSTY 0</div>
      <div style="position:relative;border-radius:8px;overflow:hidden;background:#000;border:1px solid #333">
        <video id="rpsVideo" autoplay playsinline muted style="width:100%;max-height:30dvh;object-fit:cover;transform:scaleX(-1);display:block"></video>
        <div id="rpsTimer" style="position:absolute;inset:0;display:grid;place-items:center;font-size:3rem;font-weight:800;color:#fff;text-shadow:0 2px 18px #000;pointer-events:none"></div>
      </div>
      <p class="help" id="rpsStatus" style="margin-top:8px;text-align:center">Hold Rock (fist), Paper (flat palm), or Scissors (2 fingers) clearly on SHOOT! Say "Again" for next round or "Stop" to exit.</p>`;
    bindNav();

    const video = $('#rpsVideo');
    const timerEl = $('#rpsTimer');
    const headlineEl = $('#rpsHeadline');
    const statusEl = $('#rpsStatus');

    const resolveChoice = (userChoice, reason = '') => {
      roundActive = false;
      if (!['rock', 'paper', 'scissors'].includes(userChoice)) {
        setEmotion('smirk');
        headlineEl.textContent = `INVALID GESTURE (${reason || 'not clear'}) · YOU ${wins} · RUSTY ${losses}`;
        statusEl.textContent = 'Hold a clear Rock, Paper, or Scissors hand gesture in front of the camera. Say "Again" when ready!';
        speakText('Hold up! I did not see a proper Rock, Paper, or Scissors hand gesture. Show your hand clearly and say again!', { emotion: 'smirk' });
        return;
      }
      const res = playRps(userChoice);
      if (res.outcome === 'win') wins++;
      else if (res.outcome === 'lose') losses++;
      else draws++;
      headlineEl.textContent = `YOU: ${res.userChoice.toUpperCase()}  vs  RUSTY: ${res.botChoice.toUpperCase()}  —  ${res.outcome === 'win' ? 'YOU WIN' : res.outcome === 'lose' ? 'RUSTY WINS' : 'DRAW'}`;
      statusEl.textContent = `Score — YOU ${wins} · RUSTY ${losses} · DRAW ${draws}. Say "Again" for next round or "Stop" to finish!`;
      speakText(`I saw ${res.userChoice}! ${res.speech} Say again for another round!`, { emotion: res.emotion });
    };

    const runGestureRound = () => {
      if (roundActive) return;
      roundActive = true;
      clearInterval(rpsTimer);
      const steps = ['ROCK… (3)', 'PAPER… (2)', 'SCISSORS… (1)', 'SHOOT!'];
      let stepIdx = 0;
      timerEl.textContent = steps[0];
      speakText('Rock, Paper, Scissors, Shoot!', { emotion: 'surprised' });

      rpsTimer = setInterval(async () => {
        stepIdx++;
        if (stepIdx < steps.length) {
          timerEl.textContent = steps[stepIdx];
          return;
        }
        clearInterval(rpsTimer);
        rpsTimer = null;
        timerEl.textContent = 'CHECKING…';

        // Capture frame & classify hand gesture via Gemini Vision
        if (rpsStream && navigator.onLine && video.videoWidth > 0) {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = 480;
            canvas.height = Math.round((video.videoHeight / video.videoWidth) * 480) || 360;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageBase64 = canvas.toDataURL('image/jpeg', 0.72);
            const res = await fetch(`${API_BASE}/api/rps-vision`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ imageBase64 })
            });
            timerEl.textContent = '';
            if (res.ok) {
              const data = await res.json();
              resolveChoice(data.gesture, data.reason);
              return;
            }
          } catch {}
        }
        // Offline / no-camera fallback: ask user to say rock, paper, or scissors
        timerEl.textContent = '';
        roundActive = false;
        statusEl.textContent = 'Offline voice mode: say "Rock", "Paper", or "Scissors" aloud!';
        speakText('Say Rock, Paper, or Scissors out loud!', { emotion: 'thinking' });
      }, 950);
    };

    activeGameVoiceHandler = spoken => {
      if (/\b(stop|exit|quit|close)\b/i.test(spoken)) { openGame('none'); return true; }
      if (/\b(again|next|ready|play|shoot|go)\b/i.test(spoken)) { runGestureRound(); return true; }
      const voiceMove = spoken.match(/\b(rock|paper|scissors)\b/i);
      if (voiceMove) { resolveChoice(voiceMove[1].toLowerCase(), 'spoken'); return true; }
      return false;
    };

    (async () => {
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          rpsStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false
          });
          video.srcObject = rpsStream;
          await video.play();
        }
      } catch {
        statusEl.textContent = 'Camera unavailable — say "Rock", "Paper", or "Scissors" aloud!';
      }
      runGestureRound();
    })();
  }

  // ================= 3. VOICE-DRIVEN SPIN THE WHEEL =================
  else if (game === 'wheel') {
    const runSpin = () => {
      $('#faceStage').innerHTML = `${nav}<div class="wheel-result" id="wheelBox">SPINNING…</div><p class="help" style="text-align:center">Say "Spin" or "Again" to spin again, or "Stop" to close.</p>`;
      bindNav();
      setEmotion('surprised');
      let ticks = 0;
      const spin = setInterval(() => {
        const preview = WHEEL_SLICES[ticks % WHEEL_SLICES.length];
        if ($('#wheelBox')) $('#wheelBox').textContent = preview.label.toUpperCase();
        if (++ticks >= 12) {
          clearInterval(spin);
          const win = WHEEL_SLICES[Math.floor(Math.random() * WHEEL_SLICES.length)];
          if ($('#wheelBox')) $('#wheelBox').textContent = win.label.toUpperCase();
          speakText(win.speech, { emotion: win.emotion, overlay: win.overlay !== 'none' ? win.overlay : undefined });
        }
      }, 90);
    };
    activeGameVoiceHandler = spoken => {
      if (/\b(stop|exit|quit|close)\b/i.test(spoken)) { openGame('none'); return true; }
      if (/\b(spin|again|go|yes)\b/i.test(spoken)) { runSpin(); return true; }
      return false;
    };
    runSpin();
  }

  else if (game === 'reaction') {
    openGame('rps');
    return;
  } else if (game === 'joke') {
    const pick = randomItem(JOKES, jokeIdx); jokeIdx = pick.index;
    speakText(pick.item, { emotion: 'smirk' });
    openGame('none');
    return;
  }
  publish();
}

// ============================================================================
// GEMINI 2.5 FLASH CONVERSATION ENGINE (WITH AUTOMATIC OFFLINE FALLBACK)
// ============================================================================
async function askGemini(userText) {
  if (!state.llmEnabled || !navigator.onLine) return null;
  setEmotion('thinking');
  state.status = 'Thinking…';
  publish();

  const fest = getFestConfig();
  const apiKey = store.get('geminiKey', '');
  const controllerAbort = new AbortController();
  const timer = setTimeout(() => controllerAbort.abort(), 6500);

  try {
    // 1. Try local/hosted server /api/chat first
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['X-Gemini-Key'] = apiKey;
    const res = await fetch(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: userText, history: chatHistory.slice(-6), fest }),
      signal: controllerAbort.signal
    });
    if (res.ok) {
      clearTimeout(timer);
      return await res.json();
    }
  } catch { }

  // 2. Direct browser Gemini API fallback if user entered key in iPad settings (works even without Node backend!)
  if (apiKey) {
    try {
      const directRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: buildGeminiSystemPrompt(fest) }] },
            contents: [
              ...chatHistory.slice(-6).map(t => ({ role: t.role, parts: [{ text: t.text }] })),
              { role: 'user', parts: [{ text: userText }] }
            ],
            generationConfig: { temperature: 0.85, maxOutputTokens: 160, responseMimeType: 'application/json' }
          }),
          signal: controllerAbort.signal
        }
      );
      if (directRes.ok) {
        const data = await directRes.json();
        clearTimeout(timer);
        return parseGeminiResponse(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
      }
    } catch { }
  }

  clearTimeout(timer);
  return null;
}

async function handleUserTranscript(transcript) {
  const clean = transcript.trim();
  if (!clean) return;
  state.lastUserText = clean;

  // If a voice/gesture game is currently active, let the game handle spoken answers/commands first!
  if (activeGameVoiceHandler && activeGameVoiceHandler(clean)) {
    publish();
    return;
  }

  // Offline auto-capture if visitor mentions their name/college/insta
  const offlineVisitor = extractVisitorFromSpeech(clean);
  if (offlineVisitor) {
    upsertVisitor(offlineVisitor);
    state.detectedVisitor = offlineVisitor;
  }
  publish();

  // Fast offline intent match first for instant triggers (PR, games, jokes, greetings)
  const phrase = matchPhrase(clean);
  if (phrase && (!state.llmEnabled || !navigator.onLine || ['instagram', 'photo', 'play', 'dance'].includes(phrase.id))) {
    let text = phrase.text;
    if (phrase.id === 'joke') { const j = randomItem(JOKES, jokeIdx); jokeIdx = j.index; text = j.item; }
    if (phrase.id === 'roast') { const r = randomItem(ROASTS, roastIdx); roastIdx = r.index; text = r.item; }
    speakText(text, { emotion: phrase.emotion, phraseId: phrase.id, overlay: phrase.overlay, game: phrase.game });
    return;
  }

  // Try Gemini for natural GPT-like conversation + smart visitor extraction
  const ai = await askGemini(clean);
  if (ai?.reply) {
    if (ai.visitor) {
      upsertVisitor(ai.visitor);
      state.detectedVisitor = ai.visitor;
    }
    chatHistory.push({ role: 'user', text: clean }, { role: 'model', text: ai.reply });
    if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);
    speakText(ai.reply, {
      emotion: ai.emotion || 'happy',
      overlay: ai.overlay && ai.overlay !== 'none' ? ai.overlay : undefined,
      game: ai.game && ai.game !== 'none' ? ai.game : undefined
    });
    return;
  }

  // Offline smart fallback
  if (offlineVisitor && offlineVisitor.name !== 'Visitor') {
    speakText(`Nice to meet you, ${offlineVisitor.name}! Welcome to Xenith Fest!`, { emotion: 'happy' });
  } else if (phrase) {
    speakText(phrase.text, { emotion: phrase.emotion, phraseId: phrase.id, overlay: phrase.overlay, game: phrase.game });
  } else {
    speakText('I am in offline fest mode right now! Ask me for a joke, a selfie, or tap Play on my screen!', { emotion: 'smirk' });
  }
}

// ============================================================================
// SHARED RELAY, SETTINGS, SPEECH & MICROPHONE LOGIC
// ============================================================================
function bindSettings(prefix, handler) {
  for (const key of ['volume', 'listening', 'idleEnabled', 'idleMinutes', 'llmEnabled']) {
    const input = $(`#${prefix}${key}`);
    if (!input) continue;
    input.addEventListener(key === 'volume' ? 'input' : 'change', () => {
      const value = input.type === 'checkbox' ? input.checked : Number(input.value);
      if (key === 'volume') $(`#${prefix}volumeValue`).textContent = `${Math.round(value * 100)}%`;
      const cmd = { action: 'settings', [key]: value };
      if (validateCommand(cmd)) handler(cmd);
      else {
        input.value = state[key];
        if (controller) $('#remoteError').textContent = 'Choose an idle time between 1 and 60 minutes.';
      }
    });
  }
}

function send(message) {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

function command(cmd) {
  if (!validateCommand(cmd)) return;
  if (!paired || !remoteReady || !send({ type: 'command', command: cmd })) {
    $('#remoteError').textContent = !navigator.onLine
      ? 'Relay offline. BLE Drive & Visitors DB still work 100% offline!'
      : !paired ? 'Connect with the iPad pairing code first.' : 'Tap Start robot on the iPad to enable sound.';
    return;
  }
  $('#remoteError').textContent = '';
  $('#commandNote').textContent = 'Sent to Rusty!';
}

function connect() {
  clearTimeout(reconnectTimer);
  // Static/Vercel hosts & native app without a custom relay don't run /ws — don't spam WS console errors
  if (isNativeApp || !navigator.onLine || retry >= 2) {
    if (controller) {
      $('#connection').classList.remove('online');
      $('#connection').innerHTML = '<i class="dot"></i>LOCAL';
      $('#robotStatus').textContent = 'Standalone / BLE Mode';
      $('#remoteError').textContent = '';
    } else {
      $('#relayStatus').textContent = 'Standalone mode (Face, Gemini AI & offline voice ready).';
      $('#pairingCode').textContent = ADMIN_PIN;
    }
    return;
  }
  try { socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`); }
  catch { connectionDown(); return; }

  socket.onopen = () => {
    retry = 0;
    if (controller) {
      $('#connection').innerHTML = '<i class="dot"></i>Relay online';
      if (joinedCode) send({ type: 'join', code: joinedCode });
    } else {
      const token = store.get('token');
      send({ type: 'create', ...(token ? { token } : {}) });
    }
  };
  socket.onmessage = event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === 'created' && !controller) {
      if (typeof message.token === 'string') store.set('token', message.token);
      code = String(message.code || '');
      paired = true;
      $('#pairingCode').textContent = code;
      $('#relayStatus').textContent = 'Relay connected. Enter this code on your phone.';
      $('#controlLink').href = `/admin?code=${encodeURIComponent(code)}`;
      publish();
    }
    if (message.type === 'joined' && controller) {
      paired = true;
      $('#pairHelp').textContent = 'Paired with Rusty! Waiting for status…';
      $('#remoteError').textContent = '';
      $('#connection').classList.add('online');
      $('#connection').innerHTML = '<i class="dot"></i>Paired';
    }
    if (message.type === 'state' && controller && message.state) {
      if (message.state.detectedVisitor?.name) {
        upsertVisitor(message.state.detectedVisitor);
        if (typeof window._refreshVisitors === 'function') window._refreshVisitors();
      }
      Object.assign(state, message.state);
      remoteReady = !/tap start|not started/i.test(state.status || '');
      renderRemote();
    }
    if (message.type === 'command' && !controller && validateCommand(message.command)) {
      applyCommand(message.command);
    }
    if (message.type === 'error') {
      if (controller) {
        $('#remoteError').textContent = String(message.message || 'Unable to connect.');
        if (/not found|invalid.*code|not paired|disconnect|offline|expired/i.test(message.message || '')) {
          paired = false; remoteReady = false;
          $('#robotStatus').textContent = 'Not connected';
          $('#connection').classList.remove('online');
        }
      } else {
        if (!paired && store.get('token') && /invalid|unauthorized|expired|not found/i.test(message.message || '')) {
          store.set('token', ''); send({ type: 'create' });
        } else $('#relayStatus').textContent = String(message.message || 'Relay error. Offline face still works.');
      }
    }
  };
  socket.onerror = () => { socket.close(); };
  socket.onclose = connectionDown;
}

function connectionDown() {
  paired = false; remoteReady = false;
  if (controller) {
    $('#connection').classList.remove('online');
    $('#connection').innerHTML = '<i class="dot"></i>Offline';
    $('#robotStatus').textContent = 'Relay offline';
    $('#remoteError').textContent = 'Relay offline (BLE Drive & Visitors DB still work!). Reconnecting…';
  } else {
    $('#relayStatus').textContent = 'Offline mode active. Face, games, jokes & local voices still work!';
    $('#pairingCode').textContent = 'OFFLINE';
  }
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(retry++, 5)) + Math.random() * 500);
}

function publish() {
  if (!controller) {
    send({ type: 'state', state: { ...state } });
    $('#faceStatus').textContent = `${state.status.toUpperCase()} · ${state.llmEnabled && navigator.onLine ? 'GEMINI' : 'OFFLINE'}`;
  }
}

function renderRemote() {
  $('#pairHelp').textContent = 'Paired with Rusty 2.0.';
  $('#robotStatus').textContent = state.status || 'Connected';
  $('#lastPhrase').textContent = state.lastReplyText || names[state.lastPhrase] || 'Rusty is ready';
  $('#preview').className = `mini-face ${EMOTIONS.includes(state.emotion) ? state.emotion : 'neutral'}`;
  if (state.lastUserText || state.lastReplyText) {
    $('#liveChatFeed').textContent = `${state.lastUserText ? `Visitor: "${state.lastUserText}" → ` : ''}Rusty: "${state.lastReplyText || '…'}"`;
  }
  document.querySelectorAll('.emotion-button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.emotion === state.emotion)));
  document.querySelectorAll('.phrase-button').forEach(b => b.classList.toggle('selected', b.dataset.phrase === state.lastPhrase));
  for (const key of ['volume', 'idleMinutes', 'idleEnabled', 'llmEnabled']) {
    const el = $(`#remote${key}`);
    if (el && document.activeElement !== el) {
      if (el.type === 'checkbox') el.checked = Boolean(state[key]);
      else el.value = state[key];
    }
  }
  $('#remotevolumeValue').textContent = `${Math.round(state.volume * 100)}%`;
  $('#remotelistening').checked = state.listening;
  if ($('#remoteVoiceBanner')) $('#remoteVoiceBanner').textContent = describeVoiceSource();
  document.querySelectorAll('.remote-engine-btn').forEach(b => b.classList.toggle('primary', b.dataset.rEngine === state.voiceEngine));
  document.querySelectorAll('.remote-gvoice-btn').forEach(b => b.classList.toggle('primary', b.dataset.rGvoice === state.geminiVoice));
  if ($('#remoteGeminiPicker')) $('#remoteGeminiPicker').hidden = state.voiceEngine !== 'gemini';
  $('#commandNote').textContent = remoteReady ? 'Connected. Rusty is ready!' : 'Tap Start robot on the iPad first.';
}

function setEmotion(emotion) {
  if (!EMOTIONS.includes(emotion)) return;
  state.emotion = emotion;
  $('#face').dataset.emotion = emotion;
  $('#face').setAttribute('aria-label', `Rusty 2.0 with a ${emotion} expression`);
  $('#mouth').setAttribute('d', paths[emotion] || paths.neutral);
  publish();
}

function applyCommand(cmd) {
  if (!validateCommand(cmd)) return;
  activity();
  if (cmd.action === 'emotion') setEmotion(cmd.emotion);
  if (cmd.action === 'overlay') renderOverlay(cmd.overlay);
  if (cmd.action === 'game') openGame(cmd.game);
  if (cmd.action === 'gesture') {
    if (cmd.gesture === 'celebrate' || cmd.gesture === 'wave') {
      $('#face').classList.add('dancing');
      setTimeout(() => $('#face').classList.remove('dancing'), 1600);
    }
  }
  if (cmd.action === 'say' && started) {
    const p = PHRASES.find(x => x.id === cmd.phraseId);
    if (p) speakText(p.text, { emotion: p.emotion, phraseId: p.id, overlay: p.overlay, game: p.game });
  }
  if (cmd.action === 'speak' && started) {
    speakText(cmd.text, { emotion: cmd.emotion || 'happy', overlay: cmd.overlay });
  }
  if (cmd.action === 'stop') stopSpeech();
  if (cmd.action === 'voice') {
    for (const k of ['voiceName', 'pitch', 'rate', 'voiceEngine', 'geminiVoice']) {
      if (k in cmd) { state[k] = cmd[k]; store.set(k, String(cmd[k])); }
    }
    if ($('#localVoiceBanner')) $('#localVoiceBanner').textContent = describeVoiceSource();
    document.querySelectorAll('.local-engine-btn').forEach(b => b.classList.toggle('primary', b.dataset.lEngine === state.voiceEngine));
    document.querySelectorAll('.local-gvoice-btn').forEach(b => b.classList.toggle('primary', b.dataset.lGvoice === state.geminiVoice));
    if ($('#localSystemVoiceBox')) $('#localSystemVoiceBox').hidden = state.voiceEngine !== 'system';
    if ($('#localGeminiVoiceBox')) $('#localGeminiVoiceBox').hidden = state.voiceEngine !== 'gemini';
    if ($('#localCustomVoiceBox')) $('#localCustomVoiceBox').hidden = state.voiceEngine !== 'custom';
    if ($('#localPitch')) { $('#localPitch').value = state.pitch; $('#localPitchVal').textContent = state.pitch.toFixed(2); }
    if ($('#localRate')) { $('#localRate').value = state.rate; $('#localRateVal').textContent = state.rate.toFixed(2); }
    publish();
  }
  if (cmd.action === 'settings') {
    for (const key of ['volume', 'idleMinutes', 'idleEnabled', 'llmEnabled']) {
      if (key in cmd) {
        state[key] = cmd[key];
        if (key === 'llmEnabled') store.set('llmEnabled', String(cmd[key]));
      }
    }
    if ('listening' in cmd) {
      listeningWanted = cmd.listening;
      if (listeningWanted && !micBlocked) { micFailures = 0; startListening(); }
      else pauseListening();
    }
    for (const key of ['volume', 'idleMinutes', 'idleEnabled', 'listening', 'llmEnabled']) {
      const el = $(`#local${key}`);
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = key === 'listening' ? listeningWanted : Boolean(state[key]);
      else el.value = state[key];
    }
    $('#localvolumeValue').textContent = `${Math.round(state.volume * 100)}%`;
    activity();
    publish();
  }
}

function activity() { lastActivity = Date.now(); scheduleIdle(); }
function scheduleIdle() {
  clearTimeout(idleTimer);
  if (!started || !state.idleEnabled) return;
  const delay = state.idleMinutes * 60000;
  idleTimer = setTimeout(() => {
    if (document.hidden || speaking) { scheduleIdle(); return; }
    if (Date.now() - lastActivity >= delay) {
      const p = PHRASES.find(x => x.id === ['bored', 'instagram', 'ready'][idlePhraseIndex++ % 3]);
      if (p) speakText(p.text, { emotion: p.emotion, phraseId: p.id });
    } else scheduleIdle();
  }, delay);
}

function pauseListening() {
  clearTimeout(micTimer);
  state.listening = false;
  try { recognition?.abort(); } catch { }
  publish();
}

function micMessage(text) {
  if (controller) return;
  $('#micStatus').textContent = text;
  $('#retryMic').hidden = false;
}

function startListening() {
  clearTimeout(micTimer);
  if (!started || !listeningWanted || micBlocked || speaking || document.hidden || recognizing) return;
  if (Date.now() < resumeAt) { micTimer = setTimeout(startListening, resumeAt - Date.now() + 50); return; }
  const API = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!API) {
    state.status = 'Voice input unavailable';
    micMessage('Speech recognition unavailable here. Use touch buttons or phone controls.');
    publish(); return;
  }
  if (!window.isSecureContext) {
    state.status = 'Microphone needs HTTPS';
    micMessage('Microphone needs HTTPS (or localhost). Touch games & controls still work.');
    publish(); return;
  }
  recognition = new API();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onaudiostart = () => { $('#micEvent').textContent = 'Microphone event: audio capture started.'; };
  recognition.onspeechstart = () => { $('#micEvent').textContent = 'Microphone event: speech detected.'; };
  recognition.onnomatch = () => { $('#micEvent').textContent = 'Microphone event: no speech match.'; };
  recognition.onstart = () => {
    $('#micEvent').textContent = 'Microphone event: listening…';
    recognizing = true; state.listening = true; state.status = 'Listening';
    micMessage('Listening! Say "hello", "tell me a joke", or ask about Xenith.');
    publish();
  };
  recognition.onresult = event => {
    if (speaking || Date.now() < resumeAt || !listeningWanted) return;
    const result = event.results[event.resultIndex ?? 0];
    if (!result) return;
    $('#lastHeard').textContent = `Last heard${result.isFinal ? '' : ' (partial)'}: ${result[0].transcript}`;
    if (!result.isFinal) return;
    micFailures = 0; activity();
    handleUserTranscript(result[0].transcript);
  };
  recognition.onerror = event => {
    if (event.error === 'aborted') return;
    $('#micEvent').textContent = `Microphone error: ${event.error}`;
    state.listening = false;
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(event.error)) {
      micBlocked = true; state.status = 'Microphone unavailable';
      micMessage('Allow microphone access in Safari settings, then tap Restart microphone.');
    } else if (event.error === 'no-speech') {
      state.status = 'Listening · waiting for you';
    } else {
      micFailures++; state.status = 'Voice temporarily paused';
      if (micFailures >= 5) micBlocked = true;
    }
    publish();
  };
  recognition.onend = () => {
    recognizing = false; state.listening = false; publish();
    if (!micBlocked && listeningWanted && !speaking) {
      if (micFailures >= 5) { micBlocked = true; state.status = 'Listening paused'; publish(); return; }
      micTimer = setTimeout(startListening, Math.min(10000, 900 * 2 ** Math.min(micFailures, 3)));
    }
  };
  try { recognition.start(); }
  catch { recognizing = false; micFailures++; if (micFailures < 5) micTimer = setTimeout(startListening, 2000); else micBlocked = true; }
}

function stopSpeech() {
  speechGeneration++;
  clearTimeout(speechTimer);
  stopActiveAudio();
  speaking = false;
  if (!controller) {
    $('#face').classList.remove('speaking', 'dancing');
    showCaption('');
    state.status = started ? 'Ready' : 'Tap Start robot';
    resumeAt = Date.now() + 900;
    publish();
    if (started) micTimer = setTimeout(startListening, 1000);
    activity();
  }
}

function speakText(text, { emotion = 'happy', phraseId = null, overlay = undefined, game = undefined } = {}) {
  if (!started || !text) return;
  stopSpeech();
  const generation = ++speechGeneration;
  pauseListening();
  speaking = true;
  if (phraseId) state.lastPhrase = phraseId;
  state.lastReplyText = text;
  if (state.voiceEngine === 'gemini') {
    // Wait to animate mouth & final emotion until Gemini audio actually starts playing!
    setEmotion('thinking');
    state.status = 'Loading voice…';
  }
  if (overlay) renderOverlay(overlay);
  if (game) openGame(game);
  activity();
  publish();

  const onStart = () => {
    if (generation !== speechGeneration) return;
    setEmotion(emotion);
    state.status = 'Speaking';
    $('#face').classList.add('speaking');
    $('#face').classList.toggle('dancing', phraseId === 'dance');
    showCaption(text);
    publish();
  };

  const finish = () => {
    if (generation !== speechGeneration) return;
    clearTimeout(speechTimer);
    speaking = false;
    $('#face').classList.remove('speaking', 'dancing');
    setTimeout(() => { if (!speaking) showCaption(''); }, 2200);
    resumeAt = Date.now() + 1100;
    state.status = 'Ready';
    publish();
    micTimer = setTimeout(startListening, 1200);
    activity();
  };

  speechTimer = setTimeout(() => {
    if (generation === speechGeneration) { stopActiveAudio(); finish(); }
  }, Math.max(18000, text.length * 160));

  speakWithEngine({
    text,
    phraseId,
    volume: state.volume,
    pitch: state.pitch,
    rate: state.rate,
    voiceName: state.voiceName,
    voiceEngine: state.voiceEngine,
    geminiVoice: state.geminiVoice,
    onStart,
    onEnd: finish,
    onError: finish
  }).then(used => {
    if ($('#lastVoiceUsed') && used !== 'cancelled') {
      const label = used === 'custom' ? 'Your Recorded Clip (Offline)' : used === 'gemini' ? `Gemini AI · ${state.geminiVoice} (Online)` : `Device Voice · ${state.voiceName || 'System Auto'} (Offline)`;
      $('#lastVoiceUsed').textContent = `Last played from: ${label}`;
    }
  });
}

async function requestWake() {
  if (controller || !started || document.hidden) return;
  if (!('wakeLock' in navigator)) {
    $('#wakeStatus').textContent = 'Set iPad Settings → Display → Auto-Lock → Never for fest use.';
    return;
  }
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    $('#wakeStatus').textContent = 'Screen wake lock active.';
  } catch {
    $('#wakeStatus').textContent = 'Check Auto-Lock in iPad settings.';
  }
}

document.addEventListener('visibilitychange', () => {
  if (controller) return;
  if (document.hidden) { pauseListening(); stopSpeech(); }
  else { requestWake(); if (started) startListening(); }
});
window.addEventListener('offline', () => { socket?.close(); });
window.addEventListener('online', () => { if (!socket || socket.readyState > 1) connect(); });
connect();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });

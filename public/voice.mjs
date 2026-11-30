// 3-Way Voice System for Rusty 2.0:
// 1. Custom Voice Bank (Record or upload your own voice clips — 100% offline in IndexedDB)
// 2. System Voice Switcher (Any installed iPad/device voice + pitch & rate — 100% offline)
// 3. Gemini TTS (Optional online AI voice: Puck, Kore, Zephyr, Aoede, Fenrir, Charon — auto-falls back offline)

const DB_NAME = 'rusty-custom-voices';
const STORE_NAME = 'clips';

function openVoiceDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCustomClip(phraseId, blob, label = '') {
  const db = await openVoiceDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ id: phraseId, blob, label, updatedAt: Date.now() });
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCustomClip(phraseId) {
  try {
    const db = await openVoiceDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(phraseId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listCustomClips() {
  try {
    const db = await openVoiceDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []).map(c => ({ id: c.id, label: c.label, updatedAt: c.updatedAt })));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteCustomClip(phraseId) {
  const db = await openVoiceDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(phraseId);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export function listSystemVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const all = window.speechSynthesis.getVoices() || [];
  const english = all.filter(v => /^en[-_]/i.test(v.lang));
  return english.length ? english : all;
}

export function pickSystemVoice(preferredName = '') {
  const voices = listSystemVoices();
  if (!voices.length) return null;
  if (preferredName) {
    const exact = voices.find(v => v.name === preferredName);
    if (exact) return exact;
  }
  const local = voices.filter(v => v.localService);
  const pool = local.length ? local : voices;
  return (
    pool.find(v => /Rishi|Samantha|Karen|Daniel|Tessa|Moira|Google US English/i.test(v.name)) ||
    pool.find(v => v.default) ||
    pool[0]
  );
}

let activeAudio = null;
let activeUtterance = null;
let activeFetchAbort = null;
let playSeq = 0;
let nativeTtsBound = false;
let nativeTtsHandlers = { onStart: () => {}, onEnd: () => {} };

function getNativeTts() {
  return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()
    ? window.Capacitor?.Plugins?.NativeTts || null
    : null;
}

export function stopActiveAudio() {
  playSeq++;
  activeUtterance = null;
  if (activeFetchAbort) {
    try { activeFetchAbort.abort(); } catch {}
    activeFetchAbort = null;
  }
  const nativeTts = getNativeTts();
  if (nativeTts) {
    try { nativeTts.stop(); } catch {}
  }
  if (activeAudio) {
    try {
      activeAudio.ontimeupdate = null;
      activeAudio.onplaying = null;
      activeAudio.onplay = null;
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio.src = '';
    } catch {}
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }
}

function playBlob(blob, volume = 0.85, onStart = () => {}, onEnd = () => {}, onError = () => {}) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.preload = 'auto';
  audio.volume = Math.max(0, Math.min(1, volume));
  activeAudio = audio;
  let started = false;
  const fireStart = () => {
    if (started) return;
    started = true;
    onStart();
  };
  const cleanup = () => {
    audio.ontimeupdate = null;
    audio.onplaying = null;
    audio.onended = null;
    audio.onerror = null;
    URL.revokeObjectURL(url);
    if (activeAudio === audio) activeAudio = null;
  };
  // Fire onStart only when audio frames are actually outputting sound (currentTime > 0.02)
  audio.ontimeupdate = () => {
    if (audio.currentTime > 0.02) {
      audio.ontimeupdate = null;
      fireStart();
    }
  };
  audio.onplaying = () => {
    if (audio.currentTime > 0) fireStart();
  };
  audio.onended = () => { cleanup(); onEnd(); };
  audio.onerror = () => { cleanup(); onError(); };
  audio.play().catch(() => { cleanup(); onError(); });
}

function base64ToBlob(base64, mimeType = 'audio/wav') {
  const bytes = atob(base64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  return new Blob([buf], { type: mimeType });
}

export async function speakWithEngine({
  text,
  phraseId = null,
  volume = 0.85,
  pitch = 1.08,
  rate = 0.94,
  voiceName = '',
  voiceEngine = 'system',
  geminiVoice = 'Puck',
  geminiApiKey = '',
  onStart = () => {},
  onEnd = () => {},
  onError = () => {}
}) {
  stopActiveAudio();
  const mySeq = playSeq;

  // 1. Custom Recorded Voice (Your Own Voice — 100% Offline)
  if ((voiceEngine === 'custom' || voiceEngine === 'system') && phraseId) {
    const clip = await getCustomClip(phraseId);
    if (mySeq !== playSeq) return 'cancelled';
    if (clip?.blob) {
      playBlob(clip.blob, volume, onStart, onEnd, () => {
        if (mySeq !== playSeq) return;
        speakSystem({ text, volume, pitch, rate, voiceName, mySeq, onStart, onEnd, onError });
      });
      return 'custom';
    }
  }

  // 2. Gemini TTS (Optional Online AI Voice with Instant Offline Fallback)
  if (voiceEngine === 'gemini' && navigator.onLine) {
    try {
      const controller = new AbortController();
      activeFetchAbort = controller;
      const timeout = setTimeout(() => controller.abort(), 12000);
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['X-Gemini-Key'] = geminiApiKey;
      const apiBase = window.Capacitor?.isNativePlatform?.() ? 'https://rusty.xenithfest.in' : '';
      const res = await fetch(`${apiBase}/api/tts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text, voice: geminiVoice }),
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (activeFetchAbort === controller) activeFetchAbort = null;
      if (mySeq !== playSeq) return 'cancelled';
      if (res.ok) {
        const data = await res.json();
        if (mySeq !== playSeq) return 'cancelled';
        if (data.audioBase64) {
          const blob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
          playBlob(blob, volume, onStart, onEnd, () => {
            if (mySeq !== playSeq) return;
            speakSystem({ text, volume, pitch, rate, voiceName, mySeq, onStart, onEnd, onError });
          });
          return 'gemini';
        }
      }
    } catch {
      if (mySeq !== playSeq) return 'cancelled';
    }
  }

  if (mySeq !== playSeq) return 'cancelled';
  // 3. System Voice Switcher (100% Offline)
  speakSystem({ text, volume, pitch, rate, voiceName, mySeq, onStart, onEnd, onError });
  return 'system';
}

function speakSystem({ text, volume, pitch, rate, voiceName, mySeq, onStart, onEnd, onError }) {
  // 1. Native Android TextToSpeech (100% offline & works reliably inside Android WebView!)
  const nativeTts = getNativeTts();
  if (nativeTts) {
    if (!nativeTtsBound && nativeTts.addListener) {
      nativeTtsBound = true;
      nativeTts.addListener('ttsStart', () => nativeTtsHandlers.onStart());
      nativeTts.addListener('ttsDone', () => nativeTtsHandlers.onEnd());
    }
    nativeTtsHandlers = {
      onStart: () => { if (mySeq === playSeq) onStart(); },
      onEnd: () => { if (mySeq === playSeq) onEnd(); }
    };
    nativeTts.speak({ text, volume, pitch, rate }).then(() => {
      if (mySeq === playSeq) onStart();
    }).catch(() => {
      if (mySeq === playSeq) onError();
    });
    return;
  }

  // 2. Browser / iPad Safari Web Speech API (synchronous inside user gesture — never wrapped in setTimeout!)
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onError();
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  activeUtterance = utterance;
  utterance.lang = 'en-US';
  utterance.volume = Math.max(0, Math.min(1, volume));
  utterance.pitch = Math.max(0.5, Math.min(2, pitch));
  utterance.rate = Math.max(0.5, Math.min(2, rate));
  // Only set an explicit voice if user selected one; otherwise let OS default voice play reliably!
  if (voiceName) {
    const voice = pickSystemVoice(voiceName);
    if (voice) utterance.voice = voice;
  }
  let startedOnce = false;
  utterance.onstart = () => { if (!startedOnce && mySeq === playSeq) { startedOnce = true; onStart(); } };
  utterance.onend = () => { if (activeUtterance === utterance) activeUtterance = null; if (mySeq === playSeq) onEnd(); };
  utterance.onerror = () => { if (activeUtterance === utterance) activeUtterance = null; if (mySeq === playSeq) onError(); };
  try { window.speechSynthesis.resume(); } catch {}
  window.speechSynthesis.speak(utterance);
  setTimeout(() => { if (mySeq === playSeq && !startedOnce) { startedOnce = true; onStart(); } }, 200);
}

// Simple browser microphone clip recorder for recording your own voice lines!
export async function recordVoiceClip(maxMs = 8000) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Voice recording is not supported in this browser.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chunks = [];
  const recorder = new MediaRecorder(stream);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
    }, maxMs);
    recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    recorder.onerror = err => {
      clearTimeout(timer);
      stream.getTracks().forEach(t => t.stop());
      reject(err);
    };
    recorder.onstop = () => {
      clearTimeout(timer);
      stream.getTracks().forEach(t => t.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    };
    recorder.start();
    resolve.stopNow = () => { if (recorder.state === 'recording') recorder.stop(); };
  });
}

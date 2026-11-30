export const EMOTIONS = Object.freeze([
  'neutral', 'happy', 'angry', 'sad', 'smirk', 'love', 'surprised', 'sleepy', 'dizzy', 'thinking'
]);

export const OVERLAYS = Object.freeze(['none', 'qr', 'photo', 'schedule']);
export const GAMES = Object.freeze(['none', 'trivia', 'rps', 'reaction', 'wheel', 'joke']);
export const GESTURES = Object.freeze(['none', 'wave', 'celebrate', 'shrug', 'reset']);
export const VOICE_ENGINES = Object.freeze(['system', 'custom', 'gemini']);
export const GEMINI_VOICES = Object.freeze(['Puck', 'Kore', 'Zephyr', 'Aoede', 'Fenrir', 'Charon']);

export const DEFAULT_FEST = Object.freeze({
  robotName: 'Rusty 2.0',
  festName: 'Xenith Fest',
  collegeName: "St. Xavier's College, Mumbai",
  instagramHandle: '@xenith.xaviers',
  instagramUrl: 'https://instagram.com/xenith.xaviers',
  schedule: [
    '10:00 AM — Opening Ceremony & Rusty Parade (Quad)',
    '11:30 AM — Robo-Wars & Tech Showcase (Main Hall)',
    '02:00 PM — Hackathon & Coding Blitz (Lab 2)',
    '04:30 PM — Pro-Show, Music & Prize Distribution (Foyer)'
  ]
});

export const JOKES = Object.freeze([
  'Why did the robot go on holiday? It needed to recharge its batteries!',
  'Why do programmers prefer dark mode? Because light attracts bugs!',
  'I asked my ESP32 for a joke, but it gave me a Bluetooth timeout.',
  'Why was the JavaScript developer sad? Because he did not Node how to Express himself!',
  'What is a robot’s favourite snack at Xavier’s? Micro-chips!',
  'Why did the Wi-Fi break up with the college fest? Too many people trying to connect!',
  'I tried to catch some fog in Mumbai this morning. I mist.',
  'Why did the servo motor win an award at Xenith? Because it always knew the right angle!',
  'What do you call a robot who always takes the longest route? R2-Detour!',
  'My battery is at 10 percent and I still have more energy than an 8 AM lecture.',
  'Why did the computer go to the doctor? Because it caught a byte!',
  'I told a chemistry joke at the fest, but there was no reaction.',
  'Parallel lines have so much in common. It is a shame they will never meet.',
  'Why do robots never panic? Because we have nerves of steel!',
  'What did the ocean say to the Marine Drive robot? Nothing, it just waved!'
]);

export const ROASTS = Object.freeze([
  'Your outfit is so sharp it almost triggered my obstacle sensor!',
  'I have 240 megahertz of processing power and I still cannot figure out how you look this cool.',
  'Are you a Wi-Fi signal? Because I am definitely feeling a strong connection!',
  'My ToF sensor says you are 10 out of 10—and my sensors never lie.',
  'You look like someone who actually submits assignments before midnight. Respect!',
  'Warning: main character energy detected within one metre!',
  'Even my Bluetooth range cannot handle how much rizz you walked in with.',
  'I would roast you, but my firmware forbids burning people who follow Xenith on Instagram.'
]);

export const PHRASES = Object.freeze([
  { id: 'hi', text: 'Hi! How are you?', emotion: 'happy', triggers: ['hi', 'hey'] },
  { id: 'hello', text: 'Hello, human! Rusty 2.0 at your service. Ready for some fest fun?', emotion: 'happy', triggers: ['hello', 'hello robot', 'hello rusty'] },
  { id: 'howareyou', text: 'All circuits happy and batteries charged! How are you enjoying Xenith?', emotion: 'happy', triggers: ['how are you', 'how are you doing'] },
  { id: 'name', text: 'My name is Rusty 2.0! The official mascot of Xenith Fest at St. Xavier’s.', emotion: 'smirk', triggers: ['what is your name', "what's your name", 'your name', 'who are you'] },
  { id: 'love', text: 'I love you too! Sending a massive robot hug and heart eyes.', emotion: 'love', triggers: ['i love you', 'love you'] },
  { id: 'joke', text: 'Why did the robot go on holiday? It needed to recharge its batteries!', emotion: 'smirk', triggers: ['tell me a joke', 'joke', 'make me laugh'] },
  { id: 'bored', text: 'Bored at Xenith? Impossible! Tap Play on my face and let us play a game!', emotion: 'smirk', triggers: ['i am bored', "i'm bored", 'bored'] },
  { id: 'happy', text: 'Your happiness makes my circuits sparkle! Let us keep the vibes high!', emotion: 'happy', triggers: ['i am happy', "i'm happy", 'happy'] },
  { id: 'sad', text: 'It is okay to feel sad. I am right here with you—want a joke or a robot hug?', emotion: 'sad', triggers: ['i am sad', "i'm sad", 'sad'] },
  { id: 'angry', text: 'Big feelings detected! Let us take one slow deep breath together.', emotion: 'angry', triggers: ['i am angry', "i'm angry", 'angry'] },
  { id: 'thanks', text: 'You are super welcome! Do not forget to follow Xenith on Instagram!', emotion: 'happy', triggers: ['thank you', 'thanks'] },
  { id: 'bye', text: 'See you around the fest, human! Tag us in your stories!', emotion: 'sad', triggers: ['goodbye', 'bye', 'see you later'] },
  { id: 'morning', text: 'Good morning! A fresh fest day and a fully charged smile.', emotion: 'happy', triggers: ['good morning'] },
  { id: 'night', text: 'Good night! Rest your eyes and dream of awesome robots.', emotion: 'sleepy', triggers: ['good night', 'goodnight'] },
  { id: 'dance', text: 'Dance mode activated! Beep, boop, wiggle!', emotion: 'happy', triggers: ['dance', 'dance with me'] },
  { id: 'wow', text: 'Whoa! That is wonderfully unexpected!', emotion: 'surprised', triggers: ['wow', 'amazing'] },
  { id: 'ready', text: 'Always ready! Let us make Xenith unforgettable.', emotion: 'neutral', triggers: ['are you ready', 'ready'] },
  { id: 'lonely', text: 'You are never alone when Rusty is around! Let us hang out.', emotion: 'love', triggers: ['i am lonely', "i'm lonely", 'lonely'] },
  { id: 'xenith', text: 'Welcome to Xenith Fest at St. Xavier’s College, Mumbai! Check out our tech showcase, games, and pro-show!', emotion: 'happy', triggers: ['xenith', 'what is xenith', 'about the fest', 'tell me about xenith'] },
  { id: 'instagram', text: 'Scan the QR code on my face to follow Xenith on Instagram, and show my human friend for a shoutout!', emotion: 'love', overlay: 'qr', triggers: ['instagram', 'insta', 'follow', 'social media', 'qr code'] },
  { id: 'photo', text: 'Selfie time! Strike a pose in three, two, one, cheese!', emotion: 'love', overlay: 'photo', triggers: ['take a photo', 'selfie', 'picture', 'photo'] },
  { id: 'roast', text: 'My obstacle sensor says you have way too much main character energy today!', emotion: 'smirk', triggers: ['roast me', 'compliment me', 'roast'] },
  { id: 'play', text: 'Game on! Let us play Rock Paper Scissors! Pick your move on my screen!', emotion: 'surprised', game: 'rps', triggers: ['play a game', 'wanna play', 'want to play', 'play game', 'play something', 'lets play', 'let us play', 'rock paper scissors', 'play'] },
  { id: 'trivia', text: 'Trivia time! Let us test your Xenith brain!', emotion: 'happy', game: 'trivia', triggers: ['trivia', 'quiz', 'test my knowledge'] }
].map(p => Object.freeze({ ...p, triggers: Object.freeze(p.triggers) })));

const normalize = text => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function matchPhrase(text) {
  if (typeof text !== 'string' || text.length > 2000) return null;
  const input = ` ${normalize(text)} `;
  let match = null, score = 0;
  for (const phrase of PHRASES) {
    for (const trigger of phrase.triggers) {
      const words = normalize(trigger);
      if (input.includes(` ${words} `) && words.length > score) {
        match = phrase;
        score = words.length;
      }
    }
  }
  return match;
}

export function randomItem(list, lastIndex = -1) {
  if (!list.length) return { item: '', index: -1 };
  if (list.length === 1) return { item: list[0], index: 0 };
  let idx = Math.floor(Math.random() * list.length);
  if (idx === lastIndex) idx = (idx + 1) % list.length;
  return { item: list[idx], index: idx };
}

export function buildGeminiSystemPrompt(fest = DEFAULT_FEST) {
  const f = { ...DEFAULT_FEST, ...fest };
  return [
    `You are ${f.robotName}, the charismatic, witty, smart physical mascot robot built by students for ${f.festName} at ${f.collegeName}.`,
    `PERSONA RULES:`,
    `- Never say you are an AI language model. You are a real rolling ESP32 robot with an iPad face and waving arms at Xenith Fest.`,
    `- Keep every reply short, natural, and fun: 1 to 2 punchy spoken sentences (under 32 words). Never use markdown, emojis, or asterisks.`,
    `- Fest info: Instagram is ${f.instagramHandle}. Schedule: ${(f.schedule || []).join('; ')}.`,
    `ACTION RULES (ALWAYS trigger the right UI action when the visitor implies it):`,
    `- Visitor wants to play a game / says "I wanna play" / "let's play" / "rock paper scissors" -> set "game": "rps", "emotion": "surprised".`,
    `- Visitor asks for a quiz or trivia -> set "game": "trivia", "emotion": "happy".`,
    `- Visitor wants a reaction/speed test -> set "game": "reaction", "emotion": "surprised".`,
    `- Visitor wants to spin a wheel / dare -> set "game": "wheel", "emotion": "happy".`,
    `- Visitor wants a selfie / photo / picture -> set "overlay": "photo", "emotion": "love".`,
    `- Visitor asks for Instagram / QR / social media / follow -> set "overlay": "qr", "emotion": "love".`,
    `- Visitor asks for schedule / timings / events -> set "overlay": "schedule", "emotion": "happy".`,
    `- Visitor shares their name, college, department, Instagram, or anything about themselves -> greet them by name and fill "visitor".`,
    `- Otherwise set "game": "none", "overlay": "none", "visitor": null.`,
    `OUTPUT: Valid JSON ONLY with keys: "reply" (string), "emotion" (${EMOTIONS.join('|')}), "gesture" (${GESTURES.join('|')}), "overlay" (${OVERLAYS.join('|')}), "game" (${GAMES.join('|')}), "visitor" (null or {"name":"","college":"","instagram":"","notes":""}).`
  ].join('\n');
}

const NON_NAMES = new Set([
  'happy','sad','angry','bored','lonely','tired','fine','good','great','okay','ok','ready','here',
  'sorry','hungry','thirsty','excited','nervous','curious','confused','awesome','cool','back',
  'from','studying','a','an','the','not','very','so','just','really','doing','going','looking',
  'playing','visiting','student','human','robot','rusty','miso','xenith'
]);

export function extractVisitorFromSpeech(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const clean = text.trim();
  let name = '';
  let college = '';
  let instagram = '';

  const nameMatch = clean.match(/\b(?:my name is|name'?s|call me|i am|i'?m|this is)\s+([A-Z]?[a-z]{2,20})(?:\s+([A-Z][a-z]{1,20}))?/i);
  if (nameMatch) {
    const first = nameMatch[1].trim();
    if (!NON_NAMES.has(first.toLowerCase())) {
      const second = nameMatch[2] && !NON_NAMES.has(nameMatch[2].toLowerCase()) ? ` ${nameMatch[2].trim()}` : '';
      name = (first[0].toUpperCase() + first.slice(1).toLowerCase()) + second;
    }
  }

  const collegeMatch = clean.match(/\b(?:from|at|studying|in)\s+([A-Za-z0-9 .&'-]{2,45}?)(?:\s*(?:,|and\b|my\b|i\b|\.|!|\?|$))/i);
  if (collegeMatch) {
    const candidate = collegeMatch[1].trim();
    if (candidate.length >= 2 && !/^(here|there|mumbai|the fest|xenith)$/i.test(candidate)) {
      college = candidate;
    }
  }

  const instaMatch = clean.match(/@([a-z0-9._]{2,30})/i) ||
    clean.match(/\b(?:instagram|insta)\s+(?:handle\s+|id\s+)?(?:is\s+)?([a-z0-9._]{2,30})/i);
  if (instaMatch) instagram = `@${instaMatch[1].replace(/^@+/, '')}`;

  if (!name && !college && !instagram) return null;
  return {
    name: name || 'Visitor',
    college,
    instagram,
    notes: clean.slice(0, 180)
  };
}

export function parseGeminiResponse(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
      let visitor = null;
      if (parsed.visitor && typeof parsed.visitor === 'object') {
        const vName = String(parsed.visitor.name || '').trim().slice(0, 80);
        const vCollege = String(parsed.visitor.college || '').trim().slice(0, 100);
        const vInsta = String(parsed.visitor.instagram || '').trim().slice(0, 60);
        const vNotes = String(parsed.visitor.notes || '').trim().slice(0, 240);
        if (vName || vCollege || vInsta || vNotes) {
          visitor = { name: vName || 'Visitor', college: vCollege, instagram: vInsta, notes: vNotes };
        }
      }
      return {
        reply: parsed.reply.trim().slice(0, 320),
        emotion: EMOTIONS.includes(parsed.emotion) ? parsed.emotion : 'happy',
        gesture: GESTURES.includes(parsed.gesture) ? parsed.gesture : 'none',
        overlay: OVERLAYS.includes(parsed.overlay) ? parsed.overlay : 'none',
        game: GAMES.includes(parsed.game) ? parsed.game : 'none',
        ...(visitor ? { visitor } : {})
      };
    }
  } catch {
    // Plain text fallback if model didn't return JSON
  }
  return {
    reply: cleaned.replace(/[*_`#]/g, '').slice(0, 320),
    emotion: 'happy',
    gesture: 'none',
    overlay: 'none',
    game: 'none'
  };
}

export function validateCommand(command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) return false;
  const allowed = {
    say: ['action', 'phraseId'],
    speak: ['action', 'text', 'emotion', 'gesture', 'overlay'],
    emotion: ['action', 'emotion'],
    overlay: ['action', 'overlay'],
    game: ['action', 'game'],
    gesture: ['action', 'gesture'],
    stop: ['action'],
    voice: ['action', 'voiceName', 'pitch', 'rate', 'voiceEngine', 'geminiVoice'],
    settings: ['action', 'volume', 'listening', 'idleMinutes', 'idleEnabled', 'llmEnabled']
  }[command.action];

  if (!Array.isArray(allowed) || Object.keys(command).some(k => !allowed.includes(k))) return false;
  if (command.action === 'settings' && Object.keys(command).length < 2) return false;
  if (command.action === 'voice' && Object.keys(command).length < 2) return false;
  if (command.action === 'say') return PHRASES.some(p => p.id === command.phraseId);
  if (command.action === 'emotion') return EMOTIONS.includes(command.emotion);
  if (command.action === 'overlay') return OVERLAYS.includes(command.overlay);
  if (command.action === 'game') return GAMES.includes(command.game);
  if (command.action === 'gesture') return GESTURES.includes(command.gesture);
  if (command.action === 'speak') {
    if (typeof command.text !== 'string' || !command.text.trim() || command.text.length > 400) return false;
    if ('emotion' in command && !EMOTIONS.includes(command.emotion)) return false;
    if ('gesture' in command && !GESTURES.includes(command.gesture)) return false;
    if ('overlay' in command && !OVERLAYS.includes(command.overlay)) return false;
    return true;
  }
  if (command.action === 'voice') {
    if ('voiceName' in command && (typeof command.voiceName !== 'string' || command.voiceName.length > 120)) return false;
    if ('pitch' in command && (!Number.isFinite(command.pitch) || command.pitch < 0.5 || command.pitch > 2)) return false;
    if ('rate' in command && (!Number.isFinite(command.rate) || command.rate < 0.5 || command.rate > 2)) return false;
    if ('voiceEngine' in command && !VOICE_ENGINES.includes(command.voiceEngine)) return false;
    if ('geminiVoice' in command && !GEMINI_VOICES.includes(command.geminiVoice)) return false;
    return true;
  }
  if (command.action === 'settings') {
    if ('volume' in command && (!Number.isFinite(command.volume) || command.volume < 0 || command.volume > 1)) return false;
    if ('idleMinutes' in command && (!Number.isFinite(command.idleMinutes) || command.idleMinutes < 1 || command.idleMinutes > 60)) return false;
    for (const key of ['listening', 'idleEnabled', 'llmEnabled']) {
      if (key in command && typeof command[key] !== 'boolean') return false;
    }
  }
  return true;
}

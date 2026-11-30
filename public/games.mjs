// Offline Mini-Games & PR Wheel for Rusty 2.0 iPad Face

export const TRIVIA_BANK = Object.freeze([
  {
    q: 'What microcontroller is the brain inside Rusty 2.0?',
    options: ['ESP32', 'Intel i9', 'Raspberry Pi 5', 'GameBoy CPU'],
    answer: 0
  },
  {
    q: 'Which iconic Mumbai college hosts Xenith Fest?',
    options: ['IIT Bombay', "St. Xavier's College", 'VJTI', 'NMIMS'],
    answer: 1
  },
  {
    q: 'What does BLE stand for in robotics?',
    options: ['Big Laser Engine', 'Bluetooth Low Energy', 'Binary Light Emitter', 'Battery Life Extender'],
    answer: 1
  },
  {
    q: 'Which sensor helps Rusty stop before bumping into you?',
    options: ['Time-of-Flight (ToF)', 'Barometer', 'Thermometer', 'Compass'],
    answer: 0
  },
  {
    q: 'In HTML/JS, what does API stand for?',
    options: ['Automated Pizza Index', 'Application Programming Interface', 'Advanced Power Input', 'Audio Pixel Integrator'],
    answer: 1
  },
  {
    q: 'Which language runs right inside your web browser?',
    options: ['JavaScript', 'C++', 'Rust', 'Assembly'],
    answer: 0
  },
  {
    q: 'What makes Rusty’s arms wave at the fest?',
    options: ['Tiny magnets', 'Servo motors', 'Rubber bands', 'Magic dust'],
    answer: 1
  }
]);

export const WHEEL_SLICES = Object.freeze([
  { label: 'Follow @xenith on Insta!', emotion: 'love', overlay: 'qr', speech: 'You landed on Follow Xenith! Scan my QR code and show my friend for a shoutout!' },
  { label: 'Selfie with Rusty!', emotion: 'happy', overlay: 'photo', speech: 'Selfie time! Tag Xenith in your Instagram story!' },
  { label: 'Rusty Tells a Joke', emotion: 'smirk', overlay: 'none', speech: 'Joke time! Why did the robot go to Xenith? Because it heard the vibes were electric!' },
  { label: 'High-Five a Volunteer', emotion: 'happy', overlay: 'none', speech: 'Go give my human volunteer a huge high-five right now!' },
  { label: 'Robot Dance Party!', emotion: 'happy', overlay: 'none', speech: 'Dance mode! Beep boop wiggle with me!' },
  { label: 'Friendly Robot Roast', emotion: 'smirk', overlay: 'none', speech: 'My sensors say your outfit is so cool it almost overheated my ESP32!' }
]);

export function pickTriviaRound(count = 3) {
  const pool = [...TRIVIA_BANK];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export function matchSpokenTriviaAnswer(transcript, question) {
  if (typeof transcript !== 'string' || !question?.options) return -1;
  const clean = transcript.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return -1;
  const tokens = clean.split(' ');
  const letterMap = {
    a: 0, first: 0, one: 0, '1': 0,
    b: 1, second: 1, two: 1, '2': 1,
    c: 2, third: 2, three: 2, '3': 2,
    d: 3, fourth: 3, four: 3, '4': 3
  };
  for (const w of tokens) {
    if (Object.hasOwn(letterMap, w) && letterMap[w] < question.options.length) {
      // Avoid false match when "a" is used as an article inside a longer sentence unless paired with "option a"
      if (w === 'a' && tokens.length > 2 && !/\boption a\b|\banswer a\b/.test(clean)) continue;
      return letterMap[w];
    }
  }
  // Match by option text words
  let bestIdx = -1, bestHits = 0;
  question.options.forEach((opt, i) => {
    const optWords = opt.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(w => w.length >= 2);
    const hits = optWords.filter(w => clean.includes(w)).length;
    if (hits > bestHits) { bestHits = hits; bestIdx = i; }
  });
  return bestHits > 0 ? bestIdx : -1;
}

export function playRps(userChoice) {
  const choices = ['rock', 'paper', 'scissors'];
  const icons = { rock: '🪨 Rock', paper: '📄 Paper', scissors: '✂️ Scissors' };
  const botChoice = choices[Math.floor(Math.random() * 3)];
  let outcome = 'draw';
  if (
    (userChoice === 'rock' && botChoice === 'scissors') ||
    (userChoice === 'paper' && botChoice === 'rock') ||
    (userChoice === 'scissors' && botChoice === 'paper')
  ) {
    outcome = 'win';
  } else if (userChoice !== botChoice) {
    outcome = 'lose';
  }
  const speech = outcome === 'win'
    ? `I picked ${botChoice}! You beat me! Nice move, human.`
    : outcome === 'lose'
      ? `I picked ${botChoice}! Rusty wins! Better luck next round!`
      : `We both picked ${botChoice}! Great minds think alike!`;
  const emotion = outcome === 'win' ? 'surprised' : outcome === 'lose' ? 'smirk' : 'happy';
  return { userChoice, botChoice, userLabel: icons[userChoice], botLabel: icons[botChoice], outcome, speech, emotion };
}

import { GEMINI_VOICES } from '../public/brain.mjs';

const VOICE_SET = new Set(GEMINI_VOICES);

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

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 400) : '';
    const voice = VOICE_SET.has(body.voice) ? body.voice : 'Puck';
    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    if (!text || !apiKey) return res.status(503).json({ error: 'TTS unavailable' });

    const ttsRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`,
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

    if (!ttsRes.ok) return res.status(502).json({ error: 'Gemini TTS failed' });
    const data = await ttsRes.json();
    const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) return res.status(502).json({ error: 'No audio data' });
    const wavBase64 = inline.mimeType?.includes('L16') || inline.mimeType?.includes('pcm')
      ? pcmToWavBase64(inline.data)
      : inline.data;
    return res.status(200).json({ audioBase64: wavBase64, mimeType: 'audio/wav' });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'TTS failed' });
  }
}

import { DEFAULT_FEST, buildGeminiSystemPrompt, parseGeminiResponse } from '../public/brain.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
    if (!message) return res.status(400).json({ error: 'Empty message' });

    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    if (!apiKey) return res.status(503).json({ error: 'GEMINI_API_KEY not configured' });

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

    if (!geminiRes.ok) return res.status(502).json({ error: `Gemini HTTP ${geminiRes.status}` });
    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = parseGeminiResponse(rawText);
    return res.status(200).json(
      parsed || { reply: 'My circuits got excited! Say that again?', emotion: 'surprised', gesture: 'none', overlay: 'none' }
    );
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Chat failed' });
  }
}

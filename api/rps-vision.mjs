const VALID = new Set(['rock', 'paper', 'scissors', 'invalid']);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.replace(/^data:image\/[a-z]+;base64,/i, '') : '';
    if (!imageBase64) return res.status(400).json({ error: 'Missing imageBase64' });

    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    if (!apiKey) return res.status(503).json({ error: 'GEMINI_API_KEY not configured' });

    const prompt = [
      'Look at the person in front of the camera playing Rock Paper Scissors.',
      'Classify ONLY the clear hand gesture they are holding up:',
      '- "rock": clearly closed fist.',
      '- "paper": clearly open flat hand with fingers extended.',
      '- "scissors": clearly two fingers (index + middle) extended in a V shape.',
      '- "invalid": no hand visible, hand is cut off, unclear/ambiguous, or not a valid rock/paper/scissors gesture.',
      'Return valid JSON ONLY: {"gesture":"rock|paper|scissors|invalid","reason":"short 4-word description"}'
    ].join('\n');

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } }
            ]
          }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 80,
            responseMimeType: 'application/json'
          }
        })
      }
    );

    if (!geminiRes.ok) return res.status(502).json({ error: `Vision HTTP ${geminiRes.status}` });
    const data = await geminiRes.json();
    const raw = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    let parsed = { gesture: 'invalid', reason: 'unclear gesture' };
    try {
      const obj = JSON.parse(raw);
      if (obj && VALID.has(String(obj.gesture).toLowerCase())) {
        parsed = {
          gesture: String(obj.gesture).toLowerCase(),
          reason: String(obj.reason || '').slice(0, 80)
        };
      }
    } catch {}
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Vision failed' });
  }
}

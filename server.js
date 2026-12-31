import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Vérification de santé
app.get('/health', (req, res) => {
  res.json({ status: 'ok', app: 'MB Hook Studio Proxy' });
});

// 1. Proxy Gemini / OpenAI (Génération de script + passe Anti-Slop)
app.post('/api/llm', async (req, res) => {
  try {
    const { provider, apiKey, model, systemPrompt, userPrompt } = req.body;
    if (!apiKey) return res.status(400).json({ error: 'Clé API manquante.' });

    if (provider === 'openai') {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model || 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt || 'Tu es un expert en scripts courts viraux.' },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.7
        })
      });
      const data = await response.json();
      if (!response.ok) return res.status(response.status).json(data);
      return res.json({ text: data.choices?.[0]?.message?.content || '' });
    }

    // Par défaut : Google Gemini
    const geminiModel = model || 'gemini-2.5-flash';
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
          contents: [{ parts: [{ text: userPrompt }] }]
        })
      }
    );
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json(data);
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return res.json({ text });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Proxy Pexels (Suggestions de B-rolls par scène)
app.post('/api/pexels', async (req, res) => {
  try {
    const { apiKey, query, perPage = 4 } = req.body;
    if (!apiKey) return res.status(400).json({ error: 'Clé Pexels manquante.' });

    const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=portrait`;
    const response = await fetch(url, {
      headers: { Authorization: apiKey }
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json(data);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Proxy ElevenLabs (Génération de voix-off MP3)
app.post('/api/elevenlabs', async (req, res) => {
  try {
    const { apiKey, voiceId = '21m00Tcm4TlvDq8ikWAM', text, modelId = 'eleven_multilingual_v2' } = req.body;
    if (!apiKey) return res.status(400).json({ error: 'Clé ElevenLabs manquante.' });

    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': apiKey
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: { stability: 0.45, similarity_boost: 0.75 }
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: errText });
    }

    const audioBuffer = Buffer.from(await response.arrayBuffer());
    res.set('Content-Type', 'audio/mpeg');
    res.send(audioBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`MB Hook Studio Proxy actif sur http://localhost:${PORT}`);
});

// api/neuralos/chat.js - NeuralOS JARVIS SHIELD 3D - Texte
export default async function handler(req, res) {
  // CORS pour Netlify
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { message, history = [], attachments = [], image = null, user = {} } = req.body || {};
    if (!message && attachments.length === 0 && !image) {
      return res.status(400).json({ error: 'Message vide' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY manquante dans Vercel' });

    const systemPrompt = `Tu es JARVIS SHIELD 3D, l'assistant intelligent de NeuralOS. Tu parles français, tu es utile, clair, amical, précis. Tu aides l'utilisateur qui s'appelle ${user.displayName || user.email || 'utilisateur'}. Réponds en français sauf si on te parle dans une autre langue.`;

    const contents = [];
    // Historique (max 20)
    for (const h of history.slice(-20)) {
      contents.push({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(h.content).slice(0, 4000) }] });
    }

    const parts = [];
    if (message) parts.push({ text: String(message).slice(0, 8000) });
    if (image) parts.push({ inline_data: { mime_type: 'image/jpeg', data: String(image).split(',').pop() } });
    // Fichiers images en base64
    for (const f of attachments.slice(0, 5)) {
      if (f.type && f.type.startsWith('image/') && f.data) {
        parts.push({ inline_data: { mime_type: f.type, data: String(f.data).split(',').pop() } });
      } else if (f.name) {
        parts.push({ text: `[Fichier joint: ${f.name}]` });
      }
    }
    contents.push({ role: 'user', parts });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
      })
    });

    const data = await r.json();
    if (!r.ok) {
      console.error('Gemini error:', data);
      return res.status(r.status).json({ error: 'Erreur Gemini', details: data?.error?.message || 'Erreur inconnue' });
    }

    const reply = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || 'Je n’ai pas pu générer de réponse.';
    return res.status(200).json({ reply, response: reply, text: reply });

  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Erreur serveur', details: e.message });
  }
}
// api/neuralos/images.js - NeuralOS JARVIS SHIELD 3D - Images
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { prompt } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'Prompt vide' });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY manquante dans Vercel' });

    // On utilise Gemini Image Generation
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-preview-image-generation:generateContent?key=${apiKey}`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `Generate an image: ${String(prompt).slice(0, 2000)}` }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
      })
    });

    const data = await r.json();
    if (!r.ok) {
      console.error('Gemini Image error:', data);
      // Fallback gratuit si Gemini Image ne marche pas : Pollinations
      const fallback = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${Date.now()}&nologo=true`;
      return res.status(200).json({ imageUrl: fallback, url: fallback });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    for (const p of parts) {
      if (p.inlineData && p.inlineData.data) {
        const b64 = `data:${p.inlineData.mimeType || 'image/png'};base64,${p.inlineData.data}`;
        return res.status(200).json({ imageUrl: b64, url: b64 });
      }
    }

    // Si pas d'image dans la réponse, fallback
    const fallback = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${Date.now()}&nologo=true`;
    return res.status(200).json({ imageUrl: fallback, url: fallback });

  } catch (e) {
    console.error(e);
    const prompt = req.body?.prompt || 'jarvis shield';
    const fallback = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${Date.now()}&nologo=true`;
    return res.status(200).json({ imageUrl: fallback, url: fallback });
  }
}

export default async function handler(req, res) {
  res.setHeader(
    "Access-Control-Allow-Origin",
    "*"
  );

  res.setHeader(
    "Access-Control-Allow-Methods",
    "POST, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Méthode non autorisée."
    });
  }

  try {

    // =========================================
    // 1. CONFIGURATION GEMINI
    // =========================================

    const apiKey = process.env.GEMINI_API_KEY;

    const model =
      process.env.GEMINI_CHAT_MODEL ||
      "gemini-2.5-flash";

    if (!apiKey) {
      console.error(
        "NEURALOS: GEMINI_API_KEY absente"
      );

      return res.status(500).json({
        error: "Configuration Gemini absente dans Vercel."
      });
    }

    // =========================================
    // 2. DONNÉES REÇUES DE NEURALOS
    // =========================================

    const {
      message = "",
      history = [],
      attachments = [],
      image = null,
      user = {}
    } = req.body || {};

    const userMessage =
      String(message || "").trim().slice(0, 8000);

    const safeHistory =
      Array.isArray(history) ? history : [];

    const safeAttachments =
      Array.isArray(attachments) ? attachments : [];

    if (
      !userMessage &&
      safeAttachments.length === 0 &&
      !image
    ) {
      return res.status(400).json({
        error: "Message vide."
      });
    }

    // =========================================
    // 3. IDENTITÉ DE JARVIS
    // =========================================

    const displayName = String(
      user.displayName ||
      user.email ||
      "utilisateur"
    ).slice(0, 100);

    const systemPrompt = `
Tu es JARVIS SHIELD 3D,
l'assistant intelligent de NeuralOS.

Tu réponds en français par défaut.

Tu es :
- utile
- précis
- intelligent
- professionnel
- respectueux
- amical

Tu expliques clairement les sujets
scientifiques, technologiques et généraux.

Tu ne prétends pas disposer de capacités
matérielles ou de données cérébrales réelles
que tu n'as pas reçues.

Nom de l'utilisateur fourni par l'interface :
${displayName}.
`;

    // =========================================
    // 4. HISTORIQUE DES CONVERSATIONS
    // =========================================

    const contents = [];

    const recentHistory =
      safeHistory.slice(-20);

    for (
      let i = 0;
      i < recentHistory.length;
      i++
    ) {
      const h = recentHistory[i];

      if (!h || !h.content) continue;

      const role =
        h.role === "assistant" ||
        h.role === "model"
          ? "model"
          : "user";

      const text =
        String(h.content).slice(0, 4000);

      // Évite de répéter le message actuel
      // déjà enregistré par le frontend.

      if (
        i === recentHistory.length - 1 &&
        role === "user" &&
        text === userMessage
      ) {
        continue;
      }

      // Fusionne les messages consécutifs
      // du même rôle.

      const previous =
        contents[contents.length - 1];

      if (previous && previous.role === role) {
        previous.parts.push({ text });
      } else {
        contents.push({
          role,
          parts: [{ text }]
        });
      }
    }

    // =========================================
    // 5. MESSAGE ACTUEL
    // =========================================

    const parts = [];

    if (userMessage) {
      parts.push({
        text: userMessage
      });
    }

    // =========================================
    // 6. ANALYSE DES IMAGES
    // =========================================

    const supportedImages = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif"
    ];

    let imageCount = 0;

    function addImage(data, type) {
      if (
        !data ||
        !supportedImages.includes(type)
      ) {
        return false;
      }

      const base64 =
        String(data).split(",").pop();

      if (!base64) return false;

      parts.push({
        inlineData: {
          mimeType: type,
          data: base64
        }
      });

      imageCount++;

      return true;
    }

    for (
      const file of safeAttachments.slice(0, 5)
    ) {
      if (!file || !file.data) continue;

      const type =
        String(file.type || "");

      if (type.startsWith("image/")) {
        const added = addImage(
          file.data,
          type
        );

        if (!added) {
          parts.push({
            text:
              "[Format image non pris en charge : " +
              String(file.name || "image") +
              "]"
          });
        }

      } else {
        parts.push({
          text:
            "[Fichier joint non analysé : " +
            String(file.name || "document") +
            "]"
        });
      }
    }

    // Compatibilité avec l'ancien champ image
    // sans envoyer deux fois la même image.

    if (image && imageCount === 0) {
      const match =
        String(image).match(
          /^data:(image\/[^;]+);base64,/
        );

      const mimeType =
        match ? match[1] : "image/jpeg";

      addImage(image, mimeType);
    }

    if (parts.length === 0) {
      return res.status(400).json({
        error: "Aucun contenu exploitable."
      });
    }

    const previous =
      contents[contents.length - 1];

    if (
      previous &&
      previous.role === "user"
    ) {
      previous.parts.push(...parts);
    } else {
      contents.push({
        role: "user",
        parts
      });
    }

    // =========================================
    // 7. CONNEXION GOOGLE GEMINI
    // =========================================

    const url =
      "https://generativelanguage.googleapis.com" +
      "/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent";

    console.log(
      "NEURALOS: Appel Gemini, modèle:",
      model
    );

    const response = await fetch(url, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },

      body: JSON.stringify({

        systemInstruction: {
          parts: [{
            text: systemPrompt
          }]
        },

        contents,

        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 2048
        }

      })
    });

    // =========================================
    // 8. ANALYSE DE LA RÉPONSE GOOGLE
    // =========================================

    const rawResponse = await response.text();

    let data;

    try {
      data = JSON.parse(rawResponse);
    } catch {
      console.error(
        "NEURALOS: Réponse Gemini non JSON",
        response.status
      );

      return res.status(502).json({
        error: "Réponse invalide de Gemini."
      });
    }

    if (!response.ok) {

      const geminiError =
        data?.error?.message ||
        "Erreur Gemini inconnue.";

      console.error(
        "NEURALOS GEMINI ERROR:",
        response.status,
        geminiError
      );

      let friendlyError =
        "Impossible de contacter Gemini.";

      if (response.status === 400) {
        friendlyError =
          "Requête Gemini invalide. Vérifiez le modèle et les données.";
      }

      if (response.status === 401) {
        friendlyError =
          "Authentification Gemini refusée.";
      }

      if (response.status === 403) {
        friendlyError =
          "Clé Gemini refusée ou API non autorisée.";
      }

      if (response.status === 404) {
        friendlyError =
          "Modèle Gemini introuvable ou indisponible.";
      }

      if (response.status === 429) {
        friendlyError =
          "Quota Gemini atteint. Réessayez plus tard.";
      }

      if (response.status >= 500) {
        friendlyError =
          "Service Gemini temporairement indisponible.";
      }

      return res.status(502).json({
        error: friendlyError,
        providerStatus: response.status
      });
    }

    // =========================================
    // 9. EXTRACTION DE LA RÉPONSE
    // =========================================

    const reply =
      data?.candidates?.[0]
        ?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

    if (!reply) {

      const reason =
        data?.promptFeedback?.blockReason ||
        data?.candidates?.[0]?.finishReason ||
        "Aucune réponse générée.";

      console.warn(
        "NEURALOS: Réponse vide",
        reason
      );

      return res.status(422).json({
        error:
          "Gemini n'a pas produit de réponse.",
        reason
      });
    }

    // =========================================
    // 10. RÉPONSE À JARVIS SHIELD 3D
    // =========================================

    console.log(
      "NEURALOS: Réponse Gemini réussie"
    );

    return res.status(200).json({

      success: true,

      reply: reply,

      response: reply,

      text: reply,

      model: model

    });

  } catch (error) {

    // =========================================
    // 11. PROTECTION CONTRE LES ERREURS
    // =========================================

    console.error(
      "NEURALOS SERVER ERROR:",
      error?.name || "Error",
      error?.message || "Erreur inconnue"
    );

    return res.status(500).json({

      success: false,

      error:
        "Erreur interne du serveur NeuralOS."

    });

  }
}

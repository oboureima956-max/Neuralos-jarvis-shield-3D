// ==========================================================
// NEURALOS — JARVIS SHIELD 3D
// API GENERATION D'IMAGES GEMINI
// Version : 2.0.0
// Plateforme : Vercel
// ==========================================================

export default async function handler(req, res) {

  // --------------------------------------------------------
  // 1. METHODE HTTP
  // --------------------------------------------------------

  res.setHeader(
    "Allow",
    "POST"
  );

  res.setHeader(
    "Cache-Control",
    "no-store"
  );

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Méthode non autorisée. Utilisez POST."
    });
  }

  try {

    // ------------------------------------------------------
    // 2. CONFIGURATION GEMINI
    // ------------------------------------------------------

    const apiKey =
      process.env.GEMINI_API_KEY;

    const model =
      process.env.GEMINI_IMAGE_MODEL ||
      "gemini-3.1-flash-image";

    if (!apiKey) {
      console.error(
        "[NEURALOS IMAGE] Clé Gemini absente."
      );

      return res.status(500).json({
        success: false,
        error: "Configuration Gemini manquante.",
        details:
          "Ajoutez GEMINI_API_KEY dans les variables d'environnement Vercel."
      });
    }

    // ------------------------------------------------------
    // 3. VALIDATION DU PROMPT
    // ------------------------------------------------------

    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body || {};

    const { prompt } = body;

    if (
      typeof prompt !== "string" ||
      !prompt.trim()
    ) {
      return res.status(400).json({
        success: false,
        error:
          "La description de l'image est vide."
      });
    }

    const cleanPrompt = prompt.trim();

    if (cleanPrompt.length > 2000) {
      return res.status(400).json({
        success: false,
        error:
          "Description trop longue.",
        details:
          "Maximum autorisé : 2000 caractères."
      });
    }

    // ------------------------------------------------------
    // 4. PREPARATION DE LA REQUETE
    // ------------------------------------------------------

    const endpoint =
      "https://generativelanguage.googleapis.com" +
      "/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent";

    const payload = {
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                "Create an image based on the following description: " +
                cleanPrompt
            }
          ]
        }
      ],

      generationConfig: {
        responseModalities: [
          "IMAGE"
        ]
      }
    };

    console.log(
      "[NEURALOS IMAGE] Modèle :",
      model
    );

    console.log(
      "[NEURALOS IMAGE] Longueur prompt :",
      cleanPrompt.length
    );

    // ------------------------------------------------------
    // 5. COMMUNICATION AVEC GEMINI
    // ------------------------------------------------------

    const controller =
      new AbortController();

    const timeout =
      setTimeout(
        () => controller.abort(),
        50000
      );

    let response;

    try {

      response = await fetch(endpoint, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },

        body: JSON.stringify(payload),

        signal: controller.signal
      });

    } finally {

      clearTimeout(timeout);

    }

    // ------------------------------------------------------
    // 6. LECTURE DE LA REPONSE
    // ------------------------------------------------------

    const rawText =
      await response.text();

    let data;

    try {

      data = JSON.parse(rawText);

    } catch {

      console.error(
        "[NEURALOS IMAGE] Réponse non JSON."
      );

      return res.status(502).json({
        success: false,
        error:
          "Réponse invalide du serveur Gemini."
      });

    }

    // ------------------------------------------------------
    // 7. ERREURS GEMINI
    // ------------------------------------------------------

    if (!response.ok) {

      const detail =
        data?.error?.message ||
        "Erreur inconnue Gemini.";

      console.error(
        "[NEURALOS IMAGE] Erreur Gemini :",
        response.status,
        detail
      );

      return res.status(502).json({
        success: false,
        error:
          "La génération Gemini a échoué.",
        details: detail,
        providerStatus: response.status,
        provider: "Google Gemini"
      });

    }

    // ------------------------------------------------------
    // 8. EXTRACTION DE L'IMAGE
    // ------------------------------------------------------

    const parts =
      data?.candidates?.[0]
        ?.content?.parts || [];

    const imagePart = parts.find(
      part =>
        part?.inlineData?.data ||
        part?.inline_data?.data
    );

    const imageData =
      imagePart?.inlineData ||
      imagePart?.inline_data;

    if (!imageData?.data) {

      const reason =
        data?.candidates?.[0]
          ?.finishReason ||
        data?.promptFeedback
          ?.blockReason ||
        "Aucune image retournée.";

      console.error(
        "[NEURALOS IMAGE] Image absente :",
        reason
      );

      return res.status(502).json({
        success: false,
        error:
          "Gemini n'a pas retourné d'image.",
        details: reason,
        provider: "Google Gemini"
      });

    }

    // ------------------------------------------------------
    // 9. VERIFICATION DU FORMAT
    // ------------------------------------------------------

    const mimeType =
      imageData.mimeType ||
      imageData.mime_type ||
      "image/png";

    const allowedTypes = [
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif"
    ];

    if (!allowedTypes.includes(mimeType)) {
      return res.status(502).json({
        success: false,
        error:
          "Format d'image non compatible."
      });
    }

    const base64 = imageData.data;

    if (
      typeof base64 !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
    ) {
      return res.status(502).json({
        success: false,
        error:
          "Données image invalides."
      });
    }

    const imageUrl =
      "data:" +
      mimeType +
      ";base64," +
      base64;

    // ------------------------------------------------------
    // 10. REPONSE COMPATIBLE INDEX.HTML
    // ------------------------------------------------------

    console.log(
      "[NEURALOS IMAGE] Génération réussie."
    );

    return res.status(200).json({
      success: true,

      provider: "Google Gemini",

      model: model,

      mimeType: mimeType,

      imageUrl: imageUrl,

      url: imageUrl,

      message:
        "Image générée avec succès par Gemini."
    });

  } catch (error) {

    // ------------------------------------------------------
    // 11. GESTION DES ERREURS SERVEUR
    // ------------------------------------------------------

    if (error?.name === "AbortError") {

      console.error(
        "[NEURALOS IMAGE] Délai dépassé."
      );

      return res.status(504).json({
        success: false,
        error:
          "La génération a pris trop de temps.",
        details:
          "Veuillez réessayer."
      });

    }

    console.error(
      "[NEURALOS IMAGE] Erreur serveur :",
      error
    );

    return res.status(500).json({
      success: false,
      error:
        "Erreur interne du serveur NeuralOS.",
      details:
        error?.message ||
        "Erreur inconnue."
    });

  }

}
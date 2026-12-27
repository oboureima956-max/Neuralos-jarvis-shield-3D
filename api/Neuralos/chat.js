// ==========================================================
// NEURALOS — JARVIS SHIELD 3D
// API CHAT GEMINI
// Version : 2.1.0
// Plateforme : Vercel
// ==========================================================

import { createPublicKey, verify } from "node:crypto";

const FIREBASE_PROJECT_ID =
  "centering-force-481723-b4";

let googleKeysCache = null;
let googleKeysExpiry = 0;

async function getGoogleKeys() {

  if (
    googleKeysCache &&
    Date.now() < googleKeysExpiry
  ) {
    return googleKeysCache;
  }

  const response = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  );

  if (!response.ok) {
    throw new Error("Clés Google indisponibles.");
  }

  const data = await response.json();

  googleKeysCache = data.keys || [];

  googleKeysExpiry =
    Date.now() + 60 * 60 * 1000;

  return googleKeysCache;
}

function decodeBase64Url(value) {

  return Buffer.from(
    value.replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  );
}

async function verifyFirebaseToken(req) {

  const header =
    req.headers.authorization || "";

  if (!header.startsWith("Bearer ")) {
    return null;
  }

  const token = header.slice(7).trim();

  const parts = token.split(".");

  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, signature] =
    parts;

  let tokenHeader;
  let payload;

  try {

    tokenHeader = JSON.parse(
      decodeBase64Url(encodedHeader).toString("utf8")
    );

    payload = JSON.parse(
      decodeBase64Url(encodedPayload).toString("utf8")
    );

  } catch {
    return null;
  }

  if (tokenHeader.alg !== "RS256") return null;

  const now = Math.floor(Date.now() / 1000);

  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !==
      "https://securetoken.google.com/" +
        FIREBASE_PROJECT_ID ||
    !payload.sub ||
    payload.exp <= now ||
    payload.iat > now + 60 ||
    payload.email_verified !== true
  ) {
    return null;
  }

  const keys = await getGoogleKeys();

  const jwk = keys.find(
    key => key.kid === tokenHeader.kid
  );

  if (!jwk) return null;

  const publicKey = createPublicKey({
    key: jwk,
    format: "jwk"
  });

  const valid = verify(
    "RSA-SHA256",
    Buffer.from(encodedHeader + "." + encodedPayload),
    publicKey,
    decodeBase64Url(signature)
  );

  return valid ? payload : null;
}

export default async function handler(req, res) {

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Allow", "POST");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Méthode non autorisée. Utilisez POST."
    });
  }

  try {

    // =========================================
    // 1. AUTHENTIFICATION FIREBASE
    // =========================================

    const authUser =
      await verifyFirebaseToken(req);

    if (!authUser) {
      return res.status(401).json({
        success: false,
        error: "Connexion requise ou session expirée."
      });
    }

    // =========================================
    // 2. CONFIGURATION GEMINI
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
        success: false,
        error: "Configuration Gemini absente dans Vercel."
      });
    }

    // =========================================
    // 3. DONNÉES REÇUES DE NEURALOS
    // =========================================

    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body || {};

    const {
      message = "",
      history = [],
      attachments = [],
      image = null
    } = body;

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
        success: false,
        error: "Message vide."
      });
    }

    // =========================================
    // 4. IDENTITÉ DE JARVIS
    // =========================================

    const displayName = String(
      authUser.name ||
      authUser.email ||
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

Nom de l'utilisateur authentifié :
${displayName}.
`;

    // =========================================
    // 5. HISTORIQUE DES CONVERSATIONS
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

      if (
        i === recentHistory.length - 1 &&
        role === "user" &&
        text === userMessage
      ) {
        continue;
      }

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

    while (
      contents.length > 0 &&
      contents[0].role === "model"
    ) {
      contents.shift();
    }

    // =========================================
    // 6. MESSAGE ACTUEL ET PIÈCES JOINTES
    // =========================================

    const parts = [];

    if (userMessage) {
      parts.push({ text: userMessage });
    }

    const supportedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "application/pdf",
      "text/plain"
    ];

    const MAX_ENCODED_TOTAL =
      2.8 * 1024 * 1024;

    let encodedTotal = 0;
    let fileCount = 0;

    function addFile(data, type) {

      if (
        !data ||
        !supportedTypes.includes(type)
      ) {
        return false;
      }

      const base64 =
        String(data).split(",").pop();

      if (!base64) return false;

      encodedTotal += base64.length;

      if (encodedTotal > MAX_ENCODED_TOTAL) {
        return false;
      }

      parts.push({
        inlineData: {
          mimeType: type,
          data: base64
        }
      });

      fileCount++;

      return true;
    }

    for (
      const file of safeAttachments.slice(0, 5)
    ) {
      if (!file || !file.data) continue;

      let type =
        String(file.type || "");

      if (
        !type &&
        String(file.name || "")
          .toLowerCase()
          .endsWith(".txt")
      ) {
        type = "text/plain";
      }

      const added = addFile(file.data, type);

      if (!added) {
        parts.push({
          text:
            "[Fichier non analysé : " +
            String(file.name || "document") +
            "]"
        });
      }
    }

    if (image && fileCount === 0) {

      const match =
        String(image).match(
          /^data:(image\/[^;]+);base64,/
        );

      const mimeType =
        match ? match[1] : "image/jpeg";

      addFile(image, mimeType);
    }

    if (parts.length === 0) {
      return res.status(400).json({
        success: false,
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

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      55000
    );

    let response;

    try {

      response = await fetch(url, {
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
            maxOutputTokens: 4096
          }

        }),

        signal: controller.signal
      });

    } finally {
      clearTimeout(timeout);
    }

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
        success: false,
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
        success: false,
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
        success: false,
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

    if (error?.name === "AbortError") {
      return res.status(504).json({
        success: false,
        error: "Gemini a mis trop de temps à répondre."
      });
    }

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
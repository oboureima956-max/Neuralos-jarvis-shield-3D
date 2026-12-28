// NEURALOS — JARVIS SHIELD 3D
// Fonction chat Netlify
// Version : 3.0.0

import { createPublicKey, verify } from "node:crypto";

const FIREBASE_PROJECT_ID =
  "centering-force-481723-b4";

let googleKeysCache = null;
let googleKeysExpiry = 0;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

async function getGoogleKeys() {
  if (googleKeysCache && Date.now() < googleKeysExpiry) {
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
  googleKeysExpiry = Date.now() + 60 * 60 * 1000;
  return googleKeysCache;
}

function decodeBase64Url(value) {
  return Buffer.from(
    value.replace(/-/g, "+").replace(/_/g, "/"),
    "base64"
  );
}

async function verifyFirebaseToken(req) {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return null;

  const token = header.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, signature] = parts;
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
      "https://securetoken.google.com/" + FIREBASE_PROJECT_ID ||
    !payload.sub ||
    payload.exp <= now ||
    payload.iat > now + 60 ||
    payload.email_verified !== true
  ) {
    return null;
  }

  const keys = await getGoogleKeys();
  const jwk = keys.find(key => key.kid === tokenHeader.kid);
  if (!jwk) return null;

  const publicKey = createPublicKey({ key: jwk, format: "jwk" });

  const valid = verify(
    "RSA-SHA256",
    Buffer.from(encodedHeader + "." + encodedPayload),
    publicKey,
    decodeBase64Url(signature)
  );

  return valid ? payload : null;
}

export default async (req) => {

  if (req.method !== "POST") {
    return json({
      success: false,
      error: "Méthode non autorisée. Utilisez POST."
    }, 405);
  }

  try {

    const authUser = await verifyFirebaseToken(req);

    if (!authUser) {
      return json({
        success: false,
        error: "Connexion requise ou session expirée."
      }, 401);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const model = "gemini-3.8-flash";

    if (!apiKey) {
      console.error("NEURALOS: GEMINI_API_KEY absente");
      return json({
        success: false,
        error: "Configuration Gemini absente dans Netlify."
      }, 500);
    }

    const body = await req.json().catch(() => ({}));

    const {
      message = "",
      history = [],
      attachments = [],
      image = null
    } = body;

    const userMessage =
      String(message || "").trim().slice(0, 8000);

    const safeHistory = Array.isArray(history) ? history : [];
    const safeAttachments =
      Array.isArray(attachments) ? attachments : [];

    if (!userMessage && safeAttachments.length === 0 && !image) {
      return json({
        success: false,
        error: "Message vide."
      }, 400);
    }

    const displayName = String(
      authUser.name || authUser.email || "utilisateur"
    ).slice(0, 100);

    const systemPrompt = `
Tu es JARVIS SHIELD 3D,
l'assistant intelligent de NeuralOS.
Tu réponds en français par défaut.
Tu es utile, précis, intelligent,
professionnel, respectueux et amical.
Tu expliques clairement les sujets
scientifiques, technologiques et généraux.
Tu ne prétends pas disposer de capacités
matérielles ou de données cérébrales réelles
que tu n'as pas reçues.
Nom de l'utilisateur authentifié : ${displayName}.
`;

    const contents = [];
    const recentHistory = safeHistory.slice(-20);

    for (let i = 0; i < recentHistory.length; i++) {
      const h = recentHistory[i];
      if (!h || !h.content) continue;

      const role =
        h.role === "assistant" || h.role === "model"
          ? "model"
          : "user";

      const text = String(h.content).slice(0, 4000);

      if (
        i === recentHistory.length - 1 &&
        role === "user" &&
        text === userMessage
      ) {
        continue;
      }

      const previous = contents[contents.length - 1];

      if (previous && previous.role === role) {
        previous.parts.push({ text });
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    }

    while (contents.length > 0 && contents[0].role === "model") {
      contents.shift();
    }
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

    const MAX_ENCODED_TOTAL = 2.8 * 1024 * 1024;
    let encodedTotal = 0;
    let fileCount = 0;

    function addFile(data, type) {
      if (!data || !supportedTypes.includes(type)) {
        return false;
      }
      const base64 = String(data).split(",").pop();
      if (!base64) return false;

      encodedTotal += base64.length;
      if (encodedTotal > MAX_ENCODED_TOTAL) return false;

      parts.push({
        inlineData: { mimeType: type, data: base64 }
      });
      fileCount++;
      return true;
    }

    for (const file of safeAttachments.slice(0, 5)) {
      if (!file || !file.data) continue;

      let type = String(file.type || "");

      if (
        !type &&
        String(file.name || "").toLowerCase().endsWith(".txt")
      ) {
        type = "text/plain";
      }

      const added = addFile(file.data, type);

      if (!added) {
        parts.push({
          text:
            "[Fichier non analysé : " +
            String(file.name || "document") + "]"
        });
      }
    }

    if (image && fileCount === 0) {
      const match = String(image).match(
        /^data:(image\/[^;]+);base64,/
      );
      const mimeType = match ? match[1] : "image/jpeg";
      addFile(image, mimeType);
    }

    if (parts.length === 0) {
      return json({
        success: false,
        error: "Aucun contenu exploitable."
      }, 400);
    }

    const previous = contents[contents.length - 1];

    if (previous && previous.role === "user") {
      previous.parts.push(...parts);
    } else {
      contents.push({ role: "user", parts });
    }

    const url =
      "https://generativelanguage.googleapis.com" +
      "/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent";

    console.log("NEURALOS: Appel Gemini, modèle:", model);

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
            parts: [{ text: systemPrompt }]
          },
          contents,
          generationConfig: {
            maxOutputTokens: 4096
          }
        }),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const rawResponse = await response.text();
    let data;

    try {
      data = JSON.parse(rawResponse);
    } catch {
      console.error(
        "NEURALOS: Réponse Gemini non JSON",
        response.status
      );
      return json({
        success: false,
        error: "Réponse invalide de Gemini."
      }, 502);
    }

    if (!response.ok) {
      const geminiError =
        data?.error?.message || "Erreur Gemini inconnue.";

      console.error(
        "NEURALOS GEMINI ERROR:",
        response.status,
        geminiError
      );

      let friendlyError = "Impossible de contacter Gemini.";

      if (response.status === 400) {
        friendlyError =
          "Requête Gemini invalide. Vérifiez le modèle et les données.";
      }
      if (response.status === 401) {
        friendlyError = "Authentification Gemini refusée.";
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

      return json({
        success: false,
        error: friendlyError,
        providerStatus: response.status
      }, 502);
    }

    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

    if (!reply) {
      const reason =
        data?.promptFeedback?.blockReason ||
        data?.candidates?.[0]?.finishReason ||
        "Aucune réponse générée.";

      console.warn("NEURALOS: Réponse vide", reason);

      return json({
        success: false,
        error: "Gemini n'a pas produit de réponse.",
        reason
      }, 422);
    }

    console.log("NEURALOS: Réponse Gemini réussie");

    return json({
      success: true,
      reply: reply,
      response: reply,
      text: reply,
      model: model
    });

  } catch (error) {

    if (error?.name === "AbortError") {
      return json({
        success: false,
        error: "Gemini a mis trop de temps à répondre."
      }, 504);
    }

    console.error(
      "NEURALOS SERVER ERROR:",
      error?.name || "Error",
      error?.message || "Erreur inconnue"
    );

    return json({
      success: false,
      error: "Erreur interne du serveur NeuralOS."
    }, 500);
  }
};
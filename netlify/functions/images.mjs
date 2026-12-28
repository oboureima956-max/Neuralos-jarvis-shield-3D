// NEURALOS — JARVIS SHIELD 3D
// Fonction génération d'images Netlify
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

    const model =
      process.env.GEMINI_IMAGE_MODEL ||
      "gemini-3.1-flash-image";

    if (!apiKey) {
      console.error("NEURALOS IMAGE: GEMINI_API_KEY absente");
      return json({
        success: false,
        error: "Configuration Gemini manquante."
      }, 500);
    }

    const body = await req.json().catch(() => ({}));
    const { prompt } = body;

    if (typeof prompt !== "string" || !prompt.trim()) {
      return json({
        success: false,
        error: "La description de l'image est vide."
      }, 400);
    }

    const cleanPrompt = prompt.trim();

    if (cleanPrompt.length > 2000) {
      return json({
        success: false,
        error:
          "Description trop longue. Maximum : 2000 caractères."
      }, 400);
    }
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
        responseModalities: ["TEXT", "IMAGE"]
      }
    };

    console.log("NEURALOS IMAGE: Modèle:", model);
    console.log(
      "NEURALOS IMAGE: Longueur prompt:",
      cleanPrompt.length
    );

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      55000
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

    const rawText = await response.text();
    let data;

    try {
      data = JSON.parse(rawText);
    } catch {
      console.error("NEURALOS IMAGE: Réponse non JSON");
      return json({
        success: false,
        error: "Réponse invalide du serveur Gemini."
      }, 502);
    }

    if (!response.ok) {
      const detail =
        data?.error?.message || "Erreur inconnue Gemini.";

      console.error(
        "NEURALOS IMAGE: Erreur Gemini:",
        response.status,
        detail
      );

      let friendlyError =
        "La génération Gemini a échoué.";

      if (response.status === 400) {
        friendlyError =
          "Requête image invalide. Vérifiez le modèle et la description.";
      }
      if (response.status === 401) {
        friendlyError =
          "Authentification Gemini refusée.";
      }
      if (response.status === 403) {
        friendlyError =
          "Clé Gemini refusée ou modèle image non autorisé.";
      }
      if (response.status === 404) {
        friendlyError =
          "Modèle image introuvable ou indisponible.";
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

    const parts =
      data?.candidates?.[0]?.content?.parts || [];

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
        data?.candidates?.[0]?.finishReason ||
        data?.promptFeedback?.blockReason ||
        "Aucune image retournée.";

      console.error(
        "NEURALOS IMAGE: Image absente:",
        reason
      );

      return json({
        success: false,
        error: "Gemini n'a pas retourné d'image.",
        reason
      }, 502);
    }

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
      return json({
        success: false,
        error: "Format d'image non compatible."
      }, 502);
    }

    const base64 = imageData.data;

    if (
      typeof base64 !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
    ) {
      return json({
        success: false,
        error: "Données image invalides."
      }, 502);
    }

    const imageUrl =
      "data:" + mimeType + ";base64," + base64;

    console.log("NEURALOS IMAGE: Génération réussie");

    return json({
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

    if (error?.name === "AbortError") {
      console.error("NEURALOS IMAGE: Délai dépassé");
      return json({
        success: false,
        error:
          "La génération a pris trop de temps. Veuillez réessayer."
      }, 504);
    }

    console.error(
      "NEURALOS IMAGE: Erreur serveur:",
      error?.name || "Error",
      error?.message || "Erreur inconnue"
    );

    return json({
      success: false,
      error: "Erreur interne du serveur NeuralOS."
    }, 500);
  }
};
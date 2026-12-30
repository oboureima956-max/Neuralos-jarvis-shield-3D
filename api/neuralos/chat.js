// ==========================================================
// NEURALOS — JARVIS SHIELD 3D
// API CHAT GEMINI
// Version : 2.2.0
// Plateforme : Vercel
// Fichier : api/neuralos/chat.js
// ==========================================================

import {
  createPublicKey,
  verify
} from "node:crypto";

// ==========================================================
// 1. CONFIGURATION GENERALE
// ==========================================================

const FIREBASE_PROJECT_ID =
  "centering-force-481723-b4";

const GEMINI_MODEL =
  "gemini-3.5-flash-lite";

const BACKEND_VERSION =
  "NEURALOS-CHAT-2.2.0-FIX-20261230";

const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models";

const MAX_MESSAGE_LENGTH = 8000;

const MAX_HISTORY_ITEMS = 20;

const MAX_HISTORY_TEXT = 4000;

const MAX_FILES = 5;

const MAX_ENCODED_TOTAL =
  Math.floor(2.8 * 1024 * 1024);

const GEMINI_TIMEOUT = 25000;

const SUPPORTED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain"
];

// ==========================================================
// 2. CACHE DES CLES PUBLIQUES GOOGLE
// ==========================================================

let googleKeysCache = null;

let googleKeysExpiry = 0;

async function getGoogleKeys(
  forceRefresh = false
) {

  if (
    !forceRefresh &&
    googleKeysCache &&
    Date.now() < googleKeysExpiry
  ) {
    return googleKeysCache;
  }

  const response = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  );

  if (!response.ok) {

    throw new Error(
      "Clés publiques Google indisponibles."
    );

  }

  const data = await response.json();

  if (
    !Array.isArray(data.keys) ||
    data.keys.length === 0
  ) {

    throw new Error(
      "Clés publiques Google invalides."
    );

  }

  googleKeysCache = data.keys;

  googleKeysExpiry =
    Date.now() + 60 * 60 * 1000;

  return googleKeysCache;

}

// ==========================================================
// 3. DECODAGE BASE64URL
// ==========================================================

function decodeBase64Url(value) {

  return Buffer.from(
    String(value),
    "base64url"
  );

}

// ==========================================================
// 4. VERIFICATION DU JETON FIREBASE
// ==========================================================

async function verifyFirebaseToken(req) {

  const authorization =
    req.headers.authorization || "";

  if (
    typeof authorization !== "string" ||
    !authorization.startsWith("Bearer ")
  ) {

    return null;

  }

  const token =
    authorization.slice(7).trim();

  if (
    !token ||
    token.length > 20000
  ) {

    return null;

  }

  const parts = token.split(".");

  if (parts.length !== 3) {

    return null;

  }

  const [
    encodedHeader,
    encodedPayload,
    signature
  ] = parts;

  let tokenHeader;

  let payload;

  try {

    tokenHeader = JSON.parse(
      decodeBase64Url(
        encodedHeader
      ).toString("utf8")
    );

    payload = JSON.parse(
      decodeBase64Url(
        encodedPayload
      ).toString("utf8")
    );

  } catch {

    return null;

  }

  if (
    tokenHeader.alg !== "RS256" ||
    typeof tokenHeader.kid !== "string" ||
    !tokenHeader.kid
  ) {

    return null;

  }

  const now =
    Math.floor(Date.now() / 1000);

  const expectedIssuer =
    "https://securetoken.google.com/" +
    FIREBASE_PROJECT_ID;

  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== expectedIssuer ||
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    payload.sub.length > 128 ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= now ||
    !Number.isFinite(payload.iat) ||
    payload.iat > now + 60 ||
    !Number.isFinite(payload.auth_time) ||
    payload.auth_time > now + 60 ||
    payload.email_verified !== true
  ) {

    return null;

  }

  let keys = await getGoogleKeys();

  let jwk = keys.find(
    key => key.kid === tokenHeader.kid
  );

  // Actualisation du cache si la clé
  // de signature Google a changé.

  if (!jwk) {

    keys = await getGoogleKeys(true);

    jwk = keys.find(
      key => key.kid === tokenHeader.kid
    );

  }

  if (!jwk) {

    return null;

  }

  try {

    const publicKey = createPublicKey({

      key: jwk,

      format: "jwk"

    });

    const valid = verify(

      "RSA-SHA256",

      Buffer.from(
        encodedHeader + "." + encodedPayload
      ),

      publicKey,

      decodeBase64Url(signature)

    );

    return valid ? payload : null;

  } catch {

    return null;

  }

}

// ==========================================================
// 5. VALIDATION BASE64
// ==========================================================

function extractBase64(value) {

  if (typeof value !== "string") {

    return null;

  }

  const clean = value.trim();

  if (!clean) {

    return null;

  }

  const commaIndex = clean.indexOf(",");

  let base64 = clean;

  if (commaIndex !== -1) {

    const prefix =
      clean.slice(0, commaIndex);

    if (
      !/^data:[^,]+;base64$/i.test(prefix)
    ) {

      return null;

    }

    base64 =
      clean.slice(commaIndex + 1);

  }

  if (
    !base64 ||
    base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  ) {

    return null;

  }

  return base64;

}

// ==========================================================
// 6. NORMALISATION DES MESSAGES
// ==========================================================

function getHistoryText(item) {

  if (!item || typeof item !== "object") {

    return "";

  }

  const value =
    item.content ??
    item.text ??
    item.message ??
    "";

  if (typeof value !== "string") {

    return "";

  }

  return value
    .trim()
    .slice(0, MAX_HISTORY_TEXT);

}

// ==========================================================
// 7. FONCTION PRINCIPALE VERCEL
// ==========================================================

export default async function handler(req, res) {

  res.setHeader(
    "Cache-Control",
    "no-store"
  );

  res.setHeader(
    "Allow",
    "POST"
  );

  // Signature de cette version du backend.
  // Visible dans les journaux Vercel.

  console.log(
    "NEURALOS BACKEND VERSION:",
    BACKEND_VERSION
  );

  console.log(
    "NEURALOS GEMINI MODEL:",
    GEMINI_MODEL
  );

  if (req.method !== "POST") {

    return res.status(405).json({

      success: false,

      error:
        "Méthode non autorisée. Utilisez POST."

    });

  }

  try {

    // ======================================================
    // 8. AUTHENTIFICATION FIREBASE
    // ======================================================

    const authUser =
      await verifyFirebaseToken(req);

    if (!authUser) {

      return res.status(401).json({

        success: false,

        error:
          "Connexion requise ou session expirée."

      });

    }

    // ======================================================
    // 9. CONFIGURATION DE LA CLE GEMINI
    // ======================================================

    const apiKey =
      process.env.GEMINI_API_KEY;

    if (!apiKey) {

      console.error(
        "NEURALOS: GEMINI_API_KEY absente"
      );

      return res.status(500).json({

        success: false,

        error:
          "Configuration Gemini absente dans Vercel."

      });

    }

    // ======================================================
    // 10. RECEPTION DES DONNEES NEURALOS
    // ======================================================

    let body;

    try {

      body =
        typeof req.body === "string"
          ? JSON.parse(req.body)
          : req.body || {};

    } catch {

      return res.status(400).json({

        success: false,

        error:
          "Format JSON de la requête invalide."

      });

    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {

      return res.status(400).json({

        success: false,

        error:
          "Données de requête invalides."

      });

    }

    const {
      message = "",
      attachments = [],
      image = null
    } = body;

    const history =
      body.history ??
      body.conversationHistory ??
      [];

    const userMessage =
      typeof message === "string"
        ? message
            .trim()
            .slice(0, MAX_MESSAGE_LENGTH)
        : "";

    const safeHistory =
      Array.isArray(history)
        ? history
        : [];

    const safeAttachments =
      Array.isArray(attachments)
        ? attachments
        : [];

    if (
      safeAttachments.length > MAX_FILES
    ) {

      return res.status(400).json({

        success: false,

        error:
          "Maximum de 5 pièces jointes autorisées."

      });

    }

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

    // ======================================================
    // 11. IDENTITE DE JARVIS SHIELD 3D
    // ======================================================

    const displayName = String(

      authUser.name ||
      authUser.email ||
      "utilisateur"

    ).slice(0, 100);

    const systemPrompt = `
Tu es JARVIS SHIELD 3D,
l'assistant intelligent de NeuralOS.

Tu réponds en français par défaut,
sauf si l'utilisateur demande
une autre langue.

Tu es :

- utile
- précis
- intelligent
- professionnel
- respectueux
- amical

Tu expliques clairement les sujets
scientifiques, technologiques,
informatiques et généraux.

Tu peux aider à analyser du texte,
du code, des images et des documents
lorsqu'ils te sont réellement transmis.

Tu ne prétends jamais disposer
de capacités matérielles,
de capteurs EEG ou de données
cérébrales réelles que tu n'as pas reçues.

Tu distingues les simulations
des mesures matérielles réelles.

Tu ne prétends pas avoir effectué
une action ou un test non réalisé.

Tu reconnais les limites de tes
connaissances et les incertitudes.

Nom de l'utilisateur authentifié :
${displayName}.
`;

    // ======================================================
    // 12. HISTORIQUE DES CONVERSATIONS
    // ======================================================

    const contents = [];

    const recentHistory =
      safeHistory.slice(
        -MAX_HISTORY_ITEMS
      );

    for (

      let i = 0;

      i < recentHistory.length;

      i++

    ) {

      const item =
        recentHistory[i];

      const text =
        getHistoryText(item);

      if (!text) {

        continue;

      }

      const role =

        item.role === "assistant" ||
        item.role === "model" ||
        item.role === "jarvis"

          ? "model"

          : "user";

      // Eviter de répéter le message
      // actuel s'il figure déjà
      // à la fin de l'historique.

      if (

        i === recentHistory.length - 1 &&
        role === "user" &&
        text === userMessage

      ) {

        continue;

      }

      const previous =

        contents[
          contents.length - 1
        ];

      if (
        previous &&
        previous.role === role
      ) {

        previous.parts.push({

          text

        });

      } else {

        contents.push({

          role,

          parts: [

            { text }

          ]

        });

      }

    }

    // Gemini ne doit pas commencer
    // l'historique par une réponse
    // du modèle.

    while (

      contents.length > 0 &&
      contents[0].role === "model"

    ) {

      contents.shift();

    }

    // ======================================================
    // SUITE OBLIGATOIRE DANS LE BLOC 2/2
    // ======================================================
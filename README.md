# 🛡️ NeuralOS - JARVIS SHIELD 3D

> Ton assistant IA personnel 3D, sécurisé, avec chat, vocal, vision et génération d'images.

![NeuralOS](neuralos-jarvis-shield-3d.png)

**Démo Live :** https://beamish-pothos-0b88c5.netlify.app  
**API Live :** https://neuralos-jarvis-shield-3d.vercel.app

---

## ✨ Fonctionnalités

- 🤖 **Chat IA Gemini 2.0 Flash** - Réponses rapides en français
- 🎨 **Génération d'images IA** - Crée des images avec un simple prompt
- 🔐 **Authentification Firebase** - Inscription / Connexion sécurisée
- ✉️ **Vérification par e-mail** - Confirmation obligatoire avant accès
- 🔑 **Mot de passe oublié** - Réinitialisation par e-mail
- 🎙️ **Assistant Vocal** - Parle à JARVIS, il te répond à voix haute
- 👁️ **Vision IA** - Envoie des photos, JARVIS les analyse
- 📎 **Pièces jointes** - Jusqu'à 5 fichiers (10 Mo max)
- 🛡️ **SHIELD 3D** - Interface futuriste avec logo animé
- 📱 **100% Responsive** - Mobile, Tablette, PC

## 🧠 Architecture

Pour éviter les quotas Netlify, le projet est séparé en 2 :

| Service | Rôle | Contenu |
| :--- | :--- | :--- |
| **Netlify** | Frontend - Le site | `index.html` + `neuralos-jarvis-shield-3d.png` |
| **Vercel** | Backend - Le cerveau | `api/neuralos/chat.js` + `api/neuralos/images.js` |
| **GitHub** | Code source | Relie Netlify + Vercel |
| **Firebase** | Authentification | Login / Signup / Vérification e-mail |
| **Gemini AI** | Intelligence | Texte + Images |


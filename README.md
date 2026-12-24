# 💿 Le Grand Blindtest IRL — Édition Vinyle & Décennies

Application web de blindtest en temps réel à **deux écrans synchronisés** :

1. **Écran Principal (TV / Projecteur)** — Ambiance **Rétro Vinyle & Décennies** :
   - Lobby avec **code de partie + QR Code** pour connecter le smartphone du Maître du Jeu.
   - Platine vinyle 33 tours animée (disque qui tourne, bras de lecture articulé, égaliseur rétro, pochette qui glisse à la révélation).
   - **Animations personnalisées de bonne réponse** : confettis et halo aux couleurs du joueur gagnant, effets sonores jukebox, révélation de l'artiste / titre / pochette / année.
   - **Tableau des scores animé en direct** et **Podium final** (Vinyles d'Or, d'Argent et de Bronze).

2. **Écran Maître du Jeu (Smartphone / Tablette / 2ᵉ onglet)** :
   - **Profilage des joueurs & équipes** : âge(s), goûts musicaux multi-choix, décennies calculées automatiquement (et ajustables) et artistes favoris optionnels.
   - **Ciblage proportionnel exact** : si 5 joueurs choisissent Variété des années 80 et 1 joueur choisit Métal, ~5/6 des morceaux sont de la variété 80s et ~1/6 du métal.
   - **Extraits officiels 30 secondes** (API iTunes + Deezer en secours, sans compte requis).
   - **Attribution rapide** : `Artiste (+1)`, `Titre (+1)` ou `Tout (+2)` avec possibilité d'annuler, révéler des indices (décennie / style), ou ajouter un morceau à la volée via la recherche intégrée.

## 🚀 Lancer en local

```bash
npm install
npm run dev
```

Puis ouvrez **http://localhost:5173** :
- Cliquez sur **« Lancer les 2 écrans (MJ + TV en 2 onglets) »** pour tester immédiatement sur votre PC.
- Pour piloter depuis un **smartphone sur le même Wi-Fi**, scannez le **QR Code** affiché sur l'Écran Principal.

## 🌐 Déploiement en ligne gratuit (GitHub + Render)

Le dépôt inclut un fichier `render.yaml` prêt à l'emploi :

1. Poussez ce dépôt sur votre compte GitHub.
2. Connectez-vous sur [render.com](https://render.com) avec votre compte GitHub.
3. Cliquez sur **New + → Blueprint** (ou **Web Service**) et sélectionnez le dépôt `BlindtestIRLCentenaire`.
4. Render détecte automatiquement `render.yaml` (`npm install --include=dev && npm run build` puis `npm start`, plan gratuit, région Francfort).
5. Cliquez sur **Apply / Deploy** : votre blindtest sera accessible en HTTPS partout (et le QR Code sur l'Écran Principal pointera automatiquement vers votre URL publique !).

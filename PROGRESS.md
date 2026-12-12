# PROGRESS — Tesla Roadster cinematic WebGL experience

Journal de bord et point de reprise. Chaque étape laisse le projet dans un état fonctionnel
(`npm run dev` / `npm run build`). Dernière mise à jour : 12/12/2026.

## État actuel

- [x] Recherche : spécifications (révélation du 15/10/2026), modèles 3D, textures NASA, HDRI.
- [x] Projet Vite + React + TypeScript, dépendances installées.
- [x] Pipeline d'assets (`scripts/fetch-assets.mjs`, `scripts/build-assets.mjs`, `scripts/extract-lines.mjs`).
- [x] Canvas persistant, Lenis + ScrollTrigger + GSAP ticker unique, store de progression, navigation.
- [x] Scènes 01 → 08 implémentées (dessin, matérialisation, bandeau, vitesse + SR-71, piste verticale,
      logo, Starship, Terre, explorateur).
- [x] **Transition blanc → espace refaite (point 1)** : coupe franche à `P_CUT = 0.772`, masquée par la
      coque inox du Starship qui couvre 100 % de l'image (vérifié pixel par pixel, voir ci-dessous).
      L'ancien iris elliptique (« tache noire ») est supprimé.
- [x] Starship : côté inox vers le ciel (roulis mesuré sur le maillage), inox « oil-canning » (bump
      procédural), reflets studio puis espace en fondu dans le shader, cloison arrière ajoutée (le
      modèle source est ouvert à l'arrière), moteurs en métal, lueurs de tuyères additives.
- [x] Terre : reflet solaire de l'océan adouci, limbe atmosphérique physique (fin, exponentiel).
- [x] Données techniques revérifiées (point 6) — voir « Spécifications ».
- [x] Multi-appareils : cadrages portrait corrigés (logo entier, orbite/explorateur adaptés : focale
      plus large, recul caméra, voiture au-dessus du texte, Terre basse), compteur en blanc sur le
      bandeau rouge (mobile), légendes 04 sur cartes lisibles, HUD réduit en paysage téléphone.
- [x] Coupe vers l'espace couverte à 100 % sur 8 résolutions (1920×1080 → 390×844, `coverage.mjs`).
- [x] Explorateur : bug corrigé (les vues prédéfinies cherchaient la voiture via `camera.parent`, nul
      dans R3F → la caméra partait vers l'origine) ; entrée directe (lien profond) recadrée.
- [x] `scripts/e2e.mjs` : 47/47 vérifications réussies sur le build de production, 0 erreur JS,
      0 ressource manquante (navigation, 4 peintures, 5 vues, zoom, Ctrl+molette, orbite, reset,
      spécifications, crédits, menu mobile, défilement rapide aller-retour, redimensionnement,
      reduced-motion, version sans WebGL).
- [x] Optimisation : HDRI 512×256 (1,6 Mo → 0,5 Mo), transcodeur Basis dédoublonné, image de secours
      WebP 110 Ko générée depuis les lignes du modèle.
- [x] Build de production, README, LICENSE, ASSETS_LICENSES.md, Netlify / Vercel / GitHub Pages, ZIP.
- [ ] Limite : FPS réels non mesurables (pas de GPU dans le bac à sable, rendu logiciel SwiftShader).
- [ ] Limite : le modèle 3D reste le prototype 2017 (aucun modèle 2026 détaillé sous licence libre accessible).

## Mise en ligne GitHub Pages — écran blanc corrigé (12/12/2026)

- **Cause** : GitHub Pages publiait le `index.html` source (premier déploiement en mode « Deploy from a
  branch »). Ce fichier charge `/src/main.tsx`, qui n'existe pas en ligne (404) : rien ne s'affichait.
  Le workflow ne se déclenchait que sur `main`, branche absente du dépôt : le vrai build n'a jamais
  été publié.
- **Corrections** : workflow déclenché par tout push sur la branche par défaut (quel que soit son nom)
  et à la demande (Actions → Run workflow), actions à jour, Node 24 ; `npm run build` lance
  `scripts/check-dist.mjs` (refuse un build non publiable) ; garde de démarrage dans `index.html`
  (message au lieu d'une page vide) ; error boundary autour de la scène 3D (version statique en cas
  d'échec) ; texte du bandeau dessiné même si la police ne charge pas ; contextes WebGL de détection
  libérés (limite de Safari iOS).
- **Vérifié** : `scripts/resilience.mjs` (4/4) — site construit OK, source non construite → message
  explicite, modèle 3D indisponible → version statique, script indisponible → message.

## Transition blanc → espace (scène 06)

- `src/animations/space.ts` : clés caméra / vaisseau, `P_CUT`, `shipPose`, `shipThrust`, `shipEnvMix`.
- La caméra (vue zénithale, lacet −90°) descend sur le vaisseau en vol « belly-flop » au-dessus du logo,
  se cale sur sa vitesse ; la coque (rayon mesuré 1,85 m) remplit l'image de p = 0,768 à 0,782. Le monde
  blanc est remplacé par l'espace à 0,772 (`WipeDirector` → `uSpace`). Les moteurs s'allument, le
  vaisseau s'éloigne, la caméra le suit (look-at mélangé en quaternions) et se stabilise face à la Terre.
- Continuité : lumières mélangées à partir de la coupe uniquement, reflets du vaisseau en fondu
  studio → espace après la coupe, parallaxe pointeur coupée pendant le recouvrement, nombre de
  lumières constant (pas de recompilation de shaders pendant la séquence).
- Vérification : `scripts/coverage.mjs` rend le seul vaisseau sur fond magenta et compte les pixels
  non couverts. Résultat mesuré (1920×1080 et 390×844) : 0 pixel non couvert de 0,768 à 0,782.

## Spécifications (revérifiées le 12/12/2026)

Conservées (déclarations de Tesla, recoupées dans au moins deux sources) : 0–60 mph < 1,6 s
(Performance), < 0,9 s (Thrust), < 0,59 s (Rocket) ; vidéo de 0,81 s publiée par Tesla (configuration
non précisée) ; > 230 mph (version Rocket) ; > 300 mi ; > 1 MW et > 1 400 N·m (Lars Moravy, entretien
Hagerty) ; > 2 g en virage (système d'aspiration) ; production 2028 (Elon Musk).
Retirées : « > 210 mph Performance » (document fuité), mention « EPA », « steer-by-wire »,
« brake-by-wire », « yoke » et « torque vectoring » (non confirmés pour la version 2026).

## Décisions clés

1. **Modèle de la voiture** : « Tesla Roadster 2020 » par metarex.4d (CC-BY-4.0), récupéré depuis un
   miroir GitHub qui redistribue l'export Sketchfab original avec son `license.txt`. Il représente le
   **prototype de 2017**. Le design de série révélé le 15/10/2026 n'existe sous licence libre que sur
   Sketchfab (téléchargement avec compte) et en versions bien moins détaillées. Le site l'indique.
2. **Engins** : SR-71 Blackbird (helijah, CC-BY-4.0) ; Starship SN24 (clarence365, CC-BY-4.0).
3. **Terre** : NASA Blue Marble Next Generation, Black Marble 2016, nuages Blue Marble, GEBCO.
4. **Tone mapping** : Khronos PBR Neutral, couleurs de marque pré-compensées (`toneCompensated`).
5. **Pipeline** : gltf-transform + meshoptimizer, textures KTX2 (toktx 4.4.2 dans `../tools`).

## Outils de test

```bash
# serveur + captures (le serveur doit être lancé dans la même commande)
scripts/with-server.sh -- node scripts/shots.mjs --sizes desktop --points 0.75,0.772
scripts/with-server.sh -- node scripts/coverage.mjs          # recouvrement de la coupe
scripts/with-server.sh -- node scripts/model-shots.mjs --models starship --az 180 --el 10
node scripts/contact-sheet.mjs --dir shots --out sheet.jpg  # planche contact
```

## Reprise

```bash
npm install
npm run dev
```

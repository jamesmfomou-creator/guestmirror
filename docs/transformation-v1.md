# GuestMirror 3.0 — Transformation v1 (étude + MVP TEST)

Branche `transformation-v1`, depuis `main` 258c4be. Rien n'est déployé en production.
Drapeau : `RESULT_EXPERIENCE=transformation_v1`. Sans ce drapeau, la page de résultat reste strictement l'actuelle.

## 1. Audit (10/12/2026)

### Faits mesurés (prod, lecture seule)

- **374 analyses B2C** depuis le 10/11, toutes importées par lien.
  - 346 ont exactement 5 photos (`MAX_ANALYZED_PHOTOS = 5`).
- **Matière disponible pour une « annonce optimisée »**, sans appel IA en plus :

  | Élément | Analyses concernées |
  |---|---|
  | Titres proposés | 361 |
  | Description réécrite (> 200 car.) | 363 |
  | Ordre photo recommandé | 374 |
  | Couverture différente | 215 (57 %) |

- **Données partielles** :
  - titre d'origine stocké : 276 ;
  - extrait de description d'origine : 146 (stocké seulement depuis le 25/11) ;
  - équipements : jamais extraits ;
  - chambres, lits et SdB : extraits mais pas stockés, d'où l'ajout de `listing_facts` dans ce MVP.
- **Défauts du modèle** :
  - 8 rapports (≈ 2 %) ont pour « description améliorée » un refus (« je ne peux pas… ») ;
  - 13 rapports n'ont aucun titre proposé ;
  - certaines « raisons » sont écrites par l'IA à la 1ʳᵉ personne.
- **Entonnoir par semaine** (`analysis_completed` → `offers_viewed` → `checkout_started` → paiement) :

  | Semaine | Analyses | Offres vues | Checkout | Paiements |
  |---|---|---|---|---|
  | 16/11 | 111 | 36 | 6 | 2 |
  | 23/11 | 111 | 66 | 6 | 6 |
  | 30/11 | 62 | 36 | 2 | 2 |
  | 7/12 | 16 | 20 | 1 | 1 |

  - Dernier paiement unitaire B2C : le 28/11.
- **Volume** :
  - environ 15 à 34 analyses par jour fin novembre ;
  - 3 à 10 par jour en décembre, soit **environ −70 %**.
- **Expérience précédente `makeover_v1`** (aperçu Avant/Après, 25–26/11) :
  - 29 résultats, 24 vues de l'aperçu, 13 clics sur le CTA de l'aperçu, 0 paiement ;
  - échantillon trop petit pour conclure.

### Hypothèses (non démontrées)

- **H1.** Montrer le résultat (l'annonce transformée) avant le paywall augmente la valeur perçue, donc l'achat. C'est plausible au vu de l'engagement de `makeover_v1`, mais non prouvé.
- **H2.** L'absence de vente depuis le 28/11 vient surtout de la page de résultat. **Contre-hypothèse, plus probable au vu des chiffres** : avec ≈ 2,2 % de paiement par résultat et 3 à 10 analyses par jour, on attend environ 1 vente tous les 5 à 15 jours. Deux semaines sans vente s'expliquent largement par la chute de volume et le bruit. Le levier n°1 reste l'acquisition. La transformation ne remplace pas du trafic.
- **H3.** Les conciergeries veulent un support à montrer au propriétaire (mode présentation). C'est à valider en entretien B2B.

## 2. Trois concepts évalués

Notes de 1 à 5 ; 5 = meilleur (pour la complexité, le coût et le risque, 5 = le plus faible).

| | A. Annonce révélée (page unique) | B. Studio à onglets | C. Récit guidé pas à pas |
|---|---|---|---|
| Effet waouh | 4 | 3 | 5 |
| Valeur perçue | 5 | 4 | 4 |
| B2C | 5 | 3 | 4 |
| B2B (Pro) | 4 | 5 | 2 |
| Simplicité | 5 | 3 | 3 |
| Complexité technique | 4 | 2 | 3 |
| Coût IA additionnel | 5 (0 €) | 5 | 5 |
| Risques | 4 | 3 | 3 (abandon en cours de récit) |

**Choix : A.**
- Une seule page : l'annonce optimisée d'abord, puis le « pourquoi » (diagnostic), puis les contenus à copier.
- Elle reprend le meilleur de C : révélation de la couverture et modifications numérotées.
- Elle prépare B : les blocs « Étape N » sont déjà le futur Studio.

## 3. Ce que fait le MVP

1. **Révélation**
   - Titre : « La meilleure version de ton annonce est prête. »
   - L'ancienne couverture glisse et laisse place à la nouvelle. Cela se joue une fois par rapport et par session navigateur, et pas du tout si l'utilisateur a activé « réduire les animations ».
2. **Prévisualisation**
   - Style GuestMirror, pas une copie d'Airbnb.
   - Mention : « Prévisualisation générée par GuestMirror… Rien n'est publié. GuestMirror n'est pas affilié à Airbnb. »
3. **Avant/après**
   - Bascule Actuelle/Optimisée (bouton et swipe sur mobile).
   - « Côte à côte » sur desktop.
   - Pastilles numérotées sur chaque changement. Chacune ouvre une fiche Avant/Après avec les raisons tirées du rapport, jamais inventées.
4. **Galerie**
   - Mosaïque adaptée au nombre de photos, carrousel sur mobile.
   - Lightbox avec la note et le verdict de chaque photo (version payée).
5. **Contenus prêts à publier** (version payée)
   - Titres et variantes avec compteur de 50 caractères.
   - Description complète.
   - « À compléter toi-même » pour les informations manquantes.
   - Ordre de publication des photos.
   - Boutons de copie.
6. **Diagnostic**
   - Repliable : « Pourquoi ces changements », avec le score actuel. Le score est inchangé : on n'affiche aucun score « après ».
7. **Paywall de test**
   - Mêmes offres et prix qu'en production (7,90 €, 89 €, Pro 34,90 €/mois), même `/api/checkout`.
   - CTA : « Débloquer mon annonce optimisée — 7,90 € ».
8. **Pro**
   - Même page sur les rapports Conciergerie, sous l'en-tête Pro existant.
   - « Mode présentation » plein écran pour un rendez-vous propriétaire.

### Frontière gratuit / payant

- **Gratuit**, sans fuite dans le HTML :
  - la nouvelle couverture ;
  - 1 titre optimisé ;
  - les 230 premiers caractères de la description ;
  - la liste des changements avec au plus 1 raison chacun.
- **Payant**, absent du payload gratuit :
  - les variantes de titre ;
  - la description complète ;
  - l'ordre complet des photos (en version gratuite, la galerie garde l'ordre actuel derrière la nouvelle couverture, floutée) ;
  - les verdicts photo et les infos manquantes ;
  - le plan d'action.
- Tests de non-fuite dans `src/lib/transformation.test.ts`.

### Garde-fous ajoutés

- Une description « refus de l'IA » n'est jamais présentée comme réécrite. Dans ce cas, la description actuelle est conservée et signalée.
- Une raison écrite par l'IA sur elle-même (1ʳᵉ personne, refus) n'est jamais affichée comme « pourquoi ».
- Titres de plus de 50 caractères et texte cassé exclus.
- Photos non stockées ignorées.

## 4. Coûts

- **0 appel IA supplémentaire.** Tout est construit à partir du rapport existant.
- `listing_facts` (chambres, lits, SdB, note) : déjà extrait du HTML Airbnb, désormais conservé. Pas de coût, pas de changement de l'entrée IA.
- **Stockage** : aucune nouvelle copie de photo. Les mêmes URLs signées sont utilisées.
- **Base de données** : aucune migration. `listing_facts` est un champ optionnel du JSON `result_json`.

## 5. Mesure

**Événements**, tous avec `result_version = "transformation_v1"` :

| Événement | Ce qu'il mesure |
|---|---|
| `transformation_viewed` | annonce optimisée vue |
| `transformation_side_toggled` | bascule avant/après |
| `transformation_layout_changed` | passage en côte à côte |
| `transformation_change_opened` | fiche d'un changement ouverte |
| `transformation_photo_opened` | photo ouverte |
| `transformation_copy_clicked` | contenu copié |
| `transformation_diagnostic_opened` | diagnostic ouvert |
| `transformation_unlock_clicked` | clic sur un CTA de déblocage |
| `transformation_presentation_opened` | mode présentation (Pro) |
| `result_time_spent` | temps visible : 10, 30, 60, 120 et 300 s |

- L'entonnoir existant (`paywall_viewed` → `checkout_started` → paiement) est inchangé, avec `presentation: "transformation_v1"`.
- Les événements TEST vont dans la base TEST : aucune pollution des stats de prod.

**Protocole**, après le 14/12 16:01 (fin du test paywall `v2_plan`) :

- Répartition 50/50 par analyse entre `classic` et `transformation_v1`, sur le paywall gagnant.
- **Métrique primaire** : paiement par résultat vu.
- **Métriques secondaires** : `checkout_started` par résultat, temps sur la page, copies.
- **B2B** : ouvertures du mode présentation et achats Pro.
- **Taille d'échantillon** : avec 2,2 % de base, détecter +50 % relatif demande environ 3 500 résultats par bras (puissance 80 %, α 5 %). Au volume actuel, c'est hors de portée en quelques semaines. Il faut donc soit lire le test en bayésien avec un seuil décidé à l'avance, soit faire remonter le volume d'abord.
- Comparaison par `result_version`, jamais par date. L'expérience `makeover_v1` est à exclure.

## 6. Limites et reporté

- Seules les 5 premières photos sont analysées. Au-delà, l'ordre n'est pas modifié, et la page le dit.
- La description d'origine n'est stockée que depuis le 25/11. Pour les rapports plus anciens, le côté « avant » l'indique.
- Les équipements ne sont pas extraits. Hors MVP.
- **Retouche photo non générative** (recadrage, exposition, redressement) :
  - étudiée seulement ;
  - pourrait se faire avec `sharp` à la volée, sans stockage supplémentaire et derrière un drapeau ;
  - à chiffrer (CPU Vercel) avant tout branchement, et aucun service payant branché.
- **Comparaison concurrentielle** : future et indépendante. Aucun benchmark inventé.
- **Logo personnalisé Pro** en mode présentation : plus tard.
- Couverture de test limitée par les rapports réels disponibles en TEST. Les six profils d'annonce demandés nécessitent environ 6 analyses TEST réelles (≈ 0,50 $ de crédit Anthropic partagé). **En attente d'accord.**

## 7. Avant toute mise en production

1. Attendre la fin du test paywall (14/12 16:01 Paris).
2. Faire les 6 analyses TEST, puis la QA visuelle sur chacune.
3. Faire valider le wording (aucune promesse de réservations ni de revenus).
4. Faire une préprod sur `guestmirror-staging` (base TEST, protégée).
5. Lancer le split 50/50 avec un seuil de décision écrit à l'avance.
6. En parallèle, relancer l'acquisition (voir H2).

---

# Itération 2 (10/12/2026) — révélation filmable, studio photo, valeur avant paiement

## Révélation (≈ 4 s, rejouable)

Séquence, une fois par session et rejouable avec le bouton « Rejouer » (prévu pour filmer) :

| Temps | Ce qui se passe à l'écran |
|---|---|
| 0 s | L'annonce actuelle s'affiche, avec une pastille « Annonce actuelle ». |
| 0,9 s | L'ancien titre est barré, puis le nouveau s'écrit. |
| 2,5 s | Les photos glissent à leur nouvelle place, avec leur nouveau numéro. |
| 3,7 s | L'annonce optimisée est complète. La couverture devient un curseur avant/après qui balaie automatiquement. Les puces d'amélioration s'allument au fil de la séquence. |

Mise en page :
- **Desktop** : le titre passe au-dessus des photos, pour que sa réécriture soit au premier écran.
- **Mobile** : une couverture suivie d'une bande de miniatures, pour que la réorganisation se voie aussi.
- **Accessibilité** : avec « réduire les animations », la page s'affiche directement dans son état final.

## Studio photo (prototype, `PHOTO_STUDIO=1`, désactivé par défaut)

**Principe.** Retouche non générative avec `sharp`/libvips, déjà présent dans le projet. Aucune IA, aucun service externe.
- Corrections appliquées : balance des blancs (à mi-force, chaleur préservée), exposition, niveaux, ombres et hautes lumières, saturation +8 %, redressement automatique (±4°) détecté sur les lignes verticales, netteté.
- Chaque sortie est une fonction des pixels d'entrée. Rien n'est ajouté ni retiré.

**Garde-fous.**
- Une photo n'est jamais assombrie, sauf si elle est réellement surexposée.
- Une scène de nuit reste une scène de nuit : +0,3 diaphragme au maximum.
- Une photo déjà soignée (pleine plage de tons et fort contraste, ou couleurs très travaillées comme un crépuscule pro) ne reçoit qu'une retouche légère, signalée comme telle.

**Diffusion.**
- Route `/api/photo-studio/<analyse>/<n>` : calcul à la volée et cache navigateur de 24 h.
- **Aucune copie stockée** dans Supabase Storage.
- Mêmes droits d'accès que le rapport.
- Aperçu en 960 px gratuit. Fichier en 1280 px et téléchargement réservés à la version payante.

**Mesures.** 27 vraies photos des 6 annonces TEST.

| Indicateur | Valeur |
|---|---|
| Temps de traitement | médiane ~100 ms, max ~170 ms par photo (Mac M, 1280 px) |
| Coût externe | 0 € |
| Coût CPU Vercel estimé | < 0,0001 $ par page vue |

**Contraintes.**
- Résolution limitée à la copie stockée (1280 px, JPEG qualité 75). Une version « HD » au-delà demanderait de stocker ou de récupérer les originaux, donc du stockage en plus. Non fait.
- Pas de correction de perspective (verticales fuyantes) : `sharp` ne fait pas de déformation projective. Il faudrait OpenCV (wasm), à étudier.
- Gain réel mais modéré sur des photos de téléphone déjà traitées. Fort sur les photos sombres ou à dominante jaune ou verte. Quasi nul sur les photos pros, ce qui est voulu.

**Option non retenue.** Services de retouche IA (relighting, HDR génératif, « virtual staging ») : interdits par le brief (risque d'inventer), et payants à l'image.

## Valeur avant paiement

- Les photos de l'hôte ne sont **plus jamais floutées**. L'ordre recommandé est visible gratuitement.
- Ce qui reste payant :
  - les variantes de titre ;
  - la description complète ;
  - la note et le rôle de chaque photo ;
  - les photos retouchées en fichier, à télécharger ;
  - le plan d'action et le diagnostic complet.
- Les cartes « à débloquer » répétées sont supprimées. Un seul encadré d'offre est affiché, plus un CTA juste après la révélation (même offre, même prix : 7,90 €).

## Qualité réelle des contenus (6 annonces TEST)

- **Honnêteté.** Un titre ou une description n'est présenté comme « réécrit » que si le rapport y relève un vrai problème.
  - Limite constatée : le modèle relève presque toujours des problèmes, même sur l'annonce 4,97★. Corriger ça demande de modifier le prompt, donc la production. À décider.
- **Paris** : la description « prête à publier » contenait une consigne du modèle, « (précisez ici les équipements clés…) ». Ces passages sont désormais repérés et signalés à l'hôte avant publication.
- **Bons cas** :
  - Lille : titre tronqué « stu. » réparé ;
  - Primelin : intérieur enfin décrit ;
  - villa : capacité ajoutée au titre.
- **Cas faible** : Toulouse, 2 photos sans texte. Le modèle refuse de réécrire (refus écarté par le garde-fou). La transformation se limite à la couverture et au titre.

## Analyser plus de 5 photos (étude)

- **Coût par photo supplémentaire** :
  - environ +2 200 jetons d'entrée (photo de 1568 px) et environ +250 jetons de sortie (son verdict) ;
  - soit environ +0,007 $ et environ +3 s de génération par photo.
- **Passer à 10 photos** : environ +0,035 $ par analyse (0,08 → environ 0,115 $, soit +45 %) et environ +12 à 15 s d'attente.
  - Variante moins chère : photos 6 à 10 réduites à 1024 px, environ +0,025 $.
- **Contrainte** : le HTML public d'Airbnb n'expose qu'environ 8 photos. Au-delà, il faut une autre source (captures de l'hôte, ou extraction plus profonde).
- **Recommandation** : 8 photos, à tester après le 14/12. Il faudra mesurer l'abandon pendant le chargement, qui s'allonge.

## Iteration 3 (2026-12-10, staging only)

### Photo studio v3: adaptive, non-generative

The studio still adds, removes and invents nothing. Every output pixel comes from the same place in the input.

| Correction | How | Guard |
|---|---|---|
| Colour cast | Measured on near-grey surfaces (walls, ceilings, linen), not on the whole frame | ±12 % per channel; a touch of warmth kept; weak on crafted or night photos |
| Dark interiors | Global exposure toward a median of 138, plus local tone mapping: dark areas are lifted more than bright ones (smooth luminance base) | Halo limit (base within ±0.25 of the pixel); night photos lifted at most 0.25 stop |
| Highlights | Held back only where they burn (pixels ≥ 250: windows, lamps) | White walls stay white; lifted tones roll off instead of clipping |
| Local contrast | "Clarity" on mid-tones only, then a global S-curve so a lifted room does not look flat | Detail bounded to ±0.08 |
| Colours | Vibrance: dull colours gain more than vivid ones | Saturation ×1.04 at most |
| Perspective | Weighted line fit of near-vertical edges against their position: a common lean is rotated, converging verticals (camera pointed up or down) are straightened with a magnification-only warp, correcting 75 % of the lean | Only when ≥ 40 % of the edges agree, the lean is 1–6° and there are lines in the outer thirds; never on crafted photos |
| Detail | Light sharpening of the luminance; download as JPEG q92 with 4:4:4 chroma | — |

**Verified notes.** Every note shown to the host is checked against the output pixels before it is shown:
- "Photo éclaircie": the median rose by at least 8 levels.
- "Zones sombres débouchées": the 10th percentile rose by at least 6.
- "Fenêtres et lampes moins brûlées": the clipped share fell by at least 30 %.
- "Dominante de couleur corrigée": the grey-surface cast fell by at least 30 %.
- "Contraste local renforcé": local detail rose by at least 8 %.
- Geometry notes appear only if the geometry was actually applied.

A photo with nothing verified is shown as "Déjà bien exposée : laissée telle quelle", with no fake before/after.

**Impact score (0–100).** Built from the measured changes: brightness, shadows, cast removed, highlights recovered, local contrast and geometry. The photo with the highest score leads the studio ("La retouche la plus visible"), and its slider sweeps by itself when it scrolls into view.

**Results on the 27 real photos.**
- Typical impact is 10 to 56.
- Strongest gains:
  - Toulouse bathroom: dark, yellow cast;
  - Primelin bedrooms;
  - dark kitchens.
- Crafted and professional photos get a light touch.
- No keystone triggered on these 27 photos: the detector is conservative. It is validated on synthetic converging lines, both directions and the straight case.
- Comparison sheets (original | v2 | v3) are in the Desktop captures folder.

### Reveal: 8 to 10 s, step by step

| Step | Duration |
|---|---|
| Current listing | ≥ 1.6 s; waits up to 5 s for the retouched files |
| Photos retouched (light sweep per tile) | 2.3 s |
| New order and new cover | 1.7 s |
| Title struck out and rewritten | 2.3 s |
| Optimised listing; the cover slider sweeps before/after | 2.6 s |

- The state pill captions each step, and a step bar shows progress.
- Steps without content are skipped: no studio, no cover or order change, title kept.
- Controls:
  - "Passer" skips;
  - "Rejouer" replays;
  - "Désactiver l'animation automatique" is remembered on the device;
  - reduced motion gives a static page.
- The server renders the current listing first, so the end state never flashes.
- Retouched files are preloaded from the HTML: covers at 960 px, tiles at 640 px. If they are not there after 5 s, the retouch step is skipped rather than played over missing images.
- Verified on staging on desktop and mobile (free, paid and Pro): all 5 steps played.

### Costs, times, storage, files (measured on guestmirror-staging)

- **Server time per photo:** 0.4–0.9 s on Vercel; 0.1–0.25 s locally.
- **Round trip:** 1.2–2 s warm, 2–3.5 s for the full-size file.
- **Extra AI cost:** 0. There is no extra AI call, and the analysis itself is not slower: retouching happens when the page is opened.
- **Compute:** at most about 15 s of active CPU per report, if every size is computed on separate instances. At Vercel Pro rates ($0.128/h CPU, $0.0106/GB-h memory) that is under $0.001 per report. Bandwidth is about 2 MB per full view.
  - **Hobby plan:** the 4 CPU-hours/month allowance would cover roughly 1,000 report views.
- **Storage:** 0. Nothing is written.
- **Downloaded file:** the stored photo's own size (stored copies are ≤ 1280 px, q75; 1200 px wide for Airbnb imports), as JPEG q92 4:4:4, 180–300 KB.
  - **Resolution limit:** the file cannot exceed the stored copy, because the Airbnb originals are not kept. True HD (≥ 2000 px) would need the source URLs stored, which means a migration. That is a decision for after 14/12.
- **Margins:** under 0.01 % of 7,90 €. Negligible for 89 € and 34,90 €/month (20 analyses: about 0,02 €).
- **Protection:**
  - free report: `size=full` and `download=1` return 403;
  - paid report: 200;
  - Pro report without a session: 404, with the owner's session: 200.
  - **Known limit:** the free preview (960 px) can still be saved from the browser. That is the usual trade-off for a visible before/after.
- **Pro space:** the TEST QA account has a TEST-only Pro grant (`access_grants`, `cs_test_qa_manual_transformation_v1`, ends 31/12). The /espace/logements page shows 6 properties and 20 analyses; downloads work in Pro reports.

## Finishing pass (2026-12-10, staging only)

No new major feature. Commits after 424a0b9: studio naturalness fix, 8de0742 (cover / markers / descriptions / claims), b64250e (ZIP). All deployed to guestmirror-staging (TEST).

### Natural retouching
- Gamut protection: chroma is reduced so that no channel clips. Before this, up to 18 % of a channel could clip on saturated photos.
- Highlight shoulder computed from the original luminance, with the white point at the 99.9th percentile: no overexposure. Blown areas stay white instead of turning grey.
- Clarity:
  - applied at object scale with a dead zone, so noise is not amplified;
  - sharpening only on soft photos (detail < 3).
- Fixed: sharp returned single-channel buffers as 3 channels, which produced horizontal stripes. The fix is `extractChannel(0)`, covered by a regression test.

### Cover change vs retouch
- The slider only ever shows the *same* photo: Originale → Retouchée.
- A new cover is labelled "Nouvelle couverture · ta photo N (avant : photo M)". It is never shown as a before/after.
- Numbered markers match the list of changes on all six reports, on desktop and mobile. The marker is visible on mobile.

### Descriptions and invented facts
- `formatListingDescription` turns the text into plain paragraphs, sections and "• " bullets. Words are never changed, and the result is ready to paste into Airbnb.
- `unsupportedClaims` checks the text against the current title and description, the facts and the photo analysis:
  - proposed titles with an unbacked claim are dropped (Toulouse "SDB privative" / "calme", Lille "centre");
  - unbacked claims in the description are flagged "À vérifier avant de publier".
  - **Limit:** the evidence is the stored description *excerpt*, so a fact that only appears later in a long description can be flagged.

### ZIP download
- `GET /api/photo-studio/[id]/zip`. It returns:
  - 404 if the flag is off or the viewer is not allowed;
  - 403 if the report is not unlocked.
- Contents: every retouched photo in the recommended order (`01-couverture-photo-N.jpg`, …) plus `LISEZ-MOI.txt`.
- Processing: no storage, concurrency 3, STORE zip with no dependency.
- Measured on staging: paid report 950 KB (5 photos), Pro report 1.18 MB. Local build: about 2.5 s.

### Final validation on staging (pw/stg4.mjs, desktop + mobile)
- Free, paid and Pro: 5 reveal steps, best-photo hero shown.
- Free: HD/download locked, ZIP 403, no ZIP button.
- Paid / Pro: 2–5 downloads, ZIP 200.
- Pro without a session: report and ZIP 404.
- No "Non fourni" text, no page errors. PROBLEMS: none.

## tx_layout_v2: free demonstration vs paid listing (2026-12-11, staging only, 066fda9)
Goal: the free page shows what the transformation can do, and the 7,90 € purchase delivers the complete listing. Prices, the Stripe products and the paywall experiment running until 14/12 are unchanged.

### Bugs fixed (root causes)
- **Empty beige comparators**
  - Cause: about 15 retouches computed on demand in parallel on a cold server, with no loading or error state.
  - Fix:
    - a comparator shows only once both images are loaded, with a shimmer and "Retouche en cours…" until then;
    - "Réessayer" on error;
    - a compute failure now returns 502 (was 404);
    - the free page computes a single 960 px preview, and the thumbnails are `size=small`.
- **Reveal stuck or skipped to the end**
  - Cause: the start effect depended on `play`/`reduce`. Data arriving mid-reveal (the showcase, or the reduced-motion value going from null to a boolean) re-ran the effect, cancelled the reveal and jumped to "done".
  - Fix: `playRef`, an effect keyed on `[analysisId]` only, and a `tookOver` ref (Passer and the toggle take over and end the reveal).
- **Toggle out of sync**
  - Cause: "Optimisée" was highlighted while the card still showed the current listing.
  - Fix: the toggle follows `shownSide`.
- **Sticky overlap**
  - Cause: the controls were `sticky top-3 z-30` under a translucent sticky header.
  - Fix: the controls are no longer sticky, the header is `bg-card/95` when scrolled, and the header respects the top safe area.
- **Free API exposure**
  - Cause: all 5 retouches were served free at 960 px.
  - Fix: when the report is locked, 960 px is served only for the "showcase" photo; any other photo returns 403, as do full size and the ZIP.

### Free vs paid split
| | Free | Paid / Pro |
|---|---|---|
| Reveal | 6 steps (current, retouching, photos, title, description, optimised) | same |
| Photos | 1 interactive comparator (showcase = first changed photo in the recommended order) plus small locked thumbnails | all comparators, downloads up to 1 280 px, ZIP |
| Title | about 60 % of the words, rest masked: "Ton nouveau titre est prêt." | full title plus variants |
| Description | 160 characters: "Ta description complète est prête à publier." | full text |
| Order | new cover only, rest in the current order (`orderLocked`) | full order plus the role of each photo |
| Diagnostic | score reminder plus the main point before the paywall | full |
Server side: the full title is absent from the free HTML (verified by `audit/leak.py`), and the photo API returns 403 outside the showcase.

### Page (section order)
1. Discovery
2. Reveal
3. Preview
4. Studio (1 comparator plus 4 thumbnails)
5. Changes summary
6. Score reminder
7. Paywall `transformation_v2`:
   - title: "Ton annonce optimisée est prête.";
   - CTA: "Récupérer mon annonce — 7,90 €";
   - reassurance: "Paiement unique · Sans abonnement · Paiement sécurisé par Stripe".
8. Secondary offers
9. Diagnostic
10. Footer

Also:
- The header shows the "Récupérer mon annonce" CTA while the report is locked.
- Mobile 390 px: the paywall starts at about 3 100 px (page 4 800 px, previously 5 800).

### Analytics
- New events:
  - `transformation_reveal_started` and `transformation_reveal_completed`;
  - `photo_studio_locked_photo_clicked`;
  - `photo_studio_image_error`.
- `transformation_viewed` carries `layout: tx_layout_v2`, and the paywall carries `presentation: transformation_v2`.
- Compare cohorts by `layout`/`presentation`, never across the 14/12 break.

### Validation (staging + local TEST)
- 320 / 375 / 390 / 430 / 768 / 1280 / 1440 px.
- 6 listing types, free and paid.
- Pro: login, listings and report, with the ZIP returning 200.
- Access matrix:
  - free: showcase 200, other previews 403, full 403, ZIP 403;
  - paid: 200 everywhere;
  - Pro without a session: 404.
- Skip / replay / toggle / modals / reload / reduced motion: OK.
- Stripe TEST payment (4242 card, `cs_test_` session) → webhook → report unlocked in under 6 s.
- vitest: 666 tests pass; tsc and eslint clean.

### Known limitations
- The small retouched thumbnails (640 px) and the 960 px showcase can still be saved by a free user.
- Clicking "Passer" before hydration does nothing.
- Safari iOS and Chrome Android were only emulated (Chromium).
- Cold start takes 2–5 s; the reveal waits at most about 5 s for the images.

### Staging settings to clean up after validation
- `DEMO_MODE=false` (real import plus billed AI).
- `STAGING_SHOW_ACCESS_CODES=1` with `EMAIL_DELIVERY_DISABLED=1`.
- `STRIPE_WEBHOOK_SECRET` pointing to the Stripe TEST endpoint `we_1UlDdPAV5mFz3N4JDfaLzjyi`.
- The QA test promo code.

### Finishing pass on the owner's desktop review (2026-12-11, e4437b1 + 17812dc, staging)
- **Gallery (locked):** `after.gallery` carries the new cover only. The rest is a "Galerie optimisée" panel. This applies to:
  - the reveal;
  - the final preview;
  - side-by-side mode;
  - the order sheet.

  The studio keeps every photo in its current order. Nothing on the page allows the paid order to be reconstructed.
- **Showcase photo:** an interior with a visible retouch comes first, with impact ≥ 8. A photo counts as an exterior when:
  - blue sky covers more than 12 % of the top third (`measured.skyShare`); or
  - the report's own strengths and weaknesses describe it as one (facade, street, "ne montre rien du logement"…).

  Exteriors are used only as a fallback.
- **Comparators:** exactly one free comparator, in the studio. The preview cover is no longer a slider when the report is locked.
- **Image loading:** the reveal waits until the host's photos and the retouched tiles are loaded and `decode()`d (4 s at most). Tiles pulse while loading.
- **Page:**
  - first purchase button right under the preview (`TransformationUnlockStrip`, same checkout, `from: after_preview`);
  - paywall titled "Récupère ta nouvelle annonce, prête à publier.";
  - current score and number of points at the top; the score reminder before the paywall is removed;
  - "Photos retouchées" row in "Ce que GuestMirror a changé", with measured counts.
- **Wording:**
  - strengths that name a photo by its place are no longer shown on the optimised listing;
  - the diagnostic and the reasons say "annonce actuelle";
  - stored disclaimers are displayed as "Le score GuestMirror est une estimation";
  - no "haute qualité" claim.
- **Header (result pages):** once the page is scrolled, an opaque band covers the area from the top of the screen down to under the header. The CTA reads "Récupérer" below 390 px.
- **Validation:**
  - stg5: all checks pass. The only flag is 6-deja-optimisee "free", which is expected because it was paid during the Stripe TEST run.
  - Every free page shows exactly 1 comparator, the gallery lock, the CTA after the preview and the score at the top. No broken images.
  - The full title is absent from every free HTML page.
  - Unit tests: 675 pass.

## tx_layout_v3 (2026-12-11, staging only; 1cb46c9, 3c40c42, da9e820)
- **Protected gallery (locked):** the other photos are shown as 24 px images that the server degrades and blurs (`GET /api/tx-preview/[id]/[n]`, about 1 KB, computed on the fly, nothing stored).
  - Shown in the photos' current order, never the new one.
  - One overlay: "Ta nouvelle galerie est prête · Récupérer mon annonce".
  - Desktop: 2×2 next to the cover. Mobile: 2×2 under the cover.
  - Preloaded with the reveal.
- **Photo API, locked report:**
  - 640/960 px: only the showcase photo and the new cover;
  - every other photo: a 400 px thumbnail (`?size=thumb`);
  - full size and ZIP: paid only (unchanged).
- **Reveal:** steps of 1.0/1.8/1.5/1.7/1.5 s. Measured cold on staging, 7.4–11.2 s from "Annonce actuelle" to "Annonce optimisée", loading included.
  - The listing's retouched files are preloaded in parallel and never wait for the showcase answer.
  - The first purchase button comes forward at the end of the reveal.
- **Phones:** a discreet sticky purchase bar appears once the first button has scrolled away. It is hidden while another purchase button (`data-unlock-cta`) or the paywall is on screen.
- **Studio:**
  - CTA "Récupérer mes photos et mon annonce — 7,90 €" (same purchase);
  - no lock on each thumbnail.
- **Analytics:**
  - `tx_layout: "tx_layout_v3"` on every event of the page;
  - click origins `gallery_lock`, `title_lock`, `description_lock`, `sticky_mobile`, `studio_secondary`, `after_preview`;
  - `internal: true` on every event from a browser opened once with `?gm_internal=1` (undo with `?gm_internal=0`);
  - payments: the existing server-side `payment_completed` / `one_time_payment_completed`, deduplicated.
- **Validation (stg5):** 6 listings free and paid, desktop and mobile, plus Pro.
  - Access matrix: free small 403, thumb 200, blur 200, full 403, ZIP 403; paid 200 everywhere.
  - Only flag: the report paid during the Stripe TEST run.
  - Mobile at 360/390/430/768: no horizontal overflow, comparator draggable.

## Launch checklist (2026-12-11, staging 2fc448d)

- **Reveal start**: the reveal waits until the host's own photos are decoded. Until then the card is veiled with "Chargement de ton annonce…", at most 6 s. The 1.2 s "Annonce actuelle" step starts once the photos are on screen. The protected gallery's tiles are awaited before the "photos" step only. Retouched files are preloaded at normal priority, after the host's photos.
- **Measured on staging** (Chromium emulation, 4G or 3G network, CPU slowed 4–6×, 360–430 px, plus tablet and desktop):
  - 0 empty photo slot during the reveal;
  - 60 fps and no frame over 50 ms;
  - veil 0.3–1.5 s on 4G, about 4.6 s on 3G;
  - reveal 7.3–8.3 s.

  Screenshots taken during a measurement cause the frame drops seen in earlier runs. Measure without them (`NOSHOT=1`).
- **Tracking**: `transformation_gallery_lock_viewed` fires once per page, with `during_reveal`. Every client event carries `tx_layout` and `internal`. The server-side `payment_completed` has no `tx_layout`: join it to `checkout_started` on `analysis_id`.
- **Description check**: "enfants" / "bébé" without backing in the listing is flagged "adapté aux enfants" (à vérifier). "En famille" alone is not.
- **Sticky phone bar**: on the current page it almost never shows. Another purchase button is on screen nearly everywhere: the strip, then the studio CTA within about 150 px, then the paywall, which hides the bar for good. This is kept as is, with no double CTA.

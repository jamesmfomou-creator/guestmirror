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

# B2B : validation finale avant la bêta privée

État au 01/12/2026, branche `b2b-v1` (commit `c9c619b`). Aucune des étapes ci-dessous n'est lancée sans l'accord du propriétaire.

## 1. Ce qui est déjà validé sans appel IA payant

| Sujet | Preuve |
|---|---|
| Garde-fou budgétaire en base (`0020_ai_budget.sql`, `lib/aiBudget.ts`) | 12 tests unitaires (faux SDK) + 5 tests sur la base de test : 20 réservations simultanées sous un plafond de 0,50 $ → exactement 5 ; rapprochement avec le coût réel ; appel échoué compté en entier ; règlement unique ; base injoignable → aucun appel ; fonctions inaccessibles avec la clé publique |
| Titres conformes | Abritel France confirmé sur aide.abritel.fr : 20 à 40 caractères, sans coordonnées, remise, émoji, majuscules seules, règles ni « privé ». Sur les deux essais réels Abritel (0 titre utilisable), 3 titres de 20 à 40 caractères composés uniquement à partir du texte du propriétaire |
| Cohérence | Les deux faux positifs du 01/12 sont corrigés ; la réponse IA brute est conservée (`pro_original`) ; une couverture douteuse sans condition est masquée ; un plan qui contredit l'ordre des photos est signalé ; un fait « déclaré » absent du texte passe en « à confirmer » |
| Concurrence B2B + B2C simulée (`scripts/mock-anthropic`, vrais chemins de code, modèle remplacé) | Voir la section 4 |

## 2. Test sur des annonces authentiques

**Données nécessaires (à fournir par le propriétaire)**, pour 3 logements réels, chacun d'un seul et même logement :

1. L'autorisation écrite du propriétaire ou du gestionnaire du logement d'utiliser le texte et les photos pour ce test (stockés uniquement dans la base et le stockage de test, supprimés après).
2. La plateforme : idéalement **une annonce Abritel** (pour valider les titres en réel), une Airbnb et une Booking.com.
3. Le titre et la description exactement tels que publiés.
4. 4 à 8 photos dans l'ordre de publication (ou la mention « ordre inconnu »).
5. Les faits : ville, type, capacité, chambres, lits, salles de bain.
6. Le niveau attendu, jugé par toi avant le test et sans me le communiquer avant l'analyse si possible : **excellente**, **moyenne**, **problèmes réels**, avec 2 ou 3 problèmes que tu t'attends à voir relevés (ou « aucun » pour l'excellente).

**Déroulé** (préproduction `B2B_MODE=beta` le temps du test, `DEMO_MODE=false`, `EMAIL_DELIVERY_DISABLED=1`, `AIRBNB_AUTO_FETCH_DISABLED=1`, `AI_BUDGET_USD` fixé, puis retour en simulé vérifié) :

1. Lot des 3 logements (2 analyses à la fois).
2. Pendant ce lot : 2 analyses B2C réelles (captures d'une annonce test autorisée) pour mesurer la concurrence réelle sur la clé (voir section 4).
3. Seconde analyse identique d'un logement (de préférence l'annonce Abritel) : test de stabilité et second essai des titres Abritel.

**Critères**

| Critère | Seuil |
|---|---|
| Annonce excellente | aucun défaut de sévérité « high » ; au plus 2 points faibles ; score ≥ 70 ; pas de recommandation générique |
| Annonce à problèmes | les problèmes attendus apparaissent dans les 3 premières priorités ; recommandations concrètes et liées à une photo ou une phrase |
| Toutes | 0 détail inventé dans une description sans avertissement ; 0 masquage abusif (relecture de `pro_original`) ; au moins 3 titres conformes, distincts et pertinents ; distinction déclaré / visible / à confirmer respectée |
| Abritel | au moins 2 titres conformes produits par l'IA sur 2 essais (le secours ne doit pas devenir la règle) |
| Stabilité (2 analyses identiques) | écart de score global ≤ 5 ; écart des sous-scores ≤ 10 ; même thème en priorité n°1 |
| Coûts | dans le plafond ; chaque appel présent dans `ai_budget_ledger` et réglé |

## 3. Budget de la validation finale

**Réservation par appel B2B** (`maxCallCostUsd`, borne stricte calculée sur la requête elle-même) : tout le texte compté à 1 token par caractère (notre prompt français mesure ~2,1 caractères par token), 3 200 tokens par photo (formule officielle ⌈l/28⌉ × ⌈h/28⌉ sur nos photos ≤ 1 568 px, soit ≤ 3 136), et les 10 000 tokens de sortie maximum. Résultat : 0,15 à 0,16 $ pour 3 ou 4 photos, 0,22 $ pour la plus grosse requête acceptée (10 photos, 8 000 caractères). Coût réel mesuré : 0,081 à 0,087 $. Tarif Claude Sonnet 5 vérifié sur la page des prix (01/12) : 2 $ / 10 $ par million de tokens, prix standard.

**Nouvelles tentatives** : un appel B2B n'est jamais retenté par le SDK (un appel expiré peut avoir été facturé) ; chaque nouvelle tentative (relance du moteur, nouvel essai de validation) réserve son propre budget. Un appel échoué, expiré ou interrompu reste compté au maximum (la page des prix ne dit pas si une erreur est facturée).

**Période** : `AI_BUDGET_WINDOW=month` (mois civil UTC). Le registre ne contient que les appels faits depuis le garde-fou : les ≈ 0,58 $ déjà dépensés sur l'espace de préproduction n'y sont pas. Avant l'essai, inscrire le montant réel lu dans la console Anthropic avec `scripts/b2b-validation/opening-balance.mjs <montant> b2b --approved`. Les lignes de la simulation locale ont été supprimées ; les tests locaux utilisent leur propre portée (`AI_BUDGET_SCOPE`).

| Poste | Appels | Prévu | Pire cas réaliste (1 nouvel essai par analyse) |
|---|---|---|---|
| 3 annonces authentiques (B2B) | 3 | 0,26 $ | 0,52 $ |
| Stabilité : 2e analyse identique de l'annonce Abritel (B2B) | 1 | 0,09 $ | 0,17 $ |
| Concurrence réelle : 2 analyses B2C | 2 | 0,17 $ | 0,35 $ |
| **Total** | **6** | **≈ 0,52 $** | **≈ 1,04 $** |

**Plafonds proposés** : limite de l'espace Anthropic de préproduction à 2 $ au total (dernier rempart, fixé par toi) ; `AI_BUDGET_USD` = solde d'ouverture réel + 0,80 $ (la partie B2B ne peut pas dépasser 0,80 $ de nouvelles dépenses). Le B2C n'est pas limité par le registre (le B2C ne change pas) : 2 analyses, au plus 4 appels facturés dans le pire cas réaliste. Total au pire réaliste : 0,58 + 0,80 + 0,35 ≈ 1,73 $ < 2 $. Seul un cas extrême (chaque appel B2C expiré puis facturé et retenté par le SDK) pourrait dépasser : la limite de l'espace l'arrêterait.

## 4. Protection du B2C : concurrence

**Simulé n°1 (fait le 01/12, sans coût)** : serveur local, base de test, modèle remplacé par `scripts/mock-anthropic` (latence 10 à 20 s, 15 % de 429, 5 % de 529), plafond B2B à 0,70 $. 2 comptes Conciergerie × 4 logements et 2 vagues de 6 analyses B2C.

- B2B : jamais plus de 2 analyses par compte ni 4 au total ; 6 terminées (dont une après un 429, 2e tentative), 2 refusées par le plafond (`ai_budget_exhausted`, aucun crédit) ; 6 crédits pour 6 rapports ; 7 réservations, toutes réglées (le double 429 compté en entier).
- B2C : 11/12 réussies, 12 à 20 s (= la latence simulée : pas d'attente ajoutée par le B2B) ; 1 échec propre (`ai_rate_limited` après deux 429 injectés) ; le plafond B2B atteint n'a aucun effet sur le B2C.
- Non couvert par cette première simulation : les délais d'expiration, couverts par la seconde.

**Simulé n°2 (fait le 01/12, sans coût), 16/16** : expiration de 110 s (B2B : relancé à la 2e tentative, sans nouvel essai du SDK, l'appel expiré compté en entier ; B2C : comportement inchangé, le SDK retente et répond en 122 s) ; échec permanent (3 tentatives, échec, aucun rapport, aucun crédit, réservation de crédit libérée) ; serveur arrêté en plein appel (élément repris après 6 min, un seul rapport, un seul crédit, l'appel interrompu reste compté au maximum) ; 7 appels B2B = 7 réservations ; aucun élément pris par un autre processus.

**Le cron de préproduction ne lit plus la file** : `B2B_MODE=off` en dehors des essais (réponse `{"mode":"off"}`), intégration 21/21 deux fois de suite, simulation sans aucun `no_access`. Pendant l'essai réel il repasse en `beta` : aucun test local ne doit tourner (le script d'essai refuse de démarrer si la file contient déjà un élément).

**Réel (minimum nécessaire)** : 2 analyses B2C pendant le lot authentique de la section 2 (2 analyses B2B simultanées), soit **2 appels de plus**. Mesures : durée de chaque appel, en-têtes de limite de débit, aucun 429. En production la clé est partagée : la bêta (3 à 5 conciergeries, au plus 6 analyses B2B simultanées) doit rester sous la limite de débit du compte, à vérifier dans la console Anthropic (limites du niveau du compte).

## 5. Procédure de l'essai réel (préparée, non lancée)

1. Données : remplir `scripts/b2b-validation/manifest.example.json` (copie), puis `node scripts/b2b-validation/import.mjs <manifest> ` (vérification seule : 3 plateformes, autorisation, textes, 4 à 10 photos, **aucune photo commune à deux logements**), puis `--import` sur le serveur local en mode simulé (aucune analyse).
2. Budget : tu vérifies la dépense réelle dans la console et relèves la limite de l'espace à 2 $ ; j'inscris le solde d'ouverture.
3. Préproduction : worktree sur le dernier commit, `DEMO_MODE=false`, `B2B_MODE=beta`, `AI_BUDGET_USD`, `AI_BUDGET_WINDOW=month`, `EMAIL_DELIVERY_DISABLED=1`, `AIRBNB_AUTO_FETCH_DISABLED=1`, redéploiement, contrôle d'isolation (`stgprep`) et de confidentialité.
4. Essai : `node scripts/b2b-validation/run-staging.mjs <manifest.imported.json> --approved` (les 6 analyses).
5. Retour : `DEMO_MODE=true`, `B2B_MODE=off`, redéploiement, contrôle du mode simulé sans IA.
6. Comparaison : `node scripts/b2b-validation/report.mjs <manifest.imported.json>` (données d'origine, recommandations, titres proposés / composés / écartés avec raison, informations potentiellement inventées, contradictions et masquages, coût réel et réservations, durées, stabilité).

## 6. Conditions du GO bêta privée

- [ ] Données authentiques autorisées reçues (section 2)
- [ ] Limite Anthropic de préproduction relevée, coût validé par toi
- [ ] Test authentique : critères de la section 2 atteints (dont stabilité et titres Abritel)
- [ ] Concurrence réelle : 2 B2C pendant le lot, 0 refus 429
- [ ] Règles Booking.com confirmées dans un vrai extranet (description générée, règles du nom) : pages d'aide partenaire refusées en lecture automatique (403), règles affichées comme « à vérifier », jamais comme officielles
- [ ] Production, avec ton accord : sauvegarde, migrations 0016 à 0020, `B2B_MODE=off`, `CRON_SECRET`, `AI_BUDGET_USD` (budget mensuel B2B : sans lui, aucune analyse B2B réelle n'est possible), plafond quotidien, puis fusion et déploiement, contrôles B2C, cron « off »
- [ ] Comptes bêta, puis `B2B_MODE=beta` ; suivi hebdomadaire : coûts du registre, titres écartés, masquages, contradictions

## 7. Annonces d'une conciergerie bêta-testeuse (procédure générique)

Les données réelles d'une conciergerie ne vont jamais dans le dépôt : leur manifeste reste hors du projet (dossier de travail), comme les rapports produits.

**Méthodes autorisées pour récupérer les données**
- Airbnb : la lecture des données publiques de l'annonce par GuestMirror (le chemin produit, `extractAirbnbListing`, une lecture, sans IA) ; elle ne donne que la description publique résumée et les 5 premières photos analysées sur la galerie. Pour un rapport complet, l'import manuel (texte intégral, toutes les photos dans l'ordre de publication) fourni par la conciergerie reste préférable.
- Booking.com : aucune lecture automatique dans GuestMirror ; import manuel uniquement (nom, description affichée, photos, caractéristiques). Seule la résolution d'un lien court (redirection, sans lire la page) sert à identifier l'établissement.

**Autorisation écrite à obtenir avant tout import** (réponse par e-mail suffisante, conservée) :

> Je soussigné(e) [nom], pour [conciergerie], déclare gérer les logements [liste avec plateformes et liens] pour le compte de leurs propriétaires, et disposer des droits nécessaires sur leurs textes et photos, y compris vis-à-vis de l'auteur des photos. J'autorise GuestMirror, pour un test de son service : (1) à copier ces textes et photos dans son environnement de test, hébergé dans l'Union européenne ; (2) à les faire analyser par le service d'intelligence artificielle de son prestataire Anthropic (traitement aux États-Unis) ; (3) à produire des rapports d'optimisation qui me seront remis. GuestMirror s'engage à ne pas publier ces données ni ces rapports, à ne les utiliser que pour ce test, et à les supprimer de son environnement de test au plus tard 30 jours après la remise des rapports, ou à ma première demande.

À vérifier avant envoi : la formulation juridique, et le régime de conservation des données d'Anthropic pour l'API (conditions commerciales en vigueur). Demander d'exclure toute photo où une personne est reconnaissable.

**Remise des rapports** : les rapports Conciergerie sont privés au compte propriétaire et la préproduction est protégée. Les rapports de test se remettent donc en export (captures ou PDF) après ta relecture. L'accès privé de la conciergerie à GuestMirror passe par la mise en production de la bêta (avec ton accord), sur son propre compte.

**Accord obtenu sous une autre forme** : un accord écrit explicite pour « utiliser les textes et photos pour les tests IA de GuestMirror », sur des annonces précises, couvre la copie, l'analyse IA et la remise des rapports. Le reste relève des engagements de GuestMirror, appliqués sans rien redemander : usage limité au test (aucune publication ni réutilisation publicitaire, aucune photo du client dans la sonde B2C), suppression des données de test au plus tard 30 jours après la remise des rapports avec `scripts/b2b-validation/purge.mjs` (simulation par défaut, `--delete` pour effacer, comptes `@example.com` de la base de test uniquement), vérification qu'aucune personne n'est reconnaissable sur les photos importées, et une phrase d'information sur la conservation lors de la remise des rapports. Conserver la preuve de l'accord (capture de l'échange) hors du dépôt.

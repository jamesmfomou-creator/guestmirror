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

Coût mesuré d'un appel B2B le 01/12 : 0,081 à 0,087 $ (≈ 16 000 tokens en entrée, 5 000 en sortie). Les règles ajoutées (5 titres, cohérence) ajoutent environ 500 tokens en entrée, soit environ +0,001 $.

| Poste | Appels | Prévu | Pire cas (1 nouvel essai par analyse) |
|---|---|---|---|
| 3 annonces authentiques (B2B) | 3 | 0,26 $ | 0,52 $ |
| Stabilité (1 analyse identique, B2B) | 1 | 0,09 $ | 0,17 $ |
| Concurrence réelle (2 analyses B2C) | 2 | 0,17 $ | 0,34 $ |
| **Total** | **6** | **≈ 0,52 $** | **≈ 1,03 $** |

Garanties : `AI_BUDGET_USD=0,70` sur la préproduction plafonne la partie B2B (pire cas 0,69 $), les 2 analyses B2C ne peuvent pas dépasser 4 appels (≈ 0,34 $). Le solde restant (≈ 0,42 $, non confirmé) ne suffit pas : **porter la limite de l'espace de travail Anthropic de préproduction à au moins 1,50 $ au total** (limite stricte, dernier rempart), ou réduire le protocole (sans la partie B2C réelle : ≈ 0,35 $ prévu, 0,69 $ au pire).

## 4. Protection du B2C : concurrence

**Simulé (fait le 01/12, sans coût)** : serveur local, base de test, modèle remplacé par `scripts/mock-anthropic` (latence 10 à 20 s, 15 % de 429, 5 % de 529), plafond B2B à 0,70 $. 2 comptes Conciergerie × 4 logements et 2 vagues de 6 analyses B2C.

- B2B : jamais plus de 2 analyses par compte ni 4 au total ; 6 terminées (dont une après un 429, 2e tentative), 2 refusées par le plafond (`ai_budget_exhausted`, aucun crédit) ; 6 crédits pour 6 rapports ; 7 réservations, toutes réglées (le double 429 compté en entier).
- B2C : 11/12 réussies, 12 à 20 s (= la latence simulée : pas d'attente ajoutée par le B2B) ; 1 échec propre (`ai_rate_limited` après deux 429 injectés) ; le plafond B2B atteint n'a aucun effet sur le B2C.
- Non couvert par la simulation : les délais d'expiration (110 s par appel), les limites de débit réelles du compte Anthropic.

**Réel (minimum nécessaire)** : 2 analyses B2C pendant le lot authentique de la section 2 (2 analyses B2B simultanées), soit **2 appels de plus**. Mesures : durée de chaque appel, en-têtes de limite de débit, aucun 429. En production la clé est partagée : la bêta (3 à 5 conciergeries, au plus 6 analyses B2B simultanées) doit rester sous la limite de débit du compte, à vérifier dans la console Anthropic (limites du niveau du compte).

## 5. Conditions du GO bêta privée

- [ ] Données authentiques autorisées reçues (section 2)
- [ ] Limite Anthropic de préproduction relevée, coût validé par toi
- [ ] Test authentique : critères de la section 2 atteints (dont stabilité et titres Abritel)
- [ ] Concurrence réelle : 2 B2C pendant le lot, 0 refus 429
- [ ] Règles Booking.com confirmées dans un vrai extranet (description générée, règles du nom)
- [ ] Production, avec ton accord : sauvegarde, migrations 0016 à 0020, `B2B_MODE=off`, `CRON_SECRET`, `AI_BUDGET_USD` (budget mensuel B2B), plafond quotidien, puis fusion et déploiement, contrôles B2C, cron « off »
- [ ] Comptes bêta, puis `B2B_MODE=beta` ; suivi hebdomadaire : coûts du registre, titres écartés, masquages, contradictions

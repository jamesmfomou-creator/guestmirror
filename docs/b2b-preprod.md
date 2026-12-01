# B2B — préproduction Vercel (avant la bêta privée)

But : valider sur une vraie infrastructure Vercel ce qui ne peut pas l'être en local (cron, `after()`, durées, mémoire, coûts), **sans toucher à la production GuestMirror**.

## Pourquoi un projet Vercel séparé

- Les crons Vercel **ne s'exécutent que sur les déploiements de production** d'un projet (doc « Manage cron jobs »). Un déploiement Preview du projet GuestMirror ne déclencherait donc jamais `/api/cron/b2b-worker`.
- Un Preview partage les variables « Preview » du projet principal ; un projet séparé garantit qu'aucune clé de production (Supabase prod, Stripe live, Resend) n'est utilisée.
- Recommandation : un second projet **`guestmirror-staging`** dans la même équipe Vercel Pro, branché sur le même dépôt, avec **`b2b-v1` comme branche de production** de ce projet. Ses crons tournent réellement, ses données sont celles du projet Supabase **de test**.

> Coût : ce projet consomme le même crédit mensuel de 20 $ de l'équipe Pro. Avec `DEMO_MODE=true`, l'usage attendu est de quelques centimes (voir « Coûts » plus bas).

## Création (à faire par toi, ou par moi après ton accord explicite)

1. Vercel → *Add New* → *Project* → importer le même dépôt GitHub → nom `guestmirror-staging`.
2. *Settings → Git → Production Branch* : `b2b-v1`.
3. *Settings → Deployment Protection* : activer **Vercel Authentication** (le site n'est visible que des membres de l'équipe). Les invocations de cron sont générées par Vercel ; si une protection bloquait le cron, utiliser *Protection Bypass for Automation* (à vérifier lors du premier essai).
4. *Settings → Functions* : laisser **Fluid compute activé** (défaut) ; noter la région (idéalement proche de Supabase).
5. Variables d'environnement (*Production* du projet staging uniquement) :

| Variable | Valeur |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | celles du projet Supabase **de test** |
| `STRIPE_SECRET_KEY` | clé **test** Stripe (`sk_test_…`) |
| `STRIPE_WEBHOOK_SECRET` | une valeur factice (aucun webhook n'est branché) |
| `RESEND_API_KEY` | **vide** (aucun e-mail réel) — ou une clé de test limitée à ton adresse si tu valides un envoi |
| `ANTHROPIC_API_KEY` | **vide** tant que `DEMO_MODE=true` |
| `DEMO_MODE` | `true` |
| `B2B_DEMO_DELAY_MS` | `90000` (une analyse démo dure 90 s, comme une vraie) |
| `B2B_MODE` | `beta` |
| `CRON_SECRET` | une chaîne aléatoire de 32+ caractères (`openssl rand -hex 24`) |
| `B2B_DAILY_ANALYSIS_CAP` | `50` |
| `B2B_WORKER_VERBOSE` | `1` (une ligne de log par passage du cron) |
| `NEXT_PUBLIC_SITE_URL` | l'URL `*.vercel.app` du projet staging |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | vides |

6. Base de test : migrations 0016 → 0019 déjà appliquées. Ajouter le(s) compte(s) bêta de test :
   `insert into b2b_beta_access (email, note) values ('<adresse de test>', 'staging');`
   et une ligne `access_grants` Conciergerie de test pour cette adresse (comme dans les tests e2e).

## Vérifications (dans l'ordre)

| # | Ce qu'on vérifie | Comment | Attendu |
|---|---|---|---|
| 1 | Protection du worker | `curl -i https://<staging>/api/cron/b2b-worker` puis avec `-H "Authorization: Bearer mauvais"` | `401` les deux fois |
| 2 | Le cron tourne réellement | Vercel → *Settings → Cron Jobs* puis *Logs* filtrés sur `/api/cron/b2b-worker` | une invocation par minute, `200`, `{"processed":0,…}` à vide |
| 3 | `after()` démarre le lot | lancer 6 logements depuis `/espace/logements`, **fermer le navigateur** | log `[b2b-kickoff] … ms=…` ; analyses terminées sans navigateur |
| 4 | Durée maximale effective | lancer 20 logements (démo 90 s chacun, 2 à la fois ≈ 15 min) | `[b2b-kickoff]` s'arrête vers 785 s (`stopped:{"time":…}`), le cron prend la suite ; aucune erreur `FUNCTION_INVOCATION_TIMEOUT` |
| 5 | Reprise après interruption | pendant le lot, *Instant Rollback* ou redéploiement du projet staging (tue les fonctions en cours) | les logements « en cours » repassent seuls après 6 min, tentative 2, aucun doublon (`select attempt_id, count(*) from analyses group by 1 having count(*) > 1` → vide) |
| 6 | Limites de concurrence | 2 comptes bêta lancent chacun 10 logements | jamais plus de 2 « en cours » par compte, 6 au total (`select owner_email, count(*) from batch_items bi join batch_runs br on br.id = bi.batch_id where bi.status = 'running' group by 1`) |
| 7 | Cron chevauchant | pendant le test 4 | plusieurs invocations simultanées dans les logs, aucune analyse en double |
| 8 | Impact B2C | pendant le test 6, lancer 3 analyses B2C sur le staging | temps de réponse `/api/analyze` comparable à un staging au repos (Observability → p75) |
| 9 | Coûts réels | Vercel → *Usage* → Functions, filtrer `/api/cron/b2b-worker` et `/api/pro/batches` | relever GB-heures, Active CPU, invocations pour N analyses ; comparer à l'estimation |
| 10 | (optionnel, avec ton accord) vraie IA | `DEMO_MODE=false`, `ANTHROPIC_API_KEY` de test, **3 logements** | coût ≈ 0,25 $ ; durées réelles ; tokens dans `analytics_events` (`b2b_analysis_completed`) |
| 11 | (optionnel, avec ton accord) e-mail réel | `RESEND_API_KEY` + un lot sur **ton** adresse | un seul e-mail, même si le cron repasse |

## Coûts (tarifs officiels vérifiés le 30/11/2026)

- Vercel Pro (vercel.com/pricing, docs Functions) : 20 $/mois avec 20 $ de crédit d'usage. Active CPU dès 0,128 $/h (Paris : 0,177 $/h), mémoire provisionnée dès 0,0106 $/Go-h (Paris : 0,0146 $/Go-h), 0,60 $ par million d'invocations. L'attente d'une API externe n'est **pas** facturée en Active CPU, la mémoire l'est.
- Anthropic (platform.claude.com/docs/en/about-claude/pricing) : Claude Sonnet 5 = 2 $ / M tokens en entrée, 10 $ / M en sortie (la hausse annoncée à 3 $/15 $ « will not occur »).
- Staging en `DEMO_MODE` : cron ≈ 43 200 invocations/mois ≈ 0,40 $ ; un test de 20 logements à 90 s ≈ 0,02 $ de mémoire.

## Constats de la première préproduction (30/11/2026)

Projet `guestmirror-staging` créé (aucun abonnement ajouté : pas de frais par projet sur Pro ; protection « Vercel Authentication » sur tous les déploiements, incluse). Déployé avec `vercel deploy --prod` depuis un worktree de `b2b-v1` (le dossier principal reste lié au projet de production).

- Le cron est bien enregistré par un déploiement CLI, et **le cron Vercel atteint la fonction malgré la protection** (un lot mis en file directement en base a été pris 3 s après).
- Pour les tests automatisés : *Protection Bypass for Automation* (gratuit), passé en paramètre `?x-vercel-protection-bypass=…` (l'en-tête seul était refusé) ; `&x-vercel-set-bypass-cookie=true` pour un navigateur.
- Connexion sans e-mail : un code connu est inséré dans `email_verifications` de la base **de test** (même hachage que l'application), puis `/api/access/verify`. Aucun changement de code.
- `B2B_DEMO_DELAY_MS` est plafonné à 60 s dans le code (≈ 69 s par analyse simulée).
- La base de test est partagée : ne pas lancer de tests locaux pendant que la préproduction tourne en IA réelle (son cron traiterait aussi les lots locaux), et le plafond quotidien compte tous les lots de la base de test du jour.

Résultats : 20 logements lancés navigateur fermé, terminés en 11,9 min avec 3 autres comptes en parallèle ; jamais plus de 2 analyses par compte ni 6 au total ; 0 doublon ; 1 crédit par rapport ; reprise d'un élément interrompu par le vrai cron (tentative 2) ; réservation expirée libérée, réservation active protégée ; isolation des comptes ; B2C sous charge : landing 74-81 ms (au repos 84-208 ms), analyse B2C simulée 2,8 s en moyenne (au repos 3,1 s).

## Essai en IA réelle (01/12/2026, avec accord)

Clé Anthropic dédiée (espace de travail limité à 1 $), clé Resend dédiée (Sending access guestmirror.fr), expéditeur `GuestMirror Préprod <james@guestmirror.fr>` sur le projet staging uniquement. 3 annonces fictives (Airbnb, Booking.com, Abritel), photos sous licence Unsplash gratuite.

- 3 rapports produits en 3 min 08 s, 3 crédits consommés (1 par rapport), 0 doublon, 1 seul e-mail (`notified_at` 1 s après la fin du lot).
- 4 appels Claude Sonnet 5 : Airbnb 13,4k/5,1k tokens, Booking 13,8k/5,5k, Abritel 2 × (15,1k/4,9k puis 5,3k) ; coût calculé ≈ 0,32 $ (≈ 0,08 $ par appel).
- Abritel : 1re réponse sans `overall_score` (variante « overall_score manquant » déjà connue, non réparable) → nouvel appel, coût doublé pour ce logement.
- Booking : réponse réparée (champs en chaînes), puis échec non journalisé après la sauvegarde de la réponse IA (envoi des photos ou création du rapport) ; la 2e tentative a réutilisé la réponse gardée, **sans nouvel appel IA ni double crédit**. Le moteur journalise désormais la cause (`[b2b] analysis failed item=…`).
- Retour en `DEMO_MODE=true` puis redéploiement ; vérifié sans IA (une analyse B2C sur un lien inexistant renvoie le rapport de démonstration, score 43).
- À noter : une variable modifiée sur Vercel ne s'applique qu'au déploiement suivant.

## Qualité des rapports B2B (01/12/2026, commit 09c14ef, sans appel IA)

- **Règles pro dans la requête IA (Conciergerie seulement)** : sources déclarées / visibles / à confirmer (`information_sources`), rien d'inventé dans la description prête à publier, vouvoiement des voyageurs, numéros de photos, cohérence avec l'analyse des photos, soupçon d'image générée formulé comme une impression, pas de non-problème dans les « issues ». La requête B2C est identique à l'octet près (test d'empreinte `lib/proRules.test.ts`).
- **Filet déterministe** `lib/proQuality.ts`, rejoué sur les 3 réponses réelles (`lib/__fixtures__/staging-2026-12-01`) : titres hors limites écartés (jamais coupés), non-problèmes retirés, description comparée au texte du propriétaire (termes, chiffres, tutoiement) → « À relire avant publication » sinon « Prête à publier », contradictions et affirmations d'image générée comptées dans `b2b_analysis_completed`.
- **Score global manquant** : l'IA écrit les champs par ordre alphabétique et a déversé la suite de l'objet dans `guest_questions`. Réparation B2B uniquement : relecture `{"guest_questions": <texte>}`, valeurs déplacées jamais écrites ; aucun score calculé (aucune règle documentée ne relie le score global aux sous-scores).
- **Échec d'enregistrement Booking** : la 3e photo (530 Ko) n'a pas été envoyée au stockage pendant que l'annonce Airbnb envoyait les siennes (2 fichiers orphelins). Désormais : 3 essais par photo, fichiers de la tentative supprimés en cas d'échec, code `storage_unavailable` (relance avec la réponse IA gardée, aucun crédit).
- **Règles des plateformes revérifiées** : Abritel titre 20-40 caractères (et non 80), description 400-10 000 ; Booking.com rédige lui-même la description (la proposition devient un texte de profil d'hôte), nom modifiable dans l'extranet ; Airbnb conseille moins de 50 caractères. Le rapport indique « Règle officielle », « Recommandation de la plateforme » ou « Conseil GuestMirror ».
- **Page de rapport Conciergerie** : en-tête plateforme / logement / date / données analysées / sources ; plus de questionnaire d'objectif, de partage, de « J'ai modifié mon annonce », de bloc promo ni de vérification de propriété ; « photos importées » au lieu de « captures » ; navigation du portefeuille dans l'en-tête.
- Vérifié : 514 tests unitaires, intégration 16/16, e2e B2B 25/25, arrière-plan 27/27, ajout groupé 10/10, drapeau 5/5, interrupteur Airbnb 9/9, iPhone 12/12, rapports pro 41/41, B2C : 12 pages identiques à l'ancien code (bureau et iPhone).

## Validation réelle n°2 (01/12/2026 après-midi, avec accord, plafond 0,57 $)

- Code `d656b5d` (rapports privés, masquage des recommandations contradictoires, interrupteur `EMAIL_DELIVERY_DISABLED=1`, règles pro complétées). Isolation vérifiée : protection Vercel (302/401), cron 401, base de test, Stripe en mode test (`cs_test_`), aucun e-mail possible (interrupteur + expéditeur `.invalid` pendant l'essai), file vide.
- 3 analyses réelles (mêmes annonces) : 3 appels, ≈ 0,254 $, 0 nouvelle tentative, 3 crédits, 50-63 s par analyse. Retour en `DEMO_MODE=true` vérifié après redéploiement.
- Qualité : 0 détail inventé (Airbnb, Booking), vouvoiement, sources présentes, pergola Abritel corrigée. Restent : 0 titre Abritel conforme (limite 40 dépassée), 2 masquages abusifs (corrigés dans `d656b5d`, non revérifiés en réel), photo douteuse encore en couverture (avertissement).
- Le garde-fou de budget lisait `vercel logs`, qui ne renvoie que les dernières lignes : il n'a vu aucun appel. À baser sur la base de données avant le prochain essai.
- Confidentialité : 74/74 en local, 74/74 sur la préproduction (rapports d'origine), 74/74 (nouveaux rapports).

## Stabilisation (01/12/2026 soir, sans appel IA), commit c9c619b

- Garde-fou budgétaire en base (migration 0020 appliquée à la base de test seulement) ; titres conformes avec secours factuel ; piste d'audit (`pro_original`, titres écartés avec leur raison) ; cohérence couverture / ordre / faits déclarés.
- La préproduction est laissée en `B2B_MODE=off` entre deux validations : son cron partage la file de la base de test et prenait les éléments des tests locaux (11 éléments ignorés en `no_access`, tests d'intégration instables). Remettre `beta` le temps d'un essai.
- Concurrence simulée B2B + B2C (modèle remplacé par `scripts/mock-anthropic`) : voir `docs/b2b-beta-validation.md`.

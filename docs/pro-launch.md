# GuestMirror Pro — mise en production (V1 commerciale)

**Lancé le 7 décembre 2026.** Migrations 0016-0021 appliquées en production (SQL editor, après copie
de sauvegarde dans le schéma `backup_20261207`). Déploiement de la fusion `af74788` : créé à 18:58:15,
en ligne à ~18:58:45 (heure de Paris). Marqueur du dashboard (`NEXT_PUBLIC_PRO_SALES_OPENED_AT`) :
19:00:00 Paris. Variables : `B2B_MODE=all`, `AI_BUDGET_USD=50` (`month`), `B2B_ALERT_EMAIL`,
`CRON_SECRET`, vente ouverte. Le test du paywall B2C continue jusqu'au 14/12 16:01.

Branche `pro-v1` (main déployé + `b2b-v1` + V1 commerciale). Rien de ce qui suit n'est fait en
production sans le feu vert du propriétaire.

## 1. Ordre de mise en ligne

1. **Sauvegarde Supabase production** (voir `docs/b2b-migration-plan.md`, étape « backup »).
2. **Migrations production, dans l'ordre** : `0016_b2b_portfolio`, `0017_b2b_reliability`,
   `0018_b2b_background`, `0019_b2b_beta_hardening`, `0020_ai_budget`, `0021_b2b_owner_guards`.
   Toutes additives ; rollback de chacune en tête de fichier. Les appliquer **avant** le déploiement
   (sinon la tâche planifiée `/api/cron/b2b-worker` appellerait des fonctions absentes).
3. **Variables Vercel (production)** :
   | Variable | Valeur |
   |---|---|
   | `CRON_SECRET` | 32 caractères aléatoires (≥ 16) |
   | `B2B_MODE` | `all` |
   | `AI_BUDGET_USD` | `50` |
   | `AI_BUDGET_WINDOW` | `month` |
   | `B2B_ALERT_EMAIL` | adresse du propriétaire (alertes 80 % / 100 %) |
   | `NEXT_PUBLIC_PRO_SALES_OPEN` | `1` |
   | `NEXT_PUBLIC_PRO_SALES_OPENED_AT` | heure réelle d'ouverture, ISO (ex. `2026-12-08T10:00:00+01:00`) |
   `B2B_DAILY_ANALYSIS_CAP` peut rester par défaut (200/jour, toutes conciergeries).
4. **Stripe live** (dashboard) :
   - renommer le produit « GuestMirror — Conciergerie » en **« GuestMirror Pro »** (même prix
     `price_1UcTwoAV5mFz3N4JQYUbaTPp`, 34,90 € TTC/mois, aucun abonné existant) ;
   - Paramètres > Billing > Revenue recovery : activer les relances (Smart Retries) et les e-mails
     de paiement échoué au client ;
   - libellé bancaire du produit : « GUESTMIRROR PRO » (le compte partagé affiche sinon
     « JAMESCABORT.COM » sur le relevé et « nexgenius.fr » en tête de page de paiement) ;
   - vérifier que l'endpoint webhook live a toujours ses 12 événements (vérifié le 7/12 : OK).
5. **Fusion `pro-v1` → `main`, push** (déploiement Vercel). Vérifier : `/pricing` montre
   « Choisir GuestMirror Pro », `/pro` demande l'e-mail, la tâche planifiée répond 200 dans les logs.
6. **Premier achat réel de contrôle** avec l'adresse du propriétaire, puis remboursement
   (procédure §2) — confirme l'e-mail de code, le paiement live, le webhook et l'ouverture de l'espace.

Les variables `NEXT_PUBLIC_*` sont figées au build : toute modification demande un redéploiement.

## 2. Remboursement d'un client (problème technique majeur)

Le remboursement d'un abonnement n'est pas automatique dans GuestMirror (seuls les paiements
uniques le sont). Procédure, dans le dashboard Stripe live :

1. Clients > le client > Abonnement GuestMirror Pro > **Annuler l'abonnement** > « Immédiatement ».
   Le webhook `customer.subscription.deleted` ferme l'accès Pro (statut `canceled`).
2. Paiements > la dernière facture > **Rembourser** (total ou partiel).
3. Répondre au client : accès fermé, remboursement visible sous 5 à 10 jours ouvrés.

Rapports déjà produits : ils restent lisibles par leur propriétaire (son e-mail) depuis leur lien.
Un crédit consommé à tort (rapport inexploitable) se rend sans rembourser :
`delete from credit_usages where analysis_id = '<id du rapport>';` (le rapport reste débloqué).

Une analyse qui échoue de notre côté (IA, extraction, budget atteint) ne consomme **jamais** de
crédit : rien à rendre.

## 3. Retour en arrière (problème critique)

Du plus léger au plus fort ; aucun ne touche au B2C ni au test du paywall.

1. **Fermer la vente, garder les abonnés** : Vercel > `NEXT_PUBLIC_PRO_SALES_OPEN` vide, puis
   Redeploy. La carte repasse « Bientôt disponible », `/pro` et `/api/pro/checkout` refusent.
2. **Suspendre les analyses Pro** (IA, quotas) : `B2B_MODE=off` puis Redeploy. La tâche planifiée
   ne lit plus la file, les espaces Pro affichent « pas encore ouvert ». Les abonnés gardent leurs
   droits Stripe : les prévenir, et rembourser au prorata si la suspension dure.
3. **Revenir au code d'avant Pro** : Vercel > Deployments > le déploiement précédent > « Promote to
   Production » (instantané). Les migrations 0016-0021 sont additives : le code d'avant fonctionne
   avec elles, inutile de les annuler.
4. **Annuler une migration** (dernier recours) : chaque fichier contient son rollback en tête.
   Ne le faire que si une migration est en cause, après sauvegarde.
5. **Paiement anormal** : Stripe > l'abonnement > Annuler immédiatement + Rembourser (§2).

## 4. Suivi

- `/admin/analytics` : événements `pro_cta_clicked`, `pro_signup_viewed`, `pro_checkout_started`,
  `subscription_started` (offre `conciergerie`), `pro_report_pdf_clicked`. Chaque événement client
  porte `pro_sales` (`open` / `closed`) : l'expérimentation paywall B2C se lit avant / après
  l'ouverture de Pro.
- Budget IA B2B : table `ai_budget_ledger` (scope `b2b`), alertes e-mail à 80 % et 100 %.
- Rétention : données de test Brive Connect présentes sur la base TEST (comptes `pro-a-*`,
  `conciergerie1`) — purge ≤ 30 jours après la remise des rapports (`scripts/b2b-validation/purge.mjs`).

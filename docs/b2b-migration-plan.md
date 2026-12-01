# B2B — plan de migration 0016 → 0020, sauvegarde et rollback

**Rien ici n'est exécuté sans ta validation explicite.** Ordre impératif : sauvegarde → migrations → variables → fusion/déploiement (B2B coupé) → bêta.

## Ce que changent les migrations

| Migration | Contenu | Touche au B2C ? |
|---|---|---|
| 0016 | tables `properties`, `batch_runs`, `batch_items` ; 4 colonnes **nulles** sur `analyses` ; `claim_next_batch_item` | non (colonnes nulles ignorées) |
| 0017 | `batch_items.credit_reserved_at`, index « un lot actif par logement », `claim_b2b_item`, `reserve_b2b_credit`, `create_b2b_batch` | non |
| 0018 | `batch_items.next_attempt_at`, index, `claim_any_b2b_item`, `claim_b2b_item` redéfini | non |
| 0019 | `ai_result`, colonnes de notification, table `b2b_beta_access`, `b2b_reserved_credits`, **`consume_analysis_credit` redéfini** | **oui, une fonction** : résultat identique tant qu'aucune analyse groupée n'est en cours pour le compte (cas de 100 % des comptes à la migration) |
| 0020 | table `ai_budget_ledger`, `reserve_ai_budget`, `settle_ai_budget` (garde-fou budgétaire B2B) | non (le B2C ne l'utilise pas). Rollback : `drop function` ×2 puis `drop table ai_budget_ledger` |

Toutes sont additives (aucune suppression de donnée, aucune colonne B2C modifiée).

## 1. Sauvegarde (juste avant)

1. Vérifier dans Supabase (*Database → Backups*) la date de la dernière sauvegarde automatique ; si le plan offre le PITR, noter l'heure exacte avant migration.
2. Sauvegarde logique des tables liées aux crédits et aux rapports (lecture seule) :
   ```bash
   pg_dump "$PROD_DB_URL" --data-only --format=custom \
     -t public.access_grants -t public.credit_usages -t public.credit_packs -t public.analyses \
     -f backup-avant-b2b-$(date +%Y%m%d-%H%M).dump
   pg_dump "$PROD_DB_URL" --schema-only -f schema-avant-b2b-$(date +%Y%m%d-%H%M).sql
   ```
3. Garder la définition actuelle de la fonction B2C :
   ```sql
   select pg_get_functiondef('public.consume_analysis_credit(uuid,uuid)'::regprocedure);
   ```
   (copier le résultat dans un fichier daté ; c'est le rollback de 0019.)

## 2. Application (fenêtre calme, hors pic de paiements)

Dans l'éditeur SQL Supabase de **production**, une migration à la fois, dans l'ordre 0016, 0017, 0018, 0019, 0020 (chaque fichier est idempotent : `if not exists` / `create or replace`).

Vérifications après chaque fichier :
```sql
select count(*) from properties;                         -- 0016 : 0
select proname from pg_proc where proname in
  ('claim_b2b_item','reserve_b2b_credit','create_b2b_batch','claim_any_b2b_item','b2b_reserved_credits');  -- 5 lignes après 0019
select to_regclass('public.b2b_beta_access');            -- 0019
```
Contrôle B2C immédiat après 0019 (compte de test Conciergerie en production, ou simple lecture) :
```sql
select public.b2b_reserved_credits('x@example.com', gen_random_uuid());  -- 0
```

## 3. Variables Vercel (projet GuestMirror, Production)

- `B2B_MODE=off` (ou absente : c'est la valeur par défaut) ;
- `CRON_SECRET` = chaîne aléatoire de 32+ caractères ;
- `B2B_DAILY_ANALYSIS_CAP=100` pour la bêta.

## 4. Fusion et déploiement (B2B coupé)

1. Fusion `b2b-v1` → `main` (`merge --no-ff`), déploiement automatique.
2. Contrôles : landing, `/pricing`, une analyse B2C gratuite, paywall, Mon espace → inchangés ; `GET /api/cron/b2b-worker` sans secret → `401` ; dans les logs, le cron répond `{"mode":"off"}` chaque minute.

## 5. Ouverture de la bêta

```sql
insert into b2b_beta_access (email, note) values ('conciergerie-1@…', 'bêta privée'), …;
```
puis `B2B_MODE=beta` et redéploiement (une variable Vercel ne s'applique qu'au déploiement suivant). Ajouter/retirer une conciergerie ensuite = une ligne SQL, sans redéploiement.

## Rollback (du plus léger au plus lourd)

| Niveau | Quand | Action | Effet |
|---|---|---|---|
| R1 | comportement B2B à arrêter | `B2B_MODE=off` + redéploiement (ou *Instant Rollback* Vercel) | plus rien de B2B ne s'affiche ni ne tourne ; données conservées ; lots en cours figés (reprendront si on rallume) |
| R2 | bug dans le code fusionné | `git revert -m 1 <merge>` sur `main` + push | code d'avant ; le schéma additionnel reste, sans effet |
| R3 | doute sur le déblocage B2C | rejouer la définition sauvegardée de `consume_analysis_credit` (ou celle de 0011) | B2C exactement comme avant 0019, même si le B2B reste en place |
| R4 | retrait complet du schéma B2B | dans l'ordre : R3, puis les blocs « Rollback » en tête de 0019, 0018, 0017, puis `drop table batch_items, batch_runs, properties` et les colonnes de 0016 | perte des seules données B2B (logements, lots) ; rapports et crédits B2C intacts |

En dernier recours : restauration de la sauvegarde/PITR de l'étape 1 (efface tout ce qui a été écrit depuis, B2C compris — à éviter).

# Stockage des photos (Supabase Storage)

Audit du 8 décembre 2026 : le quota gratuit (1 Go) compte **toute l'organisation**, production + TEST.
Bucket unique `listing-screenshots` (privé, accès par URL signée seulement).

## Ce que fait le code (branche `storage-optimization`)

- **Copie stockée allégée** : 1280 px, JPEG q75 (`optimizeForStorage`). L'IA reçoit toujours la version
  1568 px q85, inchangée. Gain mesuré : −40 à −47 % par photo.
- **Pas de nouveaux doublons** : chaque photo d'analyse est stockée à `u/<clé du compte>/<sha256>.jpg`.
  Un même compte qui réanalyse une annonce réutilise ses fichiers ; deux comptes ne partagent jamais un fichier.
  La clé du compte est un HMAC de l'e-mail (rien de lisible dans les URL signées).
- **Une photo non stockée ne fait plus échouer l'analyse** (B2C et Pro) : l'IA a analysé toutes les photos,
  le rapport est complet ; l'emplacement reste vide (« Photo non disponible »), les numéros de photo restent justes,
  aucun crédit n'est en jeu. Journal : `[photos] n/m photo(s) not stored`.
- **Balayage horaire** (tâche planifiée, minute 17) : supprime, par l'API Storage, les fichiers que plus aucun
  rapport ni logement Pro ne référence **depuis plus de 24 h** (200 max par passage, double vérification avant
  suppression). Nécessite la migration `0022_storage_sweep.sql` ; sans elle, ne fait rien.
- Les photos importées des logements Pro (`properties/…`) gardent leur qualité (elles repartent à l'IA).

## Nettoyage ponctuel (`scripts/storage/cleanup.mjs`)

`plan` (lecture seule) → `backup` (télécharge chaque fichier à supprimer, vérifie les octets, copie des
références) → `apply` (re-vérifie tout, repointe les doublons, supprime ; production : `--confirm-prod`) →
`verify`. `rollback` ré-envoie les fichiers sauvegardés et restaure les références.
Sorties : `~/Desktop/guestmirror-stockage/<test|prod>/` (photos d'utilisateurs : à supprimer quelques semaines
après validation).

## Ordre de mise en production

1. Migration `0022_storage_sweep.sql` (SQL editor) — additive, rollback en tête.
2. `node scripts/storage/cleanup.mjs prod apply --confirm-prod` puis `verify`.
3. Fusion de la branche et déploiement.

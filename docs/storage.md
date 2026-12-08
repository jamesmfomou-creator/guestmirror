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
  **Sans concurrence possible** : il ne touche qu'aux fichiers qu'aucune analyse ne peut plus jamais référencer
  (anciennes adresses aléatoires, photos de logements Pro, fichiers illisibles). Les photos partagées
  `u/<compte>/<empreinte>.jpg` ne sont jamais supprimées automatiquement.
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

## Historique

- 8/12/2026 : nettoyage production appliqué (306 orphelins + 676 doublons, 951,6 → 762,6 Mo, 0 nouvelle
  référence cassée) ; déploiement `e366042`.
- Recompression des anciennes photos (`scripts/storage/recompress.mjs`, mêmes adresses, sauvegarde des
  originaux, retour arrière octet pour octet) : essai TEST OK (PSNR médian 38,9 dB, rapports gratuit / payant /
  Pro et PDF vérifiés).
- 8/12/2026 : recompression production faite par lots de 200 (arrêt automatique sur erreur, 3 essais par envoi,
  reprise) : 4 106 photos, 760,0 → 436,1 Mo ; 20 gardées telles quelles (gain < 15 %), 1 illisible laissée
  intacte. Bucket production 438,6 Mo, TEST 110,4 Mo, organisation ≈ 549 Mo. 0 nouvelle référence cassée.
- Sauvegardes locales (`~/Desktop/guestmirror-stockage`, photos d'utilisateurs) : suppression à partir du
  22/12/2026 avec `zsh scripts/storage/purge-local-backups.sh --delete`. Avant cette date, retour arrière possible :
  `node scripts/storage/recompress.mjs prod rollback --confirm-prod` puis `cleanup.mjs prod rollback --confirm-prod`.

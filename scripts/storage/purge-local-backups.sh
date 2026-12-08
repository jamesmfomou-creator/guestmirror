#!/bin/zsh
# Deletes the local backups of the storage clean-up (8 Dec 2026): user photos, so never kept longer than needed.
# Not before 22 Dec 2026 (two weeks of validation). After it, restoring the originals is no longer possible.
#   zsh scripts/storage/purge-local-backups.sh            shows what would be deleted
#   zsh scripts/storage/purge-local-backups.sh --delete   deletes
set -e
DIR="$HOME/Desktop/guestmirror-stockage"
[ -d "$DIR" ] || { echo "Nothing to delete ($DIR absent)."; exit 0; }
if [ "$(date +%Y%m%d)" -lt 20261222 ]; then echo "Validation period running until 22/12/2026: nothing deleted."; exit 1; fi
echo "To delete: $DIR ($(du -sh "$DIR" | cut -f1), $(find "$DIR" -type f | wc -l | tr -d ' ') files)"
[ "$1" = "--delete" ] || { echo "Dry run. Re-run with --delete."; exit 0; }
rm -rf "$DIR"
echo "Deleted. Empty the Trash is not needed (rm bypasses it)."
fdesetup status | grep -q "On" || echo "Note: FileVault is off: turn it on (System Settings > Privacy & Security) so deleted data on this disk stays unreadable."

#!/usr/bin/env bash
# Dump the database to backups/ (gzip) and keep the last KEEP_DAYS days. Works locally and on the VPS.
#   Local:  scripts/backup.sh
#   VPS:    COMPOSE_FILE=docker-compose.prod.yml scripts/backup.sh
#   Daily:  crontab -e  ->  0 3 * * * COMPOSE_FILE=docker-compose.prod.yml /path/to/PanelSync/scripts/backup.sh >> /var/log/comicly-backup.log 2>&1
# Restore into an EMPTY database: gunzip -c backups/<file>.sql.gz | docker compose -f <compose file> exec -T db psql -U postgres comic_platform
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.yml}
DIR=${BACKUP_DIR:-backups}
KEEP_DAYS=${KEEP_DAYS:-7}

mkdir -p "$DIR"
file="$DIR/comic_platform-$(date +%Y%m%d-%H%M).sql.gz"
# Write to .tmp first so a failed dump never looks like a good backup.
docker compose -f "$COMPOSE_FILE" exec -T db pg_dump -U postgres --no-owner comic_platform | gzip > "$file.tmp"
mv "$file.tmp" "$file"
find "$DIR" -name 'comic_platform-*.sql.gz' -mtime "+$KEEP_DAYS" -delete
echo "$(date '+%F %T') backup ok: $file ($(du -h "$file" | cut -f1))"

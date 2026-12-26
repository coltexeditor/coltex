# Projektspeicher

[Dokumentation](../README.md) · [Serverbetrieb](./operations.md)

## Projektdateien in S3 speichern

Sie können jeden S3-kompatiblen Dienst verwenden, etwa AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage oder SeaweedFS. Tragen Sie für den Dienst `server` die folgenden Einstellungen in `.env` im selben Verzeichnis wie `docker-compose.yml` ein.

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

Der Server prüft beim Start den Bucket und bricht den Start ab, wenn er ihn nicht erreichen kann. Der Bucket muss bereits vorhanden sein.

Der Compiler hat keinen Internetzugang. Daher kopiert der Server vor jeder Kompilierung die aktuellen Projektdateien aus dem Bucket nach `DATA_DIR/projects`. Er überträgt nur Änderungen. Im S3-Modus dient dieses Verzeichnis als Cache. Verlauf und Kompilierungsergebnisse bleiben auf dem lokalen Datenträger. Ist das Dateiverzeichnis der lokalen Spiegelung beschädigt, verschiebt der Server die alten Dateien nach `DATA_DIR/projects/.invalid-<project>-*`, bevor er die Spiegelung aus dem Bucket neu aufbaut. Den genauen Pfad finden Sie im Serverprotokoll. Schützen Sie das Verzeichnis vor fremdem Zugriff und prüfen Sie das neu aufgebaute Projekt, bevor Sie den zusätzlich belegten Speicherplatz freigeben.

### Eine bestehende Instanz zu S3 migrieren

1. Halten Sie den Server mit `docker compose stop server` an.
2. Ergänzen Sie die oben genannten S3-Einstellungen.
3. Kopieren Sie die Projekte mit `docker compose run --rm server node src/cli.ts copy-storage`. Bereits im Bucket vorhandene Projekte werden übersprungen. Lokale Dateien bleiben erhalten.
4. Starten Sie den Server mit `docker compose up -d server`.

## Unterbrochene Speichervorgänge

Beim Start holt der Server ausstehende Speichervorgänge aus `DATA_DIR/pending-saves` nach. Wurde das Dokument bereits gelöscht, bewahrt er den Datensatz in einem Unterverzeichnis namens `orphan-*` auf und protokolliert den Speicherort. Diese Datensätze können vertraulichen Quelltext enthalten. Prüfen Sie die Löschung und Ihr Backup, bevor Sie eine aufbewahrte Kopie entfernen. Verweist ein Datensatz auf ein anderes Projekt, wird die Wiederherstellung zur Untersuchung angehalten.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->

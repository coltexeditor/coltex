# Sichern und Wiederherstellen

[Dokumentation](../README.md) · [Serverbetrieb](./operations.md)

## Sicherungen

Legen Sie als Administrator unter **Einstellungen → Speicher & Backups** einen WebDAV-Ordner fest. Dafür eignen sich Nextcloud, ownCloud, ein NAS (Synology, QNAP), Apache oder nginx mit WebDAV sowie `rclone serve webdav`. Bei Nextcloud hat die URL die Form `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/`. Verwenden Sie ein App-Passwort. Mit **Verbindung testen** prüfen Sie, ob ColTex dort eine Datei anlegen und löschen kann.

Jedes Backup besteht aus einer Datei namens `coltex-backup-<date>-<time>.zip` (UTC). Sie enthält einen Datenbank-Dump sowie für jedes Projekt die Dateien, den Verlauf und das Repository der Git-Bridge. So lassen sich bestehende Klone nach der Wiederherstellung weiter per Pull aktualisieren. Sie können sofort ein Backup erstellen oder es täglich oder wöchentlich zu einer festen Uhrzeit ausführen lassen. Nach einem erfolgreichen Backup werden die ältesten Backups über die festgelegte Anzahl hinaus aus dem Ordner gelöscht. Andere Dateien bleiben unberührt.

### Verschlüsselung

Passwortgeschützte Archive verwenden AES-256 und haben die Endung `.zip.enc`. Bewahren Sie das Passwort getrennt auf. Ohne Passwort lässt sich das Archiv nicht öffnen.

| Instanzgeheimnis | Was Sie aufbewahren sollten |
| --- | --- |
| Von ColTex erzeugt, verschlüsseltes Backup | Das Archiv enthält das erzeugte Instanzgeheimnis. Bewahren Sie das Archiv und sein Passwort auf. |
| Von ColTex erzeugt, unverschlüsseltes Backup | Das Archiv enthält das Instanzgeheimnis nicht. Wenn Sie es weiter benötigen, bewahren Sie die Originaldatei `DATA_DIR/.secret` sicher auf. |
| Über `COLTEX_SECRET` vorgegeben | Keine der beiden Archivarten enthält diesen Wert. Stellen Sie das ursprüngliche Instanzgeheimnis sowohl dem Wiederherstellungsprozess als auch dem laufenden Server zur Verfügung. Die standardmäßige Compose-Datei reicht es aus `.env` nicht weiter. |

Hat der wiederhergestellte Server ein anderes Instanzgeheimnis, müssen sich alle erneut anmelden und die KI-Dienste müssen neu verbunden werden. Falls die Bestätigung in zwei Schritten die Anmeldung verhindert, prüfen Sie die Identität der betroffenen Personen und führen Sie für jedes betroffene Konto `coltex reset-2fa <email>` aus. Damit entfernen Sie die bisherige Authenticator-Verknüpfung und die Wiederherstellungscodes. Bitten Sie die Betroffenen, die Bestätigung in zwei Schritten unter **Einstellungen → Konto** neu einzurichten und die neuen Wiederherstellungscodes zu sichern.

Ein verschlüsseltes Backup lässt sich mit Standardwerkzeugen wie folgt öffnen.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Temporärer Speicherplatz

Planen Sie lokal Platz für den Datenbank-Dump, einen Snapshot der Projektdateien einschließlich der S3-Quelldateien, den Git-Verlauf, die Git-Bundles und das Archiv ein. Git kann unveränderliche Objekte auf demselben Dateisystem gemeinsam nutzen. Während der Server den Snapshot erstellt, müssen Speichervorgänge unter Umständen warten. Erst nach Freigabe der Schreibsperren folgen das Packen der Git-Objekte, die ZIP-Komprimierung, die Verschlüsselung und der Upload.

### Wiederherstellung

Spielen Sie das Backup in eine Neuinstallation mit leerer Datenbank und leerem Datenverzeichnis ein. Der Server darf bereits einmal gestartet worden sein, solange sich niemand registriert hat. Verwenden Sie auch für den Objektspeicher ein leeres Ziel. Planen Sie Platz für die entschlüsselte Kopie eines verschlüsselten Archivs, die entpackten Dateien, den Verlauf und die PostgreSQL-Datenbank ein. Nach der Entschlüsselung prüft die CLI das Dateisystem des Datenverzeichnisses. Sie berücksichtigt den SQL-Dump, die entpackten Einträge, Git-Bundles und den für Dateien zugewiesenen Speicherplatz. Die Schätzung für PostgreSQL dient nur zur Orientierung. Prüfen Sie das zugehörige Volume separat auf Platz für Tabellen, Indizes und WAL. Auch Projektdownloads verwenden bis zum Ende des Datenstroms einen geschützten temporären Snapshot.

Bricht die Wiederherstellung ab, nachdem sie bereits Änderungen am Ziel vorgenommen hat, blockiert die Markierungsdatei `.restore-in-progress` den Start und weitere Updates. Bewahren Sie das Backup und das unvollständige Ziel zur Untersuchung auf. Versuchen Sie es mit einer neuen Datenbank, einem neuen Datenverzeichnis und einem neuen Speicherziel erneut. Wenn Sie die Markierung von Hand entfernen, können unvollständige Daten zugänglich werden.

1. Installieren Sie auf dem neuen Rechner dieselbe oder eine neuere Version von ColTex mit den dort gewünschten Speichereinstellungen. Legen Sie kein Konto an.
2. Halten Sie den Server mit `docker compose stop server` an.
3. Legen Sie die Backup-Datei in `./data/` ab.
4. Lesen Sie bei einem verschlüsselten Archiv das Passwort in Bash ein, ohne es anzuzeigen oder im Shell-Verlauf zu speichern. Beim Beenden der Subshell wird die Variable verworfen.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Lassen Sie bei einem unverschlüsselten Archiv `-e COLTEX_BACKUP_PASSWORD` weg und verwenden Sie den Dateinamen mit der Endung `.zip`. Die CLI stellt Datenbank, Projektdateien, Verlauf und ein gegebenenfalls enthaltenes Instanzgeheimnis wieder her. Vorhandene Projektdaten überschreibt sie nicht.
5. Prüfen Sie vor dem Serverstart das Instanzgeheimnis anhand der Tabelle oben. Starten Sie den Server mit `docker compose up -d server`. Eine neuere ColTex-Version führt ihre Migrationen beim Start aus. Führen Sie `coltex check` aus und testen Sie die Anmeldung, den Zugriff auf wiederhergestellte Projekte und eine Beispielkompilierung.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->

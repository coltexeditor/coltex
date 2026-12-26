# Installation und Wartung

[Dokumentation](../README.md) · [Serverbetrieb](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Zur Installation genügt ein einziger Befehl aus dem Abschnitt [Schnellstart der README](../../../../readmes/de.md#quick-start). Er fragt nach Sprache und TeX-Live-Edition, installiert die aktuelle stabile Version in `~/coltex` und gibt die Adressen zum Öffnen aus. Diese Arbeitskopie kann bereits Funktionen enthalten, die in der [neuesten veröffentlichten Version](https://github.com/coltexeditor/coltex/releases/latest) noch fehlen. Diese Anleitung erklärt die Fragen des Installationsprogramms und zeigt, wie Sie die Instanz anschließend betreiben, aktualisieren und wiederherstellen. Unter [Serverbetrieb](../operations/operations.md) finden Sie Einzelheiten zu Speicher, Compiler-Limits, Backups und Wiederherstellung.

## Installationsoptionen

Verwenden Sie Linux oder macOS mit Docker, mindestens zwei CPU-Kernen und 4 GB Arbeitsspeicher. Vorgefertigte Images gibt es für x86-64 und ARM64. Unter Linux kann das Installationsprogramm Docker einrichten. Es fragt nach der Sprache und der gewünschten TeX-Live-Edition.

| Edition | Download | Gesamtgröße nach der Installation | Empfohlener freier Speicherplatz |
| --- | --- | --- | --- |
| Standard (Voreinstellung) | Ca. 3 GB | Ca. 12 GB | 20 GB |
| Full | Ca. 8 GB | Ca. 23 GB | 35 GB |

Beide Editionen enthalten dieselben TeX-Pakete. Standard liefert gängige Schriftarten mit. Full ergänzt weitere Strichstärken von Noto CJK sowie Paketquellen und Handbücher, die der KI-Agent einsehen kann. Sie können später mit `coltex edition full` oder `coltex edition standard` wechseln.

Fügen Sie Optionen nach `bash -s --` hinzu. Mit dem folgenden Befehl wählen Sie beispielsweise in einem Skript die Edition Standard und Englisch als Sprache.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Option | Zweck |
| --- | --- |
| `--edition standard` oder `--edition full` | TeX-Live-Edition auswählen |
| `--lang LANG` | Sprache für Installation, CLI und Ersteinrichtung wählen. Unterstützte Sprachcodes sind `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` und `id`. |
| `--dir PATH` | Installationsverzeichnis wählen |
| `--port 3690` | Host-Port festlegen |
| `--domain tex.example.org` | HTTPS über Caddy aktivieren. Richten Sie den DNS-Eintrag auf den Server und geben Sie die Ports 80 und 443 frei. |
| `--tailscale` | Über den Anmeldelink oder QR-Code dem eigenen Tailnet beitreten |
| `--cloudflare-token TOKEN` | Einen bestehenden Cloudflare Tunnel verwenden. Bei der interaktiven Einrichtung nach der Installation fragt `coltex cloudflare token` nach dem Token. |
| `--cloudflare-quick` | Eine vorübergehende öffentliche URL für Tests erstellen |
| `--version TAG` | Ein Release-Tag fest vorgeben oder mit `main` den aktuellen öffentlichen Branch verwenden |
| `--images REGISTRY` | `ghcr`, `aliyun` oder einen Spiegelserver für ghcr.io auswählen. Bei einer Neuinstallation werden normalerweise beide Registrys geprüft. |
| `--build` | Images lokal erstellen |
| `--no-start` | Arbeitskopie und Konfiguration vorbereiten, ohne Images herunterzuladen oder Dienste zu starten |
| `--repo URL` | Ein anderes Repository verwenden, etwa einen Fork |

## Häufige Befehle

Bei der Installation wird in `~/.local/bin` eine Verknüpfung zu `coltex` angelegt. Damit funktioniert der Befehl in jedem Verzeichnis. `coltex help` listet alle Befehle in der bei der Installation mit `--lang` gewählten Sprache auf.

| Befehl | Aktion |
| --- | --- |
| `coltex check` | Wirksame Konfiguration, Datenbankanmeldung, Valkey, Server und Compiler prüfen, ohne Einstellungen zu ändern oder den Stack zu starten |
| `coltex recover` | Wiederherstellung nach einem unterbrochenen Update fortsetzen |
| `coltex repair --dry-run` | Vorgesehene Reparaturen anzeigen, ohne sie auszuführen |
| `coltex status` | Container, Adresse und Erreichbarkeit von ColTex anzeigen |
| `coltex version` | Installierte Version oder Branch und Commit anzeigen |
| `coltex logs [service]` | Serverprotokoll oder das Protokoll von `postgres`, `valkey` oder `compiler` live verfolgen |
| `coltex stop` / `coltex start` | Instanz anhalten / wieder starten und dabei Änderungen aus `.env` übernehmen |
| `coltex restart` | Nur den Server-Container neu starten, ohne Änderungen aus `.env` zu übernehmen |
| `coltex set-port <PORT>` | Host-Port in `.env` ändern, Server-Container neu erstellen und neue Adresse ausgeben |
| `coltex edition [standard \| full]` | TeX-Live-Edition anzeigen oder wechseln |
| `coltex help` | Alle Befehle anzeigen |

## Updates

`coltex update` stellt die Arbeitskopie auf die neueste Version um und lädt nur geänderte Images herunter. Konfiguration und Daten bleiben erhalten. Mit `coltex update <VERSION>` wählen Sie eine bestimmte Version. `coltex update main` folgt dem Entwicklungsbranch.

Lassen Sie die Instanz während der Vorprüfung laufen. Erstellen Sie vor dem Update ein [geprüftes Backup](../operations/backups.md). Die neue Arbeitskopie prüft die vorhandene Datenbank, bevor sie Container ersetzt. Scheitert die Prüfung, korrigieren Sie die gemeldete Einstellung und wiederholen Sie denselben Updatebefehl. Die Arbeitskopie kann zu diesem Zeitpunkt bereits die neue Version anzeigen. Auch einen unterbrochenen Download können Sie erneut versuchen.

Das Update ist abgeschlossen, sobald der Server antwortet, PostgreSQL abfragen und Valkey erreichen kann und einen Worker für die Kompilierungswarteschlange erkennt. Scheitert der Start nach einem Containerwechsel, sehen Sie sich die Ausgabe von `coltex logs [service]` an und führen Sie `coltex check` aus. Ausstehende Migrationen führt die CLI an einer Datenbankkopie durch. Bis zur Entscheidung, den neuen Dienst freizugeben, versucht die Wiederherstellung, die ursprüngliche Installation wieder in Betrieb zu nehmen. Ab dieser Entscheidung schließt sie das Update ab, um neue Schreibvorgänge zu erhalten. Lassen Sie bei einer Unterbrechung Arbeitskopie, Daten und Images intakt und führen Sie `coltex recover` aus. Lesen Sie vor einem manuellen Update den Abschnitt [Wiederherstellung nach Updates und ältere manuelle Installationen](../operations/operations.md#vorhandene-installation-aktualisieren).

## Fernzugriff

Diese Funktionen finden Sie in ColTex auch unter **Einstellungen → Netzwerk**.

| Befehl | Aktion |
| --- | --- |
| `coltex tailscale up` | Dem eigenen Tailnet beitreten (gibt Anmeldelink und QR-Code aus) |
| `coltex tailscale status` / `down` / `off` | Status anzeigen, Tailnet verlassen oder Tailscale ausschalten |
| `coltex cloudflare quick` | Eine vorübergehende öffentliche Adresse unter trycloudflare.com erstellen |
| `coltex cloudflare token [TOKEN]` | Einen Cloudflare Tunnel mit eigener Domain verwenden (fragt nach dem Token) |
| `coltex cloudflare status` / `off` | Tunnel anzeigen oder stoppen |

## Konten und Wiederherstellung

| Befehl | Aktion |
| --- | --- |
| `coltex reset-password <email>` | Ein neues Passwort für ein Konto setzen |
| `coltex reset-2fa <email>` | Bestätigung in zwei Schritten für ein Konto deaktivieren |
| `coltex unlock <email \| address>` | Nach fehlgeschlagenen Anmeldungen gesperrtes Konto oder gesperrte Adresse freigeben |
| `coltex system-admin <email>` | Ein anderes Konto zum Systemadministrator machen |
| `coltex cli <command…>` | Einen beliebigen anderen Befehl der Server-CLI ausführen, etwa `coltex cli restore <file>` |

## Konfiguration, Daten und Zurücksetzen

In `~/coltex/.env` stehen der Port, `COLTEX_URL`, `TRUST_PROXY`, Compiler-Limits und die weiteren unter [Serverbetrieb](../operations/operations.md) beschriebenen Einstellungen. Daten und Projekte liegen in `~/coltex/data`. Führen Sie nach Änderungen an `.env` den Befehl `coltex start` aus, damit die Container mit den neuen Einstellungen neu erstellt werden. `coltex restart` allein übernimmt die Änderungen nicht. Für den Port erledigt `coltex set-port <PORT>` das für Sie.

Prüfen Sie vor einem Eingriff, der Daten löscht, Ihr [Verfahren für Backup und Wiederherstellung](../operations/backups.md). `coltex reset` löscht die Instanzdaten (Konten, Projekte, Datenbank) und kehrt zur Einrichtung zurück. `coltex uninstall` entfernt die Instanz samt Daten, Images und Installationsverzeichnis. Docker bleibt installiert. Beim Zurücksetzen bleibt `.env` erhalten. Keiner der beiden Vorgänge löscht externe S3-Objekte oder WebDAV-Backups. In beiden Fällen müssen Sie zuerst den Befehlsnamen eingeben.

## Fehlerbehebung

- Scheitert der Download bei der Installation, wiederholen Sie den Installationsbefehl. Scheitern beim Update der Download oder die Vorprüfung, bevor Container geändert wurden, beheben Sie das gemeldete Problem und wiederholen Sie denselben Befehl `coltex update`.
- Wurde die Bereitstellung nach Beginn der Änderungen unterbrochen, lassen Sie die ursprüngliche Installation intakt. Warten Sie, bis die laufende Wiederherstellung abgeschlossen ist, oder führen Sie `coltex recover` aus. Prüfen Sie anschließend die Installation mit `coltex check`.
- Führen Sie bei Startproblemen `coltex check` aus und lassen Sie sich mit `coltex repair --dry-run` die vorgesehenen Reparaturen anzeigen. Bestätigt die Prüfung einen AOF-Fehler in Valkey, lesen Sie vor dem Aufruf von `coltex repair valkey` die [Anleitung zur Wiederherstellung](../operations/operations.md#valkey-nach-einem-absturz-wiederherstellen).

Schlägt die Installation fehl, prüfen Sie `~/coltex/install.log` oder das Protokoll in Ihrem eigenen Installationsverzeichnis. Bei Problemen mit dem Herunterladen von Images testen Sie mit `--images ghcr` oder `--images aliyun` die jeweils andere Registry. Näheres zu Spiegelservern steht unter [Vorgefertigte Images](../../../develop/distribution.md#prebuilt-images). Beginnen Sie bei laufender Instanz mit `coltex status` und `coltex logs [service]` und lesen Sie [Serverbetrieb](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->

# Laufzeit des KI-Agenten verwalten

Der Systemadministrator von ColTex verwaltet die KI-Engine unter **KI-Dienste → Pi-Laufzeitumgebung**. Das Server-Image enthält nur Pi 1.2.0. Diese Version funktioniert offline ohne Prüfschlüssel. Andere Versionen erfordern einen vertrauenswürdigen öffentlichen Schlüssel und einen signierten Veröffentlichungskanal. Automatische Updates sind standardmäßig deaktiviert. Schlüssel, Registry und Paket-URL lassen sich auf der Webseite nicht ändern.

## Version wechseln

Suchen Sie nach der Versionsnummer. Pi 1.11.0 und 1.12.0 lassen sich bei Bedarf herunterladen, sobald sie im signierten Index stehen. Die Auswahl lädt nur den öffentlichen Modellkatalog. Prüfen Sie vor der Bestätigung die Änderungen je Anbieter. Der Vergleich schließt eigene Endpunkte aus, kontaktiert keine Anbieter und prüft keine Kontoberechtigungen. Fehlt ein für Auto konfiguriertes Modell, ist der Wechsel gesperrt.

Nach der Bestätigung lädt der Server bei Bedarf das signierte Paket herunter. Die Auswahl bleibt nach einem Neustart erhalten. Offline können Sie zur integrierten oder zur vorherigen zwischengespeicherten Version zurückkehren. Ohne vertrauenswürdigen Schlüssel läuft nur die integrierte Version.

Beim Versionswechsel bleiben gespeicherte Agent-Chats erhalten. Falls ein Modell nicht mehr verfügbar ist, wählen Sie ein anderes, um das Gespräch fortzusetzen.

## Verfügbarkeit von Updates

Die auf npm angezeigte Version kann neuer sein als das für Ihren Server verfügbare Update. ColTex sucht wöchentlich nach neuen Versionen. Vor der Veröffentlichung müssen beide Pi-Pakete mindestens 24 Stunden alt sein und Kompatibilitätstests bestehen. Ihre Instanz prüft den signierten Kanal unabhängig davon. Für externe Updates benötigt der Server Zugriff auf GHCR und dessen Downloadserver. Die offiziellen Server-Images enthalten den Prüfschlüssel. Weder ein Paketmanager noch ein Docker-Socket ist erforderlich. Den Ablauf der Veröffentlichung beschreibt [Veröffentlichung der Pi-Laufzeitumgebung](../../../develop/pi-distribution.md).

## Automatische Updates und Wiederherstellung

Wenn Sie automatische Updates aktivieren, erfolgt die erste Prüfung nach fünf Sekunden. War die Funktion bereits aktiv, prüft die Instanz nach einem Neustart nach einer Minute. Jede weitere Prüfung beginnt 12 Stunden nach Abschluss der vorigen. Installiert werden ausschließlich kompatible Versionen, die neuer sind als die laufende. Bei manuellen und automatischen Installationen aus externen Quellen werden zuerst Signatur, Archivlänge und Prüfsumme geprüft. Vor dem Wechsel startet ein isolierter Worker, dessen Funktion offline mit einer simulierten Antwort geprüft wird. Der bisherige Worker schließt laufende Anfragen ab. Besteht ein Kandidat die Prüfung nicht, bleibt die bisherige Engine in Betrieb. Der Wechsel zu einer älteren, der vorherigen oder der integrierten Version deaktiviert automatische Updates.

Der Bereitstellungsstatus sowie das aktive und das vorherige Archiv liegen in `DATA_DIR/cache/pi` und sind nicht Teil der Projektbackups. Der Server öffnet seinen Port, bevor er die gespeicherte Laufzeitumgebung wiederherstellt. Beim Neustart verwirft er temporäre Arbeitsdateien und prüft das Archiv erneut. Scheitert die Wiederherstellung oder beendet sich der aktive Worker unerwartet, verwendet ColTex die mitgelieferte Version und pausiert automatische Updates. Um die Rückkehr zur Standardversion zu erzwingen, stoppen Sie den Server, verschieben Sie `DATA_DIR/cache/pi/state.json` an einen anderen Ort und starten Sie den Server neu. Löschen Sie keine Projektdaten.

<!-- source-sha256: e02848eade62e8c639e449c799578f43171ed15ca0064554c215af035374436f -->

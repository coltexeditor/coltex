# Ein Forschungsteam einrichten

[Dokumentation](../README.md) · [Eine Arbeit schreiben und begutachten](./writing.md)

Ein Forschungslabor kann Forschende einmalig einladen, eine Arbeit mit der Laborgruppe teilen und einem Gutachter nur diese Arbeit zugänglich machen. Öffnen Sie zunächst **Einstellungen** im Menü Ihres Profilbilds.

## Personen auf den Server einladen

Das erste Konto ist das des Systemadministrators. Erstellen Sie unter **Benutzer verwalten → Einladungen** einen einmal verwendbaren Link, legen Sie eine Gültigkeitsdauer fest und beschränken Sie den Link bei Bedarf auf eine E-Mail-Adresse. Kopieren Sie den Link für eine Serveradresse, die der Empfänger erreichen kann. Nicht verwendete Links können Sie auf derselben Seite widerrufen.

Der Systemadministrator verwaltet die gesamte Instanz und kann Administratoren für einzelne Teams ernennen. Teamadministratoren können Mitglieder einladen und die von ihnen eingeladenen Personen verwalten. Wer bereits ein Konto hat, kann direkt zur Gruppeneinladung gehen.

## Ein Projekt mit einer Gruppe teilen

1. Alle mit einem Konto können **Einstellungen → Gruppen** öffnen, eine Gruppe erstellen und Personen mit bestehenden Konten über Namen oder E-Mail-Adresse einladen.
2. Eingeladene nehmen die Einladung unter **Gruppen → Einladungen** an. Eine ausstehende Einladung gewährt noch keinen Zugriff auf die Gruppe.
3. Der Eigentümer öffnet im Projekt **Teilen**, wählt eine Gruppe, der er angehört, legt eine Rolle fest und klickt auf **+**. Er kann auch ein einzelnes Konto direkt einladen.

| Projektrolle | Befugnisse des Mitglieds |
| --- | --- |
| Betrachter | Lesen, kommentieren, kompilieren und herunterladen |
| Prüfer | Zusätzlich Textänderungen als nachverfolgbare Vorschläge einreichen |
| Bearbeiter | Dateien direkt bearbeiten und verwalten sowie Vorschläge annehmen oder ablehnen |
| Eigentümer | Mitglieder verwalten, Eigentum übertragen und das Projekt löschen |

Neue Mitglieder übernehmen beim Beitritt die Rolle der Gruppe. Beim Austritt entfällt der über diese Gruppe gewährte Zugriff. Eine individuell vergebene Rolle kann davon abweichen und bleibt unabhängig von der Gruppenmitgliedschaft bestehen. Um jemandem den Zugriff zu entziehen, prüfen Sie unter **Teilen** sowohl die Gruppe als auch den individuellen Eintrag.

Administratoren können ein eigenes Projekt als Vorlage veröffentlichen und mit ihren Gruppen teilen. So kann ein Labor eine gemeinsame Vorlage für Abschlussarbeiten pflegen, aus der Mitglieder eigenständige Projekte erstellen.

## KI-Zugriff für das Team einrichten

KI-Gruppen regeln die verfügbaren Modelle und Nutzungslimits unabhängig von der Projektfreigabe.

1. Der Systemadministrator verbindet unter **Einstellungen → KI-Verwaltung → KI-Dienste** einen Anbieter. Möglich sind API-Schlüssel, unterstützte Anmeldungen mit einem Abonnement und selbst gehostete Endpunkte wie Ollama, vLLM und LM Studio.
2. Legen Sie unter **KI-Nutzung & Zugriff** eine KI-Gruppe an, wählen Sie Modelle und weisen Sie Mitglieder zu. Verfolgen Sie die Nutzung pro Person und setzen Sie tägliche, wöchentliche oder monatliche Limits. Nur der Systemadministrator kann den integrierten KI-Agenten ohne KI-Gruppe verwenden.
3. Konfigurieren Sie für die automatische Modellauswahl das Bewertungsmodell, das leichte und das starke Modell und stellen Sie für jedes die Denktiefe ein. Das Bewertungsmodell leitet Anfragen an das leichte oder das starke Modell weiter. Die Auswahl der Laufzeitumgebung beschreibt der [Pi-Leitfaden](../operations/pi-runtime.md).

Die Projektberechtigungen gelten weiterhin. Betrachter und Prüfer mit KI-Zugriff können Fragen stellen. Der integrierte KI-Agent kann das Projekt für sie jedoch nicht ändern.

## Instanz verwalten

- Unter **Konto** finden Sie die Bestätigung in zwei Schritten und Ihre eigenen Anmeldeaktivitäten. Der Systemadministrator kann unter **Anmeldungen** die Anmeldungen der gesamten Instanz prüfen und Sitzungen beenden.
- **Übersicht** zeigt die gesamte CPU- und Speichernutzung von ColTex-Server, Compiler, PostgreSQL und Valkey an.
- Unter **Netzwerk** verwalten Sie Tailscale und Cloudflare Tunnel. Unter **Speicher & Backups** planen Sie WebDAV-Backups mit optionaler Verschlüsselung. Einzelheiten zu lokalem und S3-kompatiblem Speicher und zur Wiederherstellung finden Sie unter [Projektspeicher](../operations/storage.md) und [Backups](../operations/backups.md).

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->

# Projekte mit Git synchronisieren

[Dokumentation](../README.md) · [Serverbetrieb](./operations.md)

Kopieren Sie die URL zum Klonen aus den Projekteinstellungen (`<your ColTex address>/api/git/<project id>.git`). Verwenden Sie einen beliebigen Benutzernamen und als Passwort ein persönliches Token aus **Einstellungen → Synchronisierung**. Wählen Sie Git-Zugriff und beschränken Sie ihn auf die benötigten Projekte. Mit einem reinen MCP-Token können Sie sich nicht bei Git anmelden. Nutzen Sie die Anmeldeinformationsverwaltung des Betriebssystems und vermeiden Sie Tokens in URLs.

- Für Clone und Pull benötigen Sie Projektzugriff. Ein Token mit Leserechten genügt.
- Für Push benötigen Sie ein Token mit Schreibrechten und die Rolle „Eigentümer“ oder „Bearbeiter“. Sowohl der Geltungsbereich des Tokens als auch Ihre aktuelle Projektmitgliedschaft müssen den Vorgang zulassen.
- Nur Fast-Forward-Pushes auf `main` sind zulässig. Rufen Sie im Browser vorgenommene Änderungen per Pull ab und gleichen Sie sie mit Ihren lokalen Änderungen ab, bevor Sie den Push wiederholen.
- Scheitert die Anmeldung, prüfen Sie Verwendungszweck, Ablaufdatum und Geltungsbereich des Tokens. Widerrufen Sie verlorene Tokens unter **Synchronisierung**. Ersetzen Sie abgelaufene oder widerrufene Tokens und entfernen Sie veraltete Einträge aus der Anmeldeinformationsverwaltung.

Stellen Sie hinter einem Reverse-Proxy sicher, dass für `/api/git/` große HTTP-Anfragekörper zulässig sind, damit sich Bilder und PDFs per Push übertragen lassen.

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->

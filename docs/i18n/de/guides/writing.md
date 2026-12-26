# Eine Arbeit schreiben und begutachten

[Dokumentation](../README.md) · [Ein Forschungsteam einrichten](./teams.md)

## Ein Manuskript anlegen

Wählen Sie **Neues Projekt** und beginnen Sie mit einem leeren Artikel oder einer von 60 integrierten Vorlagen aus 12 Fachgebieten. Um eine Arbeit aus Overleaf zu übernehmen, laden Sie dort den Quelltext als ZIP-Datei herunter und importieren Sie diese in ColTex. Sie können Dateien aus anderen Projekten oder über URLs verknüpfen und Projekte mit Tags organisieren.

Wechseln Sie zwischen Quelltext und visueller Bearbeitung. Navigieren Sie über die Gliederung zu den Abschnitten, ordnen Sie Dateien durch Ziehen der Tabs neu an und öffnen Sie **Suche**, um Text im gesamten Projekt zu ersetzen. Der Editor bietet außerdem eine Formelvorschau, Rechtschreibprüfung, Wortzählung und Tastenkürzel für Vim oder Emacs.

| Aufgabe | Tastenkürzel |
| --- | --- |
| Datei an einer bestimmten Zeile öffnen | `Ctrl+P` oder `⌘P`, dann `main.tex:42` |
| Innerhalb der aktuellen Datei springen | Im selben Auswahlfeld `:42` eingeben |
| Befehl suchen | Im Auswahlfeld `>` eingeben oder `Ctrl+K` bzw. `⌘K` drücken |
| Cursorposition im PDF finden | `Ctrl+Alt+J` oder `⌘⌥J` |
| Zum Quelltext zurückkehren | Im PDF doppelklicken |

## Kompilierung prüfen

Unter **Projekteinstellungen → Hauptdokument** ist „Automatisch“ voreingestellt. ColTex folgt einer gültigen `% !TeX root`-Anweisung, verwendet das geöffnete eigenständige Dokument oder wählt ein Hauptdokument, das das Kapitel einbindet. Binden mehrere Hauptdokumente das Kapitel ein, bevorzugt ColTex darunter die Projektvorgabe, dann `main.tex`, anschließend den Pfad mit der geringsten Verzeichnistiefe und schließlich die alphabetische Reihenfolge. Legen Sie ein Hauptdokument fest, wenn es im gesamten Projekt gelten soll.

Der Compiler wählt anhand des Dokuments pdfLaTeX, XeLaTeX oder LuaLaTeX. Sie können die Auswahl auch in den Projekteinstellungen treffen. Kompiliert wird mit latexmk in einem Container ohne Netzwerkzugriff. Die PDF-Ansicht bietet Suche, Zoom, Doppelseiten, ein separates Fenster und SyncTeX-Navigation in beide Richtungen.

Klicken Sie unter dem PDF auf den Kompilierungsstatus, um Fehler und Warnungen einzusehen. Schlägt eine Kompilierung fehl, bleibt das letzte erfolgreich erzeugte PDF sichtbar. Einzelheiten finden Sie im Rohprotokoll. Unter **Ausgabedateien** können Sie Dateien wie `output.bbl` in der Vorschau ansehen, kopieren oder herunterladen oder alle verfügbaren Dateien als ZIP-Archiv herunterladen.

## Zitieren und teilen

- Fügen Sie Zitate aus den `.bib`-Dateien des Projekts ein. Suchen Sie unter **Literatur** in Crossref und arXiv oder fügen Sie eine DOI oder arXiv-ID ein. Verbinden Sie Zotero unter **Einstellungen → Synchronisierung**, um eine Bibliothek oder Sammlung zu importieren und zu synchronisieren.
- Über **Teilen** vergeben Sie [Projektrollen](./teams.md#ein-projekt-mit-einer-gruppe-teilen). Besprechen Sie eine Zeile in einem Kommentar, erwähnen Sie andere Beteiligte oder nutzen Sie den Projektchat. Unter **Prüfen** können Sie nachverfolgte Änderungen annehmen oder ablehnen. Unter **Verlauf** vergleichen Sie Versionen, speichern Meilensteine mit einer Nachricht oder machen die Änderungen einer Version rückgängig.
- Um lokal zu arbeiten, erstellen Sie unter **Synchronisierung** ein Git-Token und klonen das Projekt mit der Adresse aus **Projekteinstellungen**. Bearbeiter und Eigentümer können Änderungen per Push an `main` senden. Hat sich das gemeinsame Projekt seit dem letzten Pull geändert, lehnt Git den Push ab. Holen Sie die aktuellen Änderungen per Pull, lösen Sie eventuelle Konflikte und wiederholen Sie den Push. Siehe [Git-Bridge](../operations/git-bridge.md).
- Übertragen Sie ein Manuskript in die Vorlage einer anderen Zeitschrift oder exportieren Sie es als PDF, ZIP-Archiv der Quelldateien oder Word-Dokument.

## Einen KI-Entwurf prüfen

Markieren Sie Text im Quelltext oder PDF und wählen Sie **Agent fragen**. Sie können mehrere Auszüge hinzufügen, einen Fehler aus dem Kompilierungsprotokoll anhängen oder für eine Rückfrage einen Teil der Antwort zitieren. Der Projektchat ist für alle Beteiligten sichtbar. Gespräche mit dem Agenten sind nur in Ihrem Konto zugänglich. Suchen Sie nach Titeln, springen Sie zu einem Gesprächsbeitrag, öffnen Sie **Nur Agent** für mehr Platz oder fassen Sie einen langen Chat mit `/compact` zusammen.

| Berechtigung | Auswirkung auf den Entwurf |
| --- | --- |
| Manuell (Standard) | Der Agent kompiliert einen privaten Entwurf zur Probe. Vergleichen Sie unter **Prüfen** die Ansichten **Letzte Änderungen** und **Alle Änderungen**, wählen Sie Änderungen aus und klicken Sie auf **Auswahl übernehmen**. |
| Auto | Der Agent übernimmt nach seiner Antwort den Entwurf. Bei widersprüchlichen Änderungen oder einem abgebrochenen Lauf bleibt der Entwurf zur Prüfung erhalten. |
| Vollzugriff | Erlaubt außerdem, Dateien außerhalb des Entwurfs sofort zu löschen, zu verschieben oder umzubenennen. |

ColTex speichert vor der Übernahme eines Entwurfs eine Version, kompiliert erneut und nimmt die Änderungen zurück, falls sich das Ergebnis verschlechtert. Nach der Übernahme steht **Rückgängig** zur Verfügung.

Externe Anbieter können Eingaben und relevante Projektinhalte erhalten. Die Websuche ist standardmäßig deaktiviert. Wenn Sie sie im Modellmenü aktivieren, gehen Suchanfragen an den konfigurierten Suchdienst oder das Suchwerkzeug des Modells. Ein Chatwechsel oder das Neuladen der Seite schaltet die Suche aus. Bei aktiver Suche ist eine manuelle Prüfung vorgeschrieben. Wurden in einem Gespräch Webinhalte verwendet, bleibt die Prüfung für dieses Gespräch auch danach verpflichtend.

Unter **Einstellungen → KI-Skills** erstellen oder importieren Sie wiederverwendbare Anweisungen im Format Agent Skills. Rufen Sie einen Skill mit `/name` auf. Für einen externen Agenten über MCP erstellen Sie unter **Synchronisierung** ein Token mit begrenztem Geltungsbereich und folgen den Anweisungen unter **Einstellungen → Agent**. Im Modus „Manuell“ werden Änderungen über MCP an bestehenden Dateien als nachverfolgbare Vorschläge erfasst. Neue Dateien werden direkt angelegt.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->

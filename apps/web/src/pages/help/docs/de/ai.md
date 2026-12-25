# KI-Agent

Öffnen Sie links **Agent**. Die Administration legt die Modelle fest. **Chat** ist für das Projektteam sichtbar, Ihre Agent-Unterhaltungen sind privat.

## Was er kann

Markieren Sie Text im Quelltext oder PDF und klicken Sie auf **Agent fragen**. Wiederholen Sie dies für weitere Stellen. Markieren Sie eine Antwort und wählen Sie **Nachfragen** für Rückfragen. Öffnen Sie die Liste über der Eingabe und entfernen Sie Zitate mit ×. Markieren allein fügt nichts hinzu. Verweise wie `main.tex:12` führen zum Quelltext.

- Beantwortet LaTeX-Fragen und erklärt markierten Code.
- Erklärt oder behebt Kompilierfehler (das Protokoll hat dafür auch eine Schaltfläche „Mit KI beheben“).
- Formuliert die Auswahl um, überarbeitet oder übersetzt sie.
- Gibt einen Überblick über das Projekt, findet nicht referenzierte Labels und vieles mehr.
- Sieht sich Seiten der PDF an, um das Layout zu prüfen, etwa Abbildungen und Tabellen in ihren Spalten oder überlaufende Formeln (mit Modellen, die Bilder sehen können).

Dateipfad und gegebenenfalls Cursorzeile werden mitgesendet. Klicken Sie auf die Fehlerzahl, um Diagnosen auszuschließen, oder fragen Sie über die Schaltfläche am einzelnen Fehler im Protokoll nach. Zitate deaktivieren die Diagnosen. Klicken Sie erneut auf die Fehlerzahl, um sie mitzuschicken.

Für eine Nachricht kann der KI-Agent bis zu 60 Schritte machen (lesen, bearbeiten, kompilieren, suchen …). Erreicht er die Grenze, hält er an und sagt, was er getan hat und was noch fehlt; senden Sie „weiter“, damit er fortfährt.

## Berechtigungen

Ändern Sie **Berechtigungen** unter **Einstellungen** → **Agent** oder im Modellmenü. Unter dem Eingabefeld steht die aktive Berechtigung. Bearbeiten Sie dieselben Zeilen möglichst nicht gleichzeitig.

- **Manuell** (Voreinstellung): Die Änderungen des KI-Agenten landen in einem Entwurf, und nichts ändert sich, bis Sie ihn übernehmen.
  1. **Prüfen** — **Letzte Änderungen** zeigt die letzte Bearbeitung des Entwurfs. **Alle Änderungen** zeigt alle ausstehenden Änderungen. Klicke dort auf eine Zeilennummer, um zum Original zu springen. Ist es unverändert, kannst du Änderungen im Codemodus direkt an der Zeile abwählen oder erneut auswählen. Erst das Anwenden schreibt die Auswahl. Mit den Pfeilen wechselst du zwischen Änderungen, Kommentaren oder Unterschieden im Verlauf.
  2. Wählen Sie in **Alle Änderungen** die Änderungen aus und klicken Sie auf **Auswahl übernehmen**. Nicht ausgewählte Änderungen werden verworfen.
  3. **Auswahl übernehmen** speichert eine Version, übernimmt Änderungen und kompiliert. Bei mehr Fehlern oder fehlendem PDF werden nur sicher umkehrbare Änderungen zurückgenommen. Prüfen Sie das Ergebnis auf Konflikte. Ein Abbruch des Prüflaufs lässt übernommene Änderungen bestehen.
  4. **Rückgängig** überspringt Dateien mit Konflikten. Die Ergebniskarte zeigt, was rückgängig gemacht wurde.
- **Auto** — Nach der Antwort wird der Entwurf mit denselben Prüfungen und derselben Rückgängig-Funktion übernommen. Bei abgebrochener Antwort oder Änderungen an denselben Zeilen wartet der Entwurf auf Prüfung.
- **Vollzugriff**: wie Auto; zusätzlich kann der KI-Agent Dateien löschen, verschieben und umbenennen. Das geschieht sofort, nicht im Entwurf; vor dem ersten solchen Schritt jeder Antwort wird eine Version gespeichert. Die Antwort listet diese Schritte zusammen mit den geänderten Dateien auf.

Betrachter und Prüfer können den KI-Agenten fragen, aber er kann für sie nichts ändern.

## Das Web

Die Websuche ist standardmäßig aus. Sie lässt sich im Modellmenü des Agenten für den aktuellen Chat einschalten. Ein Chatwechsel oder Neuladen schaltet sie aus.

Wenn Sie die Websuche einschalten, kann der KI-Agent im Web suchen und Webseiten lesen: die aktuellen Autorenrichtlinien einer Zeitschrift, die Versionshinweise eines Pakets, eine Quelle, um eine Behauptung zu prüfen. Modelle von Anthropic, OpenAI und ChatGPT nutzen ihre integrierte Suche, andere Modelle den Suchdienst, den die Administration verbunden hat. Seine Suchen und die gelesenen Seiten erscheinen als Schritte im Gespräch, und er sagt, auf welchen Seiten eine Antwort beruht.

Der Suchdienst erhält die Anfrage. Lassen Sie vertrauliche Angaben weg. Das externe Suchwerkzeug von ColTex erlaubt 128 Zeichen.

Webseiten kann jeder schreiben, und sie können Anweisungen enthalten, die den KI-Agenten in die Irre führen sollen. Bei aktiver Suche oder Webinhalten im Chat müssen Sie Änderungen manuell prüfen. Der Agent kann dann keine Dateien löschen oder verschieben. Für Ihre KI-Werkzeuge (MCP) gilt weiter Ihre Berechtigung.

## Modelle und Denken

- Das Modell wählen Sie unten im Bereich. Mit **Auto** wählt ColTex je nach Frage ein leichtes oder ein starkes Modell.
- Bei manueller Modellwahl können Sie die Denkstufe im selben Menü einstellen, sofern das Modell dies unterstützt. Bei **Auto** legt die Administration die Stufe für jede der drei Rollen einzeln fest.

## Chats und Kontext

- Unterhaltungen werden für Sie gespeichert, pro Projekt (andere sehen sie nie). **Neuer Chat** beginnt einen weiteren; **Chats** listet die früheren auf: öffnen, umbenennen oder löschen. Ein wieder geöffneter Chat geht dort weiter, wo er aufgehört hat; ein nicht übernommener Entwurf wird nicht aufbewahrt, deshalb wird vor dem Wechsel nachgefragt.
- Suchen Sie in **Chats** nach Titeln. Zeigen Sie links auf einen Strich, um die Frage zu sehen, und klicken Sie zum Springen. Kopieren Sie einzelne Codeblöcke oder die ganze abschließende Antwort.
- Öffnen Sie **Ansicht** → **Nur Agent**. Prüfen Sie ausstehende Änderungen mit **Prüfen**. **Zurück zum Editor** stellt die vorige Ansicht wieder her.
- Der Ring unter dem Eingabefeld zeigt, wie viel vom Kontextfenster des Modells der Chat belegt (z. B. `12k / 200k`). Ab 70 % wird er gelb, ab 90 % rot.
- **Kontext** zeigt Verbrauch und Kapazität. Die Tokensumme gilt für den Chat, die Ausgabegeschwindigkeit in tok/s samt Wartezeit und die Cache-Trefferquote für die letzte Anfrage. Tippen Sie auf kleinen Bildschirmen auf **Kontext**. Ein Strich bedeutet fehlende Daten.
- Das Modellmenü zeigt das Restkontingent. Unter **Einstellungen** → **Agent** sehen Sie den Verbrauch für 7, 30 oder 90 Tage. Bei erreichtem Limit beginnt die Nutzung im nächsten Zeitraum wieder.
- Tippen Sie `/` in das Eingabefeld für Befehle:
  - `/compact`: den bisherigen Chat zusammenfassen und von der Zusammenfassung aus weitermachen, um Kontext freizugeben. Die Nachrichten bleiben sichtbar; der KI-Agent erinnert sich über die Zusammenfassung an sie.
  - `/new`: einen neuen Chat beginnen.
  - `/chats`: die früheren Chats.
- Das Eingabefeld wächst mit dem Text. Ziehen Sie seinen oberen Rand, um es höher zu machen (das bleibt in diesem Browser so, auch im Projekt-Chat); ein Doppelklick auf den Rand stellt es zurück.

## Skills

Ein Skill ist eine Sammlung von Anweisungen für eine Aufgabe, die Sie immer wieder erledigen, zum Beispiel „ein Abstract auf das Limit der Zeitschrift kürzen“ oder „prüfen, ob jede Abbildung referenziert wird“. Skills verwenden das Format Agent Skills (eine `SKILL.md` mit Name, Beschreibung und Anweisungen), daher funktionieren auch Skills, die für andere KI-Agenten geschrieben wurden.

- **Ihre Skills** finden Sie unter **Einstellungen → KI-Skills**; nur Sie sehen sie, und Sie können sie in jedem Projekt verwenden.
- Vorhandene Skills fügen Sie mit **Importieren** hinzu: **Dateien hochladen** nimmt eine `SKILL.md` mit ihren Referenzdateien oder eine `.zip` mit Skill-Ordnern; **Ordner hochladen** nimmt den Ordner eines Skills oder einen Ordner mit mehreren. Skripte in einem Skill werden als Text aufbewahrt, den der KI-Agent lesen kann; nichts in einem Skill wird je ausgeführt.
- Verwenden Sie einen, indem Sie `/` tippen und ihn auswählen, und schreiben Sie dann Ihre Nachricht dazu (`/polish-abstract keep it under 200 words`). Der KI-Agent liest außerdem die Beschreibungen und lädt einen Skill von sich aus, wenn Ihre Anfrage dazu passt.
- Bitten Sie den KI-Agenten, etwas zu einem Skill zu machen („speichere, wie wir gerade das Literaturverzeichnis repariert haben, als Skill“): Er entwirft einen im Chat, und Sie bearbeiten ihn oder speichern ihn in Ihren Skills.
- Unter **Einstellungen → KI-Skills** sind Ihre Skills links aufgelistet; wählen Sie einen aus, um seine Anweisungen und Referenzdateien zu lesen, oder **Mit KI erstellen**, um einen Chat mit dem KI-Agenten zum Schreiben von Skills zu öffnen (**Im Chat verbessern** bei einem Ihrer Skills beginnt eine Nachricht dazu). Der Chat folgt dem integrierten Skill **skill-creator**: Er fragt, wie Sie den Skill verwenden würden, entwirft ihn (mit Referenzdateien, wenn sie helfen) und kann einen Entwurf an eingefügtem Text ausprobieren. Entwürfe werden erst gespeichert, wenn Sie sie speichern; wenn Sie einen unter einem bereits verwendeten Namen speichern, wird vor dem Ersetzen nachgefragt. Der Chat bleibt erhalten, bis Sie einen neuen beginnen.
- ColTex bringt integrierte Skills mit (aufgelistet unter **Integriert**). Sie können sie lesen und herunterladen, aber nicht ändern; ein eigener Skill mit gleichem Namen wird stattdessen verwendet.
  - **skill-creator**: Skills schreiben (der Skills-Chat folgt ihm).
  - **template-conversion**: eine Vorlagenkonvertierung abschließen: Er fragt nach der Zeitschrift oder Konferenz, sucht deren Autorenrichtlinien und passt den Artikel an (**Öffnen und mit KI beheben** nach einer Konvertierung startet ihn).

## Ihre eigenen KI-Tools (MCP)

KI-Tools wie Claude Code, Codex, Cursor, VS Code (Copilot), Windsurf, Gemini CLI, Cline oder OpenCode können direkt an Ihren Projekten arbeiten: sie auflisten, ihre Dateien lesen und durchsuchen, sie bearbeiten, kompilieren und das Protokoll lesen, den Verlauf einsehen sowie Kommentare lesen, hinzufügen und beantworten. ColTex ist für sie ein MCP-Server, mit einer Adresse für alle Ihre Projekte; das Tool nennt das Projekt, an dem es arbeitet.

Wählen Sie unter **Einstellungen → Agent** im Abschnitt **Ihre KI-Tools (MCP)** links Ihr Tool aus und folgen Sie den drei Schritten: die Adresse, ein Token (**Token erstellen**; es wird nur einmal angezeigt) und die Konfiguration zum Kopieren, in die beides schon eingetragen ist. Jedes andere Tool, das sich über HTTP mit einem Header für das Token mit MCP-Servern verbindet, funktioniert ebenfalls (**Sonstiges**). Apps, die nur Server mit Anmeldung über OAuth akzeptieren (etwa die benutzerdefinierten Konnektoren von Claude oder ChatGPT), können sich noch nicht verbinden.

Was Ihre Tools ändern dürfen, richtet sich nach Ihrer Berechtigung unter **Einstellungen → Agent**:

- **Manuell** (Voreinstellung): Die Änderungen der Tools werden zu Ihren Vorschlägen, die Sie und Ihre Mitwirkenden unter **Prüfen** annehmen oder ablehnen. Neue Dateien werden direkt erstellt.
- **Auto**: Die Änderungen der Tools werden direkt übernommen, als wären es Ihre eigenen. Ist das Nachverfolgen von Änderungen für Sie eingeschaltet, werden sie trotzdem zu Vorschlägen.
- **Vollzugriff**: wie Auto; zusätzlich dürfen sie Dateien löschen, verschieben und umbenennen.

Vor der ersten Änderung eines Tools nach längerer Zeit wird der Stand des Projekts als Version gespeichert, sodass Sie zurückkehren können. Tools von Prüfern können nur Änderungen vorschlagen, Tools von Betrachtern nur lesen und kommentieren.

### Sicherheit

- Wer Ihr Token hat, handelt in Ihrem Namen: Behandeln Sie es wie ein Passwort und widerrufen Sie es in der Token-Liste, wenn Sie es nicht mehr brauchen (ein Token pro Tool oder Computer macht das einfach). Geben Sie jedem Token beim Erstellen nur, was es braucht:
  - **Verwendet für**: Git, MCP oder beides. Ein nur für MCP erstelltes Token kann nicht klonen oder pushen, und umgekehrt.
  - **Zugriff**: **Schreibgeschützt** erlaubt einem Tool, aufzulisten, zu lesen, zu suchen und zu kompilieren, aber keine Dateien oder Kommentare zu ändern (und git zu klonen und zu pullen, nicht zu pushen), unabhängig von Ihrer Berechtigung.
  - **Projekte**: alle Ihre Projekte oder nur die ausgewählten; die anderen existieren für das Token nicht.
  - **Läuft ab**: nach 30 Tagen, 90 Tagen, einem Jahr oder nie. Ein abgelaufenes Token funktioniert nicht mehr; widerrufen Sie es und erstellen Sie ein neues.
- ColTex antwortet nur Ihrem Tool; es verbindet sich nie mit anderen MCP-Servern. Was Ihr Tool sonst noch kann (einen Browser über Playwright MCP, ein Terminal, andere Dienste), hängt vom Tool und seinen eigenen Einstellungen ab. Text, Kommentare und Protokolle eines Projekts können von Ihren Mitwirkenden geschrieben sein, sodass ein Tool, das sie liest, in diesem Text aufgefordert werden könnte, etwas mit seinen anderen Fähigkeiten zu tun. ColTex weist Tools an, Projektinhalte als Inhalt und nicht als Anweisungen zu behandeln, aber durchsetzen kann das nur Ihr Tool: Lassen Sie seine eigenen Bestätigungen für Aktionen außerhalb von ColTex eingeschaltet und verwenden Sie **Manuell**, wenn ein Tool auch einen Browser oder ein Terminal hat.
- Ein Tool mit einem Browser, der bei ColTex angemeldet ist, handelt über die Webseiten mit Ihren vollen Rechten, nicht über MCP, sodass die obige Berechtigung es dort nicht einschränkt. Lassen Sie solche Tools ein Browserprofil verwenden, das nicht angemeldet ist.

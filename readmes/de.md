<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Ein selbst gehosteter kollaborativer LaTeX-Editor mit integriertem KI-Agenten</strong><br>
  Schreiben Sie gemeinsam in Echtzeit, besprechen Sie Änderungen direkt am Text und prüfen Sie das Layout im PDF daneben.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd>Español</kbd></a>
  <a href="./fr.md"><kbd>Français</kbd></a><br>
  <a href="./de.md"><kbd><b>Deutsch</b></kbd></a>
  <a href="./pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./it.md"><kbd>Italiano</kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/de/">Website und Demo</a> · <a href="#quick-start">Schnellstart</a> · <a href="#configure">Zusammenarbeit</a> · <a href="https://coltexeditor.github.io/de/docs/">Anleitungen</a> · <a href="../CHANGELOG.md">Änderungsprotokoll</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Neueste Version"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Schnellstart

Schon eingeladen? Öffnen Sie den Link im Browser. Nur wer den Server betreibt, muss ColTex installieren.

Für die Standardversion empfehlen wir 20 GB freien Speicherplatz unter Linux oder macOS mit Docker, 2 CPU-Kernen und 4 GB RAM.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Wählen Sie Sprache und TeX-Live-Edition. Öffnen Sie nach der Installation die im Terminal angezeigte Adresse und erstellen Sie das Administratorkonto. Nutzen Sie für Fernzugriffe HTTPS, Tailscale oder Cloudflare Tunnel.

Öffnen Sie auf dem Host `http://localhost:3690`. Der Port kann auch im LAN erreichbar sein. Für rein lokalen Zugriff `COLTEX_BIND=127.0.0.1` in `.env` setzen und `coltex start` ausführen. Deaktivieren Sie auch Tunnel und Reverse-Proxys.

<a id="why"></a>
<a id="features"></a>
## Schreiben und Literatur

Importieren Sie eine ZIP-Datei aus Overleaf oder wählen Sie eine von 60 Vorlagen, etwa für IEEE, ACM, Springer LNCS, Elsevier oder REVTeX. Bei einem Zeitschriftenwechsel können Sie das Manuskript in die neue Vorlage übertragen. Exportieren Sie es als PDF, ZIP mit den Quelldateien oder Word-Dokument.

- **Editor** — Code-Editor (CodeMirror) und ein visueller Editor mit dem Tabelleneditor und dem Abbildungsdialog von Overleaf, Werkzeugleiste, Symbolpalette, Gliederung und Brotkrümelnavigation.
- **Schreibhilfen** — LaTeX-Vervollständigung, eine Codeprüfung, Formelvorschau, Rechtschreibprüfung in vielen Sprachen, Wortzählung, projektweites Suchen und Ersetzen sowie Vim- oder Emacs-Tastenbelegung.
- **Navigation** — Ordnen Sie Tabs per Drag-and-drop an. Drücken Sie `Ctrl+P` (`⌘P` am Mac) und geben Sie `main.tex:42` für Zeile 42 oder `>` für die Befehlssuche ein.
- **Literatur** — Zitieren Sie aus `.bib`-Dateien, geben Sie eine DOI oder arXiv-ID ein oder suchen Sie in Crossref und arXiv. Eine Zotero-Sammlung lässt sich synchronisieren.

## Kompilierung und PDF-Vorschau

- **Projekteinstellungen** — Beim Öffnen eines Kapitels erkennt ColTex das zugehörige Hauptdokument. Sie können es auch in den Projekteinstellungen festlegen.
- **Compiler** — Kompiliert mit latexmk auf einem vollständigen TeX Live. Die Engine (pdfLaTeX, XeLaTeX oder LuaLaTeX) wird anhand des Dokuments gewählt, auch für Chinesisch (ctex, xeCJK).
- **Quelltext und PDF** — PDF-Vorschau mit SyncTeX in beide Richtungen, auch in einem separaten Fenster. Kompilierfehler werden im Quelltext unterstrichen, mit verständlichen Hinweisen.
- **PDF** — Durchsuchen und vergrößern Sie die PDF oder lesen Sie zwei Seiten nebeneinander. Über den Kompilierungsstatus erreichen Sie Fehler, Warnungen, das vollständige Protokoll und Downloads wie `output.bbl`.

<a id="configure"></a>
## Zusammenarbeit

Verfolgen Sie die Cursor der anderen, diskutieren Sie in Kommentaren oder im Chat und nehmen Sie Vorschläge an oder lehnen Sie sie ab. Im Verlauf können Sie Versionen vergleichen.

- **Einladungen** — Ein Administrator erstellt pro Person einen einmaligen Einladungslink. Teamadministratoren verwalten die von ihnen eingeladenen Personen.
- **Gruppen** — Teilt ein Institut eine Vorlage für Abschlussarbeiten mit seiner Gruppe, kann jedes Mitglied daraus ein eigenes Projekt erstellen. Bei einem gemeinsam bearbeiteten Artikel übernehmen neue Mitglieder die Rolle der Gruppe im freigegebenen Projekt.
- **Teilen** — Geben Sie Mitautoren Schreibrechte und laden Sie eine Kollegin zur Prüfung ein. Sie kann kommentieren und Änderungen vorschlagen. Personen mit Schreibrechten entscheiden über die Übernahme.
- **Verlauf** — Speichern Sie vor der Einreichung eine Version mit einer Notiz. Im Verlauf können Sie die Änderungen einer Version rückgängig machen. Spätere, konfliktfreie Änderungen bleiben erhalten.
- **Git** — Klonen Sie das Projekt mit einem persönlichen Token und bearbeiten Sie es lokal. Holen Sie Änderungen aus dem Browser per Pull ab, bevor Sie auf `main` pushen.
- **Speichern und Wiederherstellen** — Prüfen Sie, ob der Server Ihre Änderungen gespeichert hat. Bei Verbindungsabbruch kann der Browser eine lokale Kopie behalten.
- **Speicher & Backups** — tägliche oder wöchentliche Backups in einen WebDAV-Ordner (Nextcloud, ein NAS…).
- **Wartung** — Mit der ColTex-CLI prüfen Sie Dienste, setzen unterbrochene Updates fort und untersuchen Startprobleme.

## KI-Agent

Markieren Sie Text im Quelltext oder PDF und bitten Sie den KI-Agenten um eine Überarbeitung. Im manuellen Modus kompiliert er einen privaten Entwurf zur Probe, bevor Sie die Änderungen prüfen. Er kann auch im Protokoll nach der Ursache von Kompilierungsfehlern suchen.

- **Unterhaltungen** — Zitieren Sie mehrere Passagen oder markieren Sie einen Teil der Antwort für eine Rückfrage. Durchsuchen Sie Chats, springen Sie zu einer Frage, öffnen Sie die Vollbildansicht und prüfen Sie die Kontextbelegung. `/compact` fasst lange Chats zusammen.
- **Berechtigungen** — Im manuellen Modus sehen Sie die letzten oder alle ausstehenden Änderungen und übernehmen Ihre Auswahl. Im Automatikmodus wird der Entwurf nach der Antwort übernommen. Vollzugriff erlaubt zusätzlich das sofortige Löschen, Verschieben und Umbenennen von Dateien.
- **Kompilierprüfung** — Beim Übernehmen wird zuerst eine Version gespeichert und neu kompiliert. Bei einem schlechteren Ergebnis wird die Änderung automatisch rückgängig gemacht.
- **Skills** — Speichern Sie die Schreibregeln Ihres Teams als Skill und rufen Sie ihn in jedem Projekt mit `/lab-style` auf.
- **KI-Dienste** — Administratoren verbinden Modelle über API-Schlüssel oder unterstützte Abonnements. Selbst gehostete Dienste wie Ollama und vLLM sind ebenfalls möglich.
- **Modellwahl** — Bei automatischer Modellwahl leitet Judge Anfragen an Light oder Strong weiter. Administratoren bestimmen die Denktiefe pro Rolle und wählen zwischen getesteten [Pi-Laufzeitversionen](../docs/i18n/de/operations/pi-runtime.md).
- **KI-Gruppen** — Verwalten Sie Modellzugriff nach Gruppe, Nutzung pro Person und Tages-, Wochen- oder Monatslimits.
- **MCP** — Verbinden Sie Codex, Claude Code oder Cursor über ein Token mit eingeschränktem Zugriff. Im manuellen Modus erscheinen Änderungen an bestehenden Dateien als Korrekturvorschläge.

Die Websuche ist standardmäßig aus. Ihre Aktivierung im aktuellen Chat erfordert eine manuelle Prüfung. Hat der Chat Webinhalte verwendet, bleibt die Prüfung auch nach dem Ausschalten erforderlich.

Dort liegen Projekte und Versionsverlauf. TeX läuft in einem Container ohne Netzwerkzugriff. Externe KI-Dienste können Anweisungen und relevante Projektinhalte erhalten. Suchdienste erhalten Suchanfragen.

<a id="guides"></a>
## Anleitungen

[Lesen Sie die Online-Dokumentation auf unserer Website](https://coltexeditor.github.io/de/docs/). Die Hilfe für Ihre Version finden Sie im Profilmenü unter **Hilfe**.

[Schreiben und Prüfen](../docs/i18n/de/guides/writing.md) · [Teameinstellungen](../docs/i18n/de/guides/teams.md) · [Betrieb und Wartung](../docs/i18n/de/guides/maintenance.md) · [Dokumentation](../docs/i18n/de/README.md) · [Aus dem Quelltext bauen (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Danksagungen

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex portiert dessen Log-Parser und Hinweise, LaTeX-Sprachunterstützung, visuellen Editor, Tabelleneditor, Rechtschreibprüfung und Wortzählung. Jede portierte Datei ist in [NOTICE](../NOTICE) aufgeführt.
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — die Modellanbieter und die Agentenschleife hinter dem KI-Agenten.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — die Statusüberwachung der Anbieter und die automatische Modellwahl sind davon übernommen und angepasst.
- [Yjs](https://github.com/yjs/yjs) und [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — Logos der Anbieter. Marken gehören ihren Inhabern und dienen nur zur Kennzeichnung des Dienstes.

<a id="license"></a>
## Lizenz

[AGPL-3.0](../LICENSE). Wenn Sie ein verändertes ColTex für andere über ein Netzwerk betreiben, müssen Sie ihnen dessen Quellcode anbieten. Code von Dritten behält seine eigene Lizenz; siehe [NOTICE](../NOTICE).

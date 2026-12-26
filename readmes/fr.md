<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Un éditeur LaTeX collaboratif auto-hébergé, avec un agent IA intégré</strong><br>
  Rédigez à plusieurs en temps réel, discutez des corrections dans le texte et vérifiez la mise en page dans le PDF affiché à côté.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd>Español</kbd></a>
  <a href="./fr.md"><kbd><b>Français</b></kbd></a><br>
  <a href="./de.md"><kbd>Deutsch</kbd></a>
  <a href="./pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./it.md"><kbd>Italiano</kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/fr/">Site et démo</a> · <a href="#quick-start">Démarrage rapide</a> · <a href="#configure">Collaboration</a> · <a href="https://coltexeditor.github.io/fr/docs/">Guides</a> · <a href="../CHANGELOG.md">Journal des modifications</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Dernière version"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Démarrage rapide

Vous avez reçu une invitation ? Ouvrez le lien dans votre navigateur. Seule la personne qui héberge ColTex doit l’installer.

Pour l’édition standard, prévoyez 20 Go d’espace libre sous Linux ou macOS avec Docker, 2 cœurs de processeur et 4 Go de mémoire.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Choisissez la langue et l’édition de TeX Live. Une fois l’installation terminée, ouvrez l’adresse affichée dans le terminal pour créer le compte administrateur. À distance, utilisez HTTPS, Tailscale ou Cloudflare Tunnel.

Sur l’hôte, ouvrez `http://localhost:3690`. Le port peut aussi être accessible sur le réseau local. Pour limiter l’accès à cet ordinateur, définissez `COLTEX_BIND=127.0.0.1` dans `.env` et lancez `coltex start`. Désactivez aussi les tunnels et les proxys inverses.

<a id="why"></a>
<a id="features"></a>
## Rédaction et références

Importez un ZIP Overleaf ou choisissez parmi 60 modèles, dont ceux de l’IEEE, de l’ACM, de Springer LNCS, d’Elsevier et de REVTeX. Si vous changez de revue, adaptez le manuscrit au nouveau modèle. Exportez l’article en PDF, en archive ZIP des sources ou au format Word.

- **Édition** — Éditeur de code (CodeMirror) et éditeur visuel avec l’éditeur de tableaux et la boîte de dialogue des figures d’Overleaf, barre d’outils, palette de symboles, plan et fil d’Ariane.
- **Aide à la rédaction** — Complétions LaTeX, vérification du code, aperçu des équations, vérification orthographique dans de nombreuses langues, nombre de mots, recherche et remplacement dans tout le projet, et raccourcis Vim ou Emacs.
- **Navigation** — Faites glisser les onglets pour les réorganiser. Appuyez sur `Ctrl+P` (`⌘P` sur Mac), puis saisissez `main.tex:42` pour aller à la ligne 42 ou `>` pour chercher une commande.
- **Références** — Citez depuis les fichiers `.bib`, collez un DOI ou un identifiant arXiv, ou lancez une recherche dans Crossref et arXiv. Synchronisez une collection Zotero pour tenir la bibliographie à jour.

## Compilation et aperçu PDF

- **Paramètres du projet** — À l’ouverture d’un chapitre, ColTex repère le document principal qui l’inclut. Vous pouvez aussi le fixer dans les paramètres du projet.
- **Compilateur** — Compilation avec latexmk sur un TeX Live complet. Le moteur (pdfLaTeX, XeLaTeX ou LuaLaTeX) est choisi d’après le document, chinois compris (ctex, xeCJK).
- **Source et PDF** — Aperçu PDF avec SyncTeX dans les deux sens, y compris dans une fenêtre séparée. Les erreurs de compilation sont soulignées dans la source, avec des explications en langage clair.
- **PDF** — Recherchez du texte dans le PDF, réglez le zoom ou affichez deux pages côte à côte. Cliquez sur l’état de la compilation pour consulter les erreurs, les avertissements et le journal complet ou télécharger des fichiers tels que `output.bbl`.

<a id="configure"></a>
## Collaboration

Suivez les curseurs des autres, commentez un passage ou discutez dans le projet. Acceptez ou refusez les suggestions et comparez les versions dans l’historique.

- **Invitations** — Un administrateur crée un lien à usage unique par personne. Les administrateurs d’équipe gèrent les personnes qu’ils invitent.
- **Groupes** — Le laboratoire peut partager un modèle de thèse avec le groupe. Chaque doctorant crée ainsi son propre projet. Quand un article est partagé avec ce même groupe, les nouveaux membres héritent du rôle du groupe sur ce projet.
- **Partager** — Donnez les droits de modification aux coauteurs et invitez une collègue à relire le texte. Elle peut commenter et proposer des corrections. Les éditeurs choisissent celles à intégrer.
- **Historique** — Avant la soumission, enregistrez une version avec une note. L’historique permet d’annuler les modifications de cette version tout en conservant les retouches ultérieures compatibles.
- **Git** — Clonez le projet avec un jeton personnel pour travailler en local. Récupérez les modifications faites dans le navigateur avec un pull avant de pousser les vôtres sur `main`.
- **Enregistrement et récupération** — Vérifiez que le serveur a enregistré vos modifications. En cas de déconnexion, le navigateur peut conserver une copie locale.
- **Stockage et sauvegardes** — sauvegardes quotidiennes ou hebdomadaires vers un dossier WebDAV (Nextcloud, un NAS…).
- **Maintenance** — La CLI de ColTex permet de vérifier les services, de reprendre une mise à jour et de diagnostiquer les problèmes de démarrage.

## Agent IA

Sélectionnez un passage du code ou du PDF et demandez à l’agent IA de le revoir. En mode manuel, il compile un brouillon privé avant de vous soumettre ses modifications. L’agent peut aussi analyser les erreurs à partir du journal de compilation.

- **Conversations** — Citez plusieurs extraits ou sélectionnez une partie de la réponse pour approfondir un point. Recherchez une discussion, accédez à un échange, passez en plein écran, consultez le contexte utilisé ou résumez la discussion avec `/compact`.
- **Autorisations** — En mode manuel, affichez les dernières modifications ou toutes celles en attente et appliquez votre sélection. Le mode automatique applique le brouillon en fin de réponse. L’accès complet permet aussi de supprimer, déplacer et renommer immédiatement des fichiers.
- **Vérification de la compilation** — L’application enregistre d’abord une version et recompile. Si la compilation se dégrade, la modification est annulée automatiquement.
- **Skills** — Enregistrez les consignes de rédaction du laboratoire dans un skill et appelez-le avec `/lab-style` dans tous vos projets.
- **Services d’IA** — L’administrateur peut connecter un fournisseur par clé API ou abonnement compatible, ou utiliser un serveur local tel qu’Ollama ou vLLM.
- **Choix du modèle** — En sélection automatique, Judge oriente les demandes vers Light ou Strong. L’administrateur règle le niveau de raisonnement de chaque rôle et choisit parmi les versions testées du [moteur Pi](../docs/i18n/fr/operations/pi-runtime.md).
- **Groupes d’IA** — Gérez les modèles par groupe, suivez la consommation individuelle et fixez des plafonds journaliers, hebdomadaires ou mensuels.
- **MCP** — Connectez Codex, Claude Code ou Cursor avec un jeton aux droits limités. En mode manuel, les modifications de fichiers existants apparaissent sous forme de suggestions dans le suivi des modifications.

La recherche web est désactivée par défaut. Son activation dans une discussion impose la validation manuelle. Si la discussion a utilisé du contenu web, cette règle reste en vigueur après désactivation.

Vos projets et leur historique y sont conservés. TeX s’exécute dans un conteneur sans accès au réseau. Les fournisseurs d’IA externes peuvent recevoir des consignes et des éléments du projet. Les services de recherche reçoivent les requêtes.

<a id="guides"></a>
## Guides

[Consultez la documentation en ligne sur notre site](https://coltexeditor.github.io/fr/docs/). Pour votre version, ouvrez **Documentation** dans le menu de votre avatar.

[Rédaction et relecture](../docs/i18n/fr/guides/writing.md) · [Configuration de l’équipe](../docs/i18n/fr/guides/teams.md) · [Fonctionnement et maintenance](../docs/i18n/fr/guides/maintenance.md) · [Documentation](../docs/i18n/fr/README.md) · [Compiler les sources (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Remerciements

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex reprend son analyseur de journaux et ses explications, la prise en charge du langage LaTeX, l’éditeur visuel, l’éditeur de tableaux, la vérification orthographique et le nombre de mots. Chaque fichier repris est listé dans [NOTICE](../NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — les fournisseurs de modèles et la boucle d’agent derrière l’agent IA.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — le suivi de l’état des fournisseurs et le choix automatique du modèle en sont adaptés.
- [Yjs](https://github.com/yjs/yjs) et [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — logos des fournisseurs. Les marques appartiennent à leurs propriétaires et servent uniquement à identifier le service.

<a id="license"></a>
## Licence

[AGPL-3.0](../LICENSE). Si vous faites fonctionner une version modifiée de ColTex pour d’autres personnes via un réseau, vous devez leur en proposer le code source. Le code tiers garde sa propre licence ; voir [NOTICE](../NOTICE).

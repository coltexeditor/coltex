# Rédiger et relire un article

[Documentation](../README.md) · [Créer une équipe de recherche](./teams.md)

## Commencer un manuscrit

Sélectionnez **Nouveau projet** pour commencer avec un article vierge ou l’un des 60 modèles intégrés couvrant 12 disciplines. Pour reprendre un article d’Overleaf, téléchargez l’archive ZIP de ses sources et importez-la dans ColTex. Vous pouvez lier des fichiers provenant d’autres projets ou d’URL et organiser vos projets avec des étiquettes.

Passez de l’édition du code source à l’édition visuelle et inversement. Naviguez entre les sections à l’aide du plan, faites glisser les onglets pour réordonner les fichiers et ouvrez **Recherche** pour remplacer du texte dans tout le projet. L’éditeur propose aussi un aperçu des équations, un correcteur orthographique, un compteur de mots et les raccourcis de Vim ou d’Emacs.

| Tâche | Raccourci |
| --- | --- |
| Ouvrir un fichier à une ligne donnée | `Ctrl+P` ou `⌘P`, puis `main.tex:42` |
| Aller à une ligne du fichier actuel | Dans le même sélecteur, saisissez `:42` |
| Trouver une commande | Saisissez `>` dans le sélecteur ou appuyez sur `Ctrl+K` ou `⌘K` |
| Retrouver la position du curseur dans le PDF | `Ctrl+Alt+J` ou `⌘⌥J` |
| Revenir au code source | Double-cliquez dans le PDF |

## Vérifier la compilation

Par défaut, **Paramètres du projet → Document principal** est réglé sur Automatique. ColTex suit une directive `% !TeX root` valide, utilise le document autonome ouvert ou cherche un document principal qui inclut le chapitre. Si plusieurs documents incluent le chapitre, ColTex privilégie parmi eux le document par défaut du projet, puis `main.tex`, puis le chemin le moins profond et enfin l’ordre alphabétique. Pour conserver le même document principal dans tout le projet, sélectionnez-le explicitement.

Le compilateur choisit pdfLaTeX, XeLaTeX ou LuaLaTeX selon le document. Vous pouvez aussi imposer ce choix dans les paramètres du projet. Les compilations s’effectuent avec latexmk dans un conteneur sans accès réseau. La visionneuse PDF propose la recherche, le zoom, les pages en vis-à-vis, une fenêtre distincte et la navigation bidirectionnelle avec SyncTeX.

Cliquez sur l’état de la compilation sous le PDF pour examiner les erreurs et avertissements. En cas d’échec, le dernier PDF généré avec succès reste affiché. Consultez le journal brut pour plus de détails. Dans **Fichiers de compilation**, vous pouvez prévisualiser, copier ou télécharger des fichiers tels que `output.bbl`, ou télécharger tous les fichiers disponibles dans une archive ZIP.

## Citer et partager

- Ajoutez des citations à partir des fichiers `.bib` du projet. Dans **Références**, cherchez dans Crossref et arXiv ou collez un DOI ou un identifiant arXiv. Connectez Zotero dans **Paramètres → Services de synchronisation** pour importer et synchroniser une bibliothèque ou une collection.
- Dans **Partager**, attribuez les [rôles du projet](./teams.md#partager-un-projet-avec-un-groupe). Discutez d’une ligne dans un commentaire, mentionnez un collaborateur ou utilisez la discussion du projet. Dans **Relecture**, acceptez ou refusez les modifications suivies. Utilisez **Historique** pour comparer des versions, enregistrer une étape importante avec un message ou annuler les modifications d’une version.
- Pour travailler en local, créez un jeton Git dans **Services de synchronisation** et clonez le projet avec l’adresse indiquée dans **Paramètres du projet**. Les éditeurs et propriétaires peuvent envoyer leurs modifications vers `main`. Si le projet partagé a changé depuis votre dernier pull, Git refuse le push. Récupérez les dernières modifications, résolvez les conflits éventuels et relancez le push. Consultez la rubrique [Passerelle Git](../operations/git-bridge.md).
- Adaptez un manuscrit au modèle d’une autre revue ou exportez-le en PDF, en archive ZIP des sources ou en document Word.

## Relire une proposition de l’IA

Sélectionnez du texte dans le code source ou le PDF et choisissez **Demander à Agent**. Ajoutez plusieurs extraits, joignez une erreur du journal de compilation ou citez une partie d’une réponse pour approfondir un point. Les collaborateurs partagent la discussion du projet. Les conversations avec Agent sont privées et réservées à votre compte. Recherchez-les par titre, accédez à un échange précis, ouvrez **Agent seul** pour gagner de la place ou résumez une longue conversation avec `/compact`.

| Autorisation | Effet sur le brouillon |
| --- | --- |
| Manuel (Par défaut) | L’agent effectue une compilation d’essai sur un brouillon privé. Dans **Relecture**, comparez **Dernières modifications** et **Toutes les modifications**, sélectionnez les modifications et cliquez sur **Appliquer la sélection**. |
| Auto | L’agent applique le brouillon après sa réponse. Un conflit ou une interruption de l’exécution laisse le brouillon en attente de relecture. |
| Accès complet | Autorise aussi la suppression, le déplacement et le renommage immédiats de fichiers en dehors du brouillon. |

ColTex enregistre une version avant d’appliquer un brouillon, recompile et revient en arrière si le résultat se dégrade. La commande **Annuler** est disponible après application.

Les fournisseurs externes peuvent recevoir vos requêtes et le contenu pertinent du projet. La recherche web est désactivée par défaut. Si vous l’activez dans le menu du modèle, les requêtes sont transmises au service de recherche configuré ou à l’outil de recherche du modèle. Changer de conversation ou recharger la page désactive la recherche. La relecture manuelle est obligatoire tant que la recherche est activée et le reste dans toute conversation ayant utilisé du contenu web.

Dans **Paramètres → Skills IA**, créez ou importez des instructions réutilisables au format Agent Skills. Appelez un skill avec `/name`. Pour utiliser un agent externe via MCP, créez un jeton à portée limitée dans **Services de synchronisation** et suivez les instructions de **Paramètres → Agent**. En mode Manuel, les modifications de fichiers existants via MCP deviennent des suggestions suivies. Les nouveaux fichiers sont créés directement.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->

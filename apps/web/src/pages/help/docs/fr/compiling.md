# Compilation et PDF

Cliquez sur **Recompiler** ou appuyez sur `Mod+S` / `Mod+Enter`. La compilation automatique est activée par défaut et compile quand vous faites une pause dans la saisie.

## Compilateur et document principal

Les paramètres du projet contiennent le **Compilateur** et le **Document principal** :

- **Automatique** (par défaut pour les nouveaux projets) : choisi à chaque compilation d’après le document. XeLaTeX quand le préambule (avec les fichiers qu’il charge par `\input` et les `.sty`/`.cls` propres au projet) charge `ctex`, `xeCJK`, `fontspec`, `unicode-math` ou similaires, ou que la classe est `ctexart`/`ctexbook` etc. ; LuaLaTeX quand il charge `luacode` ou `luatexja` ; pdfLaTeX sinon. Une première ligne `% !TEX program = xelatex`, ou un `latexmkrc` dans le projet, décide à la place.
- **pdfLaTeX** : le choix habituel pour les documents en anglais.
- **XeLaTeX** : nécessaire pour le chinois (ctex) et les polices système.
- **LuaLaTeX** : prend aussi en charge les polices système.

Choisir un moteur l’utilise à chaque fois, sans détection.

> Pour le chinois, chargez `\usepackage[UTF8]{ctex}` (ou utilisez la classe `ctexart`) et Automatique passe à XeLaTeX. Du texte chinois sans ctex échoue sous pdfLaTeX avec « Unicode character … not set up for use with LaTeX ».

Dans **Document principal**, le mode automatique privilégie une directive `% !TeX root` valide, puis le document autonome actif. Pour un chapitre partagé, il préfère le document par défaut du projet parmi les parents, puis `main.tex`, le chemin le moins profond et l’ordre alphabétique. Un choix fixe vaut pour tout le projet.

Les compilations utilisent le TeX Live complet avec latexmk, qui lance LaTeX, BibTeX/Biber et les index autant de fois que nécessaire. Elles s’exécutent isolées, sans accès au réseau, et le shell escape est restreint.

## Options de compilation

La flèche à côté de **Recompiler** propose :

- **Compilation automatique** : compile quand vous faites une pause dans la saisie (une compilation à la fois par projet, quel que soit le nombre de personnes qui tapent).
- **Mode de compilation** : Normal ou Rapide [brouillon]. Le mode brouillon laisse de côté les images et va plus vite.
- **Gestion des erreurs de compilation** : s’arrêter à la première erreur, ou essayer de compiler malgré les erreurs.
- **Nettoyer et recompiler** : quand une compilation semble incorrecte, supprime les fichiers auxiliaires et recompile de zéro.

Ces options sont conservées par projet dans ce navigateur.

## Journaux

Cliquez sur l’état de la compilation sous le PDF pour consulter les erreurs, les avertissements et les problèmes de composition. Les compteurs indiquent les erreurs et les avertissements.

- chacun avec le message LaTeX et, pour les problèmes courants, une explication (un package manquant, par exemple, indique le package à ajouter) ;
- cliquez sur l’un d’eux pour aller à son fichier et à sa ligne ;
- le journal brut est là aussi, et l’IA peut expliquer ou corriger les erreurs.

Recherchez un message, une commande ou `file.tex:42`. Entrée passe au résultat suivant ayant une position dans le code source, Maj+Entrée au précédent.

Dans **Fichiers de compilation**, vous pouvez consulter, copier ou télécharger les fichiers de cette compilation, dont `output.aux` et `output.bbl`.

Les liens du journal vers les fichiers de compilation disponibles ouvrent la ligne correspondante dans un aperçu en lecture seule.

Téléchargez un fichier ou choisissez **ZIP** pour obtenir tous les fichiers de compilation disponibles. L’aperçu charge les 2 premiers Mio. Vous pouvez charger la suite ou le fichier entier. **Tout copier** charge le fichier entier avant de le copier. Dans l’aperçu, `Mod+F` permet de rechercher dans le texte chargé.

Pour soumettre un article, si BibTeX a créé un environnement `thebibliography` dans `output.bbl`, vous pouvez remplacer `\bibliography{…}` par cet environnement dans une copie du manuscrit. Cela ne fonctionne pas avec le format `.bbl` de Biber.

> Quand une compilation échoue, le PDF de la dernière compilation réussie reste affiché.

## Entre la source et le PDF

- **Source → PDF** : le curseur dans la source, cliquez sur **Localiser** dans la barre du PDF (ou « Aller au PDF » dans le menu contextuel) ; le PDF défile jusqu’à cet endroit et le met en évidence.
- **PDF → source** : double-cliquez dans le PDF ; l’éditeur ouvre le fichier à cette ligne.
- **Liens dans le PDF** : les citations, les renvois aux figures, tableaux, équations et sections, et la table des matières mènent à leur place dans le PDF (avec `hyperref`) ; les adresses web s’ouvrent dans un nouvel onglet.

## Disposition

Avec `Mod+P`, ouvrez un fichier récent ou cherchez par chemin. Faites glisser les onglets pour les réordonner. Le curseur et le défilement sont rétablis au retour.

Saisissez `chapter.tex:42` pour ouvrir le fichier à la ligne 42, ou `:42` pour aller à cette ligne dans le fichier courant. Tapez `>` pour chercher une commande ou ouvrez la palette avec `Mod+K`. `Mod+Alt+J` situe le curseur dans le PDF. Chaque onglet de l’éditeur contrôle sa propre fenêtre PDF.

Validez la page avec Entrée. Réglez le zoom avec − et + ou choisissez un niveau via le pourcentage (**Ajuster à la largeur** / **Page entière**). Faites glisser les barres en bas et à droite. La loupe recherche dans le PDF (`Entrée` pour avancer, `Maj+Entrée` pour reculer). Journaux et fichiers de compilation s’ouvrent sous le PDF.

Choisissez **Deux pages côte à côte** dans le menu de zoom. Chaque fenêtre conserve sa présentation après recompilation.

Le menu d’affichage à droite de la barre du PDF affiche **Éditeur seul**, **Éditeur et PDF** côte à côte ou **PDF seul** ; ce navigateur retient le choix. Faire glisser le séparateur jusqu’au bord masque aussi ce volet.

Choisissez **Affichage** → **Agent seul**. Cliquez sur **Relecture** pour examiner les modifications en attente ou sur **Retour à l’éditeur** pour rétablir la vue précédente.

- Avec l’éditeur seul, **Recompiler** et le même sélecteur se trouvent au bout de la barre d’outils de l’éditeur.
- **Aller au PDF** depuis l’éditeur affiche le PDF quand il est masqué.
- Dans une fenêtre étroite (tablette ou téléphone), il n’y a de place que pour un volet à la fois, et les panneaux latéraux (fichiers, recherche…) recouvrent l’éditeur quand ils sont ouverts.

## Le PDF dans sa propre fenêtre

**Ouvrir le PDF dans une nouvelle fenêtre** (dans le menu d’affichage) ouvre le PDF dans une fenêtre séparée que vous pouvez déplacer sur un autre écran :

- La fenêtre de l’éditeur perd son volet PDF et l’éditeur l’occupe entièrement ; **Recompiler** passe au bout de la barre d’outils de l’éditeur.
- La fenêtre du PDF propose Recompiler, aller au PDF et télécharger. Double-cliquer dans son PDF renvoie à la source dans la fenêtre de l’éditeur.
- **Afficher le PDF ici** dans la barre d’outils de l’éditeur, ou fermer la fenêtre, fait revenir le volet PDF.

## Téléchargements

- La barre du PDF télécharge le PDF actuel.
- Le bouton de téléchargement en haut de l’arborescence des fichiers télécharge les fichiers sources du projet en .zip.
- Dans la liste des projets, le menu d’un projet (⋯) propose **Télécharger le PDF**, qui le compile d’abord, et **Télécharger le .zip** pour tous ses fichiers sources.

## Exporter vers Word

Certaines revues n’acceptent que des fichiers Word. **Exporter vers Word…** dans le menu d’un projet (⋯) de la liste des projets, ou dans **Actions** des paramètres du projet, transforme le projet en .docx.

- La page de titre vient du document : titre, auteurs, affiliations, auteur correspondant, résumé et mots-clés, pour les classes que lit la conversion de modèle (Springer Nature `sn-jnl`, Elsevier, Elsevier CAS, OUP, BMC, IEEE, ACM, LNCS, REVTeX, `article`).
- Les formules deviennent des équations Word. Word numérote les figures et les tableaux, les figures PDF et EPS deviennent des images, et les équations numérotées gardent leur numéro, donc `\eqref` y renvoie toujours.
- Les tableaux deviennent des tableaux Word modifiables, cellules fusionnées comprises. La liste des références reste à la place de la bibliographie, sous son titre (References, ou celui du document), et les citations renvoient à leurs entrées.
- **Style de citation** : **Comme le document** suit le style bibliographique du document. Vous pouvez aussi choisir APA, Vancouver, AMA, IEEE, Nature ou Chicago, ou un fichier `.csl` téléversé dans le projet.
- **Modèle Word** : téléversez le modèle Word (`.docx`) d’une revue dans le projet et choisissez-le ici ; le document prend ses styles. Le champ apparaît quand le projet contient un fichier `.docx`.
- Vérifiez le résultat avant de l’envoyer : vos propres macros et les tableaux complexes peuvent demander des retouches dans Word. Les dessins TikZ ne sont pas convertis : compilez-les en images et incluez ces images à la place.

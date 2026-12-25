# Compiling and the PDF

Click **Recompile** or press `Mod+S` / `Mod+Enter`. Auto compile is on by default and builds when you pause typing.

## Compiler and main document

Project settings has the **Compiler** and the **Main document**:

- **Automatic** (the default for new projects): picked at each build from the document. XeLaTeX when the preamble (with the files it `\input`s and the project's own `.sty`/`.cls`) loads `ctex`, `xeCJK`, `fontspec`, `unicode-math` and the like, or the class is `ctexart`/`ctexbook` etc.; LuaLaTeX when it loads `luacode` or `luatexja`; pdfLaTeX otherwise. A first line `% !TEX program = xelatex`, or a `latexmkrc` in the project, decides instead.
- **pdfLaTeX**: the usual choice for English documents.
- **XeLaTeX**: needed for Chinese (ctex) and system fonts.
- **LuaLaTeX**: also supports system fonts.

Choosing an engine uses it every time, without detection.

> For Chinese, load `\usepackage[UTF8]{ctex}` (or use the `ctexart` class) and Automatic switches to XeLaTeX. Chinese text without ctex fails under pdfLaTeX with “Unicode character … not set up for use with LaTeX”.

Under **Project settings → Main document**, **Automatic** follows a valid `% !TeX root` directive, the active standalone document or the main file that includes a chapter. For shared chapters it prefers the project default among the including documents, then `main.tex`, the shallowest path and alphabetical order. Select a specific main document to use it for the whole project.

Builds use the full TeX Live with latexmk, which runs LaTeX, BibTeX/Biber and indexes as often as needed. They run isolated, without network access, and shell escape is restricted.

## Compile options

The arrow next to **Recompile** has:

- **Auto compile**: builds when you pause typing (one build at a time per project, however many people type).
- **Compile mode**: Normal or Fast [draft]. Draft mode leaves images out and is quicker.
- **Compile error handling**: stop on the first error, or try to compile despite errors.
- **Clean and recompile**: when a build looks wrong, remove the auxiliary files and build from scratch.

These are kept per project in this browser.

## Logs

Click the build status below the PDF to see errors, warnings and typesetting issues. The counts beside the status show errors and warnings.

- Each entry includes the LaTeX message. For common problems, you also get an explanation, such as which package to add.
- Click a file and line number to jump to the source.
- Open **Raw log** for the full output. If the AI agent is available, it can explain or fix errors.

Search diagnostics by message, command or `file.tex:42`. Press Enter or Shift+Enter to jump to the next or previous match with a source location.

Open **Build files** to preview, copy or download files from this build, such as `output.aux` and `output.bbl`.

Log links to available build files open the matching line in a read-only preview.

Download a single file or use **ZIP** for all available build files. The preview loads the first 2 MiB. Load more or open the full file as needed. **Copy all** fetches the entire file before copying. In the preview, `Mod+F` searches the loaded text.

For a journal submission, if BibTeX generated a `thebibliography` environment in `output.bbl`, you can paste it in place of `\bibliography{…}` in a copy of your manuscript. This does not work with Biber’s `.bbl` format.

> When a build fails, the PDF of the last successful build stays on screen.

## Between the source and the PDF

- **Source → PDF**: with the cursor in the source, click **Locate** in the PDF bar (or "Go to PDF" in the right-click menu); the PDF scrolls there and highlights it.
- **PDF → source**: double-click the PDF; the editor opens the file at that line.
- **Links in the PDF**: citations, references to figures, tables, equations and sections, and the table of contents jump to their place in the PDF (with `hyperref`); web addresses open in a new tab.

## Layout

Press `Mod+P` to open recent files or search by path. Drag tabs to reorder them. Switching back restores the cursor and scroll position.

Type `chapter.tex:42` to open a file at line 42, or `:42` for the current file. Type `>` to search commands or open the command palette with `Mod+K`. `Mod+Alt+J` locates the cursor in the PDF. Each editor tab controls its own PDF window.

Press Enter to confirm a page number. Use − and + for zoom steps or click the percentage for presets (**Fit width** / **Fit page**). When zoomed in, drag the bars at the bottom and right. Use the magnifier to search the PDF (`Enter` for next, `Shift+Enter` for previous). Open logs or build files in the bottom pane without leaving the PDF.

In the zoom menu, select **Two pages side by side** to read pages in pairs. Each window keeps its own layout when you recompile.

The **View** menu on the PDF bar offers **Editor only**, **Editor & PDF** side by side or **PDF only**; this browser remembers the choice. Dragging the divider all the way to one side hides that pane too.

Choose **View** → **Agent only** to focus on the conversation. Use **Review** to inspect pending changes or **Back to editor** to return to your previous layout.

- With the editor only, **Recompile** and the same switch are at the end of the editor toolbar.
- **Go to PDF** from the editor shows the PDF when it is hidden.
- In a narrow window (a tablet or phone) there is room for one at a time, and the side panels (files, search…) cover the editor while open.

## The PDF in its own window

**Open the PDF in a new window** in **View** opens the PDF in a separate window you can move to another screen:

- The editor window drops its PDF pane and the editor fills it; **Recompile** moves to the end of the editor toolbar.
- The PDF window has Recompile, build status, go to PDF and download. Double-clicking its PDF jumps to the source in the editor window.
- **Show the PDF here** in the editor toolbar, or closing the window, brings the PDF pane back.

## Downloads

- The PDF bar downloads the current PDF.
- The download button at the top of the file tree downloads the project's source files as a .zip.
- In the project list, a project's menu (⋯) has **Download PDF**, which builds it first, and **Download .zip** for all its source files.

## Exporting to Word

Some journals take only Word files. **Export to Word…** in a project's menu (⋯) in the project list, or under **Actions** in the project settings, turns the project into a .docx.

- The title page comes from the document: title, authors, affiliations, corresponding author, abstract and keywords, for the classes template conversion reads (Springer Nature `sn-jnl`, Elsevier, Elsevier CAS, OUP, BMC, IEEE, ACM, LNCS, REVTeX, `article`).
- Maths become Word equations. Word numbers the figures and tables, PDF and EPS figures become pictures, and numbered equations keep their numbers, so `\eqref` still points to them.
- Tables become Word tables you can edit, merged cells included. The reference list stays where the bibliography was, under its heading (References, or the document's own), and citations link to their entries.
- **Citation style**: **Like the document** follows the document's bibliography style. You can also pick APA, Vancouver, AMA, IEEE, Nature or Chicago, or a `.csl` file uploaded to the project.
- **Word template**: upload a journal's Word template (`.docx`) to the project and pick it here; the document takes its styles. The field appears when the project has a `.docx` file.
- Check the result before sending it: your own macros and complex tables may need fixing in Word. TikZ drawings aren't converted: compile them to images and include those instead.

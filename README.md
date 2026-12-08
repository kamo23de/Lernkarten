# Lernkarten

Lernkarten für Studium und Lehre: eine statische Web-Anwendung ohne Server, ohne Konto und ohne Build-Schritt.

- **Wiederholungsplan** (Spaced Repetition, angelehnt an SM-2) mit vier Bewertungen, dazu freies Üben
- **Vorgegebene Kartensätze** der Lehrenden als JSON-Dateien im Ordner `decks/`
- **Eigene Kartensätze** der Studierenden: anlegen, bearbeiten, kopieren, exportieren, weitergeben
- **Inhalte**: Markdown, Formeln (KaTeX, `$…$` und `$$…$$`), Code mit Hervorhebung, Tabellen, Bilder, Diagramme (Mermaid)
- **Import** aus JSON, CSV/TSV und LaTeX (Klasse `flashcards`)
- Lernstand und eigene Karten liegen ausschließlich lokal im Browser (IndexedDB); Sicherung als Datei unter *Einstellungen*
- als Web-App installierbar und nach dem ersten Aufruf offline nutzbar

## Lokal starten

Die Anwendung besteht aus ES-Modulen und braucht deshalb einen Webserver, ein Doppelklick auf `index.html` genügt nicht:

```bash
python3 -m http.server 8000
```

Danach <http://localhost:8000> öffnen.

## Veröffentlichen mit GitHub Pages

Der Workflow `.github/workflows/pages.yml` veröffentlicht bei jedem Push auf `main` die Anwendung. Dazu einmalig im Repository unter *Settings → Pages* als Quelle *GitHub Actions* wählen. Jede andere statische Ablage (Hochschul-Webserver, Lernplattform) funktioniert genauso.

## Kartensätze bereitstellen (Lehrende)

1. Kartensatz in der Anwendung anlegen oder importieren und über *Mehr → Als Datei exportieren* speichern.
2. Die Datei in `decks/` ablegen, Bilder etwa unter `decks/bilder/`.
3. Die Datei in `decks/index.json` eintragen:

```json
[
  { "datei": "beispiel.json" },
  { "datei": "mein-modul.json" }
]
```

**Wichtig:** Alles in `decks/` ist öffentlich abrufbar, auch die Antworten. Musterlösungen, die nicht öffentlich werden sollen, gehören nicht in dieses Repository; sie lassen sich stattdessen lokal im Browser importieren.

### Format

```json
{
  "format": "lernkarten/1",
  "id": "mein-modul",
  "titel": "Mein Modul",
  "beschreibung": "Kapitel 1 bis 3",
  "autor": "",
  "karten": [
    {
      "id": "k1-001",
      "kapitel": "1 Grundlagen",
      "thema": "Mengen",
      "tags": ["Definition"],
      "frage": "Was ist die Potenzmenge von $M$?",
      "antwort": "Die Menge aller Teilmengen: $\\mathcal{P}(M) = \\{A \\mid A \\subseteq M\\}$"
    }
  ]
}
```

- `id` des Kartensatzes und der Karten **nicht mehr ändern**, sobald Studierende damit lernen: Der Lernstand hängt an diesen Kennungen. Texte dürfen jederzeit korrigiert werden.
- Bilder: `![Beschreibung](bilder/datei.svg)`, der Pfad gilt relativ zur Kartensatz-Datei. Im Editor eingefügte Bilder werden in die Datei eingebettet (`medien`).
- Diagramme: Codeblock mit der Sprache `mermaid`.

### Import aus anderen Quellen

| Quelle | Hinweise |
|---|---|
| CSV/TSV | Spalten `Frage; Antwort; Kapitel; Thema; Tags`, mit oder ohne Kopfzeile; Trenner Tabulator, Semikolon oder Komma |
| LaTeX | Umgebungen `\begin{flashcard}[Schlagwort]{Frage} Antwort \end{flashcard}`; `\cardfrontfoot{…}` wird zum Thema, Schalter der Form `\newif\ifkapx % Kapitelname` werden zu Kapiteln; UTF-8 und MacRoman |

## Aufbau

| Datei | Aufgabe |
|---|---|
| `index.html`, `css/app.css` | Seite und Gestaltung |
| `js/app.js` | Ansichten und Bedienung |
| `js/planer.js` | Wiederholungsplan |
| `js/import.js` | Format, Import aus JSON, CSV, LaTeX |
| `js/darstellung.js` | Markdown, Formeln, Code, Diagramme |
| `js/speicher.js` | lokaler Speicher (IndexedDB) |
| `sw.js`, `manifest.webmanifest` | Offline-Betrieb und Installation |

KaTeX, marked, DOMPurify, highlight.js und Mermaid werden mit fester Version von jsDelivr geladen.

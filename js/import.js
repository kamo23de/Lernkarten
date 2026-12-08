// Kartensatz-Format und Import aus JSON, CSV/TSV und LaTeX (Klasse "flashcards").

export const FORMAT = 'lernkarten/1';

function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function neueId(praefix = 'k') {
  return `${praefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();

// Bringt beliebige Eingaben in die feste Form eines Kartensatzes.
// Karten ohne ID bekommen eine aus der Frage abgeleitete, damit der Lernstand
// einen erneuten Import derselben Quelle überlebt.
export function normalisiere(roh, vorgabeTitel = 'Kartensatz') {
  if (!roh || typeof roh !== 'object') throw new Error('Kein gültiger Kartensatz.');
  const liste = Array.isArray(roh) ? roh : roh.karten;
  if (!Array.isArray(liste)) throw new Error('Der Kartensatz enthält kein Feld „karten“.');
  const vergeben = new Set();
  const karten = [];
  for (const k of liste) {
    const frage = text(k.frage ?? k.front ?? k.question);
    const antwort = text(k.antwort ?? k.back ?? k.answer);
    if (!frage) continue;
    let id = text(k.id) || `k${hash(frage)}`;
    while (vergeben.has(id)) id += 'x';
    vergeben.add(id);
    const tags = Array.isArray(k.tags) ? k.tags : text(k.tags).split(/[,;]/);
    karten.push({
      id,
      kapitel: text(k.kapitel),
      thema: text(k.thema),
      tags: tags.map(text).filter(Boolean),
      frage,
      antwort,
    });
  }
  const medien = {};
  if (roh.medien && typeof roh.medien === 'object') {
    for (const [name, url] of Object.entries(roh.medien)) {
      if (typeof url === 'string' && url.startsWith('data:image/')) medien[name] = url;
    }
  }
  return {
    format: FORMAT,
    id: text(roh.id) || neueId('satz'),
    titel: text(roh.titel) || vorgabeTitel,
    beschreibung: text(roh.beschreibung),
    autor: text(roh.autor),
    karten,
    medien,
  };
}

// Für Export und Speicherung: nur die Felder des Formats, keine Laufzeitangaben.
export function exportform(deck) {
  const { format, id, titel, beschreibung, autor, karten, medien } = deck;
  const aus = { format: format || FORMAT, id, titel, beschreibung, autor, karten };
  if (medien && Object.keys(medien).length) aus.medien = medien;
  return aus;
}

// ---------- CSV / TSV ----------

function csvZeilen(src, trenner) {
  const zeilen = [];
  let zeile = [], feld = '', inQuote = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuote) {
      if (c === '"' && src[i + 1] === '"') { feld += '"'; i++; }
      else if (c === '"') inQuote = false;
      else feld += c;
    } else if (c === '"' && feld === '') inQuote = true;
    else if (c === trenner) { zeile.push(feld); feld = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      zeile.push(feld); feld = '';
      zeilen.push(zeile); zeile = [];
    } else feld += c;
  }
  if (feld !== '' || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  return zeilen.filter((z) => z.some((f) => f.trim() !== ''));
}

const SPALTEN = {
  frage: ['frage', 'front', 'question', 'vorderseite'],
  antwort: ['antwort', 'back', 'answer', 'rückseite', 'rueckseite'],
  kapitel: ['kapitel', 'chapter', 'deck'],
  thema: ['thema', 'topic'],
  tags: ['tags', 'schlagworte'],
};

export function ausCsv(src, titel) {
  // Kommentar-/Kopfzeilen (z. B. aus Anki-Exporten) überspringen
  const inhalt = src.replace(/^﻿/, '').split(/\r?\n/).filter((z) => !z.startsWith('#')).join('\n');
  const erste = inhalt.split('\n', 1)[0] || '';
  const trenner = ['\t', ';', ','].find((t) => erste.includes(t)) || ';';
  const zeilen = csvZeilen(inhalt, trenner);
  if (!zeilen.length) throw new Error('Die Datei enthält keine Zeilen.');

  const kopf = zeilen[0].map((f) => f.trim().toLowerCase());
  let spalte = { frage: 0, antwort: 1, kapitel: 2, thema: 3, tags: 4 };
  if (SPALTEN.frage.some((n) => kopf.includes(n))) {
    spalte = {};
    for (const [feld, namen] of Object.entries(SPALTEN)) spalte[feld] = kopf.findIndex((k) => namen.includes(k));
    zeilen.shift();
  }
  const karten = zeilen.map((z) => {
    const k = {};
    for (const [feld, idx] of Object.entries(spalte)) k[feld] = idx >= 0 ? z[idx] : '';
    return k;
  });
  return normalisiere({ titel, karten }, titel);
}

// ---------- LaTeX (flashcards) ----------

// Liest ab einer öffnenden Klammer bis zur passenden schließenden.
function klammer(src, start) {
  let tiefe = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === '{') tiefe++;
    else if (src[i] === '}' && --tiefe === 0) return { inhalt: src.slice(start + 1, i), ende: i + 1 };
  }
  throw new Error('Unausgeglichene Klammern in der LaTeX-Datei.');
}

function latexText(t) {
  const umg = (s, name, fn) =>
    s.replace(new RegExp(`\\\\begin\\{${name}\\*?\\}([\\s\\S]*?)\\\\end\\{${name}\\*?\\}`, 'g'), fn);
  t = umg(t, '(?:equation|displaymath)', (m, f) => `\n\n$$${f.trim()}$$\n\n`);
  t = umg(t, '(?:align|eqnarray|gather)', (m, f) => `\n\n$$\\begin{aligned}${f.trim()}\\end{aligned}$$\n\n`);
  t = umg(t, 'verbatim', (m, f) => `\n\n\`\`\`\n${f.replace(/^\n|\n$/g, '')}\n\`\`\`\n\n`);
  t = t.replace(/\\\[([\s\S]*?)\\\]/g, (m, f) => `\n\n$$${f.trim()}$$\n\n`);
  t = t.replace(/\\\(([\s\S]*?)\\\)/g, (m, f) => `$${f.trim()}$`);

  // Formeln und Code unangetastet lassen, nur den Fließtext umsetzen
  const teile = t.split(/(\$\$[\s\S]*?\$\$|\$[^$]*\$|```[\s\S]*?```)/g);
  return teile.map((teil, i) => {
    if (i % 2) return teil;
    let s = teil;
    s = umg(s, 'itemize', (m, f) => `\n\n${f.replace(/\\item\s*/g, '\n- ').trim()}\n\n`);
    s = umg(s, 'enumerate', (m, f) => `\n\n${f.replace(/\\item\s*/g, '\n1. ').trim()}\n\n`);
    s = umg(s, '(?:center|flushleft|quote)', (m, f) => f);
    for (let n = 0; n < 3; n++) {
      s = s.replace(/\\(?:textbf|bf)\{([^{}]*)\}/g, '**$1**')
        .replace(/\\(?:emph|textit|textsl)\{([^{}]*)\}/g, '*$1*')
        .replace(/\\(?:texttt|verb\|)([{|]?)([^{}|]*)[}|]/g, '`$2`')
        .replace(/\\(?:underline|textsc|mbox|textrm)\{([^{}]*)\}/g, '$1');
    }
    return s
      .replace(/\\\\(\[[^\]]*\])?[ \t]*\n?/g, '  \n')
      .replace(/\\(?:newline|par)\b/g, '\n\n')
      .replace(/"`|\\glqq\b ?|``/g, '„').replace(/"'|\\grqq\b ?|''/g, '“')
      .replace(/\\(?:ldots|dots)\b ?/g, '…')
      .replace(/\\([%&_#{}])/g, '$1')
      .replace(/\\[,;!]|~/g, ' ')
      .replace(/---/g, '—').replace(/--/g, '–')
      .replace(/\\(?:small|large|Large|normalsize|slshape|itshape|bfseries|noindent|centering|medskip|smallskip|bigskip)\b ?/g, '');
  }).join('').replace(/[ \t]+\n/g, (m) => (m.startsWith('  ') ? '  \n' : '\n')).replace(/\n{3,}/g, '\n\n').trim();
}

export function ausLatex(src, titel) {
  // Benennungen der Kapitelschalter aus Kommentaren: \newif\ifchapfour % Kapitel 4: …
  const kapitelName = {};
  for (const m of src.matchAll(/\\newif\\if(\w+)[ \t]*%[ \t]*(.+)/g)) kapitelName[m[1]] = m[2].trim();
  const schalter = new Set([...src.matchAll(/\\newif\\if(\w+)/g)].map((m) => m[1]));
  const ohneKommentar = src.replace(/(^|[^\\])%.*$/gm, '$1').replace(/\\newif\\if\w+/g, '');

  const karten = [];
  const stapel = [];
  let thema = '';
  const marke = /\\if(\w+)|\\fi\b|\\cardfrontfoot\s*\{|\\begin\{flashcard\}/g;
  let m;
  while ((m = marke.exec(ohneKommentar))) {
    const treffer = m[0];
    if (treffer === '\\fi') stapel.pop();
    else if (m[1]) { if (schalter.has(m[1])) stapel.push(kapitelName[m[1]] || m[1]); }
    else if (treffer.startsWith('\\cardfrontfoot')) {
      const k = klammer(ohneKommentar, marke.lastIndex - 1);
      thema = latexText(k.inhalt);
      marke.lastIndex = k.ende;
    } else {
      let pos = marke.lastIndex;
      let tag = '';
      const opt = /^\s*\[([^\]]*)\]/.exec(ohneKommentar.slice(pos));
      if (opt) { tag = opt[1].trim(); pos += opt[0].length; }
      while (/\s/.test(ohneKommentar[pos])) pos++;
      const frage = klammer(ohneKommentar, pos);
      const ende = ohneKommentar.indexOf('\\end{flashcard}', frage.ende);
      if (ende < 0) throw new Error('\\end{flashcard} fehlt.');
      karten.push({
        kapitel: stapel.filter(Boolean).at(-1) || '',
        thema,
        tags: tag ? [latexText(tag)] : [],
        frage: latexText(frage.inhalt),
        antwort: latexText(ohneKommentar.slice(frage.ende, ende)),
      });
      marke.lastIndex = ende;
    }
  }
  if (!karten.length) throw new Error('Keine flashcard-Umgebungen gefunden.');
  return normalisiere({ titel, karten }, titel);
}

// ---------- Datei nach Endung einlesen ----------

export function dekodiere(puffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(puffer);
  } catch {
    // ältere LaTeX-Quellen vom Mac liegen häufig in MacRoman vor
    return new TextDecoder('macintosh').decode(puffer);
  }
}

export function ausDatei(name, inhalt) {
  const titel = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Kartensatz';
  const endung = (/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase();
  if (endung === 'tex') return ausLatex(inhalt, titel);
  if (endung === 'json' || /^\s*[{[]/.test(inhalt)) return normalisiere(JSON.parse(inhalt), titel);
  return ausCsv(inhalt, titel);
}

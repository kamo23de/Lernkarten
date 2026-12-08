// Kartentext darstellen: Markdown (marked), Formeln (KaTeX), Code (highlight.js),
// Diagramme (Mermaid, wird erst bei Bedarf geladen). Fremde Kartensätze können
// beliebigen Text enthalten, deshalb läuft alles durch DOMPurify.

const AUF = '';
const ZU = '';
const MERMAID = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
let mermaid;

// Formeln vor dem Markdown-Lauf herausnehmen, damit _ und \ darin unberührt bleiben.
function formelnHerausnehmen(src, ablage) {
  const merke = (formel, block) => {
    ablage.push({ formel, block });
    return `${AUF}${ablage.length - 1}${ZU}`;
  };
  return src.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((teil, i) => (i % 2 ? teil : teil
    .replace(/\$\$([\s\S]+?)\$\$/g, (m, f) => merke(f, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (m, f) => merke(f, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (m, f) => merke(f, false))
    .replace(/(?<![\\\w$])\$(?!\s)([^$\n]+?)(?<![\s\\])\$(?!\d)/g, (m, f) => merke(f, false))
  )).join('');
}

function formelnEinsetzen(wurzel, ablage) {
  const lauf = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
  const knoten = [];
  while (lauf.nextNode()) if (lauf.currentNode.nodeValue.includes(AUF)) knoten.push(lauf.currentNode);
  const muster = new RegExp(`${AUF}(\\d+)${ZU}`);
  for (const k of knoten) {
    const teile = k.nodeValue.split(muster);
    const neu = document.createDocumentFragment();
    teile.forEach((teil, i) => {
      if (i % 2 === 0) { if (teil) neu.append(teil); return; }
      const { formel, block } = ablage[Number(teil)];
      const span = document.createElement('span');
      if (k.parentElement?.closest('code')) span.textContent = block ? `$$${formel}$$` : `$${formel}$`;
      else if (globalThis.katex) {
        span.innerHTML = globalThis.katex.renderToString(formel, { displayMode: block, throwOnError: false });
      } else span.textContent = formel;
      neu.append(span);
    });
    k.replaceWith(neu);
  }
}

// Reiner Text einer Karte für Listen und Suche (ohne Markdown-Zeichen im Groben).
export function kurztext(src) {
  return src
    .replace(/```[\s\S]*?```/g, ' [Code] ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' [Bild] ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Setzt den dargestellten Kartentext in das Element. deck liefert eingebettete
// Bilder (deck.medien) und die Basisadresse für relative Bildpfade (deck._basis).
export function setze(el, src, deck) {
  const { marked, DOMPurify } = globalThis;
  if (!marked || !DOMPurify) {
    el.textContent = src;
    el.style.whiteSpace = 'pre-wrap';
    return;
  }
  const medien = deck?.medien || {};
  const ablage = [];
  let md = src.replace(/\]\(medien:([^)\s]+)\)/g, (m, name) => (medien[name] ? `](${medien[name]})` : m));
  md = formelnHerausnehmen(md, ablage);

  const vorlage = document.createElement('template');
  vorlage.innerHTML = DOMPurify.sanitize(marked.parse(md, { gfm: true, breaks: false }), {
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style'],
  });
  const inhalt = vorlage.content;
  formelnEinsetzen(inhalt, ablage);

  for (const bild of inhalt.querySelectorAll('img')) {
    const quelle = bild.getAttribute('src') || '';
    if (deck?._basis && !/^([a-z]+:|\/\/)/i.test(quelle)) {
      try { bild.src = new URL(quelle, deck._basis).href; } catch { /* Pfad bleibt, wie er ist */ }
    }
    bild.loading = 'lazy';
  }
  for (const a of inhalt.querySelectorAll('a[href]')) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  const diagramme = [];
  for (const code of inhalt.querySelectorAll('pre > code')) {
    if (code.classList.contains('language-mermaid')) {
      const div = document.createElement('div');
      div.className = 'diagramm';
      div.textContent = code.textContent;
      code.parentElement.replaceWith(div);
      diagramme.push(div);
    } else if (globalThis.hljs) {
      try { globalThis.hljs.highlightElement(code); } catch { /* ohne Hervorhebung */ }
    }
  }
  for (const tabelle of inhalt.querySelectorAll('table')) {
    const rahmen = document.createElement('div');
    rahmen.className = 'tabellenrahmen';
    tabelle.replaceWith(rahmen);
    rahmen.append(tabelle);
  }

  el.replaceChildren(inhalt);
  if (diagramme.length) zeichne(diagramme);
}

async function zeichne(knoten) {
  try {
    if (!mermaid) {
      mermaid = (await import(MERMAID)).default;
      const dunkel = matchMedia('(prefers-color-scheme: dark)').matches;
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dunkel ? 'dark' : 'neutral' });
    }
    await mermaid.run({ nodes: knoten.filter((k) => k.isConnected) });
  } catch (e) {
    for (const k of knoten) if (!k.querySelector('svg')) k.classList.add('diagramm-fehler');
    console.warn('Diagramm konnte nicht gezeichnet werden:', e);
  }
}

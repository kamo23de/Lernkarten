import * as speicher from './speicher.js';
import { bewerte, istFaellig, status, vorschau, heute, NOTEN } from './planer.js';
import { normalisiere, exportform, ausDatei, dekodiere, neueId } from './import.js';
import { setze, kurztext } from './darstellung.js';

const S = {
  decks: new Map(),      // id -> Kartensatz (+ quelle: 'katalog' | 'eigen', _basis)
  fort: new Map(),       // id -> { karten: { kartenId: zustand }, tag, neu }
  einst: { neuProTag: 20 },
  katalogFehler: '',
  aufraeumen: null,
};

const app = document.getElementById('app');
const enc = encodeURIComponent;
const STATUSNAME = { neu: 'Neu', lernen: 'In der Lernphase', jung: 'Gefestigt', sicher: 'Sicher' };

// ---------- kleine Helfer ----------

const EIGENSCHAFTEN = new Set(['value', 'checked', 'disabled', 'hidden', 'open', 'selected', 'textContent']);

function h(tag, attrs, ...kinder) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (EIGENSCHAFTEN.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kinder.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

const zeige = (...kinder) => app.replaceChildren(...kinder.flat().filter((x) => x !== null && x !== undefined && x !== false));
const knopf = (text, onclick, klasse = '') => h('button', { type: 'button', class: `knopf ${klasse}`, onclick }, text);
const verweis = (text, href, klasse = '') => h('a', { class: `knopf ${klasse}`, href }, text);

function melde(text) {
  const el = h('div', { class: 'meldung', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}

function lade(name, obj) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const dateiname = (titel) => (titel.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') || 'kartensatz');

function mische(liste) {
  for (let i = liste.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [liste[i], liste[j]] = [liste[j], liste[i]];
  }
  return liste;
}

function dialog(titel, inhalt, aktionen) {
  const d = h('dialog', { class: 'dialog' },
    h('h2', {}, titel),
    inhalt,
    h('div', { class: 'aktionen rechts' }, aktionen(() => d.close())));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

const feld = (beschriftung, eingabe, hinweis) =>
  h('label', { class: 'feld' }, h('span', { class: 'feld-name' }, beschriftung), eingabe, hinweis && h('span', { class: 'leise klein' }, hinweis));

// ---------- Daten ----------

function fort(id) {
  let f = S.fort.get(id);
  if (!f) { f = { karten: {}, tag: '', neu: 0 }; S.fort.set(id, f); }
  if (f.tag !== heute()) { f.tag = heute(); f.neu = 0; }
  return f;
}

const speichereFort = (id) => speicher.schreibe(`fortschritt:${id}`, S.fort.get(id));

let dauerhaftGefragt = false;
function speichereDeck(deck) {
  // Eingebettete Bilder, die keine Karte mehr verwendet, fallen weg.
  const alles = deck.karten.map((k) => k.frage + k.antwort).join('\n');
  for (const name of Object.keys(deck.medien || {})) {
    if (!alles.includes(`(medien:${name})`)) delete deck.medien[name];
  }
  if (!dauerhaftGefragt) { dauerhaftGefragt = true; navigator.storage?.persist?.().catch(() => {}); }
  return speicher.schreibe(`deck:${deck.id}`, exportform(deck));
}

async function ladeAlles() {
  const e = await speicher.lies('einstellungen');
  if (e) Object.assign(S.einst, e);
  for (const [k, v] of await speicher.alle('fortschritt:')) S.fort.set(k.slice('fortschritt:'.length), v);
  await ladeKatalog();
  for (const [, d] of await speicher.alle('deck:')) {
    if (S.decks.has(d.id)) continue;
    S.decks.set(d.id, { ...d, medien: d.medien || {}, quelle: 'eigen' });
  }
}

// Vorgegebene Kartensätze: decks/index.json nennt die Dateien.
async function ladeKatalog() {
  try {
    const basis = new URL('decks/', location.href);
    const antwort = await fetch(new URL('index.json', basis), { cache: 'no-cache' });
    if (!antwort.ok) throw new Error(`decks/index.json: ${antwort.status}`);
    const liste = await antwort.json();
    const geladen = await Promise.all(liste.map(async (eintrag) => {
      const datei = typeof eintrag === 'string' ? eintrag : eintrag.datei;
      const url = new URL(datei, basis);
      try {
        const r = await fetch(url, { cache: 'no-cache' });
        if (!r.ok) throw new Error(String(r.status));
        const roh = await r.json();
        if (!roh.id) roh.id = `katalog-${datei}`;
        return { ...normalisiere(roh, datei), quelle: 'katalog', _basis: url.href };
      } catch (err) {
        console.warn(`Kartensatz ${datei} nicht ladbar:`, err);
        return null;
      }
    }));
    for (const d of geladen) if (d) S.decks.set(d.id, d);
  } catch (err) {
    S.katalogFehler = String(err.message || err);
  }
}

function zahlen(deck, kapitel = null) {
  const f = fort(deck.id);
  const jetzt = Date.now();
  const z = { gesamt: 0, faellig: 0, neu: 0, lernen: 0, jung: 0, sicher: 0 };
  for (const k of deck.karten) {
    if (kapitel !== null && k.kapitel !== kapitel) continue;
    const zustand = f.karten[k.id];
    z.gesamt++;
    z[status(zustand)]++;
    if (istFaellig(zustand, jetzt)) z.faellig++;
  }
  z.neuHeute = Math.min(z.neu, Math.max(0, S.einst.neuProTag - f.neu));
  return z;
}

function kapitelListe(deck) {
  const m = new Map();
  for (const k of deck.karten) m.set(k.kapitel, (m.get(k.kapitel) || 0) + 1);
  return [...m.entries()];
}

async function uebernimm(deck) {
  const vorhanden = S.decks.get(deck.id);
  if (vorhanden?.quelle === 'katalog') deck.id = neueId('satz');
  else if (vorhanden && !confirm(`„${vorhanden.titel}“ ist bereits vorhanden.\nKarten durch die importierte Fassung ersetzen? Der Lernstand bleibt erhalten.`)) return null;
  deck.quelle = 'eigen';
  S.decks.set(deck.id, deck);
  await speichereDeck(deck);
  return deck;
}

// ---------- Ansicht: Bibliothek ----------

function zeigeBibliothek() {
  document.title = 'Lernkarten';
  const decks = [...S.decks.values()];
  const vorgaben = decks.filter((d) => d.quelle === 'katalog');
  const eigene = decks.filter((d) => d.quelle === 'eigen');

  const kachel = (d) => {
    const z = zahlen(d);
    const anstehend = z.faellig + z.neuHeute;
    return h('article', { class: 'kachel' },
      h('h3', {}, h('a', { href: `#/satz/${enc(d.id)}` }, d.titel)),
      d.beschreibung && h('p', { class: 'leise' }, d.beschreibung),
      h('p', { class: 'zahlen' },
        h('span', { class: 'marke faellig' }, `${z.faellig} fällig`),
        h('span', { class: 'marke neu' }, `${z.neu} neu`),
        h('span', { class: 'leise' }, `${z.gesamt} Karten`)),
      h('div', { class: 'aktionen' },
        anstehend
          ? verweis(`Lernen (${anstehend})`, `#/lernen/${enc(d.id)}`, 'primaer')
          : h('span', { class: 'leise' }, z.gesamt ? 'Für heute erledigt' : 'Noch keine Karten'),
        verweis('Öffnen', `#/satz/${enc(d.id)}`)));
  };

  zeige(
    h('div', { class: 'kopfzeile' },
      h('h1', {}, 'Kartensätze'),
      h('div', { class: 'aktionen' },
        knopf('Importieren', importDialog),
        knopf('Neuer Kartensatz', () => eigenschaftenDialog(null), 'primaer'))),
    vorgaben.length ? h('section', {},
      h('h2', {}, 'Vorgegebene Kartensätze'),
      h('div', { class: 'raster' }, vorgaben.map(kachel))) : null,
    h('section', {},
      h('h2', {}, 'Eigene Kartensätze'),
      eigene.length
        ? h('div', { class: 'raster' }, eigene.map(kachel))
        : h('p', { class: 'leer' }, 'Noch keine eigenen Kartensätze. Lege einen neuen an, importiere eine Datei (JSON, CSV, LaTeX) oder kopiere einen vorgegebenen Satz, um ihn zu bearbeiten.')),
    S.katalogFehler ? h('p', { class: 'leise klein' }, `Vorgegebene Kartensätze konnten nicht geladen werden (${S.katalogFehler}).`) : null,
  );
}

// ---------- Dialoge ----------

function eigenschaftenDialog(deck) {
  const titel = h('input', { type: 'text', value: deck?.titel || '', required: true, placeholder: 'z. B. Theoretische Informatik' });
  const beschreibung = h('textarea', { rows: 2, value: deck?.beschreibung || '' });
  const autor = h('input', { type: 'text', value: deck?.autor || '' });
  const form = h('form', { method: 'dialog' },
    feld('Titel', titel), feld('Beschreibung', beschreibung), feld('Autorin/Autor', autor));
  const sichern = async (zu) => {
    if (!titel.value.trim()) { titel.focus(); return; }
    const d = deck || { ...normalisiere({ karten: [] }), quelle: 'eigen' };
    Object.assign(d, { titel: titel.value.trim(), beschreibung: beschreibung.value.trim(), autor: autor.value.trim() });
    S.decks.set(d.id, d);
    await speichereDeck(d);
    zu();
    if (deck) route(); else location.hash = `#/satz/${enc(d.id)}`;
  };
  dialog(deck ? 'Eigenschaften' : 'Neuer Kartensatz', form, (zu) => [
    knopf('Abbrechen', zu), knopf('Speichern', () => sichern(zu), 'primaer')]);
  titel.focus();
}

function importDialog() {
  const datei = h('input', { type: 'file', accept: '.json,.csv,.tsv,.txt,.tex', multiple: true });
  const adresse = h('input', { type: 'url', placeholder: 'https://…/kartensatz.json' });
  const inhalt = h('div', {},
    feld('Datei', datei, 'JSON (dieses Format), CSV/TSV (Spalten: Frage; Antwort; Kapitel; Thema; Tags) oder LaTeX mit der Klasse „flashcards“.'),
    feld('oder Adresse eines Kartensatzes', adresse));
  const los = async (zu) => {
    const neu = [];
    try {
      for (const f of datei.files) {
        const deck = ausDatei(f.name, dekodiere(await f.arrayBuffer()));
        if (!/\.json$/i.test(f.name)) deck.id = `import-${dateiname(f.name)}`;
        const d = await uebernimm(deck);
        if (d) neu.push(d);
      }
      if (adresse.value.trim()) {
        const url = new URL(adresse.value.trim());
        const r = await fetch(url);
        if (!r.ok) throw new Error(`Adresse nicht abrufbar (${r.status}).`);
        const deck = ausDatei(url.pathname.split('/').pop() || 'kartensatz.json', await r.text());
        const d = await uebernimm(deck);
        if (d) neu.push(d);
      }
    } catch (err) {
      alert(`Import fehlgeschlagen: ${err.message || err}`);
      return;
    }
    zu();
    if (!neu.length) return;
    melde(neu.map((d) => `„${d.titel}“: ${d.karten.length} Karten`).join(' · '));
    if (neu.length === 1) location.hash = `#/satz/${enc(neu[0].id)}`; else route();
  };
  dialog('Kartensatz importieren', inhalt, (zu) => [knopf('Abbrechen', zu), knopf('Importieren', () => los(zu), 'primaer')]);
}

// ---------- Ansicht: Kartensatz ----------

function zeigeSatz(deck, kapitel) {
  document.title = `${deck.titel} – Lernkarten`;
  const eigen = deck.quelle === 'eigen';
  const f = fort(deck.id);
  const z = zahlen(deck, kapitel);
  const anstehend = z.faellig + z.neuHeute;
  const q = kapitel !== null ? `?kapitel=${enc(kapitel)}` : '';
  const kapitelName = (k) => k || 'Ohne Kapitel';

  const kopie = async () => {
    const d = normalisiere(structuredClone(exportform(deck)));
    d.id = neueId('satz');
    d.titel = `${deck.titel} (Kopie)`;
    d.quelle = 'eigen';
    if (deck._basis) {
      // relative Bildpfade des Originals in feste Adressen umschreiben
      const fest = (t) => t.replace(/(!\[[^\]]*\]\()(?!medien:|[a-z]+:|\/\/)([^)\s]+)/gi, (m, a, pfad) => a + new URL(pfad, deck._basis).href);
      for (const k of d.karten) { k.frage = fest(k.frage); k.antwort = fest(k.antwort); }
    }
    S.decks.set(d.id, d);
    S.fort.set(d.id, structuredClone(f));
    await speichereDeck(d);
    await speichereFort(d.id);
    location.hash = `#/satz/${enc(d.id)}`;
    melde('Kopie angelegt. Du kannst sie jetzt bearbeiten.');
  };
  const zuruecksetzen = async () => {
    if (!confirm(`Lernstand von „${deck.titel}“ wirklich zurücksetzen? Alle Karten gelten danach wieder als neu.`)) return;
    S.fort.delete(deck.id);
    await speicher.loesche(`fortschritt:${deck.id}`);
    route();
  };
  const entfernen = async () => {
    if (!confirm(`Kartensatz „${deck.titel}“ mit ${deck.karten.length} Karten und Lernstand endgültig löschen?`)) return;
    S.decks.delete(deck.id);
    S.fort.delete(deck.id);
    await speicher.loesche(`deck:${deck.id}`);
    await speicher.loesche(`fortschritt:${deck.id}`);
    location.hash = '#/';
  };

  const menue = h('details', { class: 'menue' },
    h('summary', { class: 'knopf' }, 'Mehr'),
    h('div', { class: 'menue-inhalt' },
      knopf('Als Datei exportieren', () => lade(`${dateiname(deck.titel)}.json`, exportform(deck))),
      knopf(eigen ? 'Kopie anlegen' : 'Kopieren und bearbeiten', kopie),
      eigen && knopf('Eigenschaften', () => eigenschaftenDialog(deck)),
      knopf('Lernstand zurücksetzen', zuruecksetzen),
      eigen && knopf('Kartensatz löschen', entfernen, 'gefahr')));

  const balken = h('div', { class: 'balken', role: 'img', 'aria-label': ['neu', 'lernen', 'jung', 'sicher'].map((s) => `${STATUSNAME[s]}: ${z[s]}`).join(', ') },
    ['sicher', 'jung', 'lernen', 'neu'].map((s) => z[s] ? h('span', { class: s, style: `flex-grow:${z[s]}` }) : null));
  const legende = h('p', { class: 'legende' },
    ['sicher', 'jung', 'lernen', 'neu'].map((s) => h('span', {}, h('i', { class: `punkt ${s}` }), `${STATUSNAME[s]} ${z[s]}`)));

  const kapitel_ = kapitelListe(deck);
  const chips = kapitel_.length > 1 ? h('nav', { class: 'chips', 'aria-label': 'Kapitel' },
    h('a', { href: `#/satz/${enc(deck.id)}`, class: kapitel === null ? 'chip aktiv' : 'chip' }, `Alle (${deck.karten.length})`),
    kapitel_.map(([k, n]) => h('a', { href: `#/satz/${enc(deck.id)}?kapitel=${enc(k)}`, class: kapitel === k ? 'chip aktiv' : 'chip' }, `${kapitelName(k)} (${n})`))) : null;

  // Kartenliste mit Suche
  const liste = h('div', { class: 'liste' });
  const karten = deck.karten.filter((k) => kapitel === null || k.kapitel === kapitel);
  const zeile = (k) => {
    const koerper = h('div', { class: 'zeile-inhalt' });
    return h('details', {
      class: 'zeile',
      ontoggle: (e) => {
        if (!e.target.open || koerper.childElementCount) return;
        const vorn = h('div', { class: 'inhalt' });
        const hinten = h('div', { class: 'inhalt' });
        koerper.append(vorn, h('hr'), hinten,
          k.tags.length ? h('p', { class: 'leise klein' }, k.tags.map((t) => `#${t}`).join(' ')) : null,
          eigen && h('div', { class: 'aktionen' }, verweis('Bearbeiten', `#/karte/${enc(deck.id)}/${enc(k.id)}`)));
        setze(vorn, k.frage, deck);
        setze(hinten, k.antwort || '*(keine Antwort hinterlegt)*', deck);
      },
    },
    h('summary', {},
      h('i', { class: `punkt ${status(f.karten[k.id])}`, title: STATUSNAME[status(f.karten[k.id])] }),
      h('span', { class: 'zeile-frage' }, kurztext(k.frage)),
      k.thema && h('span', { class: 'leise klein zeile-thema' }, k.thema)),
    koerper);
  };
  const fuelle = (suche) => {
    const s = suche.trim().toLowerCase();
    const treffer = s ? karten.filter((k) => `${k.frage}\n${k.antwort}\n${k.thema}\n${k.tags.join(' ')}`.toLowerCase().includes(s)) : karten;
    liste.replaceChildren(...(treffer.length ? treffer.map(zeile) : [h('p', { class: 'leer' }, karten.length ? 'Keine Karte passt zur Suche.' : 'Dieser Kartensatz enthält noch keine Karten.')]));
  };
  fuelle('');

  zeige(
    h('p', {}, h('a', { href: '#/', class: 'zurueck' }, '← Kartensätze')),
    h('div', { class: 'kopfzeile' },
      h('div', {},
        h('h1', {}, deck.titel),
        h('p', { class: 'leise' },
          [deck.beschreibung, deck.autor && `von ${deck.autor}`, eigen ? 'Eigener Kartensatz' : 'Vorgegebener Kartensatz'].filter(Boolean).join(' · ')))),
    chips,
    balken, legende,
    h('div', { class: 'aktionen' },
      anstehend
        ? verweis(`Lernen (${z.faellig} fällig, ${z.neuHeute} neu)`, `#/lernen/${enc(deck.id)}${q}`, 'primaer')
        : h('span', { class: 'leise' }, z.gesamt ? 'Für heute erledigt.' : ''),
      z.gesamt ? verweis('Frei üben', `#/lernen/${enc(deck.id)}${q ? `${q}&` : '?'}frei=1`) : null,
      eigen && verweis('Karte hinzufügen', `#/karte/${enc(deck.id)}/neu${q}`),
      menue),
    h('div', { class: 'kopfzeile' },
      h('h2', {}, `Karten (${karten.length})`),
      karten.length > 5 ? h('input', { type: 'search', class: 'suche', placeholder: 'Karten durchsuchen', 'aria-label': 'Karten durchsuchen', oninput: (e) => fuelle(e.target.value) }) : null),
    liste,
  );
}

// ---------- Ansicht: Lernen ----------

function zeigeLernen(deck, kapitel, frei) {
  document.title = `Lernen: ${deck.titel}`;
  const f = fort(deck.id);
  const zurueck = `#/satz/${enc(deck.id)}${kapitel !== null ? `?kapitel=${enc(kapitel)}` : ''}`;
  const karten = deck.karten.filter((k) => kapitel === null || k.kapitel === kapitel);
  const jetzt = Date.now();
  const offeneNeue = karten.filter((k) => !f.karten[k.id]);

  let schlange;
  if (frei) schlange = mische([...karten]);
  else {
    const faellig = karten.filter((k) => istFaellig(f.karten[k.id], jetzt)).sort((a, b) => f.karten[a.id].f - f.karten[b.id].f);
    schlange = [...faellig, ...offeneNeue.slice(0, Math.max(0, S.einst.neuProTag - f.neu))];
  }

  let erledigt = 0;
  let aufgedeckt = false;
  const bilanz = { 1: 0, 2: 0, 3: 0, 4: 0 };

  const werte = (note) => {
    const k = schlange.shift();
    bilanz[note]++;
    let wieder = null;
    if (frei) { if (note === 1) wieder = 3; }
    else {
      const alt = f.karten[k.id];
      const z = bewerte(alt, note);
      f.karten[k.id] = z;
      if (!alt) f.neu++;
      speichereFort(deck.id);
      if (z.i < 1) wieder = note === 1 ? 3 : 6;
    }
    if (wieder === null) erledigt++;
    else schlange.splice(Math.min(schlange.length, wieder), 0, k);
    aufgedeckt = false;
    zeichne();
  };

  const tasten = (e) => {
    if (e.target.closest?.('input, textarea, select, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!schlange.length || e.repeat) return;
    if (e.target.closest?.('button, a, summary') && (e.key === ' ' || e.key === 'Enter')) return;
    if (!aufgedeckt && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); aufgedeckt = true; zeichne(); }
    else if (aufgedeckt && frei && (e.key === '1' || e.key === '2')) werte(e.key === '1' ? 1 : 3);
    else if (aufgedeckt && !frei && '1234'.includes(e.key) && e.key.length === 1) werte(Number(e.key));
    else if (aufgedeckt && !frei && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); werte(3); }
  };
  document.addEventListener('keydown', tasten);
  S.aufraeumen = () => document.removeEventListener('keydown', tasten);

  const kopf = () => h('div', { class: 'lernkopf' },
    h('a', { href: zurueck, class: 'zurueck' }, `← ${deck.titel}`),
    h('span', { class: 'leise' }, frei ? 'Freies Üben (ohne Einfluss auf den Lernstand)' : null));

  function fertig() {
    const gesamt = bilanz[1] + bilanz[2] + bilanz[3] + bilanz[4];
    const mehr = !frei && offeneNeue.length > 0 && karten.some((k) => !f.karten[k.id]);
    zeige(kopf(), h('div', { class: 'abschluss' },
      h('h1', {}, gesamt ? 'Geschafft!' : 'Für heute ist nichts fällig'),
      gesamt
        ? h('p', {}, `${erledigt} Karten bearbeitet, ${gesamt} Bewertungen` + (frei ? `: ${bilanz[3]}× gewusst, ${bilanz[1]}× nochmal.` : `: ${NOTEN.map((n) => `${bilanz[n.note]}× ${n.name}`).join(', ')}.`))
        : h('p', { class: 'leise' }, karten.length ? 'Alle fälligen Karten sind wiederholt und das Tagespensum neuer Karten ist erreicht.' : 'Hier gibt es noch keine Karten.'),
      h('div', { class: 'aktionen mitte' },
        verweis('Zum Kartensatz', zurueck, 'primaer'),
        (!frei && karten.length) ? verweis('Frei üben', `#/lernen/${enc(deck.id)}?frei=1${kapitel !== null ? `&kapitel=${enc(kapitel)}` : ''}`) : null,
        mehr ? knopf('10 weitere neue Karten', () => { f.neu = Math.max(0, S.einst.neuProTag - 10); speichereFort(deck.id); route(); }) : null)));
  }

  function zeichne() {
    if (!schlange.length) return fertig();
    const k = schlange[0];
    const zustand = f.karten[k.id];
    const vorn = h('div', { class: 'inhalt' });
    const hinten = h('div', { class: 'inhalt' });
    const anteil = erledigt / (erledigt + schlange.length);

    const unten = aufgedeckt
      ? h('div', { class: 'noten' }, frei
        ? [h('button', { type: 'button', class: 'note n1', onclick: () => werte(1) }, 'Nochmal', h('small', {}, 'Taste 1')),
          h('button', { type: 'button', class: 'note n3', onclick: () => werte(3) }, 'Gewusst', h('small', {}, 'Taste 2'))]
        : NOTEN.map((n) => h('button', { type: 'button', class: `note n${n.note}`, onclick: () => werte(n.note), title: `Taste ${n.note}` },
          n.name, h('small', {}, vorschau(zustand, n.note)))))
      : h('div', { class: 'noten' }, h('button', { type: 'button', class: 'knopf primaer gross', onclick: () => { aufgedeckt = true; zeichne(); } }, 'Antwort zeigen'));

    zeige(
      kopf(),
      h('div', { class: 'fortschritt', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(anteil * 100) },
        h('span', { style: `width:${anteil * 100}%` })),
      h('p', { class: 'leise klein lernzeile' },
        h('span', {}, [k.kapitel, k.thema, ...k.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ')),
        h('span', {}, `noch ${schlange.length}`)),
      h('article', { class: 'karte' },
        h('div', { class: 'seite' }, h('span', { class: 'seitenname' }, 'Frage'), vorn),
        aufgedeckt ? h('div', { class: 'seite antwort' }, h('span', { class: 'seitenname' }, 'Antwort'), hinten) : null),
      unten,
      h('p', { class: 'leise klein mitte' },
        aufgedeckt
          ? (frei ? 'Tasten 1 und 2' : 'Tasten 1–4, Leertaste = Gut')
          : 'Leertaste deckt die Antwort auf',
        deck.quelle === 'eigen' ? [' · ', h('a', { href: `#/karte/${enc(deck.id)}/${enc(k.id)}` }, 'Karte bearbeiten')] : null),
    );
    setze(vorn, k.frage, deck);
    if (aufgedeckt) setze(hinten, k.antwort || '*(keine Antwort hinterlegt)*', deck);
  }

  zeichne();
}

// ---------- Ansicht: Karte bearbeiten ----------

async function bildAlsDataUrl(datei) {
  const lies = (blob) => new Promise((ok, fehler) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => fehler(r.error);
    r.readAsDataURL(blob);
  });
  if (/svg|gif/.test(datei.type)) {
    if (datei.size > 1024 * 1024) throw new Error('SVG- und GIF-Dateien dürfen höchstens 1 MB groß sein.');
    return lies(datei);
  }
  const bild = await createImageBitmap(datei);
  const faktor = Math.min(1, 1400 / Math.max(bild.width, bild.height));
  const flaeche = h('canvas', { width: Math.round(bild.width * faktor), height: Math.round(bild.height * faktor) });
  flaeche.getContext('2d').drawImage(bild, 0, 0, flaeche.width, flaeche.height);
  const blob = await new Promise((ok) => flaeche.toBlob(ok, 'image/webp', 0.85));
  return lies(blob);
}

function zeigeKarte(deck, kartenId, kapitelVorgabe, vorlage) {
  const neu = kartenId === 'neu';
  const karte = neu ? null : deck.karten.find((k) => k.id === kartenId);
  if (!neu && !karte) return zeigeFehlt();
  document.title = `${neu ? 'Neue Karte' : 'Karte bearbeiten'} – ${deck.titel}`;
  const zurueck = `#/satz/${enc(deck.id)}`;
  const start = karte || { kapitel: vorlage?.kapitel ?? kapitelVorgabe ?? '', thema: vorlage?.thema ?? '', tags: [], frage: '', antwort: '' };

  const werte = (schluessel) => [...new Set(deck.karten.map((k) => k[schluessel]).filter(Boolean))];
  const vorschlaege = (id, liste) => h('datalist', { id }, liste.map((v) => h('option', { value: v })));
  const kapitel = h('input', { type: 'text', value: start.kapitel, list: 'dl-kapitel', placeholder: 'z. B. 4 Rationale Sprachen' });
  const thema = h('input', { type: 'text', value: start.thema, list: 'dl-thema', placeholder: 'z. B. Endliche Automaten' });
  const tags = h('input', { type: 'text', value: start.tags.join(', '), placeholder: 'durch Komma getrennt' });
  const frage = h('textarea', { rows: 6, value: start.frage, required: true });
  const antwort = h('textarea', { rows: 9, value: start.antwort });
  const vFrage = h('div', { class: 'inhalt vorschau' });
  const vAntwort = h('div', { class: 'inhalt vorschau' });

  let warte;
  const zeichne = () => {
    clearTimeout(warte);
    warte = setTimeout(() => {
      setze(vFrage, frage.value || '*Vorschau der Frage*', deck);
      setze(vAntwort, antwort.value || '*Vorschau der Antwort*', deck);
    }, 200);
  };
  frage.addEventListener('input', zeichne);
  antwort.addEventListener('input', zeichne);

  let ziel = frage;
  frage.addEventListener('focus', () => { ziel = frage; });
  antwort.addEventListener('focus', () => { ziel = antwort; });
  const fuegeEin = (text) => {
    ziel.setRangeText(text, ziel.selectionStart, ziel.selectionEnd, 'end');
    ziel.focus();
    zeichne();
  };
  const bildwahl = h('input', {
    type: 'file', accept: 'image/*', hidden: true,
    onchange: async (e) => {
      const datei = e.target.files[0];
      e.target.value = '';
      if (!datei) return;
      try {
        const url = await bildAlsDataUrl(datei);
        let name = dateiname(datei.name.replace(/\.[^.]+$/, ''));
        while (deck.medien[name]) name += '-2';
        deck.medien[name] = url;
        fuegeEin(`\n\n![${datei.name.replace(/\.[^.]+$/, '')}](medien:${name})\n\n`);
      } catch (err) {
        alert(`Das Bild konnte nicht eingefügt werden: ${err.message || err}`);
      }
    },
  });
  const leiste = h('div', { class: 'aktionen werkzeug' },
    knopf('Bild', () => bildwahl.click()),
    knopf('Formel', () => fuegeEin('$a^2 + b^2 = c^2$')),
    knopf('Code', () => fuegeEin('\n```python\nprint("Hallo")\n```\n')),
    knopf('Diagramm', () => fuegeEin('\n```mermaid\nflowchart LR\n  A --> B\n```\n')),
    bildwahl,
    h('span', { class: 'leise klein' }, 'Markdown · Formeln mit $…$ oder $$…$$ · wird an der Schreibmarke eingefügt'));

  const sichern = async (weiter) => {
    if (!frage.value.trim()) { frage.focus(); melde('Die Frage darf nicht leer sein.'); return; }
    const daten = {
      kapitel: kapitel.value.trim(),
      thema: thema.value.trim(),
      tags: tags.value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean),
      frage: frage.value.trim(),
      antwort: antwort.value.trim(),
    };
    if (karte) Object.assign(karte, daten);
    else deck.karten.push({ id: neueId('k'), ...daten });
    await speichereDeck(deck);
    if (weiter) { melde('Karte gespeichert.'); zeigeKarte(deck, 'neu', null, daten); } else location.hash = zurueck;
  };
  const entfernen = async () => {
    if (!confirm('Diese Karte endgültig löschen?')) return;
    deck.karten = deck.karten.filter((k) => k !== karte);
    delete fort(deck.id).karten[karte.id];
    await speichereDeck(deck);
    await speichereFort(deck.id);
    location.hash = zurueck;
  };

  zeige(
    h('p', {}, h('a', { href: zurueck, class: 'zurueck' }, `← ${deck.titel}`)),
    h('h1', {}, neu ? 'Neue Karte' : 'Karte bearbeiten'),
    h('form', { class: 'editor', onsubmit: (e) => { e.preventDefault(); sichern(false); } },
      vorschlaege('dl-kapitel', werte('kapitel')), vorschlaege('dl-thema', werte('thema')),
      h('div', { class: 'dreispaltig' }, feld('Kapitel', kapitel), feld('Thema', thema), feld('Schlagworte', tags)),
      leiste,
      h('div', { class: 'zweispaltig' }, feld('Frage', frage), h('div', { class: 'feld' }, h('span', { class: 'feld-name' }, 'Vorschau'), vFrage)),
      h('div', { class: 'zweispaltig' }, feld('Antwort', antwort), h('div', { class: 'feld' }, h('span', { class: 'feld-name' }, 'Vorschau'), vAntwort)),
      h('div', { class: 'aktionen' },
        h('button', { type: 'submit', class: 'knopf primaer' }, 'Speichern'),
        neu && knopf('Speichern und nächste Karte', () => sichern(true)),
        verweis('Abbrechen', zurueck),
        !neu && knopf('Karte löschen', entfernen, 'gefahr'))),
  );
  zeichne();
  (neu ? frage : antwort).focus();
}

// ---------- Ansicht: Einstellungen ----------

function zeigeEinstellungen() {
  document.title = 'Einstellungen – Lernkarten';
  const neuProTag = h('input', {
    type: 'number', min: 0, max: 500, value: S.einst.neuProTag,
    onchange: async (e) => {
      S.einst.neuProTag = Math.max(0, Math.min(500, Number(e.target.value) || 0));
      await speicher.schreibe('einstellungen', S.einst);
      melde('Gespeichert.');
    },
  });
  const sichern = () => lade(`lernkarten-sicherung-${heute()}.json`, {
    format: 'lernkarten-sicherung/1',
    erstellt: new Date().toISOString(),
    einstellungen: S.einst,
    kartensaetze: [...S.decks.values()].filter((d) => d.quelle === 'eigen').map(exportform),
    fortschritt: Object.fromEntries(S.fort),
  });
  const einspielen = h('input', {
    type: 'file', accept: '.json', hidden: true,
    onchange: async (e) => {
      try {
        const daten = JSON.parse(await e.target.files[0].text());
        if (daten.format !== 'lernkarten-sicherung/1') throw new Error('Das ist keine Sicherungsdatei dieser Anwendung.');
        if (!confirm('Sicherung einspielen? Gleichnamige eigene Kartensätze und deren Lernstand werden überschrieben.')) return;
        for (const roh of daten.kartensaetze || []) {
          const d = { ...normalisiere(roh), quelle: 'eigen' };
          if (S.decks.get(d.id)?.quelle === 'katalog') continue;
          S.decks.set(d.id, d);
          await speichereDeck(d);
        }
        for (const [id, f] of Object.entries(daten.fortschritt || {})) {
          if (!f || typeof f.karten !== 'object') continue;
          S.fort.set(id, f);
          await speichereFort(id);
        }
        if (daten.einstellungen?.neuProTag >= 0) {
          S.einst.neuProTag = Number(daten.einstellungen.neuProTag);
          await speicher.schreibe('einstellungen', S.einst);
        }
        melde('Sicherung eingespielt.');
        route();
      } catch (err) {
        alert(`Einspielen fehlgeschlagen: ${err.message || err}`);
      }
    },
  });

  zeige(
    h('p', {}, h('a', { href: '#/', class: 'zurueck' }, '← Kartensätze')),
    h('h1', {}, 'Einstellungen'),
    h('section', { class: 'block' },
      h('h2', {}, 'Lernen'),
      feld('Neue Karten pro Tag und Kartensatz', neuProTag, 'Fällige Wiederholungen werden immer vollständig vorgelegt.')),
    h('section', { class: 'block' },
      h('h2', {}, 'Sicherung'),
      h('p', { class: 'leise' }, 'Eigene Kartensätze und der Lernstand liegen ausschließlich in diesem Browser auf diesem Gerät. Eine Sicherungsdatei schützt vor Verlust und überträgt alles auf ein anderes Gerät.'),
      h('div', { class: 'aktionen' }, knopf('Sicherung herunterladen', sichern), knopf('Sicherung einspielen', () => einspielen.click()), einspielen)),
  );
}

function zeigeFehlt() {
  zeige(h('div', { class: 'abschluss' },
    h('h1', {}, 'Nicht gefunden'),
    h('p', { class: 'leise' }, 'Diesen Kartensatz oder diese Karte gibt es in diesem Browser nicht.'),
    h('div', { class: 'aktionen mitte' }, verweis('Zu den Kartensätzen', '#/', 'primaer'))));
}

// ---------- Wegweiser ----------

function route() {
  S.aufraeumen?.();
  S.aufraeumen = null;
  const [pfad, abfrage = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const teile = pfad.split('/').filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(abfrage);
  const kapitel = q.has('kapitel') ? q.get('kapitel') : null;
  const deck = teile[1] ? S.decks.get(teile[1]) : null;
  window.scrollTo(0, 0);

  if (!teile.length) return zeigeBibliothek();
  if (teile[0] === 'einstellungen') return zeigeEinstellungen();
  if (!deck) return zeigeFehlt();
  if (teile[0] === 'satz') return zeigeSatz(deck, kapitel);
  if (teile[0] === 'lernen') return zeigeLernen(deck, kapitel, q.has('frei'));
  if (teile[0] === 'karte' && deck.quelle === 'eigen' && teile[2]) return zeigeKarte(deck, teile[2], kapitel);
  return zeigeFehlt();
}

window.addEventListener('hashchange', route);
document.addEventListener('click', (e) => {
  // offene Menüs schließen, wenn daneben geklickt wird
  for (const m of document.querySelectorAll('details.menue[open]')) if (!m.contains(e.target) || e.target.closest('.menue-inhalt')) m.open = false;
});

try {
  await ladeAlles();
  route();
} catch (err) {
  console.error(err);
  zeige(h('div', { class: 'abschluss' },
    h('h1', {}, 'Die Anwendung konnte nicht starten'),
    h('p', { class: 'leise' }, `Der lokale Speicher des Browsers ist nicht erreichbar (${err.message || err}). Im privaten Modus mancher Browser ist er gesperrt.`)));
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

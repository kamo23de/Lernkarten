// Kleiner Schlüssel-Wert-Speicher auf IndexedDB. Alles bleibt lokal im Browser.

const DB = 'lernkarten';
const STORE = 'kv';
let offen;

function db() {
  if (!offen) {
    offen = new Promise((ok, fehler) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fehler(r.error);
    });
  }
  return offen;
}

async function tx(modus, fn) {
  const d = await db();
  return new Promise((ok, fehler) => {
    const t = d.transaction(STORE, modus);
    const ergebnis = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(ergebnis());
    t.onerror = () => fehler(t.error);
    t.onabort = () => fehler(t.error);
  });
}

export const lies = (k) => tx('readonly', (s) => { const r = s.get(k); return () => r.result; });
export const schreibe = (k, v) => tx('readwrite', (s) => { s.put(v, k); return () => undefined; });
export const loesche = (k) => tx('readwrite', (s) => { s.delete(k); return () => undefined; });

// Alle Einträge, deren Schlüssel mit dem Präfix beginnt: [[schlüssel, wert], …]
export function alle(praefix) {
  const bereich = IDBKeyRange.bound(praefix, praefix + '￿');
  return tx('readonly', (s) => {
    const k = s.getAllKeys(bereich);
    const v = s.getAll(bereich);
    return () => k.result.map((schluessel, i) => [schluessel, v.result[i]]);
  });
}

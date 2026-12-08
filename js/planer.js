// Wiederholungsplaner (Spaced Repetition, angelehnt an SM-2).
// Zustand einer Karte: { i: Intervall in Tagen (0 = Lernphase), e: Leichtigkeit,
//   n: Anzahl Bewertungen, l: Anzahl Aussetzer, f: fällig ab (ms), z: zuletzt bewertet (ms) }
// Eine Karte ohne Zustand ist neu.

export const NOTEN = [
  { note: 1, name: 'Nochmal' },
  { note: 2, name: 'Schwer' },
  { note: 3, name: 'Gut' },
  { note: 4, name: 'Leicht' },
];

const MAX_INTERVALL = 365;
const MIN_LEICHTIGKEIT = 1.3;

function inTagen(jetzt, tage) {
  const d = new Date(jetzt);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + tage);
  return d.getTime();
}

export function bewerte(zustand, note, jetzt = Date.now()) {
  const z = zustand ? { ...zustand } : { i: 0, e: 2.5, n: 0, l: 0, f: 0 };
  let minuten = null;

  if (z.i < 1) {
    // Lernphase: neue Karte oder nach einem Aussetzer
    if (note === 1) minuten = 1;
    else if (note === 2) minuten = 6;
    else if (note === 3) z.i = 1;
    else z.i = 4;
  } else if (note === 1) {
    z.l += 1;
    z.e = Math.max(MIN_LEICHTIGKEIT, z.e - 0.2);
    z.i = 0;
    minuten = 10;
  } else if (note === 2) {
    z.e = Math.max(MIN_LEICHTIGKEIT, z.e - 0.15);
    z.i = Math.max(z.i + 1, Math.round(z.i * 1.2));
  } else if (note === 3) {
    z.i = Math.max(z.i + 1, Math.round(z.i * z.e));
  } else {
    z.e += 0.15;
    z.i = Math.max(z.i + 1, Math.round(z.i * z.e * 1.3));
  }

  z.i = Math.min(z.i, MAX_INTERVALL);
  z.e = Math.round(z.e * 100) / 100;
  z.n += 1;
  z.z = jetzt;
  z.f = minuten !== null ? jetzt + minuten * 60000 : inTagen(jetzt, z.i);
  return z;
}

export function istFaellig(zustand, jetzt = Date.now()) {
  if (!zustand) return false;
  return zustand.i < 1 || zustand.f <= jetzt;
}

// 'neu' | 'lernen' | 'jung' | 'sicher'
export function status(zustand) {
  if (!zustand) return 'neu';
  if (zustand.i < 1) return 'lernen';
  return zustand.i < 21 ? 'jung' : 'sicher';
}

// Kurztext für die Schaltflächen: Wann käme die Karte bei dieser Note wieder?
export function vorschau(zustand, note, jetzt = Date.now()) {
  const z = bewerte(zustand, note, jetzt);
  if (z.i < 1) return `${Math.round((z.f - jetzt) / 60000)} Min.`;
  if (z.i < 30) return z.i === 1 ? '1 Tag' : `${z.i} Tage`;
  if (z.i < 365) return `${Math.round(z.i / 30.4)} Mon.`;
  return '1 Jahr';
}

export function heute(jetzt = Date.now()) {
  const d = new Date(jetzt);
  const zwei = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

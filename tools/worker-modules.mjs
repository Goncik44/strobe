// Rozwiązanie importów względnych (ESM) w worker/index.js — Worker i Pages muszą używać tych samych plików.
import fs from 'node:fs';
import path from 'node:path';

/** Zwraca listę modułów w kolejności bez zależności. */
export function moduleOrder(entry) {
  const seen = new Set();
  const order = [];
  const visit = (file) => {
    const abs = path.resolve(file);
    if (seen.has(abs)) return;
    seen.add(abs);
    const src = fs.readFileSync(abs, 'utf8');
    for (const m of src.matchAll(/^\s*import\s+(?:[^'"]*from\s*)?['"](\.[^'"]+)['"]/gm)) {
      visit(path.resolve(path.dirname(abs), m[1]));
    }
    order.push(abs);
  };
  visit(entry);
  return order;
}

/** Kod modułów jako jeden plik _worker.js (każdy moduł oddzielony komentarzem). */
export function bundleForPages(entry) {
  const files = moduleOrder(entry);
  const entryFile = files[files.length - 1];
  const parts = files.map((file) => {
    let src = fs.readFileSync(file, 'utf8');
    // importy względne znikają: moduły są już w tym samym pliku
    src = src.replace(/^\s*import\s+(?:[^'"]*from\s*)?['"]\.[^'"]+['"];?[ \t]*\r?\n/gm, '');
    if (file !== entryFile) {
      // eksporty modułów pomocniczych nie mogą wyciekać do _worker.js — Pages traktuje
      // każdy eksport jak handler („Incorrect type for map entry”)
      src = src.replace(/^export\s+(async\s+function|function|const|let|class)\s/gm, '$1 ');
    }
    return `// ---- ${path.basename(file)} ----\n${src}`;
  });
  return parts.join('\n');
}

/** Liczba importów względnych w pliku (do weryfikacji po kopiowaniu). */
export function relativeImports(file) {
  return [...fs.readFileSync(file, 'utf8').matchAll(/from\s*['"](\.\.?\/[^'"]+)['"]/g)].length;
}

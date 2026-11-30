// Samokontrola: node tools/check-hover.mjs — najechanie myszą (także `.sel` ustawiane przez najechanie)
// nie może zmieniać rozmiaru ani położenia elementu, bo wtedy układ przeskakuje i miga.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const LAYOUT = /(^|;)\s*(letter-spacing|padding(-\w+)?|margin(-\w+)?|width|height|min-\w+|max-\w+|font(-size|-weight)?|gap|border(-\w+)?-width|transform|translate|top|left|right|bottom)\s*:/;
const bad = [];
for (const file of ['src/ui/style.css', 'src/ui/look.css']) {
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = selector.trim();
    // pseudo-elementy to ozdoby (smuga, kreska) — ich ruch niczego nie przesuwa
    const hovered = sel.split(',').filter((s) => s.includes(':hover') && !/::(before|after|-webkit)/.test(s) && !/:hover[^ ]*\s+(svg|path|i|u)\b/.test(s));
    if (!hovered.length) continue;
    for (const decl of body.split(';')) {
      // `letter-spacing: normal` też jest zmianą (to ono zwężało PONÓW); wolno tylko wyłączyć przesunięcie
      if (LAYOUT.test(';' + decl) && !/^\s*(transform|translate)\s*:\s*none/.test(decl)) bad.push(`${file}: ${hovered[0].trim()} { ${decl.trim()} }`);
    }
  }
}
assert.deepEqual(bad, [], `hover zmienia układ:\n${bad.join('\n')}`);
console.log('hover: OK');

// Samokontrola: node tools/check-viewport.mjs — rozciąganie ekranu na iOS włącza się tylko przy czarnym pasie.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { needsStretch } = await import('../src/core/viewport.ts'); // Node sam usuwa typy

assert.equal(needsStretch(true, [402, 812], [402, 874], 62), 874); // iPhone 17 Pro z czarnym pasem
assert.equal(needsStretch(true, [402, 874], [402, 874], 62), 0); // pełny ekran
assert.equal(needsStretch(true, [402, 812], [402, 874], 0), 0); // nieprzezroczysty pasek stanu: okno zaczyna się pod nim
assert.equal(needsStretch(false, [402, 700], [402, 874], 62), 0); // zwykłe Safari
assert.equal(needsStretch(true, [874, 340], [402, 874], 62), 0); // poziomo
console.log('viewport: OK');

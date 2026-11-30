// Samokontrola: node tools/check-screen.cjs — rozdzielczości okna na PC.
const assert = require('node:assert/strict');
const { sizesFor, merge } = require('../../apps/desktop/screen.js');

assert.deepEqual(sizesFor(1920, 1080), ['1280x720', '1366x768', '1600x900']);
assert.deepEqual(sizesFor(2560, 1440), ['1280x720', '1366x768', '1600x900', '1920x1080']);
assert.deepEqual(sizesFor(1024, 600), ['1280x720']); // malutki ekran: zawsze coś do wyboru
const sizes = sizesFor(1920, 1080);
const start = merge({ fullscreen: true, size: '' }, null, sizes);
assert.deepEqual(start, { fullscreen: true, size: '1600x900' }); // pierwsze uruchomienie
assert.deepEqual(merge(start, { size: '1280x720', fullscreen: false }, sizes), { fullscreen: false, size: '1280x720' });
assert.deepEqual(merge(start, { size: '9999x9999', fullscreen: 'nie' }, sizes), start); // śmieci ignorowane
assert.equal(merge({ fullscreen: false, size: '2560x1440' }, {}, sizes).size, '1600x900'); // inny, mniejszy monitor
console.log('ekran: OK');

// Przegląd układu na telefonie: wkleja się w stronę gry (konsola) i wywołuje `await phoneAudit()`.
// Zwraca elementy wystające poza ekran i teksty ściśnięte do kilku znaków, ekran po ekranie.
window.phoneAudit = async function phoneAudit() {
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const fin = () => document.getAnimations().forEach((a) => { try { if (a.effect.getTiming().iterations !== Infinity) a.finish(); } catch {} });
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : ''}`;
  const scrollsX = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth + 1 && p.getBoundingClientRect().right <= innerWidth + 1) return true; } return false; };
  const check = (root) => {
    const out = [];
    for (const e of document.querySelectorAll(`${root} *`)) {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      if (!r.width || !r.height || s.visibility === 'hidden' || +s.opacity === 0 || e.closest('svg') !== null && e.tagName !== 'svg') continue;
      if ((r.right > innerWidth + 1.5 || r.left < -1.5) && !scrollsX(e) && !e.closest('.soczewka, canvas, .mart')) out.push(`wystaje: ${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`);
      const text = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
      if (text.length > 5 && s.textOverflow === 'ellipsis' && e.clientWidth < 90 && e.scrollWidth > e.clientWidth) out.push(`ściśnięte: ${name(e)} „${text.slice(0, 20)}” ${e.clientWidth}px`);
    }
    return [...new Set(out)].slice(0, 12);
  };
  const res = { size: `${innerWidth}x${innerHeight}` };
  const step = async (key, root, extra) => { fin(); await w(250); fin(); res[key] = check(root); if (extra) Object.assign(res, extra()); };
  window.__go('menu'); await w(900); await step('menu', '#menu');
  window.__go('select'); await w(1200); await step('lista', '#select');
  document.querySelectorAll('#songs .song')[0].click(); await w(900); await step('panel', '#select');
  // zmiana trudności nie może ruszać panelu ani strony
  const pos = () => ['#detail', '#go', '.diffs', '#select', '#songs'].map((q) => { const e = document.querySelector(q); const r = e.getBoundingClientRect(); return `${Math.round(r.top)}:${Math.round(r.height)}:${e.scrollTop}`; }).join(' ');
  const jumps = [];
  let before = pos();
  for (const i of [5, 0, 4, 2]) { document.querySelectorAll('.diff')[i].click(); await w(60); const mid = pos(); fin(); await w(700); fin(); const after = pos(); if (after !== before || mid !== before) jumps.push({ diff: i, before, mid, after }); before = after; }
  res.skoki = jumps.slice(0, 3);
  document.querySelector('#mods')?.click(); await w(600); await step('mody', '.ask'); document.querySelector('.ask [data-a="no"]')?.click(); await w(500);
  window.__go('settings'); await w(900);
  for (let i = 0; i < document.querySelectorAll('#settings .tab').length; i++) { const t = document.querySelectorAll('#settings .tab')[i]; if (!t.offsetWidth) continue; t.click(); await w(500); await step('ustawienia' + i, '#settings'); }
  window.__go('select'); await w(900); document.querySelectorAll('#songs .song')[0].click(); await w(600); document.querySelector('#go').click(); await w(5500); await step('gra', '#hud');
  document.querySelector('#hpause').click(); await w(900); await step('pauza', '#pause');
  [...document.querySelectorAll('#pause .navbtn')][0].click(); for (let i = 0; i < 90 && !document.querySelector('#results.on'); i++) await w(1000);
  await w(1500);
  if (document.querySelector('#results.on')) {
    document.querySelector('#results h2').textContent = 'V26044GC0000DBF2ESVOG65AAAA1234567890BCDEF';
    const lbl = document.querySelector('#results .res .label'); lbl.textContent = 'PSYCHO · KLASYCZNA · FURIA · LOSOWO · BEZ PRZYTRZYMAŃ · LUSTRO';
    await step('wynik', '#results', () => ({ wynikSzer: `${document.querySelector('#results').scrollWidth}/${innerWidth}` }));
    document.querySelector('#rp').click(); await w(6000); await step('powtorka', '#hud');
  } else res.wynik = 'brak ekranu wyniku';
  return res;
};

// Napisy w grze nie mogą na siebie wchodzić: ustawia najgorszy przypadek (combo, nagroda, ocena, punkty) i mierzy.
window.hudOverlaps = function hudOverlaps() {
  const hud = document.querySelector('.hud');
  document.querySelector('#hcn').textContent = '128';
  document.querySelector('#hcl').textContent = 'COMBO';
  document.querySelector('#hcombo').dataset.tier = '4';
  const j = document.querySelector('#hj'); j.className = 'judge great'; j.textContent = 'PERFECT';
  document.querySelector('#he').textContent = 'LATE';
  document.querySelector('#hscore').textContent = '12 345 678';
  hud.querySelectorAll('.reward, .gain').forEach((n) => n.remove());
  hud.insertAdjacentHTML('beforeend', '<div class="reward fire"><i class="rays"></i><i class="ring"></i><b>100</b><span>UNSTOPPABLE</span><em>×5</em></div><div class="gain">+125 000</div>');
  document.getAnimations().forEach((a) => { try { if (a.effect.getTiming().iterations !== Infinity) { a.pause(); a.currentTime = a.effect.target?.closest?.('.reward, .gain') ? 600 : a.effect.getComputedTiming().endTime; } } catch {} });
  j.getAnimations().forEach((a) => a.cancel());
  const items = ['.songtag', '.scoreblock', '.gain', '#hcombo', '.reward b', '.reward span', '.reward em', '.judge', '.early', '.pausebtn', '.ebar', '.rp-badge', '.rp-lanes', '.health']
    .map((q) => { const e = hud.querySelector(q); if (!e || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { q, r } : null; }).filter(Boolean);
  const bad = [];
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
    const A = items[a].r, B = items[b].r;
    const x = Math.min(A.right, B.right) - Math.max(A.left, B.left), y = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
    if (x > 3 && y > 3) bad.push(`${items[a].q} / ${items[b].q} ${Math.round(x)}x${Math.round(y)}`);
  }
  const outside = items.filter(({ r }) => r.left < -2 || r.right > innerWidth + 2).map((i) => i.q);
  return { size: `${innerWidth}x${innerHeight}`, nachodzi: bad, wystaje: outside };
};

// Menu na wielu telefonach naraz: każdy rozmiar w osobnej ramce. `await menuSizes([[375,667], …])`.
window.menuSizes = async function menuSizes(sizes) {
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = [];
  for (const [W, H] of sizes) {
    const f = document.createElement('iframe');
    f.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;border:0;z-index:9999`;
    f.src = `/?size=${W}x${H}`;
    document.body.appendChild(f);
    let d;
    for (let i = 0; i < 80; i++) {
      await w(250);
      d = f.contentDocument;
      if (d?.querySelector('#menu.on') && !d.getElementById('gate')) break;
    }
    await w(500);
    try { d.getAnimations().forEach((a) => { try { if (a.effect.getTiming().iterations !== Infinity) a.finish(); } catch {} }); } catch {}
    await w(100);
    const R = (q) => d.querySelector(q)?.getBoundingClientRect();
    const logo = R('#menu .logo'), head = R('#menu .mhead'), deck = R('#menu .mdeck'), about = R('#menu .aboutlink'), play = R('#menu .mbtn.play');
    const problems = [];
    if (!deck || !logo) problems.push('menu nie wstało');
    else {
      if (head.bottom > deck.top - 12) problems.push('logo za blisko przycisków');
      if (logo.left < 0 || logo.right > W + 1) problems.push('logo wystaje');
      if (deck.left < 8 || deck.right > W - 8) problems.push('przyciski przy krawędzi');
      if (about.bottom > H - 34) problems.push(`za nisko (zostaje ${Math.round(H - about.bottom)} px, pasek iPhone'a ma 34)`);
      if (play.height < 60) problems.push('GRAJ za mały');
      const small = [...d.querySelectorAll('#menu .mbtn')].filter((b) => b.getBoundingClientRect().height < 44);
      if (small.length) problems.push('przycisk niższy niż 44 px');
    }
    out.push({ size: `${W}x${H}`, graj: play && `${Math.round((play.top / H) * 100)}% wysokości`, dol: about && Math.round(H - about.bottom), problems });
    f.remove();
  }
  return out;
};

// Napisy wyśrodkowane: o ile px litery (bez odstępu po ostatniej) są przesunięte względem środka ekranu lub przycisku.
window.centering = function centering(root) {
  const out = [];
  for (const e of document.querySelectorAll(`${root}, ${root} *`)) {
    const node = [...e.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (!node || !e.offsetWidth) continue;
    const s = getComputedStyle(e);
    if (+s.opacity === 0 || s.visibility === 'hidden') continue;
    const box = e.closest('button') ?? e;
    const bs = getComputedStyle(box);
    const wide = box.getBoundingClientRect();
    const centred = s.textAlign === 'center' || bs.justifyContent === 'center' || (box.tagName === 'BUTTON' && bs.justifyContent === 'normal' && s.textAlign !== 'left');
    if (!centred || box.querySelectorAll('svg, em, b, small').length > (box === e ? 0 : 1)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (rects.length !== 1) continue;
    const ls = parseFloat(s.letterSpacing) || 0;
    const mid = (rects[0].left + rects[0].right - ls) / 2;
    const target = (wide.left + wide.right) / 2;
    const off = Math.round((mid - target) * 10) / 10;
    if (Math.abs(off) >= 1.5 && Math.abs(off) < 40) out.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${String(e.className).trim().split(/\s+/)[0] || ''} „${node.textContent.trim().slice(0, 18)}” ${off}px (odstęp ${ls})`);
  }
  return [...new Set(out)];
};

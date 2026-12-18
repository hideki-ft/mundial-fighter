/* Hojas de verificación del pixel art: docs/figuras/mf_banderas.png y mf_escudos.png.
   Uso (desde la raíz de mundial-fighter): node pruebas/hojas_pixelart.cjs */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const RAIZ = path.resolve(__dirname, '..');
const fuente = fs.readFileSync(path.join(RAIZ, 'docs/diseno/assets/06acaf77f9e708dd9be772aa8e6cb85f.woff2')).toString('base64');
const CSS = `@font-face{font-family:'Mundial Pixel';src:url(data:font/woff2;base64,${fuente})}
body{margin:0;background:#0a0a14;color:#fff;font:16px 'Mundial Pixel',monospace}
#h{padding:32px;display:inline-block} h1{color:#ffd400;font-size:32px;font-weight:400;margin:0 0 8px}
p{color:#9a9ac0;margin:0 0 24px;line-height:24px} .g{display:grid;gap:24px 16px}
.t{display:flex;flex-direction:column;align-items:center;gap:8px} canvas{image-rendering:pixelated}`;
const ORDEN_B = 'MEX RSA KOR CZE CAN BIH QAT SUI BRA MAR HAI SCO USA PAR AUS TUR GER CUW CIV ECU NED JPN SWE TUN BEL EGY IRN NZL ESP CPV KSA URU FRA SEN IRQ NOR ARG ALG AUT JOR POR COD UZB COL ENG CRO GHA PAN PER'.split(' ');

function pintar([tipo, ordenB]) {
  const h = document.getElementById('h');
  const lista = tipo === 'b' ? ordenB : Object.keys(PIXELART.ESCUDOS);
  h.innerHTML = tipo === 'b'
    ? '<h1>BANDERAS 24×16</h1><p>48 selecciones del Mundial 2026 (grupos A–L) + Perú. Matrices de paleta en pixelart.js, ×5.</p>'
    : '<h1>ESCUDOS ORIGINALES 24×24</h1><p>36 clubes de la Champions 2026-27. Una silueta, 6 patrones por posición, colores del club. ×5.</p>';
  const g = document.createElement('div'); g.className = 'g';
  g.style.gridTemplateColumns = `repeat(${tipo === 'b' ? 7 : 9}, max-content)`;
  for (const c of lista) {
    const t = document.createElement('div'); t.className = 't';
    const src = tipo === 'b' ? PIXELART.bandera(c) : PIXELART.escudo(c);
    const cv = document.createElement('canvas'); cv.width = src.width * 5; cv.height = src.height * 5;
    const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(src, 0, 0, cv.width, cv.height);
    if (tipo === 'b') cv.style.boxShadow = '0 0 0 2px #000';
    const s = document.createElement('span'); s.textContent = c;
    t.append(cv, s); g.appendChild(t);
  }
  h.appendChild(g);
}

(async () => {
  const b = await chromium.launch();
  const errores = [];
  for (const [tipo, archivo] of [['b', 'mf_banderas'], ['e', 'mf_escudos']]) {
    const p = await b.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
    p.on('pageerror', (e) => errores.push(e.message));
    await p.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="h"></div></body></html>`);
    await p.addScriptTag({ path: path.join(RAIZ, 'pixelart.js') });
    await p.evaluate(pintar, [tipo, ORDEN_B]);
    await p.evaluate(() => document.fonts.ready);
    await (await p.$('#h')).screenshot({ path: path.join(RAIZ, 'docs/figuras', archivo + '.png') });
  }
  await b.close();
  if (errores.length) { console.error(errores); process.exit(1); }
  console.log('ok: docs/figuras/mf_banderas.png y mf_escudos.png');
})();

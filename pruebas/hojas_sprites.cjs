/* Hojas de verificación de las insignias (sprites.js) contra el diseño (docs/diseno/sprites).
   Uso (desde la raíz de mundial-fighter): node pruebas/hojas_sprites.cjs

   1. Rearma cada hoja del diseño (escudos 48 y 96, banderas, camisetas y kits) desde las matrices de
      sprites_datos.js con el decodificador de sprites.js y la compara píxel a píxel con el PNG.
   2. Suplente: la camiseta de Liverpool recoloreada contra la casilla 3 de suplente.png.
   3. Generador de respaldo: cada camiseta generada desde sus parámetros contra la del diseño (% de
      píxeles iguales; solo informativo: el juego usa las matrices del diseño).
   4. Escribe docs/figuras/sprites_escudos_ucl.png, sprites_camisetas_ucl.png, sprites_banderas.png,
      sprites_camisetas_mundial.png (lo que dibuja el juego, ×2), sprites_comparacion.png (diseño |
      juego | diferencias) y sprites_peleadores.png (el kit pintado en los cuadros del peleador). */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const RAIZ = path.resolve(__dirname, '..');
const HOJAS = path.join(RAIZ, 'docs/diseno/sprites');
const FIG = path.join(RAIZ, 'docs/figuras');
const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(HOJAS, f)).toString('base64');
const fuente = fs.readFileSync(path.join(RAIZ, 'fuentes/mundial-pixel.woff2')).toString('base64');
const silk = fs.readFileSync(path.join(RAIZ, 'fuentes/silkscreen-700.woff2')).toString('base64');
const CSS = `@font-face{font-family:'Mundial Pixel';src:url(data:font/woff2;base64,${fuente})}
@font-face{font-family:'Silkscreen';font-weight:700;src:url(data:font/woff2;base64,${silk})}
body{margin:0;background:#0a0a14;color:#fff;font:16px 'Mundial Pixel',monospace}
#h{padding:24px;display:inline-block} h1{color:#ffd400;font-size:28px;font-weight:400;margin:0 0 6px}
p{color:#9a9ac0;margin:0 0 16px;line-height:22px;max-width:1500px} .g{display:grid;gap:14px 10px}
.t{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:14px} canvas{image-rendering:pixelated}
.fila{display:flex;gap:24px;align-items:flex-start;margin-bottom:18px} .fila b{display:block;color:#29d3ff;font-weight:400;margin-bottom:6px}`;

const ucl = JSON.parse(fs.readFileSync(path.join(RAIZ, 'datos/ucl2026.json'), 'utf8'));
const mun = JSON.parse(fs.readFileSync(path.join(RAIZ, 'datos/mundial2026.json'), 'utf8'));
const ORDEN_UCL = 'PSG BAY RMA LIV INT MCI ARS BAR ATM BVB ROM SCP AVL FCP MUN BRU BET PSV FEY LIL BOD NAP RBL VIL FEN SHA GAL SLA SLO VFB AEK LAS COM LEN VIK SAB'.split(' ');
const ORDEN_MUN = 'MEX RSA KOR CZE CAN BIH QAT SUI BRA MAR HAI SCO USA PAR AUS TUR GER CUW CIV ECU NED JPN SWE TUN BEL EGY IRN NZL ESP CPV KSA URU FRA SEN IRQ NOR ARG ALG AUT JOR POR COD UZB COL ENG CRO GHA PAN PER'.split(' ');
const equipos = {};
for (const e of ucl.equipos) equipos[e.codigo] = { code: e.codigo, tipo: 'club', nombre: e.corto || e.nombre, visual: e.visual };
for (const e of mun.equipos) equipos[e.codigo] = { code: e.codigo, tipo: 'seleccion', nombre: e.corto || e.nombre, visual: e.visual };
equipos.PER = { code: 'PER', tipo: 'seleccion', nombre: 'Perú', visual: mun.visual_extras.PER };

// [archivo del diseño, hoja de SPRITES_DATOS, ancho, alto, columnas, orden]
const COMPARAR = [
  ['escudos48.png', 'escudos48', 48, 48, 12, ORDEN_UCL],
  ['escudos96.png', 'escudos96', 96, 96, 12, ORDEN_UCL],
  ['banderas.png', 'banderas', 48, 32, 12, ORDEN_MUN],
  ['camisetas_ucl.png', 'camisetas', 64, 64, 12, ORDEN_UCL],
  ['camisetas_mundial.png', 'camisetas', 64, 64, 12, ORDEN_MUN],
  ['kit_ucl.png', 'kits', 64, 28, 12, ORDEN_UCL],
  ['kit_mundial.png', 'kits', 64, 28, 12, ORDEN_MUN],
];

async function abrir(b) {
  const p = await b.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 1 });
  const errores = [];
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  await p.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="h"></div></body></html>`);
  await p.addScriptTag({ path: path.join(RAIZ, 'sprites_datos.js') });
  await p.addScriptTag({ path: path.join(RAIZ, 'sprites.js') });
  await p.evaluate(() => document.fonts.load("700 16px Silkscreen"));
  return { p, errores };
}

// ImageData de un PNG (data URL) en el navegador
const FN_CARGAR = `async function cargar(url){const i=new Image();i.src=url;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);return x.getImageData(0,0,i.width,i.height);}`;

(async () => {
  const b = await chromium.launch();
  const { p, errores } = await abrir(b);
  await p.addScriptTag({ content: FN_CARGAR });
  const informe = { hojas: {}, suplente: null, generador: {} };

  // 1 · hojas del diseño contra las matrices
  for (const [archivo, hoja, w, h, cols, orden] of COMPARAR) {
    informe.hojas[archivo] = await p.evaluate(async ([url, hoja, w, h, cols, orden]) => {
      const ref = await cargar(url);
      let dif = 0, piezas = 0;
      const malas = [];
      orden.forEach((code, i) => {
        const pz = SPRITES_DATOS[hoja].piezas[code];
        if (!pz) { malas.push(code + ':sin matriz'); return; }
        const rgba = Sprites.decodificar(pz, w, h);
        const x0 = (i % cols) * w, y0 = Math.floor(i / cols) * h;
        let d = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4, q = ((y0 + y) * ref.width + x0 + x) * 4;
          const a1 = rgba[o + 3] > 0, a2 = ref.data[q + 3] > 0;
          if (a1 !== a2 || (a1 && (rgba[o] !== ref.data[q] || rgba[o + 1] !== ref.data[q + 1] || rgba[o + 2] !== ref.data[q + 2]))) d++;
        }
        dif += d; piezas++;
        if (d) malas.push(`${code}:${d}`);
      });
      return { piezas, pixeles_distintos: dif, malas };
    }, [b64(archivo), hoja, w, h, cols, orden]);
  }

  // 2 · suplente de Liverpool contra suplente.png (casilla 3)
  informe.suplente = await p.evaluate(async ([url, liv]) => {
    const ref = await cargar(url);
    const cv = Sprites.camiseta(liv, { suplente: true });
    const d = cv.getContext('2d').getImageData(0, 0, 64, 64).data;
    let dif = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const o = (y * 64 + x) * 4, q = (y * ref.width + 128 + x) * 4;
      if (d[o + 3] !== ref.data[q + 3] || (d[o + 3] && (d[o] !== ref.data[q] || d[o + 1] !== ref.data[q + 1] || d[o + 2] !== ref.data[q + 2]))) dif++;
    }
    return { pixeles_distintos: dif };
  }, [b64('suplente.png'), equipos.LIV]);

  // 3 · generador de respaldo contra el diseño
  informe.generador = await p.evaluate((eqs) => {
    const r = {};
    for (const eq of eqs) {
      const ref = Sprites.decodificar(SPRITES_DATOS.camisetas.piezas[eq.code], 64, 64);
      const gen = Sprites.generarCamiseta(eq.visual).getContext('2d').getImageData(0, 0, 64, 64).data;
      let iguales = 0, total = 0;
      for (let i = 0; i < 64 * 64; i++) {
        const o = i * 4;
        if (!ref[o + 3] && !gen[o + 3]) continue;
        total++;
        if (ref[o + 3] && gen[o + 3] && ref[o] === gen[o] && ref[o + 1] === gen[o + 1] && ref[o + 2] === gen[o + 2]) iguales++;
      }
      r[eq.code] = Math.round((1000 * iguales) / total) / 10;
    }
    return r;
  }, Object.values(equipos));
  const g = Object.values(informe.generador);
  informe.generador_resumen = { media: Math.round(10 * g.reduce((a, b) => a + b, 0) / g.length) / 10, min: Math.min(...g) };

  // 4 · figuras: lo que dibuja el juego (×2) con el código de cada equipo
  const FIGURAS = [
    ['sprites_escudos_ucl', 'ESCUDOS · CHAMPIONS (48 y 96)', 'Lo que dibuja el juego: Sprites.escudo(eq, 96) y (eq, 48) desde las matrices de sprites_datos.js. ×2.', ORDEN_UCL, 'escudo', 6],
    ['sprites_camisetas_ucl', 'CAMISETAS Y KIT · CHAMPIONS', 'Sprites.camiseta(eq) 64×64 y Sprites.kit(eq) 64×28. ×2.', ORDEN_UCL, 'camiseta', 9],
    ['sprites_banderas', 'BANDERAS · MUNDIAL 2026 + PERÚ', 'Sprites.bandera(eq) 48×32 con la ondulación del diseño. ×2.', ORDEN_MUN, 'bandera', 10],
    ['sprites_camisetas_mundial', 'CAMISETAS Y KIT · MUNDIAL 2026 + PERÚ', 'Sprites.camiseta(eq) 64×64 y Sprites.kit(eq) 64×28. ×2.', ORDEN_MUN, 'camiseta', 9],
  ];
  for (const [archivo, titulo, sub, orden, tipo, cols] of FIGURAS) {
    await p.evaluate(([titulo, sub, eqs, tipo, cols]) => {
      const h = document.getElementById('h');
      h.innerHTML = `<h1>${titulo}</h1><p>${sub}</p>`;
      const g = document.createElement('div'); g.className = 'g';
      g.style.gridTemplateColumns = `repeat(${cols}, max-content)`;
      const pintar = (src, esc) => {
        const c = document.createElement('canvas'); c.width = src.width * esc; c.height = src.height * esc;
        const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(src, 0, 0, c.width, c.height);
        return c;
      };
      for (const eq of eqs) {
        const t = document.createElement('div'); t.className = 't';
        if (tipo === 'escudo') {
          const f = document.createElement('div'); f.style.cssText = 'display:flex;gap:8px;align-items:flex-end';
          f.append(pintar(Sprites.escudo(eq, 96), 2), pintar(Sprites.escudo(eq, 48), 2)); t.append(f);
        } else if (tipo === 'bandera') t.append(pintar(Sprites.bandera(eq), 2));
        else t.append(pintar(Sprites.camiseta(eq), 2), pintar(Sprites.kit(eq), 2));
        const s = document.createElement('span'); s.textContent = `${eq.code} · ${eq.nombre}`; t.append(s);
        g.appendChild(t);
      }
      h.appendChild(g);
    }, [titulo, sub, orden.map((c) => equipos[c]), tipo, cols]);
    await (await p.$('#h')).screenshot({ path: path.join(FIG, archivo + '.png') });
  }

  // comparación lado a lado: hoja del diseño | hoja rearmada por el juego | diferencias (rojo)
  await p.evaluate(async ([pares, inf]) => {
    const h = document.getElementById('h');
    h.innerHTML = '<h1>DISEÑO | JUEGO | DIFERENCIAS</h1><p>Cada hoja del diseño (izquierda), la misma hoja rearmada por el juego desde sprites_datos.js (centro) y los píxeles distintos en rojo (derecha). ×1.</p>';
    for (const [url, hoja, w, hh, cols, orden, archivo] of pares) {
      const ref = await cargar(url);
      const juego = new ImageData(ref.width, ref.height), dif = new ImageData(ref.width, ref.height);
      orden.forEach((code, i) => {
        const rgba = Sprites.decodificar(SPRITES_DATOS[hoja].piezas[code], w, hh);
        const x0 = (i % cols) * w, y0 = Math.floor(i / cols) * hh;
        for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4, q = ((y0 + y) * ref.width + x0 + x) * 4;
          for (let c = 0; c < 4; c++) juego.data[q + c] = rgba[o + c];
        }
      });
      for (let q = 0; q < ref.data.length; q += 4) {
        const igual = ref.data[q + 3] === juego.data[q + 3] && (!ref.data[q + 3] || (ref.data[q] === juego.data[q] && ref.data[q + 1] === juego.data[q + 1] && ref.data[q + 2] === juego.data[q + 2]));
        if (!igual) { dif.data[q] = 255; dif.data[q + 3] = 255; } else if (ref.data[q + 3]) { dif.data[q] = dif.data[q + 1] = dif.data[q + 2] = 60; dif.data[q + 3] = 255; }
      }
      const fila = document.createElement('div'); fila.className = 'fila';
      for (const [img, rot] of [[ref, `${archivo} · diseño`], [juego, 'juego'], [dif, `diferencias: ${inf[archivo].pixeles_distintos} px`]]) {
        const d = document.createElement('div'); const bb = document.createElement('b'); bb.textContent = rot;
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0);
        c.style.width = Math.round(img.width * (img.width > 800 ? 0.5 : 1)) + 'px';
        d.append(bb, c); fila.append(d);
      }
      h.appendChild(fila);
    }
  }, [COMPARAR.filter((c) => c[0] !== 'escudos96.png').map(([a, hoja, w, hh, cols, orden]) => [b64(a), hoja, w, hh, cols, orden, a]), informe.hojas]);
  await (await p.$('#h')).screenshot({ path: path.join(FIG, 'sprites_comparacion.png') });

  // peleadores: el kit pintado en los cuadros (idle de todos; todos los cuadros de algunos)
  const app = fs.readFileSync(path.join(RAIZ, 'app.js'), 'utf8');
  const i0 = app.indexOf('const SPRITES = {'), i1 = app.indexOf('\n};', i0);
  const SPRITES = eval('(' + app.slice(i0 + 16, i1 + 2) + ')');
  await p.evaluate(([SPR, eqs, muestra]) => {
    const h = document.getElementById('h');
    h.innerHTML = '<h1>PELEADORES CON EL KIT</h1><p>Sprites.peleador: el peleador de siempre (16×22, ×5) con la camiseta del diseño (patrón, cuello, escudito, mangas y puños), el short y las medias. Arriba, todos los cuadros de 6 equipos y el suplente de LIV y BAY; abajo, "idle" de los 85.</p>';
    const pintar = (src) => { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(src, 0, 0); return c; };
    for (const [eq, sup] of muestra) {
      const f = document.createElement('div'); f.className = 'fila';
      const s = document.createElement('b'); s.textContent = eq.code + (sup ? ' suplente' : ''); s.style.cssText = 'width:120px;color:#29d3ff;font-weight:400';
      f.append(s);
      for (const n of Object.keys(SPR)) f.append(pintar(Sprites.peleador(n, SPR[n], eq, { suplente: sup })));
      h.append(f);
    }
    const g = document.createElement('div'); g.className = 'g'; g.style.gridTemplateColumns = 'repeat(17, max-content)';
    for (const eq of eqs) {
      const t = document.createElement('div'); t.className = 't';
      const s = document.createElement('span'); s.textContent = eq.code;
      t.append(pintar(Sprites.peleador('idle', SPR.idle, eq)), s); g.append(t);
    }
    h.append(g);
  }, [SPRITES, [...ORDEN_UCL, ...ORDEN_MUN].map((c) => equipos[c]),
    [[equipos.BAR, false], [equipos.SCP, false], [equipos.PER, false], [equipos.CRO, false], [equipos.USA, false], [equipos.GAL, false], [equipos.LIV, true], [equipos.BAY, true]]]);
  await (await p.$('#h')).screenshot({ path: path.join(FIG, 'sprites_peleadores.png') });

  await b.close();
  fs.writeFileSync(path.join(FIG, 'sprites_verificacion.json'), JSON.stringify(informe, null, 1) + '\n');
  console.log(JSON.stringify({ hojas: Object.fromEntries(Object.entries(informe.hojas).map(([k, v]) => [k, v.pixeles_distintos])), suplente: informe.suplente, generador: informe.generador_resumen }, null, 1));
  if (errores.length) { console.error('errores en la página:', errores); process.exit(1); }
})();

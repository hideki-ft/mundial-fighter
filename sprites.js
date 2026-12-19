"use strict";
/* ════════════════════════════════════════════════════════════════════
   sprites.js — insignias del kit de Claude Design (docs/diseno/sprites)

   1. Escudos 48 y 96, banderas 48×32, camisetas 64×64 y short + medias 64×28: matrices de
      paleta de sprites_datos.js, copiadas al píxel de las hojas del diseño. Cada sprite se
      decodifica una sola vez en un OffscreenCanvas (caché) y se reutiliza.
   2. Generador paramétrico con los tonos de Kit-Estilo:
        luz    = color + 32 % hacia blanco        sombra = color + 42 % hacia #0A0A2A
        blanco = tres tonos fijos #FFFFFF · #E8EBF5 · #AEB6CF
        profundo = sombra 25 % hacia el contorno #0A0A14 · interior del cuello = 55 %
        borde del escudito = base 75 % hacia el contorno
      · peleador: pinta la camiseta (patrón, cuello, escudito, mangas, puños), el short y las
        medias sobre los cuadros del peleador de siempre (16×22), a escala entera
      · suplente (Kit-Suplente): el mismo kit con color1 y color2 intercambiados
      · respaldo para un equipo sin hoja: camiseta desde la plantilla ABC de cuellos.png y
        escudo redondo desde la plantilla de simbolos.png (con su símbolo y el código)
   Sin imágenes externas: todo sale de sprites_datos.js y de los parámetros visuales de
   datos/*.json (campo "visual"). Depende de SPRITES_DATOS (sprites_datos.js).
   ════════════════════════════════════════════════════════════════════ */
const Sprites = (() => {
  const DATOS = typeof SPRITES_DATOS !== "undefined" ? SPRITES_DATOS : null;
  const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const CONTORNO = [10, 10, 20], OSCURO = [10, 10, 42], BLANCO = [255, 255, 255];
  const T_BLANCO = { luz: [255, 255, 255], base: [232, 235, 245], sombra: [174, 182, 207] };
  const TONOS = ["luz", "base", "sombra", "prof", "int", "esc"];
  const SIMBOLOS = ["estrella", "corona", "ola", "torre", "balon", "sol", "rayo", "montana", "rombo"];
  const CUELLOS = ["redondo", "v", "polo"];
  const cache = new Map();

  /* ── color ─────────────────────────────────────────────────────── */
  const rgb = (h) => {
    const s = h.replace("#", "");
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  };
  const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const rd = (x) => Math.floor(x + 0.5);
  const mezcla = (c, t, f) => c.map((a, i) => rd(a + (t[i] - a) * f));
  const dist = (a, b) => { const p = rgb(a), q = rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

  // Tonos de un color del kit (Kit-Estilo), en hex: luz, base, sombra, prof, int y esc.
  function tonos(h) {
    const k = `t|${h}`;
    if (cache.has(k)) return cache.get(k);
    const c = rgb(h);
    const t = c.join() === BLANCO.join() ? { ...T_BLANCO }
      : { luz: mezcla(c, BLANCO, 0.32), base: c, sombra: mezcla(c, OSCURO, 0.42) };
    t.prof = mezcla(t.sombra, CONTORNO, 0.25);
    t.int = mezcla(t.sombra, CONTORNO, 0.55);
    t.esc = mezcla(c, CONTORNO, 0.75); // del color puro (en el blanco, de #FFFFFF y no de su base)
    const out = Object.fromEntries(TONOS.map((n) => [n, hex(t[n])]));
    cache.set(k, out);
    return out;
  }

  /* ── lienzos y matrices de paleta ──────────────────────────────── */
  function lienzo(w, h) {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }
  function aLienzo(w, h, rgba) {
    const cv = lienzo(w, h);
    cv.getContext("2d").putImageData(new ImageData(rgba, w, h), 0, 0);
    return cv;
  }
  // Pieza {p, d} → RGBA (Uint8ClampedArray). mapa: recoloreo opcional hex → hex.
  function decodificar(pieza, w, h, mapa) {
    const out = new Uint8ClampedArray(w * h * 4);
    const pal = pieza.p.map((c) => rgb((mapa && mapa.get(c)) || c));
    const s = pieza.d;
    let i = 0, k = 0;
    while (k < s.length) {
      const idx = LETRAS.indexOf(s[k++]);
      let n = 0;
      while (k < s.length && s.charCodeAt(k) >= 48 && s.charCodeAt(k) <= 57) n = n * 10 + s.charCodeAt(k++) - 48;
      n = n || 1;
      if (idx > 0) {
        const c = pal[idx - 1];
        for (let j = 0; j < n; j++, i++) { const o = i * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; }
      } else i += n;
    }
    return out;
  }
  // Brillos de la plantilla de camiseta: blanco puro sobre la tela, no cambian con el color.
  const BRILLOS = [[17, 14], [18, 14], [17, 15], [8, 20]];
  function deHoja(hoja, code, mapa, claveMapa = "") {
    const k = `${hoja}|${code}|${claveMapa}`;
    if (cache.has(k)) return cache.get(k);
    const H = DATOS && DATOS[hoja], pieza = H && H.piezas[code];
    let cv = null;
    if (pieza) {
      const rgba = decodificar(pieza, H.w, H.h, mapa);
      if (mapa && hoja === "camisetas") {
        const orig = decodificar(pieza, H.w, H.h);
        for (const [x, y] of BRILLOS) {
          const o = (y * H.w + x) * 4;
          if (orig[o + 3] && orig[o] === 255 && orig[o + 1] === 255 && orig[o + 2] === 255) rgba[o] = rgba[o + 1] = rgba[o + 2] = 255;
        }
      }
      cv = aLienzo(H.w, H.h, rgba);
    }
    cache.set(k, cv);
    return cv;
  }

  /* ── parámetros visuales (datos/*.json → equipo.visual) ────────── */
  const visualDe = (eq) => (eq && (eq.visual || eq)) || {};
  const codeDe = (eq) => (typeof eq === "string" ? eq : eq && (eq.code || eq.codigo));

  // Suplente (Kit-Suplente): color1 ↔ color2 en todos sus tonos.
  function mapaSuplente(v) {
    const m = new Map();
    if (!v.color1 || !v.color2 || v.color1 === v.color2) return m;
    const a = tonos(v.color1), b = tonos(v.color2);
    for (const n of TONOS) { m.set(a[n], b[n]); m.set(b[n], a[n]); }
    return m;
  }
  function kitSuplente(v) {
    const s = (c) => (c === v.color1 ? v.color2 : c === v.color2 ? v.color1 : c);
    const o = { ...v };
    for (const k of ["color1", "color2", "color_cuello", "punos", "short", "medias", "costados", "hombros", "color_doble"]) if (o[k]) o[k] = s(o[k]);
    if (o.mangas) o.mangas = o.mangas.map(s);
    return o;
  }

  /* ── API: insignias del diseño ─────────────────────────────────── */
  function escudo(eq, tam = 48) {
    const code = codeDe(eq);
    return deHoja(tam >= 96 ? "escudos96" : "escudos48", code) || generarEscudo(code, visualDe(eq), tam >= 96 ? 96 : 48);
  }
  function bandera(eq) { return deHoja("banderas", codeDe(eq)); }
  function camiseta(eq, op = {}) {
    const code = codeDe(eq), v = visualDe(eq);
    const mapa = op.suplente ? mapaSuplente(v) : null;
    return deHoja("camisetas", code, mapa, op.suplente ? "sup" : "")
      || generarCamiseta(op.suplente ? kitSuplente(v) : v);
  }
  function kit(eq, op = {}) {
    const code = codeDe(eq), v = visualDe(eq);
    const mapa = op.suplente ? mapaSuplente(v) : null;
    return deHoja("kits", code, mapa, op.suplente ? "sup" : "") || generarKit(op.suplente ? kitSuplente(v) : v);
  }
  // Escudo (clubes) o bandera (selecciones). tam: 48 o 96 para el escudo; la bandera es 48×32.
  function insignia(eq, tam = 48) {
    if (eq && eq.tipo === "club") return escudo(eq, tam);
    return bandera(eq) || escudo(eq, tam);
  }
  // dataURL (para <img> del DOM), cacheada.
  function url(eq, tam = 48) {
    const k = `url|${codeDe(eq)}|${eq && eq.tipo}|${tam}`;
    if (cache.has(k)) return cache.get(k);
    const src = insignia(eq, tam);
    let u = "";
    if (src) {
      const c = document.createElement("canvas");
      c.width = src.width; c.height = src.height;
      c.getContext("2d").drawImage(src, 0, 0);
      u = c.toDataURL();
    }
    cache.set(k, u);
    return u;
  }

  // Mitad exacta de un sprite (1 de cada 2 píxeles, sin suavizado), para cajas que no admiten
  // el tamaño nativo (llave del Modo FIFA: bandera 24×16). Cacheada por sprite.
  const mitades = new WeakMap();
  function mitad(src) {
    if (!src) return src;
    if (mitades.has(src)) return mitades.get(src);
    const w = src.width, h = src.height, W2 = Math.floor(w / 2), H2 = Math.floor(h / 2);
    const d = src.getContext("2d").getImageData(0, 0, w, h).data;
    const m = new Uint8ClampedArray(W2 * H2 * 4);
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) for (let c = 0; c < 4; c++) m[(y * W2 + x) * 4 + c] = d[((y * 2) * w + x * 2) * 4 + c];
    const cv = aLienzo(W2, H2, m);
    mitades.set(src, cv);
    return cv;
  }

  // Copia oscurecida 45 % hacia negro (la regla de contraste del peleador `oscuro`), cacheada.
  const oscurecidos = new WeakMap();
  function oscurecido(src) {
    if (!src) return src;
    if (oscurecidos.has(src)) return oscurecidos.get(src);
    const w = src.width, h = src.height, d = src.getContext("2d").getImageData(0, 0, w, h).data;
    const m = new Uint8ClampedArray(d);
    for (let i = 0; i < m.length; i += 4) for (let c = 0; c < 3; c++) m[i + c] = rd(d[i + c] * 0.55);
    const cv = aLienzo(w, h, m);
    oscurecidos.set(src, cv);
    return cv;
  }

  // ¿El 2P usa el suplente? (Kit-Suplente): si cada color principal de uno está a menos de 95
  // de distancia RGB de alguno del otro, el 2P cambia al suplente. Si ni así se separan las
  // telas, el 2P se oscurece (la regla de contraste de siempre).
  function parKits(eqA, eqB) {
    const a = visualDe(eqA), b = visualDe(eqB);
    const pa = [a.color1, a.color2].filter(Boolean), pb = [b.color1, b.color2].filter(Boolean);
    const cerca = (xs, ys) => xs.every((x) => ys.some((y) => dist(x, y) < 95));
    const choque = pa.length && pb.length && (cerca(pa, pb) || cerca(pb, pa) || dist(a.color1, b.color1) < 95);
    if (!choque) return { suplente: false, oscuro: false };
    const sup = kitSuplente(b);
    if (dist(a.color1, sup.color1) >= 95) return { suplente: true, oscuro: false };
    return { suplente: false, oscuro: true };
  }

  /* ── peleador: el kit pintado sobre los cuadros 16×22 de siempre ──
     Celdas: . transparente · D contorno · S piel · W ojo · 1 ropa · 2 detalle.
     Regiones por cuadro: cinturón = fila con la racha más larga de 2 entre 1; barbilla = última
     fila con 4 S seguidas sobre el cinturón; torso = 1 entre la barbilla y el cinturón, en las
     columnas del cinturón; mangas = el resto de los 1 de arriba; short = 1 hasta 2 filas bajo el
     cinturón; medias = los de más abajo; 2 en la cabeza = cinta, en el cinturón = pretina, arriba
     = hombro (manga corta y puño), abajo = zapatos. */
  function regiones(filas) {
    const H = filas.length;
    let cint = -1, mejor = 0;
    filas.forEach((f, y) => { const m = /1(2{3,})1/.exec(f); if (m && m[1].length > mejor) { mejor = m[1].length; cint = y; } });
    let barb = -1;
    for (let y = 0; y < cint; y++) if (/S{4,}/.test(filas[y])) barb = y;
    const m = /1(2+)1/.exec(filas[cint]);
    const tx0 = m.index, tx1 = m.index + m[0].length - 1;
    let ty0 = cint;
    for (let y = barb + 1; y < cint; y++) if (/1/.test(filas[y].slice(tx0, tx1 + 1))) { ty0 = y; break; }
    const reg = [];
    for (let y = 0; y < H; y++) {
      reg.push([]);
      for (let x = 0; x < 16; x++) {
        const ch = filas[y][x] || ".";
        let r = null;
        if (ch === "2") r = y <= barb ? "cinta" : y === cint ? "pretina" : y > cint ? "zapato" : "hombro";
        else if (ch === "1") {
          if (y < cint) r = y >= ty0 && x >= tx0 && x <= tx1 ? "torso" : "manga";
          else r = y - cint <= 2 ? "short" : "medias";
        }
        reg[y].push(r);
      }
    }
    return { reg, cint, barb, tx0, tx1, ty0 };
  }

  // Color de la tela del torso en el píxel (px, py) del torso (ancho Wt × alto Ht, en px del lienzo).
  function telaTorso(v, px, py, Wt, Ht) {
    const c1 = v.color1, c2 = v.color2 || v.color1;
    const cx = Wt / 2;
    switch (v.patron) {
      case "rayas_verticales": {
        const a = Math.max(3, Math.round((v.ancho || 5) * 40 / 34));
        return Math.floor((px - cx + a / 2) / a) % 2 === 0 ? c1 : c2;
      }
      case "franjas_horizontales": {
        const a = Math.max(3, Math.round((v.ancho || 6) * 0.75));
        const y = py + (v.onda ? Math.round(Math.sin((px / 14) * Math.PI * 2) * 1.5) : 0);
        return Math.floor((y - Math.floor(Ht / 2) + a / 2) / a) % 2 === 0 ? c1 : c2;
      }
      case "mitades": return px < cx ? c1 : c2;
      case "franja_central": {
        const d = Math.abs(px + 0.5 - cx);
        if (d < 5) return c2;
        return d < 6 && v.color3 ? v.color3 : c1;
      }
      case "faja_pecho":
        if (py >= 7 && py < 12) return c2;
        if (v.doble && py >= 12 && py < 16) return v.color_doble || v.color3 || c2;
        return c1;
      case "banda_diagonal": { // del hombro derecho del dibujo a la cadera izquierda
        const centro = Wt * 0.85 - py * (Wt * 0.75 / Ht);
        return Math.abs(px + 0.5 - centro) < 6 ? c2 : c1;
      }
      case "damero": return (Math.floor(px / 5) + Math.floor(py / 5)) % 2 === 0 ? c1 : c2;
      default: break;
    }
    if (v.costados && (px < 3 || px >= Wt - 3)) return v.costados;
    if (v.hombros && py < 3) return v.hombros;
    return c1;
  }

  const ESTRELLA = ["..X..", "XXXXX", ".XXX.", ".X.X."];

  function peleador(nombre, filas, eq, op = {}) {
    const E = op.escala || 5;
    const v0 = visualDe(eq);
    const v = op.suplente ? kitSuplente(v0) : v0;
    const clave = `pel|${nombre}|${E}|${codeDe(eq)}|${op.suplente ? 1 : 0}|${op.oscuro ? 1 : 0}|${v.color1}`;
    if (cache.has(clave)) return cache.get(clave);
    const R = regiones(filas);
    const W = 16 * E, H = filas.length * E;
    const img = new Uint8ClampedArray(W * H * 4);
    const osc = (h) => (op.oscuro ? hex(mezcla(rgb(h), [0, 0, 0], 0.45)) : h);
    const put = (x, y, h) => { const c = rgb(h), o = (y * W + x) * 4; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; img[o + 3] = 255; };
    const celda = (x, y) => (filas[y] || "")[x] || ".";
    const c1 = v.color1 || "#888888", c2 = v.color2 || c1;
    const cuello = v.color_cuello || c2, puno = v.punos || c2;
    const corto = v.short || c1, medias = v.medias || c1;
    const ribete = (base) => [v.color2, v.color1, v.color_cuello, v.punos].find((c) => c && dist(c, base) >= 60) || CONTORNO_HEX;
    const ribShort = ribete(corto), ribMedias = ribete(medias);
    const Wt = (R.tx1 - R.tx0 + 1) * E, Ht = (R.cint - R.ty0) * E;
    const cxT = Wt / 2;
    // escudito (5×6) en el pecho, a la derecha del dibujo, como en la camiseta del diseño
    const esc = { x0: Math.round(Wt * 0.62), y0: 4, w: 5, h: 6 };
    for (let y = 0; y < filas.length; y++) {
      for (let x = 0; x < 16; x++) {
        const ch = celda(x, y);
        if (ch === ".") continue;
        const r = R.reg[y][x];
        const izqD = celda(x - 1, y) === "D", derD = celda(x + 1, y) === "D";
        const lado = x < 8 ? 0 : 1;
        for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) {
          const X = x * E + i, Y = y * E + j;
          // tono por la posición en la celda: luz a la izquierda, sombra a la derecha
          const tono = izqD && i < 2 ? "luz" : derD && i >= E - 2 ? "sombra" : "base";
          let col;
          if (ch === "D") col = "#101018";
          else if (ch === "W") col = "#FFFFFF";
          else if (ch === "S") col = derD && i >= E - 2 ? "#C98F5C" : "#E8B482";
          else if (r === "torso") {
            const px = (x - R.tx0) * E + i, py = (y - R.ty0) * E + j;
            let tela = telaTorso(v, px, py, Wt, Ht), t = tono;
            // cuello (primera fila del torso)
            if (py < E) {
              const d = Math.abs(px + 0.5 - cxT);
              if (v.cuello === "v") {
                const borde = 6 - py * 1.2;
                if (Math.abs(d - borde) < 1.1) { tela = cuello; t = py === 0 ? "luz" : "base"; }
                else if (d < borde) { tela = c1; t = "int"; }
              } else if (py < 2) { tela = cuello; t = py === 0 ? "luz" : "base"; }
            }
            if (v.cuello === "polo" && py >= 2 && py < 8 && Math.abs(px + 0.5 - cxT) < 1) { tela = cuello; t = "base"; }
            // escudito
            const ex = px - esc.x0, ey = py - esc.y0;
            if (v.color3 && ex >= 0 && ex < esc.w && ey >= 0 && ey < esc.h && !(ey === esc.h - 1 && (ex === 0 || ex === esc.w - 1))) {
              const bordeE = ex === 0 || ex === esc.w - 1 || ey === 0 || ey === esc.h - 1 || (ey === esc.h - 2 && (ex === 0 || ex === esc.w - 1));
              if (bordeE) { col = tonos(tela).esc; }
              else col = ex === 1 ? tonos(v.color3).luz : tonos(v.color3).base;
            }
            // detalle central (estrella de Ghana)
            if (!col && v.detalle && v.detalle.color) {
              const sx = px - Math.round(cxT) + 2, sy = py - 11;
              if (sy >= 0 && sy < ESTRELLA.length && sx >= 0 && sx < 5 && ESTRELLA[sy][sx] === "X") col = v.detalle.color;
            }
            if (!col) col = tonos(tela)[t];
          } else if (r === "manga" || r === "hombro") {
            const m = (v.mangas && v.mangas[lado]) || v.hombros || c1;
            // puño: los 2 px de la manga que dan a la mano (piel)
            const haciaMano = (dx, dy) => celda(x + dx, y + dy) === "S";
            const enPuno = r === "hombro" ? j >= E - 2
              : (haciaMano(-1, 0) && i < 2) || (haciaMano(1, 0) && i >= E - 2) || (haciaMano(0, -1) && j < 2) || (haciaMano(0, 1) && j >= E - 2);
            col = tonos(enPuno ? puno : m)[tono];
          } else if (r === "pretina") {
            col = (Math.abs(X + 0.5 - (R.tx0 * E + Wt / 2)) < 2 && j === 2) ? "#FFFFFF" : tonos(corto).sombra;
          } else if (r === "short") {
            const exterior = (izqD && i < 1 && x < 8) || (derD && i >= E - 1 && x >= 8);
            col = exterior ? tonos(ribShort).base : tonos(corto)[tono];
          } else if (r === "medias") {
            // franjas del borde de la media: solo en la pierna vertical (racha de 1 de hasta 2 celdas)
            let run = 1;
            for (let q = x - 1; R.reg[y][q] === "medias"; q--) run++;
            for (let q = x + 1; R.reg[y][q] === "medias"; q++) run++;
            const franja = y === R.cint + 3 && run <= 2 && (j === 1 || j === 3);
            col = franja ? tonos(ribMedias).base : tonos(medias)[tono];
          } else if (r === "zapato") col = tonos(c2)[j === 0 ? "luz" : tono];
          else if (r === "cinta") col = tonos(c2)[j === 0 ? "luz" : tono];
          else col = "#FF00FF";
          put(X, Y, r && r !== "zapato" && r !== "cinta" ? osc(col) : col);
        }
      }
    }
    const cv = aLienzo(W, H, img);
    cache.set(clave, cv);
    return cv;
  }
  const CONTORNO_HEX = "#0a0a14";

  /* ── respaldo: camiseta, kit y escudo desde las plantillas ABC ─── */
  // Camiseta 64×64 desde la plantilla del cuello (cuellos.png): A (#0A4DA2) = tela con el patrón,
  // B (blanco) = cuello o puños, C (#F2B927) = escudito. Cada píxel conserva su tono.
  function generarCamiseta(v) {
    const k = `gc|${JSON.stringify(v)}`;
    if (cache.has(k)) return cache.get(k);
    const P = DATOS && DATOS.plantillas;
    if (!P || !v.color1) return null;
    const i = Math.max(0, CUELLOS.indexOf(v.cuello));
    const base = decodificar(P.cuellos[i], 64, 64);
    const inv = new Map();
    for (const [fam, h] of [["A", "#0a4da2"], ["B", "#ffffff"], ["C", "#f2b927"]]) {
      const t = tonos(h);
      for (const n of TONOS) if (!inv.has(t[n])) inv.set(t[n], [fam, n]);
    }
    const out = new Uint8ClampedArray(base);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const o = (y * 64 + x) * 4;
      if (!base[o + 3]) continue;
      const f = inv.get(hex([base[o], base[o + 1], base[o + 2]]));
      if (!f) continue;
      const [fam, n] = f;
      if (fam === "B" && BRILLOS.some(([bx, by]) => bx === x && by === y)) continue; // brillo: queda blanco
      let c;
      if (fam === "C") c = v.color3 || v.color2 || v.color1;
      else if (fam === "B") c = y >= 24 && (x <= 13 || x >= 50) ? (v.punos || v.color2) : (v.color_cuello || v.color2);
      else if (x <= 12 || x >= 51) c = (v.mangas && v.mangas[x <= 12 ? 0 : 1]) || v.hombros || telaTorso(v, x - 15, y - 16, 34, 44);
      else c = y < 15 ? v.color1 : telaTorso(v, x - 15, y - 16, 34, 44);
      const nn = n === "esc" ? "esc" : n;
      const col = rgb(tonos(c || v.color1)[nn]);
      out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
    }
    const cv = aLienzo(64, 64, out);
    cache.set(k, cv);
    return cv;
  }

  // Short + medias 64×28 dibujados con los tonos (respaldo; sin hoja no hay plantilla de kit).
  function generarKit(v) {
    const k = `gk|${JSON.stringify(v)}`;
    if (cache.has(k)) return cache.get(k);
    if (!v.color1) return null;
    const W = 64, H = 28, img = new Uint8ClampedArray(W * H * 4);
    const put = (x, y, h) => { const c = rgb(h), o = (y * W + x) * 4; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; img[o + 3] = 255; };
    const corto = tonos(v.short || v.color1), medias = tonos(v.medias || v.color1);
    for (let y = 2; y < 26; y++) for (let x = 2; x < 36; x++) {
      const pierna = y > 14 && x > 17 && x < 20;
      if (pierna) continue;
      const borde = y === 2 || y === 25 || x === 2 || x === 35 || (y > 14 && (x === 17 || x === 20));
      put(x, y, borde ? CONTORNO_HEX : x < 6 ? corto.luz : x > 31 ? corto.sombra : corto.base);
    }
    for (const x0 of [40, 52]) for (let y = 2; y < 26; y++) for (let x = x0; x < x0 + 9; x++) {
      const borde = y === 2 || y === 25 || x === x0 || x === x0 + 8;
      const franja = y === 5 || y === 7;
      put(x, y, borde ? CONTORNO_HEX : franja ? tonos(v.color2 || v.color1).base : x < x0 + 3 ? medias.luz : x > x0 + 6 ? medias.sombra : medias.base);
    }
    const cv = aLienzo(W, H, img);
    cache.set(k, cv);
    return cv;
  }

  // Escudo redondo de respaldo (plantilla de simbolos.png): A = campo (color1), B = aro (color2),
  // C = símbolo y puntos (color3) y el código en la placa (fuente Silkscreen del juego, umbral
  // de alfa para que quede nítida). 48 = la de 96 muestreada 1 de cada 2 píxeles.
  function generarEscudo(code, v, tam = 96) {
    const k = `ge|${code}|${tam}|${JSON.stringify(v)}`;
    if (cache.has(k)) return cache.get(k);
    const P = DATOS && DATOS.plantillas;
    if (!P || !code) return null;
    const s = Math.max(0, SIMBOLOS.indexOf(v.simbolo));
    const base = decodificar(P.simbolos[s], 96, 96);
    const inv = new Map();
    for (const [fam, h] of [["A", "#0a4da2"], ["B", "#ffffff"], ["C", "#f2b927"]]) {
      const t = tonos(h);
      for (const n of TONOS) if (!inv.has(t[n])) inv.set(t[n], [fam, n]);
    }
    const colorDe = { A: v.color1 || "#0a4da2", B: v.color2 || "#ffffff", C: v.color3 || "#f2b927" };
    const out = new Uint8ClampedArray(base);
    for (let i = 0; i < 96 * 96; i++) {
      const o = i * 4, y = Math.floor(i / 96);
      if (!out[o + 3]) continue;
      const h = hex([out[o], out[o + 1], out[o + 2]]);
      if (y >= 44 && y <= 64 && h === "#e8ebf5") { const c = rgb("#262834"); out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; continue; }
      const f = inv.get(h);
      if (!f) continue;
      const c = rgb(tonos(colorDe[f[0]])[f[1]]);
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
    }
    // código de 3 letras en la placa (filas 47–62)
    if (typeof document !== "undefined") {
      const t = document.createElement("canvas");
      t.width = 96; t.height = 20;
      const tc = t.getContext("2d");
      tc.font = "700 16px Silkscreen, 'Mundial Pixel', monospace";
      tc.textAlign = "center"; tc.textBaseline = "middle"; tc.fillStyle = "#fff";
      tc.fillText(String(code).toUpperCase().slice(0, 3), 48, 10);
      const a = tc.getImageData(0, 0, 96, 20).data;
      const blanco = rgb("#e8ebf5");
      for (let y = 0; y < 16; y++) for (let x = 0; x < 96; x++) {
        if (a[((y + 2) * 96 + x) * 4 + 3] < 128) continue;
        const o = ((y + 47) * 96 + x) * 4;
        if (!out[o + 3]) continue;
        out[o] = blanco[0]; out[o + 1] = blanco[1]; out[o + 2] = blanco[2];
      }
    }
    let cv = aLienzo(96, 96, out);
    if (tam < 96) {
      const m = new Uint8ClampedArray(48 * 48 * 4);
      for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) for (let c = 0; c < 4; c++) m[(y * 48 + x) * 4 + c] = out[((y * 2) * 96 + x * 2) * 4 + c];
      cv = aLienzo(48, 48, m);
    }
    cache.set(k, cv);
    return cv;
  }

  // Campos que debe tener equipo.visual (S3): lo que falte se reporta, no se inventa.
  function camposFaltantes(eq) {
    const v = visualDe(eq);
    const req = ["patron", "color1", "color2", "color3", "cuello", "color_cuello", "punos", "short", "medias"];
    if (eq && eq.tipo === "club") req.push("forma_escudo", "simbolo");
    return req.filter((k) => v[k] == null);
  }

  return {
    tonos, mapaSuplente, kitSuplente, parKits, regiones, telaTorso,
    escudo, bandera, camiseta, kit, insignia, url, mitad, oscurecido, peleador,
    generarCamiseta, generarKit, generarEscudo, camposFaltantes,
    decodificar, SIMBOLOS, CUELLOS,
  };
})();

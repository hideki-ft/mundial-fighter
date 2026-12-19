/* ════════════════════════════════════════════════════════════════════
   llaves.js — LLAVES del Modo Admin: el cuadro entero en un canvas
   (diseño Admin-Llaves-Mundial / Admin-Llaves-Champions). Misma idea que
   el Modo FIFA: cada cruce se anima por tiempo (se revela, el perdedor se
   tacha con una X pixelada y se oscurece, y la línea dorada lleva al
   ganador a la casilla siguiente). Los partidos los juega Motor2
   (Admin.inst, admin.js); aquí solo se dibujan.
   Mundial: dieciseisavos → final. Champions: playoff (etapa previa en la
   columna exterior) → octavos → final, a ida y vuelta (final única).
   ════════════════════════════════════════════════════════════════════ */
"use strict";

// Coreografía de cada cruce (ms, diseño: Guia-Animaciones); ESCALON separa los cruces de una ronda.
const LLAVE_T = { REVELA: 420, X: 240, OSCURECE: 200, LINEA_INI: 560, TRAMO: 160, POP: 160, ESCALON: 90, TITULO: 860 };

// Geometría del diseño (px del escenario 1280×720). Columna r: x = XS[r] (izquierda) o 1280 − XS[r] − A.
const GEO_LLAVES = {
  mundial: {
    NR: 4, XS: [88, 196, 304, 412], A: 52, H: 36, Y0: 84, GAP: 26, ALTO: 78, SEP: 38, OFF: 18, CY: 394,
    FH: 68, FTOP: 360, COPA: 188, fases: ["dieciseisavos", "octavos", "cuartos", "semis", "final"],
    rot: ["DIECISEISAVOS", "OCTAVOS", "CUARTOS", "SEMIFINALES", "LA FINAL"],
  },
  champions: {
    NR: 3, XS: [88, 220, 352], A: 52, H: 52, Y0: 84, GAP: 42, ALTO: 156, SEP: 64, OFF: 46, CY: 394,
    FH: 100, FTOP: 344, COPA: 152, fases: ["octavos", "cuartos", "semis", "final"],
    rot: ["OCTAVOS", "CUARTOS", "SEMIFINALES", "LA FINAL"],
  },
};

const IMG_LLAVES = { marcas: new Image(), oro: new Image(), plata: new Image() };
IMG_LLAVES.marcas.src = "img/marcas.png";      // X del tachado: 5 cuadros de 16×16
IMG_LLAVES.oro.src = "img/trofeo-oro.png";
IMG_LLAVES.plata.src = "img/trofeo-plata.png";

const Llaves = { cv: null, ctx: null, geo: null, modelo: null, ult: null, t0: null, raf: null, cajas: [], titulo: "" };

/* ── geometría ── */
function cyLlave(g, r, m, k) {
  return r === 0 ? g.Y0 + m * g.ALTO + g.OFF + k * g.SEP
    : (cyLlave(g, r - 1, 2 * m + k, 0) + cyLlave(g, r - 1, 2 * m + k, 1)) / 2;
}
const xLlave = (g, r, der) => (der ? 1280 - g.XS[r] - g.A : g.XS[r]);

/* ── modelo: cruces en orden de cuadro desde la vista de Motor2 ── */
// Cruce = { eq: [id|null, id|null] en orden de casilla (k = 0 arriba), gol, gana (0|1|null), pen, det }.
function cruceLlave(ll, eq) {
  const c = { eq, gol: null, gana: null, pen: false, det: null };
  if (!ll || !ll.ganador || !eq[0] || !eq[1]) return c;
  const enOrden = eq[0] === ll.a;                      // ¿la casilla 0 es el equipo a?
  const ord = (v) => (enOrden ? [v[0], v[1]] : [v[1], v[0]]);
  c.gol = ord(ll.global ?? ll.ida);
  c.gana = eq[0] === ll.ganador ? 0 : 1;
  c.pen = !!ll.penales;
  const L = equiposAdmin(), cod = eq.map((id) => L.find((e) => e.id === id)?.code ?? "?");
  const l1 = `${cod[0]} ${c.gol[0]}-${c.gol[1]} ${cod[1]}${c.pen ? " PEN" : ""}`;
  let l2 = "";
  if (!ll.unica && ll.vuelta) {
    // ida = [a, b] (a local); vuelta = [b, a] (b local); penales de la vuelta = [b, a]
    const ida = ord(ll.ida), vta = ord([ll.vuelta[1], ll.vuelta[0]]);
    l2 = `IDA ${ida[0]}-${ida[1]} VUELTA ${vta[0]}-${vta[1]}`;
    if (c.pen) { const p = ord([ll.penales[1], ll.penales[0]]); l2 = `${l2} · PENALES ${p[0]}-${p[1]}`; }
  } else if (c.pen) { const p = ord(ll.penales); l2 = `PENALES ${p[0]}-${p[1]}`; }
  else if (ll.prorroga) l2 = "CON PRÓRROGA";
  c.det = l2 ? `${l1}\n${l2}` : l1;
  return c;
}

const enPlayoff = () => Admin.comp === "champions" && !Admin.verOctavos;

function modeloLlaves() {
  const g = Llaves.geo, est = Admin.inst.estado(), cu = est.cuadro, cols = [];
  if (enPlayoff()) {
    cols.push((cu.playoff || []).map((ll) => cruceLlave(ll, [ll.a, ll.b])));
    return { cols, final: null, playoff: true, campeon: null };
  }
  cols.push(Admin.comp === "mundial"
    ? (cu.dieciseisavos || []).map((ll) => cruceLlave(ll, [ll.a, ll.b]))
    : (cu.orden || []).map((p) => { const ll = cu.octavos[p - 1]; return cruceLlave(ll, [ll.a, ll.b]); }));
  for (let r = 1; r <= g.NR; r++) {
    const prev = cols[r - 1], lista = cu[g.fases[r]] || [], fila = [];
    for (let j = 0; j < prev.length / 2; j++) {
      // casilla k = ganador del cruce 2j + k de la ronda anterior (verificado con Motor2: así arma el cuadro)
      const w = [0, 1].map((k) => { const p = prev[2 * j + k]; return p && p.gana !== null ? p.eq[p.gana] : null; });
      fila.push(cruceLlave(lista[j] || null, w));
    }
    cols.push(fila);
  }
  const final = cols.pop()[0];
  return { cols, final, playoff: false, campeon: est.campeon };
}

/* ── tiempos de animación ── */
const pasoAnim = (t, ini, dur, n) => (t < ini ? 0 : t >= ini + dur ? 1 : Math.floor(((t - ini) / dur) * n) / n);
const cuadroX = (dt) => (dt < 0 ? 0 : Math.min(4, Math.floor(dt / (LLAVE_T.X / 4))));
// pop: 0 → 1.25 → 1 en 3 pasos (antes de empezar no se ve)
const escalaPop = (dt) => (dt < 0 ? 0 : dt < 53 ? 0.5 : dt < 107 ? 1.25 : dt < 160 ? 1.1 : 1);
function filtroPerdedor(t, ini) {
  if (t < ini) return "none";
  return t < ini + LLAVE_T.OSCURECE / 2 ? "grayscale(.5) brightness(.8)" : "grayscale(1) brightness(.6)";
}

/* ── dibujo ── */
function lineaLlave(c, s, color) {
  const horiz = s.ya === s.yb;
  if (horiz) {
    const L = Math.abs(s.xb - s.xa) * s.f;
    c.fillStyle = color; c.fillRect(s.xb < s.xa ? s.xa - L : s.xa, s.ya - 2, L, 4);
  } else {
    const L = (Math.abs(s.yb - s.ya) + 4) * s.f;
    c.fillStyle = color; c.fillRect(s.xa - 2, s.yb < s.ya ? s.ya + 2 - L : s.ya - 2, 4, L);
  }
}

function marcoInterior(c, x, y, w, h, e, color) {
  c.fillStyle = color;
  c.fillRect(x, y, w, e); c.fillRect(x, y + h - e, w, e); c.fillRect(x, y, e, h); c.fillRect(x + w - e, y, e, h);
}

function insigniaLlave(c, id, x, y, w, h, esc, filtro) {
  const eq = eqPorId(id);
  if (!eq || esc <= 0) return;
  c.save();
  c.filter = filtro;
  const cx = x + w / 2, cy = y + h / 2;
  c.translate(cx, cy); c.scale(esc, esc);
  c.imageSmoothingEnabled = false;
  // casillas 48×32 / 48×48 (×1) y la final 96×64 (bandera ×2) / 96×96 (escudo 96)
  c.drawImage(insigniaPara(eq, h), -w / 2, -h / 2, w, h);
  c.restore();
}

function xLlaveDibujo(c, cuadro, x, y, lado) {
  if (cuadro <= 0 || !IMG_LLAVES.marcas.complete) return;
  c.drawImage(IMG_LLAVES.marcas, cuadro * 16, 0, 16, 16, x, y, lado, lado);
}

function texto(c, txt, x, y, color, alin = "left", fuente = "16px 'Mundial Pixel', monospace") {
  c.font = fuente; c.fillStyle = color; c.textAlign = alin; c.textBaseline = "top";
  c.fillText(String(txt), x, y);
}

function dibujarLlaves(ahora) {
  const g = Llaves.geo, c = Llaves.ctx, M = Llaves.modelo, T = LLAVE_T;
  if (!M || !c) return;
  const t = Llaves.t0 == null ? 1e9 : ahora - Llaves.t0, ult = Llaves.ult;
  c.clearRect(0, 0, 1280, 720);
  c.imageSmoothingEnabled = false;
  Llaves.cajas = [];

  // 1) líneas: grises (estructura) y doradas (camino del ganador, 3 tramos de 160 ms)
  const grises = [], oros = [];
  if (!M.playoff) M.cols.forEach((fila, r) => fila.forEach((p, j) => {
    const half = fila.length / 2, der = j >= half, m = der ? j - half : j, x = xLlave(g, r, der), d = m * T.ESCALON;
    const x0 = der ? x - g.GAP : x + g.A + g.GAP;
    const x1 = r === g.NR - 1 ? (der ? 748 : 532) : (der ? 1280 - g.XS[r + 1] : g.XS[r + 1]);
    const mx = Math.round((x0 + x1) / 4) * 2;
    const y0 = cyLlave(g, r, m, 0), y1 = cyLlave(g, r, m, 1), ym = (y0 + y1) / 2, yd = r === g.NR - 1 ? g.CY : ym;
    for (const [xa, ya, xb, yb] of [[x0, y0, mx, y0], [x0, y1, mx, y1], [mx, y0, mx, y1], [mx, ym, mx, yd], [mx, yd, x1, yd]]) {
      grises.push({ xa, ya, xb, yb, f: 1 });
    }
    if (p.gana !== null) {
      const yg = p.gana ? y1 : y0, an = r === ult, t0 = T.LINEA_INI + d;
      const f = (k) => (an ? pasoAnim(t, t0 + k * T.TRAMO, T.TRAMO, 4) : 1);
      oros.push({ xa: x0, ya: yg, xb: mx, yb: yg, f: f(0) }, { xa: mx, ya: yg, xb: mx, yb: yd, f: f(1) },
        { xa: mx, ya: yd, xb: x1, yb: yd, f: f(2) });
    }
  }));
  grises.forEach((s) => lineaLlave(c, s, "#33335c"));
  oros.forEach((s) => s.f > 0 && lineaLlave(c, s, "#ffd400"));

  // 2) copa: apagada hasta que hay campeón
  const copa = Admin.comp === "mundial" ? IMG_LLAVES.oro : IMG_LLAVES.plata;
  if (copa.complete) {
    c.save();
    c.filter = M.campeon && (ult !== g.NR || t >= T.TITULO) ? "none" : "brightness(.55)";
    c.drawImage(copa, 576, g.COPA, 128, 136);
    c.restore();
  }

  // 3) casillas de cada ronda
  M.cols.forEach((fila, r) => fila.forEach((p, j) => {
    const half = fila.length / 2, der = j >= half, m = der ? j - half : j, x = xLlave(g, r, der), d = m * T.ESCALON;
    const an = r === ult, jug = p.gana !== null;
    for (const k of [0, 1]) {
      const y = cyLlave(g, r, m, k), top = y - g.H / 2, id = p.eq[k], hay = !!id;
      const gk = jug && p.gana === k, per = jug && !gk;
      // pop: la columna siguiente a la recién jugada recibe a sus equipos cuando llega la línea
      let popIni = null;
      if (ult !== null && r === ult + 1) popIni = ult < 0 ? (2 * m + k) * (T.ESCALON / 2) : T.LINEA_INI + 3 * T.TRAMO + (2 * m + k) * T.ESCALON;
      const esc = popIni === null ? 1 : escalaPop(t - popIni);
      const neutral = an && t < T.REVELA + d;
      const marco = neutral ? "#6a6a9c" : gk ? "#ffd400" : per ? "#4a2030" : hay ? "#6a6a9c" : "#2c2c4e";
      c.fillStyle = !neutral && gk ? "#2b2400" : "#0f0f1e";
      c.fillRect(x, top, g.A, g.H);
      marcoInterior(c, x, top, g.A, g.H, 2, marco);
      if (hay) insigniaLlave(c, id, x + 2, top + 2, g.A - 4, g.H - 4, esc,
        per ? (an ? filtroPerdedor(t, T.REVELA + T.X + d) : "grayscale(1) brightness(.6)") : "none");
      if (per) xLlaveDibujo(c, an ? cuadroX(t - T.REVELA - d) : 4, x + (g.A - 32) / 2, top + (g.H - 32) / 2, 32);
      // código: fuera de la casilla en la primera columna, debajo en las demás
      if (hay && (popIni === null || t >= popIni + 80)) {
        const cc = neutral ? "#ffffff" : per ? "#7d7da0" : gk ? "#ffd400" : "#ffffff", cod = eqPorId(id)?.code ?? "";
        if (r === 0) texto(c, cod, der ? x + g.A + 8 : x - 56, y - 8, cc);
        else texto(c, cod, x + 2, top + g.H + 6, cc);
      }
      // goles (global en ida y vuelta) y P de penales
      if (jug && (!an || t >= d + 80)) {
        texto(c, p.gol[k], der ? x - 6 : x + g.A + 6, y - 8, gk ? "#ffd400" : "#7d7da0", der ? "right" : "left");
        if (gk && p.pen) texto(c, "P", der ? x - 18 : x + g.A + 8, y + 10, "#ffd400", "left", "16px Silkscreen, monospace");
      }
      Llaves.cajas.push({ x, y: top, w: g.A, h: g.H, p, id });
    }
  }));

  // 4) la final, en el centro
  const f = M.final;
  [532, 648].forEach((x, k) => {
    const id = f?.eq[k] ?? null, hay = !!id, jug = !!f && f.gana !== null, gk = jug && f.gana === k, per = jug && !gk;
    const an = ult === g.NR, neutral = an && t < T.REVELA, top = g.FTOP;
    const popIni = ult === g.NR - 1 ? T.LINEA_INI + 3 * T.TRAMO : null;
    const esc = popIni === null ? 1 : escalaPop(t - popIni);
    c.fillStyle = neutral ? "#ffffff" : gk ? "#ffd400" : per ? "#4a2030" : hay ? "#ffffff" : "#33335c";
    c.fillRect(x - 4, top - 4, 108, g.FH + 8);
    c.fillStyle = "#0f0f1e"; c.fillRect(x, top, 100, g.FH);
    if (hay) insigniaLlave(c, id, x + 2, top + 2, 96, g.FH - 4, esc,
      per ? (an ? filtroPerdedor(t, T.REVELA + T.X) : "grayscale(1) brightness(.6)") : "none");
    if (per) xLlaveDibujo(c, an ? cuadroX(t - T.REVELA) : 4, x + 18, top + (g.FH - 64) / 2, 64);
    const cc = neutral ? "#ffffff" : per ? "#7d7da0" : gk ? "#ffd400" : "#ffffff";
    if (hay && (popIni === null || t >= popIni + 80)) texto(c, eqPorId(id)?.code ?? "", x + 50, top + g.FH + 16, cc, "center");
    texto(c, jug && !neutral ? f.gol[k] : "-", x + 50, top + g.FH + 44, jug && !neutral ? cc : "#ffffff", "center",
      "32px 'Mundial Pixel', monospace");
    if (jug && !neutral && gk && f.pen) texto(c, "P", x + 66, top + g.FH + 60, "#ffd400", "left", "16px Silkscreen, monospace");
    if (f) Llaves.cajas.push({ x, y: top, w: 100, h: g.FH, p: f, id });
  });

  // título de la ronda (DOM)
  const tit = tituloLlaves(t);
  if (tit !== Llaves.titulo) { Llaves.titulo = tit; const h = $("#llv-titulo"); if (h) h.textContent = tit; }
}

function rondaLlaves() {
  const ra = Admin.inst.rondaActual;
  if (!ra) return Llaves.geo.NR;
  return Llaves.geo.fases.indexOf(ra.split("_")[0]);
}

function tituloLlaves(t) {
  const M = Llaves.modelo, g = Llaves.geo;
  if (M.playoff) return "PLAYOFF";
  if (M.campeon && !(Llaves.ult === g.NR && t < LLAVE_T.TITULO)) return `CAMPEÓN: ${corto(eqPorId(M.campeon))}`;
  return g.rot[Math.min(rondaLlaves(), g.NR)];
}

/* ── bucle de animación ── */
function bucleLlaves(ahora) {
  Llaves.raf = null;
  if (Juego.fase !== "admin" || Admin.pagina !== "llaves") return;
  dibujarLlaves(ahora);
  if (Llaves.t0 !== null && ahora - Llaves.t0 < 3000) { Llaves.raf = requestAnimationFrame(bucleLlaves); return; }
  if (Admin.corre) { Admin.corre = false; Sonido.sfx.campana(); botonesLlaves(); }
}

function animarLlaves(ult) {
  Llaves.modelo = modeloLlaves();
  Llaves.ult = ult;
  Llaves.t0 = performance.now() - (quieto() ? 3000 : 0);
  Admin.corre = true;
  botonesLlaves();
  if (!Llaves.raf) Llaves.raf = requestAnimationFrame(bucleLlaves);
}

/* ── página ── */
function paginaLlaves() {
  titulo(""); pista("");
  Llaves.geo = GEO_LLAVES[Admin.comp];
  const cuerpo = $("#adm-cuerpo");
  cuerpo.innerHTML =
    `<canvas id="llv-lienzo" class="llv-lienzo" width="1280" height="720" aria-label="Cuadro de llaves"></canvas>` +
    `<h1 class="llv-titulo" id="llv-titulo"></h1>` +
    `<div class="llv-detalle" id="llv-detalle" aria-live="polite"></div>` +
    `<div class="llv-botones" id="llv-botones"></div>`;
  Llaves.cv = $("#llv-lienzo");
  Llaves.ctx = Llaves.cv.getContext("2d");
  Llaves.titulo = "";
  Llaves.cv.addEventListener("mousemove", (e) => {
    const caja = cajaBajo(e);
    $("#llv-detalle").textContent = caja?.p.det ?? "";
    Llaves.cv.style.cursor = caja?.id ? "pointer" : "";
  });
  Llaves.cv.addEventListener("mouseleave", () => { $("#llv-detalle").textContent = ""; });
  Llaves.cv.addEventListener("click", (e) => {
    const caja = cajaBajo(e);
    if (caja?.id) { Sonido.asegurar(); Sonido.sfx.tick(); abrirPanelEquipo(caja.id); }
  });
  if (Admin.animarFinal) { Admin.animarFinal = false; animarLlaves(Llaves.geo.NR); Sonido.sfx.publico(); return; }
  Llaves.modelo = modeloLlaves();
  if (!Admin.llavesVistas) { Admin.llavesVistas = true; animarLlaves(-1); return; }   // entrada: la primera columna aparece
  Llaves.ult = null; Llaves.t0 = null;
  botonesLlaves();
  requestAnimationFrame(dibujarLlaves);
}

function cajaBajo(e) {
  const r = Llaves.cv.getBoundingClientRect();
  const x = ((e.clientX - r.left) * 1280) / r.width, y = ((e.clientY - r.top) * 720) / r.height;
  return Llaves.cajas.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h) || null;
}

function botonesLlaves() {
  const cont = $("#llv-botones");
  if (!cont) return;
  const lista = [], inst = Admin.inst, NR = Llaves.geo.NR;
  if (enPlayoff()) {
    if (inst.rondaActual.startsWith("playoff")) lista.push({ txt: "SIMULAR PLAYOFF", fn: simularRondaLlaves });
    else lista.push({ txt: "VER OCTAVOS", fn: verOctavos });
  } else if (!inst.terminado()) {
    lista.push({ txt: rondaLlaves() === NR ? "JUGAR FINAL" : "SIMULAR RONDA", fn: simularRondaLlaves });
    lista.push({ txt: "REINICIAR", clase: "b2", fn: reiniciarLlaves });
  } else {
    lista.push({ txt: "VER CAMPEÓN", fn: () => irPagina("campeon") });
    lista.push({ txt: "REINICIAR", clase: "b2", fn: reiniciarLlaves });
  }
  cont.innerHTML = "";
  for (const a of lista) {
    const b = document.createElement("button");
    b.className = `b ${a.clase || "b1"}`;
    b.textContent = a.txt;
    b.disabled = Admin.corre;
    b.addEventListener("click", () => { if (Admin.corre) return; Sonido.asegurar(); Sonido.sfx.seleccion(); a.fn(); });
    cont.appendChild(b);
  }
}

// Una ronda (ida y vuelta juntas en la Champions). La final se juega como combate.
function simularRondaLlaves() {
  if (Admin.corre || Admin.inst.terminado()) return;
  const inst = Admin.inst;
  if (enPlayoff()) {
    jugarRondaAdmin(); jugarRondaAdmin();             // playoff_ida y playoff_vuelta
    Sonido.sfx.silbato();
    animarLlaves(0);
    return;
  }
  const r = rondaLlaves();
  if (r === Llaves.geo.NR) { jugarFinalAdmin(); return; }
  jugarRondaAdmin();
  if (inst.rondaActual?.endsWith("_vuelta")) jugarRondaAdmin();
  Sonido.sfx.silbato();
  animarLlaves(r);
}

function verOctavos() {
  Admin.verOctavos = true;
  Llaves.titulo = "";
  animarLlaves(-1);
}

// La final: Motor2 la juega y se ve como combate pixel art; al volver, el cuadro la anima.
function jugarFinalAdmin() {
  const r = jugarRondaAdmin(), p = r.partidos[0];
  const A = eqPorId(p.local), B = eqPorId(p.visita), comp = COMPETICIONES[Admin.comp];
  const res = resultadoDePartido(p, A, B);
  Admin.alcanzada = Math.max(Admin.alcanzada, PAGINA_TAB.campeon);
  transicionPixel(() => verEnPelea(res, {
    titulo: `LA FINAL · ${comp.nombre}`,
    celebrar: { titulo: `¡${comp.campeon}!`, sub: res.ganador ? res.ganador.nombre.toUpperCase() : "" },
    volver: () => { setFase("admin"); Admin.animarFinal = true; irPagina("llaves"); },
  }));
}

// REINICIAR: vuelve a jugar las llaves con la fase de grupos / liga ya jugada (resultados fijos).
function reiniciarLlaves() {
  const fin = Admin.finGrupos;
  if (!fin) return;
  const fijos = Admin.registro.slice(0, fin.n);
  let inst = null;
  for (let k = 0; k < 400; k++) { inst = crearTorneoAdmin(fijos); if (firmaTabla(inst) === fin.firma) break; }
  Admin.inst = inst;
  Admin.registro = fijos;
  Admin.eloVista = { ...fin.elo };
  Admin.historialElo = JSON.parse(JSON.stringify(fin.hist));
  Object.assign(Admin, { verOctavos: false, llavesVistas: false, alcanzada: PAGINA_TAB.llaves,
    campeonVisto: false, statsTab: null, statsSel: 0 });
  irPagina("llaves");
}

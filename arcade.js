/* ════════════════════════════════════════════════════════════════════
   arcade.js — Mundial Fighter: escenario 1280×720 y pantallas del diseño
   (docs/diseno/): INICIO, SELECCIÓN en rejilla y TOP DEL DÍA.
   Script clásico: usa los globales de app.js (Juego, Sonido, EQUIPOS…).
   ════════════════════════════════════════════════════════════════════ */
"use strict";

/* ── escenario: 1280×720 lógico, escalado a la ventana ──────────────
   El arte vive a 640×360 (×2 en el escenario). Si cabe a escala ≥ 1 se usan
   múltiplos de 0,5 (arte ×2, ×3, ×4: píxeles enteros); si no, se reduce. */
function ajustarEscenario() {
  const libreW = window.innerWidth;
  const nav = document.fullscreenElement ? 0 : ($("#nav-principal")?.offsetHeight ?? 0);
  const libreH = window.innerHeight - nav - (document.fullscreenElement ? 0 : 28);
  let esc = Math.min(libreW / 1280, libreH / 720);
  if (esc >= 1) esc = Math.floor(esc * 2) / 2;
  esc = Math.max(0.35, esc);
  document.documentElement.style.setProperty("--esc", String(esc));
}

/* ── 1 · INICIO ──────────────────────────────────────────────────── */
function elegirCompeticionJuego(comp) {
  Sonido.asegurar(); Sonido.sfx.seleccion();
  elegirCompeticion(comp);
  transicionPixel(() => { reiniciarJuego(); mostrarSeleccion(); });
}

function abrirTop() {
  Sonido.asegurar(); Sonido.sfx.seleccion();
  actualizarTablaCampeones();
  $("#panel-top").classList.add("activa");
  $("#top-cerrar").focus();
}
function cerrarTop() {
  $("#panel-top").classList.remove("activa");
  $("#btn-record").focus();
}

// Teclado en INICIO: ←/→ entre MUNDIAL y CHAMPIONS; ENTER/ESPACIO elige.
function manejarTeclaInicio(e) {
  if ($("#panel-top").classList.contains("activa")) {
    if (e.code === "Escape" || e.code === "Enter" || e.code === "Space") { e.preventDefault(); cerrarTop(); }
    return true;
  }
  const botones = [$("#btn-mundial"), $("#btn-champions")];
  const i = botones.indexOf(document.activeElement);
  if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
    e.preventDefault();
    botones[e.code === "ArrowLeft" ? 0 : 1].focus();
    Sonido.sfx.tick();
    return true;
  }
  if ((e.code === "Enter" || e.code === "Space") && !$("#fase-start").contains(document.activeElement)) {
    e.preventDefault();
    botones[0].click();
    return true;
  }
  return i >= 0 && (e.code === "Enter" || e.code === "Space"); // el botón con foco ya recibe su click
}

/* ── 2 · SELECCIÓN: rejilla arcade 1P / 2P ───────────────────────────
   1P = el equipo que crees que GANARÁ (predicción 0); 2P = su rival.
   Un clic fija el equipo del turno y pasa el turno al otro jugador; el
   hover muestra el equipo en la ficha y en el peleador del turno activo. */
const Sel = { comp: null, p1: 0, p2: 1, turno: 1, hover: null };
const COLOR_FORMA = { V: "#3ddc6a", E: "#c8c8dc", D: "#ff2e4d" };

// Canvas de la insignia del kit (sprites.js) a tamaño nativo: bandera 48×32 o escudo 48×48.
function iconoEquipo(eq) {
  const cv = document.createElement("canvas");
  pintarBanderaEn(cv, eq);
  return cv;
}

// Dibuja un sprite en un <canvas> a su tamaño nativo (el CSS lo amplía a escala entera).
function pintarNativo(cv, src) {
  if (!src) return;
  if (cv.width !== src.width) cv.width = src.width;
  if (cv.height !== src.height) cv.height = src.height;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(src, 0, 0);
}

function construirRejilla() {
  const rejilla = $("#sel-rejilla");
  rejilla.querySelectorAll(".sel-casilla").forEach((c) => c.remove());
  const cursor1 = $("#sel-cursor-1");
  SELECCIONES.forEach((eq, i) => {
    const b = document.createElement("button");
    b.className = "sel-casilla";
    b.dataset.i = i;
    b.setAttribute("aria-label", eq.nombre);
    b.appendChild(iconoEquipo(eq));
    b.addEventListener("mouseenter", () => verCasilla(i));
    b.addEventListener("focus", () => verCasilla(i));
    b.addEventListener("click", () => elegirCasilla(i));
    rejilla.insertBefore(b, cursor1);
  });
}

function verCasilla(i) {
  if (Sel.hover === i) return;
  Sel.hover = i;
  Sonido.sfx.tick();
  pintarSeleccion();
}

function elegirCasilla(i) {
  Sonido.asegurar();
  const otro = Sel.turno === 1 ? Sel.p2 : Sel.p1;
  if (i === otro) [Sel.p1, Sel.p2] = [Sel.p2, Sel.p1]; // elegir el del rival intercambia los dos
  else if (Sel.turno === 1) Sel.p1 = i; else Sel.p2 = i;
  Sel.turno = Sel.turno === 1 ? 2 : 1;
  Sel.hover = null;
  Sonido.sfx.seleccion();
  pintarSeleccion();
}

// Peleador de la selección: 80×110 (16×22 ×5, con la camiseta real) mostrado ×3 por el CSS.
function pintarLuchador(cv, eq, pal) {
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cv.width, cv.height);
  const src = spritePeleador("idle", eq, pal, 5);
  ctx.drawImage(src, 0, 0, cv.width, cv.height);
}

function pintarSeleccion() {
  const L = SELECCIONES, v = Sel.hover;
  const a = v !== null && Sel.turno === 1 ? v : Sel.p1;
  const b = v !== null && Sel.turno === 2 ? v : Sel.p2;
  const foco = L[v !== null ? v : (Sel.turno === 2 ? Sel.p2 : Sel.p1)];
  const pos = (i) => [(i % 12) * 60 - 4, Math.floor(i / 12) * 60 - 4];
  const [x1, y1] = pos(a), [x2, y2] = pos(b);
  Object.assign($("#sel-cursor-1").style, { left: x1 + "px", top: y1 + "px" });
  Object.assign($("#sel-cursor-2").style, { left: x2 + "px", top: y2 + "px" });
  // peleadores grandes con el palette swap del combate (mismo contraste)
  // (el mismo equipo en los dos lados: con visual, parKits ya pone el suplente al 2P)
  const [palA, palB] = a === b && !L[a].visual
    ? [{ c1: L[a].colorPrimario, c2: L[a].colorSecundario }, { c1: L[b].colorSecundario, c2: L[b].colorPrimario }]
    : paletasConContraste(L[a], L[b]);
  pintarLuchador($("#sel-luchador-1"), L[a], palA);
  pintarLuchador($("#sel-luchador-2"), L[b], palB);
  $("#sel-n1").textContent = L[a].corto || L[a].nombre;
  $("#sel-n2").textContent = L[b].corto || L[b].nombre;
  const h1 = $("#sel-nombre");
  h1.textContent = foco.nombre;
  h1.classList.toggle("t2", Sel.turno === 2);
  // ficha (Kit-Seleccion): insignia grande, camiseta, short y medias, Elo, ataque, defensa y forma
  const ins = $("#ficha-insignia");
  pintarNativo(ins, insigniaPara(foco, 96));
  ins.classList.toggle("bandera", ins.width !== ins.height);
  ins.setAttribute("aria-label", `${foco.tipo === "club" ? "Escudo" : "Bandera"} de ${foco.nombre}`);
  pintarNativo($("#ficha-camiseta"), Sprites.camiseta(foco));
  pintarNativo($("#ficha-kit"), Sprites.kit(foco));
  $("#ficha-camiseta").setAttribute("aria-label", `Camiseta de ${foco.nombre}`);
  $("#ficha-elo").textContent = Math.round(foco.elo);
  $("#ficha-atq").textContent = foco.gfEsperados.toFixed(2);
  $("#ficha-def").textContent = foco.gcEsperados.toFixed(2);
  const forma = $("#ficha-forma");
  forma.innerHTML = "";
  for (const r of (foco.forma || "").slice(-5)) {
    const q = document.createElement("span");
    q.textContent = r; q.style.background = COLOR_FORMA[r] || "#c8c8dc";
    forma.appendChild(q);
  }
  $("#sel-play").disabled = Sel.p1 === Sel.p2;
}

function mostrarSeleccion() {
  if (Sel.comp !== Juego.competicion) {
    Object.assign(Sel, { comp: Juego.competicion, p1: 0, p2: 1 });
    construirRejilla();
  }
  Sel.turno = 1; Sel.hover = null;
  $("#fase-seleccion").classList.toggle("champions", Juego.competicion === "champions");
  Juego.exhibicion = null; Juego.esLeyenda = false;
  Juego.prediccion = null; Juego.resultado = null;
  Juego.apuestaExacta = [null, null];
  actualizarApuestaExacta();
  $("#fase-resultado").classList.remove("exhibicion");
  $("#fase-ruletas").classList.remove("leyenda");
  ["#panel-matematica", "#panel-cromo", "#panel-perfiles"].forEach((s) => $(s)?.classList.remove("activa"));
  // factor de riesgo de la ronda (el mismo de la escalera original)
  const riesgo = $("#sel-riesgo");
  riesgo.className = "s sel-riesgo";
  riesgo.textContent = "";
  riesgo.removeAttribute("title");
  if (Juego.ronda === 2) {
    riesgo.classList.add("leve"); riesgo.textContent = "RIESGO LEVE";
    riesgo.title = "Arriesgas tu caramelo por 2: el destino se inclina un poco contra tu elección";
  } else if (Juego.ronda === 3) {
    riesgo.classList.add("alto"); riesgo.textContent = "RIESGO ALTO";
    riesgo.title = "Arriesgas 2 caramelos por 4: el destino pesa fuerte contra tu elección";
  }
  setFase("seleccion");
  actualizarHUD();
  pintarSeleccion();
}

// 🛕 La leyenda de Perú (1% en el Mundial): irrumpe como rival de 1P y el jugador
// vuelve a elegir con las cartas de predicción originales (sin ruletas).
function despertarPeru(a) {
  const peru = EXTRAS.find((e) => e.code === "PER");
  Juego.esLeyenda = true; Juego.ladoLeyenda = 1;
  Juego.equipoA = a; Juego.equipoB = peru;
  setFase("ruletas");
  $("#fase-ruletas").classList.add("leyenda");
  mostrarPrediccion();
}

function jugarSeleccion() {
  if (Juego.fase !== "seleccion" || Sel.p1 === Sel.p2) return;
  Sonido.asegurar(); Sonido.sfx.seleccion();
  const a = SELECCIONES[Sel.p1], b = SELECCIONES[Sel.p2];
  const hayPeru = EXTRAS.some((e) => e.code === "PER");
  if (Juego.competicion === "mundial" && hayPeru && (Math.random() < 0.01 || window.__peruTest)) {
    transicionPixel(() => despertarPeru(a));
    return;
  }
  Juego.esLeyenda = false;
  Juego.equipoA = a; Juego.equipoB = b;
  Juego.prediccion = 0; // 1P es el equipo que el jugador cree que gana
  transicionPixel(iniciarCombate);
}

// Teclado en SELECCIÓN: flechas mueven el foco por la rejilla; ENTER elige la casilla
// con foco (o juega si el foco no está en la rejilla); ESC vuelve a INICIO.
function manejarTeclaSeleccion(e) {
  const casillas = $$("#sel-rejilla .sel-casilla");
  const i = casillas.indexOf(document.activeElement);
  const mov = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -12, ArrowDown: 12 }[e.code];
  if (mov !== undefined) {
    e.preventDefault();
    const base = i >= 0 ? i : (Sel.turno === 1 ? Sel.p1 : Sel.p2);
    const j = i >= 0 ? base + mov : base;
    if (j >= 0 && j < casillas.length) casillas[j].focus();
    return true;
  }
  if (e.code === "Escape") { e.preventDefault(); $("#sel-inicio").click(); return true; }
  if ((e.code === "Enter" || e.code === "Space") && !$("#fase-seleccion").contains(document.activeElement)) {
    e.preventDefault(); jugarSeleccion(); return true;
  }
  return false;
}

/* ── arranque (lo llama init() de app.js) ────────────────────────── */
function iniciarArcade() {
  ajustarEscenario();
  window.addEventListener("resize", ajustarEscenario);
  document.addEventListener("fullscreenchange", ajustarEscenario);
  $("#escenario").dataset.fase = Juego.fase;

  $$("#fase-start [data-comp]").forEach((b) => b.addEventListener("click", () => elegirCompeticionJuego(b.dataset.comp)));
  $("#btn-record").addEventListener("click", abrirTop);
  $("#top-cerrar").addEventListener("click", cerrarTop);
  $("#sel-play").addEventListener("click", jugarSeleccion);
  $("#sel-inicio").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    transicionPixel(() => { reiniciarJuego(); setFase("start"); $("#btn-mundial").focus(); });
  });
  $("#sel-admin").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    if (typeof abrirAdmin === "function") transicionPixel(abrirAdmin);
  });
  $("#sel-rejilla").addEventListener("mouseleave", () => { Sel.hover = null; pintarSeleccion(); });
  $("#btn-actualizar").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    if (typeof abrirModalDatos === "function") abrirModalDatos();
  });

  // el teclado de las pantallas del diseño va antes que el del juego original
  document.addEventListener("keydown", (e) => {
    if (!$("#pantalla-juego").classList.contains("activa")) return;
    if ($("#modal-datos").classList.contains("activa")) return;   // el modal maneja su propio teclado
    if (Juego.fase === "start" && !Juego.demo && manejarTeclaInicio(e)) e.stopImmediatePropagation();
    else if (Juego.fase === "seleccion" && !Juego.demo && manejarTeclaSeleccion(e)) e.stopImmediatePropagation();
  }, true);
}

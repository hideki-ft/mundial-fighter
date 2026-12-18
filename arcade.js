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
  transicionPixel(() => { reiniciarJuego(); iniciarRuletas(); });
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

/* ── arranque (lo llama init() de app.js) ────────────────────────── */
function iniciarArcade() {
  ajustarEscenario();
  window.addEventListener("resize", ajustarEscenario);
  document.addEventListener("fullscreenchange", ajustarEscenario);
  $("#escenario").dataset.fase = Juego.fase;

  $$("#fase-start [data-comp]").forEach((b) => b.addEventListener("click", () => elegirCompeticionJuego(b.dataset.comp)));
  $("#btn-record").addEventListener("click", abrirTop);
  $("#top-cerrar").addEventListener("click", cerrarTop);
  $("#btn-actualizar").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    if (typeof abrirModalDatos === "function") abrirModalDatos();
  });

  // el teclado de las pantallas del diseño va antes que el del juego original
  document.addEventListener("keydown", (e) => {
    if (!$("#pantalla-juego").classList.contains("activa")) return;
    if (Juego.fase === "start" && !Juego.demo && manejarTeclaInicio(e)) e.stopImmediatePropagation();
  }, true);
}

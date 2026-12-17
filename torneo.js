/* ════════════════════════════════════════════════════════════════════
   torneo.js — MODO TORNEO: la Champions 2026-27 y el Mundial 2026 enteros,
   ronda a ronda, con Motor2 (motor2/torneoUCL.js y motor2/torneoMundial.js).

   · La instancia paso a paso de Motor2 juega cada ronda (.siguiente()) y da
     tabla, grupos, cuadro, panel de equipos e historial (.estado()).
   · Tras cada ronda se piden 2 000 torneos de Montecarlo a un Web Worker
     (motor2/worker.js) desde ese mismo estado → P(campeón) en vivo.
   · "Desde hoy" reproduce los resultados reales del calendario y simula el
     resto. Sin fuga: la P(campeón) de cada ronda solo usa lo jugado ANTES de
     la ronda siguiente (opción `desde` = fecha de esa ronda).
     "Desde cero" lo simula todo.
   Script clásico: usa los globales de app.js (Motor2, PARAMS, EQUIPOS, …).
   ════════════════════════════════════════════════════════════════════ */
"use strict";

const N_MONTECARLO = 2000;               // torneos por ronda para la P(campeón) en vivo
const VELOCIDADES = [1, 2, 4];
const ESPERA_AUTO = [1700, 900, 450];    // ms entre rondas en AUTO a ×1, ×2 y ×4
const ALTO_FILA = 24;                    // px de cada fila de la tabla de liga (36 filas)
const PARTIDOS_POR_RONDA = { liga: 18, grupos: 24, playoff: 8, dieciseisavos: 16, octavos: 8, cuartos: 4, semis: 2, final: 1 };
const FASES_CUADRO = {
  champions: ["playoff", "octavos", "cuartos", "semis", "final"],
  mundial: ["dieciseisavos", "octavos", "cuartos", "semis", "final"],
};
const ETIQUETAS_CUADRO = {
  champions: ["PLAYOFF", "8VOS", "4TOS", "SEMIS"],
  mundial: ["16AVOS", "8VOS", "4TOS", "SEMIS"],
};
const NOMBRE_FASE = {
  playoff: "PLAYOFF", dieciseisavos: "DIECISEISAVOS", octavos: "OCTAVOS",
  cuartos: "CUARTOS", semis: "SEMIFINAL", final: "FINAL",
};
// Antes del sorteo de octavos, las 8 líneas del cuadro van en un orden provisional
// con la forma del de Motor2: [1, x, y, z, 2, x', y', z'] (x ∈ {7,8}, y ∈ {3,4}, z ∈ {5,6}).
const ORDEN_PROVISIONAL = [1, 7, 3, 5, 2, 8, 4, 6];
const COLORES_CURVA = ["#ffd400", "#21e6c1", "#ff2e63", "#9b7bff"];

const Torneo = {
  comp: null, desde: "cero", semilla: 2026,
  mod: null, params: null, cal: null, inst: null, estado: null,
  rondas: [], hechas: 0, reales: 0,
  equipos: {},          // id de Motor2 → equipo del juego (nombre, código, colores)
  curva: [],            // [{ etiqueta, p: { id: P(campeón) } | null, ms }] — 0 = antes de empezar
  auto: false, vel: 0, timerAuto: null,
  vista: "tabla", rondaVista: -1, posAntes: {}, filas: new Map(),
  worker: null, workerRoto: false, pedidos: new Map(), sigId: 1, pidiendo: 0, generacion: 0,
  nodos: [], hover: null,
  equipoAbierto: null,
  rafCampeon: null, confeti: [],
};
window.__mfMetricas = window.__mfMetricas || { montecarlo: [] }; // tiempos del Montecarlo (pruebas)

/* — utilidades — */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const conSigno = (n) => (n > 0 ? `+${n}` : String(n));
const pct = (p) => (p == null ? "—" : p >= 0.9995 ? "100%" : p <= 0 ? "0%" : p < 0.001 ? "<0.1%" : `${(p * 100).toFixed(1)}%`);
const semillaAlAzar = () => 1 + Math.floor(Math.random() * 999999);
const esChampions = () => Torneo.comp === "champions";
const pantallaTorneoActiva = () => $("#pantalla-torneo").classList.contains("activa");

function eqT(id) {
  return Torneo.equipos[id] || {
    id, nombre: String(id), code: String(id).slice(0, 3).toUpperCase(),
    tipo: esChampions() ? "club" : "seleccion", colorPrimario: "#8a8aa8", colorSecundario: "#33335c",
  };
}

// Nombre de una ronda de Motor2 ("jornada_3", "octavos_ida", "grupos_2", "final") → textos.
function infoRonda(nombre) {
  if (!nombre) return { corto: "FIN", largo: "TORNEO TERMINADO", fase: null, pierna: 0 };
  let m = /^jornada_(\d+)$/.exec(nombre);
  if (m) return { corto: `J${m[1]}`, largo: `JORNADA ${m[1]} DE 8`, fase: "liga", jornada: +m[1], pierna: 0 };
  m = /^grupos_(\d+)$/.exec(nombre);
  if (m) return { corto: `G${m[1]}`, largo: `GRUPOS · FECHA ${m[1]} DE 3`, fase: "grupos", jornada: +m[1], pierna: 0 };
  const [fase, pierna] = nombre.split("_");
  const pi = pierna === "ida" ? 1 : pierna === "vuelta" ? 2 : 0;
  const corto = { playoff: "PO", dieciseisavos: "16AVOS", octavos: "8VOS", cuartos: "4TOS", semis: "SEMIS", final: "FINAL" }[fase] || fase.toUpperCase();
  const largo = { playoff: "PLAYOFF", dieciseisavos: "DIECISEISAVOS DE FINAL", octavos: "OCTAVOS DE FINAL",
    cuartos: "CUARTOS DE FINAL", semis: "SEMIFINALES", final: "LA FINAL" }[fase] || fase.toUpperCase();
  return {
    corto: corto + (pi === 1 ? "·I" : pi === 2 ? "·V" : ""),
    largo: largo + (pi === 1 ? " (IDA)" : pi === 2 ? " (VUELTA)" : ""), fase, pierna: pi,
  };
}

/* — calendario real: qué rondas ya se jugaron y desde qué fecha — */
function partidosDelCalendario(nombre) {
  const info = infoRonda(nombre), cal = (Torneo.cal && Torneo.cal.partidos) || [];
  if (info.jornada) return cal.filter(p => p.fase === info.fase && p.jornada === info.jornada);
  return cal.filter(p => p.fase === info.fase && (p.pierna || 0) === info.pierna);
}
function rondaYaJugada(nombre) {
  if (!nombre) return false;
  const lista = partidosDelCalendario(nombre);
  return lista.length === PARTIDOS_POR_RONDA[infoRonda(nombre).fase] &&
    lista.every(p => p.estado === "jugado" && p.gl != null);
}
function fechaRonda(nombre) {
  if (!nombre) return null;
  const fechas = partidosDelCalendario(nombre).map(p => p.fecha).filter(Boolean).sort();
  return fechas[0] || null;
}

/* ════════════════════════════════════════════════════════════════════
   CICLO DEL TORNEO
   ════════════════════════════════════════════════════════════════════ */
function abrirTorneo(comp, desde) {
  if (!Motor2 || !PARAMS[comp] || (comp === "champions" && !CALENDARIO_UCL)) {
    avisoToast("⚠ MOTOR2 TODAVÍA NO CARGÓ");
    return;
  }
  Torneo.comp = comp;
  Torneo.desde = desde === "hoy" ? "hoy" : "cero";
  Torneo.equipos = Object.fromEntries(EQUIPOS[comp].map(e => [e.id, e]));
  precalentarMontecarlo(comp); // no hace nada si ya se calentó desde el selector
  nuevaSimulacion(semillaAlAzar());
  setFase("start");
  irAPantalla("torneo");
}

function nuevaSimulacion(semilla) {
  Torneo.generacion++; // respuestas de Montecarlo de la simulación anterior se descartan
  Torneo.pidiendo = 0;
  pararAuto();
  cerrarPanelesTorneo();
  Torneo.semilla = semilla;
  $("#t-semilla").value = semilla;
  const champ = esChampions();
  Torneo.mod = champ ? Motor2.torneoUCL : Motor2.torneoMundial;
  Torneo.params = PARAMS[Torneo.comp];
  Torneo.cal = champ ? CALENDARIO_UCL : PARAMS.mundial.torneo;
  let inst = Torneo.mod.crear(Torneo.params, Torneo.cal, { semilla, kSim: 0, desde: "cero" });
  if (Torneo.desde === "hoy") {
    // Instancia en la ronda 0 que, al avanzar, toma los resultados REALES del calendario
    // (crear con desde:'hoy' saltaría lo jugado sin dejar historial, y no habría nada que ver).
    const foto = inst.instantanea();
    foto.opciones = { ...foto.opciones, desde: "hoy" };
    inst = Torneo.mod.restaurar(foto);
  }
  Torneo.inst = inst;
  Torneo.rondas = inst.rondas.slice();
  Torneo.hechas = 0; Torneo.reales = 0;
  Torneo.estado = inst.estado();
  Torneo.curva = [{ etiqueta: "INICIO", p: null }];
  Torneo.posAntes = {}; Torneo.rondaVista = -1; Torneo.vista = "tabla"; Torneo.hover = null;
  construirVistaTabla();
  pedirMontecarlo(0);
  // Champions "desde hoy": las jornadas ya jugadas entran solas, con sus resultados reales.
  // (El Mundial real se revela ronda a ronda: está todo jugado.)
  if (champ && Torneo.desde === "hoy") {
    while (!inst.terminado() && rondaYaJugada(Torneo.rondas[Torneo.hechas])) jugarRonda();
    if (Torneo.reales) avisoToast(`📅 DESDE HOY: ${Torneo.reales} JORNADAS REALES CARGADAS · EL RESTO LO SIMULA MOTOR2`, 3600);
  }
  renderTorneo();
}

function posicionesActuales() {
  const e = Torneo.estado, pos = {};
  if (e.tabla) e.tabla.forEach(f => { pos[f.id] = f.pos; });
  if (e.grupos) Object.values(e.grupos).forEach(fs => fs.forEach(f => { pos[f.id] = f.pos; }));
  return pos;
}

// Juega la ronda siguiente en Motor2 y pide su P(campeón). No dibuja.
function jugarRonda() {
  const antes = posicionesActuales();
  const r = Torneo.inst.siguiente();
  Torneo.hechas++;
  if (r.partidos.length && r.partidos.every(p => p.real)) Torneo.reales++;
  Torneo.estado = Torneo.inst.estado();
  Torneo.posAntes = antes;
  Torneo.rondaVista = -1; // la lista de partidos sigue a la última ronda
  const k = Torneo.curva.push({ etiqueta: infoRonda(r.ronda).corto, p: null }) - 1;
  if (Torneo.inst.terminado()) Torneo.curva[k].p = { [Torneo.estado.campeon]: 1 };
  else pedirMontecarlo(k);
  return r;
}

function siguienteRonda() {
  if (!Torneo.inst || Torneo.inst.terminado()) return false;
  Sonido.asegurar();
  const r = jugarRonda();
  const fase = infoRonda(r.ronda).fase;
  if (fase !== "liga" && fase !== "grupos") Torneo.vista = "cuadro"; // la eliminación directa se ve en el cuadro
  Sonido.sfx.silbato();
  renderTorneo();
  if (Torneo.inst.terminado()) {
    pararAuto();
    setTimeout(() => { if (pantallaTorneoActiva() && Torneo.inst && Torneo.inst.terminado()) celebrarCampeon(); }, 900);
  }
  return true;
}

function alternarAuto() {
  Sonido.asegurar(); Sonido.sfx.seleccion();
  if (Torneo.auto) { pararAuto(); return; }
  if (!Torneo.inst || Torneo.inst.terminado()) return;
  Torneo.auto = true;
  actualizarControles();
  pasoAuto();
}
function pararAuto() {
  Torneo.auto = false;
  clearTimeout(Torneo.timerAuto); Torneo.timerAuto = null;
  actualizarControles();
}
function pasoAuto() {
  clearTimeout(Torneo.timerAuto);
  if (!Torneo.auto) return;
  const turbo = !!window.__torneoTurbo; // bandera de pruebas: AUTO sin pausas
  // espera la P(campeón) de la ronda anterior (tabla y probabilidades van juntas) y que no haya un panel abierto
  if (Torneo.pidiendo > 0 || panelTorneoAbierto()) { Torneo.timerAuto = setTimeout(pasoAuto, turbo ? 20 : 120); return; }
  if (!siguienteRonda() || Torneo.inst.terminado()) { pararAuto(); return; }
  Torneo.timerAuto = setTimeout(pasoAuto, turbo ? 20 : ESPERA_AUTO[Torneo.vel]);
}

/* ════════════════════════════════════════════════════════════════════
   MONTECARLO EN VIVO — 2 000 torneos desde el estado actual (Web Worker)
   ════════════════════════════════════════════════════════════════════ */
function pedirMontecarlo(k) {
  const gen = Torneo.generacion;
  const opciones = {};
  // sin fuga de información: solo cuenta como jugado lo anterior a la próxima ronda
  if (Torneo.desde === "hoy") opciones.desde = fechaRonda(Torneo.rondas[Torneo.hechas]) || "hoy";
  const msg = {
    tipo: "montecarlo", id: Torneo.sigId++, competicion: esChampions() ? "UCL" : "MUNDIAL",
    instantanea: Torneo.inst.instantanea(), n: N_MONTECARLO,
    semilla: (Torneo.semilla * 1009 + k * 7919) % 2147483647, opciones,
  };
  const t0 = performance.now();
  Torneo.pidiendo++;
  actualizarInfoMontecarlo();
  enviarAlWorker(msg).then((r) => {
    if (gen !== Torneo.generacion) return;
    Torneo.pidiendo--;
    const rt = performance.now() - t0;
    window.__mfMetricas.montecarlo.push({
      competicion: msg.competicion, ronda: Torneo.curva[k].etiqueta, ms: Math.round(r.ms), rt: Math.round(rt), worker: !r.enHilo,
    });
    Object.assign(Torneo.curva[k], { p: r.pCampeon, ms: r.ms, enHilo: !!r.enHilo });
    renderProbabilidades();
  }).catch((e) => {
    if (gen !== Torneo.generacion) return;
    Torneo.pidiendo--;
    actualizarInfoMontecarlo();
    avisoToast(`⚠ EL MONTECARLO FALLÓ: ${e.message}`, 4200);
  });
}

function enviarAlWorker(msg) {
  if (!Torneo.worker && !Torneo.workerRoto) {
    try {
      const w = new Worker("motor2/worker.js", { type: "module" });
      w.onmessage = (ev) => {
        const r = ev.data, pend = r && Torneo.pedidos.get(r.id);
        if (!pend) return;
        Torneo.pedidos.delete(r.id);
        if (r.tipo === "error") pend.rechazar(new Error(r.mensaje)); else pend.resolver(r);
      };
      w.onerror = (ev) => {
        // sin Worker de módulo (file://, navegador viejo): se calcula en el hilo principal
        if (ev && ev.preventDefault) ev.preventDefault();
        Torneo.workerRoto = true; w.terminate(); Torneo.worker = null;
        const pend = [...Torneo.pedidos.values()];
        Torneo.pedidos.clear();
        pend.forEach(p => p.alternativa());
      };
      Torneo.worker = w;
    } catch (e) { Torneo.workerRoto = true; }
  }
  if (!Torneo.worker) return montecarloEnHilo(msg);
  return new Promise((resolver, rechazar) => {
    const alternativa = () => montecarloEnHilo(msg).then(resolver, rechazar);
    Torneo.pedidos.set(msg.id, { resolver, rechazar, alternativa });
    try { Torneo.worker.postMessage(msg); } catch (e) { Torneo.pedidos.delete(msg.id); alternativa(); }
  });
}

function montecarloEnHilo(msg) {
  return new Promise((resolver, rechazar) => setTimeout(() => {
    try {
      const t0 = performance.now();
      const mod = msg.competicion === "UCL" ? Motor2.torneoUCL : Motor2.torneoMundial;
      const r = mod.montecarloDesde(msg.instantanea, msg.n, msg.semilla, msg.opciones);
      resolver({ ...r, ms: performance.now() - t0, enHilo: true });
    } catch (e) { rechazar(e); }
  }, 0));
}

// Calentamiento: el primer Montecarlo de un Worker recién creado paga la compilación JIT
// (300–450 ms en vez de ~150). Dos corridas cortas mientras el jugador elige el modo lo evitan.
const precalentados = new Set();
function precalentarMontecarlo(comp) {
  if (precalentados.has(comp) || !Motor2 || !PARAMS[comp] || (comp === "champions" && !CALENDARIO_UCL)) return;
  precalentados.add(comp);
  const champ = comp === "champions", mod = champ ? Motor2.torneoUCL : Motor2.torneoMundial;
  const inst = mod.crear(PARAMS[comp], champ ? CALENDARIO_UCL : PARAMS.mundial.torneo, { semilla: 1, kSim: 0, desde: "cero" });
  const fotos = [inst.instantanea()];
  inst.siguiente();
  fotos.push(inst.instantanea());
  for (const foto of fotos) {
    enviarAlWorker({ tipo: "montecarlo", id: Torneo.sigId++, competicion: champ ? "UCL" : "MUNDIAL",
      instantanea: foto, n: 300, semilla: 7, opciones: {} }).catch(() => {});
  }
}

// la última P(campeón) que ya llegó (la de la ronda en curso puede estar calculándose)
function ultimaCurva() {
  for (let k = Torneo.curva.length - 1; k >= 0; k--) if (Torneo.curva[k].p) return Torneo.curva[k];
  return null;
}
const ultimaProbabilidad = () => { const c = ultimaCurva(); return c ? c.p : null; };

/* ════════════════════════════════════════════════════════════════════
   DIBUJO — barra, progreso, tabla de liga / grupos, cuadro, laterales
   ════════════════════════════════════════════════════════════════════ */
function renderTorneo() {
  if (!Torneo.inst) return;
  actualizarBarra();
  renderProgreso();
  actualizarControles();
  const champ = esChampions();
  $("#t-pestana-tabla").textContent = champ ? "📋 TABLA DE LIGA" : "📋 GRUPOS";
  $$(".t-pestana").forEach(b => b.classList.toggle("activa", b.dataset.vista === Torneo.vista));
  $("#t-vista-tabla").classList.toggle("oculto", Torneo.vista !== "tabla");
  $("#t-vista-cuadro").classList.toggle("oculto", Torneo.vista !== "cuadro");
  $("#t-cuerpo").classList.toggle("ancho", Torneo.vista === "cuadro");
  if (!champ) renderGrupos();
  dibujarCuadroTorneo();
  renderPartidos();
  renderProbabilidades(); // también rellena la tabla de liga (incluye su columna de P(campeón))
}

function actualizarBarra() {
  const c = COMPETICIONES[Torneo.comp], e = Torneo.estado;
  $("#t-titulo").textContent = `🏆 MODO TORNEO — ${c.nombre}`;
  const modo = Torneo.desde === "hoy" ? (esChampions() ? "DESDE HOY" : "MUNDIAL REAL") : "DESDE CERO";
  let estado;
  if (Torneo.inst.terminado()) {
    estado = `TERMINADO · ${c.campeon}: <strong>${esc(eqT(e.campeon).nombre.toUpperCase())}</strong>`;
  } else {
    const real = Torneo.desde === "hoy" && rondaYaJugada(e.ronda);
    estado = `PRÓXIMA: <strong>${infoRonda(e.ronda).largo}</strong>${real ? " · RESULTADOS REALES" : " · LA SIMULA MOTOR2"}`;
  }
  $("#t-estado").innerHTML = `${modo} · RONDA ${Torneo.hechas}/${Torneo.rondas.length} · ${estado}`;
}

function renderProgreso() {
  const hist = Torneo.estado.historial || [];
  const vista = Torneo.rondaVista < 0 ? Torneo.hechas - 1 : Torneo.rondaVista;
  $("#t-progreso").innerHTML = Torneo.rondas.map((nombre, i) => {
    const info = infoRonda(nombre), hecha = i < Torneo.hechas;
    const real = hecha && hist[i] && hist[i].partidos.length && hist[i].partidos.every(p => p.real);
    const cls = hecha ? (real ? "hecha real" : "hecha") : i === Torneo.hechas ? "siguiente" : "";
    return `<button class="t-chip ${cls}${i === vista ? " vista" : ""}" data-i="${i}" ` +
      `title="${info.largo}${real ? " · resultados reales" : ""}">${info.corto}</button>`;
  }).join("");
}

function actualizarControles() {
  const sig = $("#t-siguiente"), auto = $("#t-auto");
  if (!sig) return;
  const fin = !Torneo.inst || Torneo.inst.terminado();
  sig.textContent = fin && Torneo.inst ? "🏆 VER CAMPEÓN" : "▶ SIGUIENTE";
  auto.textContent = Torneo.auto ? "⏸ PAUSA" : "⏯ AUTO";
  auto.classList.toggle("activo", Torneo.auto);
  auto.disabled = fin;
  $("#t-vel").textContent = `VEL ×${VELOCIDADES[Torneo.vel]}`;
}

/* — tabla de la fase de liga (36): filas fijas que se deslizan a su nueva posición — */
function construirVistaTabla() {
  const cont = $("#t-vista-tabla");
  Torneo.filas = new Map();
  if (esChampions()) {
    const filas = Torneo.estado.tabla.map(f =>
      `<div class="t-fila" data-id="${esc(f.id)}">` +
      `<span class="tf-pos"></span><span class="tf-flecha"></span><canvas class="tf-cam pixelado"></canvas>` +
      `<span class="tf-nombre">${esc(eqT(f.id).nombre)}</span>` +
      `<span class="tf-n tf-pj"></span><span class="tf-n tf-g"></span><span class="tf-n tf-e"></span><span class="tf-n tf-p"></span>` +
      `<span class="tf-goles"></span><span class="tf-n tf-dg"></span><span class="tf-pts"></span>` +
      `<span class="tf-forma"></span><span class="tf-pc"></span></div>`).join("");
    cont.innerHTML =
      `<div class="t-fila t-cabecera"><span class="tf-pos">#</span><span class="tf-flecha"></span><span class="tf-cam"></span>` +
      `<span class="tf-nombre">CLUB</span><span class="tf-n">PJ</span><span class="tf-n">G</span><span class="tf-n">E</span><span class="tf-n">P</span>` +
      `<span class="tf-goles">GF:GC</span><span class="tf-n">DG</span><span class="tf-pts">PTS</span><span class="tf-forma">ÚLTIMOS 5</span>` +
      `<span class="tf-pc">P(CAMP.)</span></div>` +
      `<div class="t-tabla" id="t-tabla" style="height:${36 * ALTO_FILA}px">` +
      `<div class="t-zona-linea" style="top:${8 * ALTO_FILA}px"><span>▲ 1–8 DIRECTO A OCTAVOS · 9–24 PLAYOFF ▼</span></div>` +
      `<div class="t-zona-linea roja" style="top:${24 * ALTO_FILA}px"><span>▲ PLAYOFF · 25–36 ELIMINADOS ▼</span></div>` +
      filas + `</div>`;
    cont.querySelectorAll(".t-tabla .t-fila").forEach(el => {
      const id = el.dataset.id, q = (s) => el.querySelector(s);
      pintarBanderaEn(q("canvas"), eqT(id));
      Torneo.filas.set(id, {
        el, pos: q(".tf-pos"), flecha: q(".tf-flecha"), pj: q(".tf-pj"), g: q(".tf-g"), e: q(".tf-e"), p: q(".tf-p"),
        goles: q(".tf-goles"), dg: q(".tf-dg"), pts: q(".tf-pts"), forma: q(".tf-forma"), pc: q(".tf-pc"),
      });
    });
  } else {
    cont.innerHTML = `<div class="t-grupos" id="t-grupos"></div><div class="t-terceros" id="t-terceros"></div>`;
  }
}

const formaHTML = (forma) => (forma || "").split("").map(c => `<i class="fm-${c}">${c}</i>`).join("");

function renderTablaLiga() {
  const pc = ultimaProbabilidad();
  for (const f of Torneo.estado.tabla) {
    const fila = Torneo.filas.get(f.id);
    if (!fila) continue;
    fila.el.style.transform = `translateY(${(f.pos - 1) * ALTO_FILA}px)`;
    fila.el.className = `t-fila z-${f.zona}`;
    const antes = Torneo.posAntes[f.id], dif = antes ? antes - f.pos : 0;
    fila.pos.textContent = f.pos;
    fila.flecha.textContent = dif > 0 ? `▲${dif}` : dif < 0 ? `▼${-dif}` : "";
    fila.flecha.className = "tf-flecha" + (dif > 0 ? " sube" : dif < 0 ? " baja" : "");
    fila.pj.textContent = f.pj; fila.g.textContent = f.g; fila.e.textContent = f.e; fila.p.textContent = f.p;
    fila.goles.textContent = `${f.gf}:${f.gc}`;
    fila.dg.textContent = conSigno(f.dg);
    fila.pts.textContent = f.pts;
    fila.forma.innerHTML = formaHTML(f.forma);
    fila.pc.textContent = pct(pc ? pc[f.id] || 0 : null);
  }
}

/* — fase de grupos del Mundial: 12 mini tablas + ranking de terceros — */
function renderGrupos() {
  const e = Torneo.estado, pc = ultimaProbabilidad();
  if (!$("#t-grupos")) return;
  const pasan = new Set((e.terceros || []).filter(t => t.clasifica).map(t => t.id));
  const filaHTML = (f, zona, extra) => {
    // flechas solo en los grupos (en el ranking de terceros no hay posición anterior comparable)
    const antes = extra ? null : Torneo.posAntes[f.id], dif = antes ? antes - f.pos : 0;
    return `<div class="t-gfila z-${zona}" data-id="${esc(f.id)}">` +
      `<span class="tf-pos">${f.pos}</span>${extra || ""}<canvas class="tf-cam pixelado" data-eq="${esc(f.id)}"></canvas>` +
      `<span class="tf-code">${esc(eqT(f.id).code)}</span>` +
      `<span class="tf-flecha${dif > 0 ? " sube" : dif < 0 ? " baja" : ""}">${dif > 0 ? "▲" : dif < 0 ? "▼" : ""}</span>` +
      `<span class="tf-n">${f.pj != null ? f.pj : ""}</span><span class="tf-n">${conSigno(f.dg)}</span>` +
      `<span class="tf-pts">${f.pts}</span><span class="tf-pc">${pct(pc ? pc[f.id] || 0 : null)}</span></div>`;
  };
  $("#t-grupos").innerHTML = Object.entries(e.grupos).map(([g, filas]) =>
    `<div class="t-grupo"><div class="t-grupo-titulo">GRUPO ${esc(g)}<span>PJ DG PTS P(C)</span></div>` +
    filas.map(f => filaHTML(f, f.zona === "tercero" ? (pasan.has(f.id) ? "tercero-pasa" : "tercero") : f.zona)).join("") +
    `</div>`).join("");
  const terceros = (e.terceros || []).map(t => filaHTML({ ...t, pj: null }, t.clasifica ? "dieciseisavos" : "eliminado",
    `<span class="tf-grupo">${esc(t.grupo)}</span>`)).join("");
  $("#t-terceros").innerHTML =
    `<div class="t-grupo-titulo">MEJORES TERCEROS · PASAN 8 DE 12${e.tablaFinal ? "" : " (SI TERMINARA HOY)"}<span>DG PTS P(C)</span></div>` + terceros;
  $$("#t-vista-tabla canvas[data-eq]").forEach(cv => pintarBanderaEn(cv, eqT(cv.dataset.eq)));
}

/* — cuadro de eliminación directa: la geometría del Modo FIFA (posCajaFifa) — */
function modeloCuadro() {
  const e = Torneo.estado, c = e.cuadro || {}, F = FASES_CUADRO[Torneo.comp];
  const nodos = [];
  const nodo = (r, lado, m, ll, eq) =>
    nodos.push({ r, lado, m, ll, eq, cajas: [posCajaFifa(r, lado, m, 0), posCajaFifa(r, lado, m, 1)] });
  const gan = (fase, i) => (c[fase] && c[fase][i] ? c[fase][i].ganador : null);
  if (!esChampions()) {
    // Mundial: 16avos[i] → octavos[i>>1] → cuartos → semis → final (mitad izquierda = índices bajos)
    const n = [16, 8, 4, 2, 1];
    for (let r = 0; r < 5; r++) for (let i = 0; i < n[r]; i++) {
      const ll = c[F[r]] ? c[F[r]][i] || null : null;
      const lado = r === 4 ? 0 : (i < n[r] / 2 ? 0 : 1), m = r === 4 ? 0 : i % (n[r] / 2);
      nodo(r, lado, m, ll, r === 0 ? [ll ? ll.a : null, ll ? ll.b : null] : [gan(F[r - 1], 2 * i), gan(F[r - 1], 2 * i + 1)]);
    }
  } else {
    // Champions: las 8 líneas de octavos en el orden del cuadro; cada una = cabeza de serie (1–8)
    // contra el ganador de un playoff, que va en la columna exterior.
    const orden = c.orden || ORDEN_PROVISIONAL;
    const cabeza = (p) => (e.tablaFinal ? e.tabla[p - 1].id : null);
    const ganLinea = (p) => (c.octavos && c.octavos[p - 1] ? c.octavos[p - 1].ganador : null);
    for (let s = 0; s < 8; s++) {
      const p = orden[s], lado = s < 4 ? 0 : 1, m = s % 4;
      const oct = c.octavos ? c.octavos[p - 1] : null;
      let po = null;
      if (c.playoff) {
        if (oct) po = c.playoff.find(l => l.ganador === oct.a) || null;
        else { const g = (8 - p) >> 1; po = c.playoff[p % 2 ? 2 * g : 2 * g + 1] || null; } // provisional
      }
      nodo(0, lado, 2 * m, po, [po ? po.a : null, po ? po.b : null]);
      nodo(1, lado, m, oct, oct ? [oct.a, oct.b] : [null, cabeza(p)]);
    }
    for (let k = 0; k < 4; k++) nodo(2, k < 2 ? 0 : 1, k % 2, c.cuartos ? c.cuartos[k] : null, [ganLinea(orden[2 * k]), ganLinea(orden[2 * k + 1])]);
    for (let j = 0; j < 2; j++) nodo(3, j, 0, c.semis ? c.semis[j] : null, [gan("cuartos", 2 * j), gan("cuartos", 2 * j + 1)]);
    nodo(4, 0, 0, c.final ? c.final[0] : null, [gan("semis", 0), gan("semis", 1)]);
  }
  return nodos;
}

function destinoNodo(n) {
  if (n.r === 4) return null;
  if (n.r === 3) return { nodo: Torneo.nodos.find(x => x.r === 4), k: n.lado };
  return { nodo: Torneo.nodos.find(x => x.r === n.r + 1 && x.lado === n.lado && x.m === (n.m >> 1)), k: n.m % 2 };
}

// goles (global si la llave terminó; si no, los de la ida) y penales de un equipo en su llave
function golesEnLlave(ll, id) {
  if (!ll || !id || (id !== ll.a && id !== ll.b)) return { goles: null, pen: null };
  const esA = id === ll.a;
  let goles = null, pen = null;
  if (ll.global) goles = esA ? ll.global[0] : ll.global[1];
  else if (ll.ida) goles = esA ? ll.ida[0] : ll.ida[1];
  if (ll.penales) {
    // Motor2: en una llave a dos partidos los penales vienen como [local, visita] de la vuelta = [b, a]
    const pa = ll.unica ? ll.penales[0] : ll.penales[1], pb = ll.unica ? ll.penales[1] : ll.penales[0];
    pen = esA ? pa : pb;
  }
  return { goles, pen };
}

function dibujarCuadroTorneo() {
  const cv = $("#lienzo-torneo");
  if (!cv || Torneo.vista !== "cuadro" || !Torneo.estado) return;
  const ctx = cv.getContext("2d"), { W, H } = FIFA, ahora = performance.now();
  ctx.imageSmoothingEnabled = false;
  const cielo = ctx.createLinearGradient(0, 0, 0, H);
  cielo.addColorStop(0, "#131333"); cielo.addColorStop(1, "#07070f");
  ctx.fillStyle = cielo; ctx.fillRect(0, 0, W, H);

  Torneo.nodos = modeloCuadro();
  const F = FASES_CUADRO[Torneo.comp], sig = infoRonda(Torneo.estado.ronda);
  const rAct = F.indexOf(sig.fase);

  // etiquetas de columna (la ronda que viene, encendida)
  ctx.textAlign = "center"; ctx.font = "900 12px Consolas, monospace";
  ETIQUETAS_CUADRO[Torneo.comp].forEach((et, r) => {
    ctx.fillStyle = r === rAct ? "#ffd400" : "#4a4a75";
    for (const lado of [0, 1]) {
      const x = (lado === 0 ? FIFA.MARGEN + r * FIFA.COL : W - FIFA.MARGEN - FIFA.BOX_W - r * FIFA.COL) + FIFA.BOX_W / 2;
      ctx.fillText(et, x, 42);
      if (r === rAct) ctx.fillRect(x - 28, 48, 56, 2);
    }
  });
  ctx.fillStyle = rAct === 4 ? "#ffd400" : "#4a4a75";
  ctx.fillText("FINAL", W / 2, 42);
  if (rAct === 4) ctx.fillRect(W / 2 - 28, 48, 56, 2);

  // esqueleto y caminos dorados de los que avanzan
  const yC = (c) => c.y + FIFA.BOX_H / 2;
  for (const n of Torneo.nodos) {
    const d = destinoNodo(n);
    if (!d || !d.nodo) continue;
    const cd = d.nodo.cajas[d.k], c0 = n.cajas[0], c1 = n.cajas[1];
    const sal = (c) => (n.lado === 0 ? c.x + c.w : c.x);
    const xd = n.lado === 0 ? cd.x : cd.x + cd.w;
    const mx = n.lado === 0 ? (c0.x + c0.w + cd.x) / 2 : (c0.x + cd.x + cd.w) / 2;
    ctx.strokeStyle = "#22224a"; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sal(c0), yC(c0)); ctx.lineTo(mx, yC(c0));
    ctx.moveTo(sal(c1), yC(c1)); ctx.lineTo(mx, yC(c1));
    ctx.moveTo(mx, yC(c0)); ctx.lineTo(mx, yC(c1));
    ctx.moveTo(mx, (yC(c0) + yC(c1)) / 2); ctx.lineTo(mx, yC(cd)); ctx.lineTo(xd, yC(cd));
    ctx.stroke();
    const k = n.ll && n.ll.ganador ? n.eq.indexOf(n.ll.ganador) : -1;
    if (k >= 0) {
      const c = n.cajas[k];
      dibujarRutaFifa(ctx, [{ x: sal(c), y: yC(c) }, { x: mx, y: yC(c) }, { x: mx, y: yC(cd) }, { x: xd, y: yC(cd) }], 1, "#ffd400", 3);
    }
  }

  const campeon = Torneo.estado.campeon;
  dibujarCopaFifa(ctx, W / 2, 168, 1.9, campeon ? 1 : 0.28, ahora);

  // cajas
  let algunEquipo = false;
  for (const n of Torneo.nodos) {
    const hover = Torneo.hover === n;
    for (const k of [0, 1]) {
      const id = n.eq[k];
      if (id) algunEquipo = true;
      const decidido = n.ll && n.ll.ganador;
      const gana = decidido && id && n.ll.ganador === id, pierde = decidido && id && n.ll.ganador !== id;
      const o = {
        fondo: gana ? "#2b2400" : pierde ? "#2a0f18" : "#14142b",
        borde: gana ? "#ffd400" : pierde ? "#5e2030" : hover ? "#21e6c1" : (n.r === rAct && id ? "#ff2e63" : "#33335c"),
        texto: gana ? "#ffd400" : pierde ? "#8a6a76" : "#e8e8f0",
        glow: gana || hover, tachado: pierde, nombreLargo: n.r === 4,
      };
      const g = golesEnLlave(n.ll, id);
      if (g.goles != null) { o.goles = g.goles; if (g.pen != null) o.pen = g.pen; }
      dibujarCajaFifa(ctx, n.cajas[k], id ? eqT(id) : null, o);
    }
  }

  // campeón bajo la final
  if (campeon) {
    const cy = posCajaFifa(4, 0, 0, 1).y + FIFA.BOX_H + 34;
    ctx.textAlign = "center"; ctx.fillStyle = "#ffd400"; ctx.font = "900 15px Consolas, monospace";
    ctx.shadowColor = "#ffd400"; ctx.shadowBlur = 10;
    ctx.fillText(`🏆 ${eqT(campeon).nombre.toUpperCase()}`, W / 2, cy);
    ctx.shadowBlur = 0;
    ctx.font = "900 10px Consolas, monospace"; ctx.fillStyle = "#c9c9e0";
    ctx.fillText(COMPETICIONES[Torneo.comp].campeon, W / 2, cy + 16);
  }

  // aviso mientras el cuadro no tiene equipos
  if (!algunEquipo) {
    ctx.fillStyle = "rgba(7,7,15,0.82)"; ctx.fillRect(W / 2 - 300, H - 120, 600, 64);
    ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 2; ctx.strokeRect(W / 2 - 300, H - 120, 600, 64);
    ctx.fillStyle = "#ffd400"; ctx.textAlign = "center"; ctx.font = "900 14px Consolas, monospace";
    ctx.fillText(esChampions() ? "EL CUADRO SE ARMA AL TERMINAR LA FASE DE LIGA" : "EL CUADRO SE ARMA AL TERMINAR LA FASE DE GRUPOS", W / 2, H - 92);
    ctx.fillStyle = "#c9c9e0"; ctx.font = "900 11px Consolas, monospace";
    ctx.fillText("PULSA SIGUIENTE (ESPACIO) O AUTO PARA AVANZAR", W / 2, H - 72);
  } else if (esChampions() && !Torneo.estado.cuadro.orden) {
    ctx.fillStyle = "#8a8aa8"; ctx.textAlign = "center"; ctx.font = "900 10px Consolas, monospace";
    ctx.fillText("CRUCES DE OCTAVOS PROVISIONALES: SE SORTEAN AL TERMINAR EL PLAYOFF", W / 2, H - 14);
  }
}

function coordsTorneo(e) {
  const cv = $("#lienzo-torneo"), r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (FIFA.W / r.width), y: (e.clientY - r.top) * (FIFA.H / r.height) };
}
function nodoEnPunto(x, y) {
  return Torneo.nodos.find(n => n.cajas.some((c, k) => n.eq[k] &&
    x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + FIFA.BOX_H)) || null;
}

/* — laterales: P(campeón) en vivo (top 10) y partidos de una ronda — */
function renderProbabilidades() {
  if (!Torneo.inst) return;
  const ult = ultimaCurva(), cont = $("#t-top");
  if (!ult) {
    cont.innerHTML = `<div class="t-vacio">⏳ SIMULANDO ${N_MONTECARLO} TORNEOS…</div>`;
  } else {
    const lista = Object.entries(ult.p).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const max = lista.length ? lista[0][1] : 1;
    cont.innerHTML = lista.map(([id, p], i) =>
      `<button class="t-top-fila" data-id="${esc(id)}"><span class="tt-n">${i + 1}</span>` +
      `<canvas class="tf-cam pixelado" data-eq="${esc(id)}"></canvas><span class="tt-nombre">${esc(eqT(id).nombre)}</span>` +
      `<span class="tt-barra"><i style="width:${(100 * p / (max || 1)).toFixed(1)}%"></i></span>` +
      `<span class="tt-p">${pct(p)}</span></button>`).join("");
    cont.querySelectorAll("canvas[data-eq]").forEach(cv => pintarBanderaEn(cv, eqT(cv.dataset.eq)));
  }
  actualizarInfoMontecarlo();
  if (esChampions()) renderTablaLiga(); else if (Torneo.vista === "tabla") renderGrupos();
  if (Torneo.equipoAbierto) renderPanelEquipo();
}

function actualizarInfoMontecarlo() {
  const ult = ultimaCurva(), info = $("#t-mc-info");
  if (!info) return;
  const donde = ult && ult.enHilo ? "HILO PRINCIPAL" : "WEB WORKER";
  const base = ult && ult.ms != null
    ? `${N_MONTECARLO} TORNEOS TRAS ${ult.etiqueta} · ${Math.round(ult.ms)} ms EN ${donde}`
    : ult ? "TORNEO TERMINADO" : "";
  info.textContent = Torneo.pidiendo > 0 ? `⏳ CALCULANDO…${base ? " · " + base : ""}` : base;
}

function renderPartidos() {
  const hist = Torneo.estado.historial || [], cont = $("#t-partidos");
  const n = hist.length;
  if (!n) {
    $("#t-ronda-nombre").textContent = "AÚN NO SE JUEGA";
    $("#t-ronda-prev").disabled = true; $("#t-ronda-next").disabled = true;
    cont.innerHTML = `<div class="t-vacio">PULSA <strong>SIGUIENTE</strong> PARA JUGAR ${esc(infoRonda(Torneo.rondas[0]).largo)}</div>`;
    return;
  }
  const k = Torneo.rondaVista >= 0 && Torneo.rondaVista < n ? Torneo.rondaVista : n - 1;
  const h = hist[k];
  $("#t-ronda-nombre").textContent = infoRonda(h.ronda).largo;
  $("#t-ronda-prev").disabled = k === 0;
  $("#t-ronda-next").disabled = k === n - 1;
  cont.innerHTML = h.partidos.map((p, i) => {
    const gl = p.gl + (p.prorroga ? p.prorroga[0] : 0), gv = p.gv + (p.prorroga ? p.prorroga[1] : 0);
    const marcas = [p.grupo ? `<b class="tp-g">${esc(p.grupo)}</b>` : "", p.prorroga ? `<b>PR</b>` : "",
      p.penales ? `<b>PEN ${p.penales[0]}-${p.penales[1]}</b>` : "", p.real ? `<b class="tp-real">REAL</b>` : ""].join("");
    return `<button class="t-partido" data-k="${k}" data-i="${i}">` +
      `<span class="tp-eq">${esc(eqT(p.local).code)}</span><span class="tp-gol">${gl} - ${gv}</span>` +
      `<span class="tp-eq">${esc(eqT(p.visita).code)}</span><span class="tp-marcas">${marcas}</span></button>`;
  }).join("");
}

/* ════════════════════════════════════════════════════════════════════
   PANELES — un partido (minuto a minuto), un equipo, el campeón
   ════════════════════════════════════════════════════════════════════ */
function notaDePartido(p, ronda) {
  const info = infoRonda(ronda), notas = [];
  if (p.real) notas.push("📅 RESULTADO REAL (los minutos de los goles son ilustrativos)");
  if (info.fase !== "liga" && info.fase !== "grupos") {
    if (p.pierna === 1) notas.push("IDA: LA LLAVE SE DEFINE EN LA VUELTA");
    else {
      const ll = (Torneo.estado.cuadro[info.fase] || []).find(l =>
        (l.a === p.local && l.b === p.visita) || (l.a === p.visita && l.b === p.local));
      if (ll && ll.ganador) {
        const g = eqT(ll.ganador).nombre.toUpperCase();
        if (info.fase === "final") notas.push(`🏆 ¡${esc(g)} ${COMPETICIONES[Torneo.comp].campeon}!`);
        else notas.push(`✔ PASA ${esc(g)}` + (!ll.unica && ll.global
          ? ` (GLOBAL ${esc(eqT(ll.a).code)} ${ll.global[0]}-${ll.global[1]} ${esc(eqT(ll.b).code)})` : ""));
      }
    }
  }
  return notas.join("<br>");
}

function abrirPartidoTorneo(p, ronda) {
  if (!p) return;
  Sonido.asegurar();
  const A = eqT(p.local), B = eqT(p.visita), info = infoRonda(ronda);
  const obj = { torneo: true, res: resultadoDePartido(p, A, B), equipos: [A, B], r: 0, visto: false,
    partido: p, ronda, notaPasa: notaDePartido(p, ronda) };
  Fifa.panel = obj; // el botón "SALTAR AL FINAL" del panel compartido lo usa
  $("#partido-ronda").textContent = `${COMPETICIONES[Torneo.comp].corto} · ${info.largo}` +
    (p.grupo ? ` · GRUPO ${p.grupo}` : "") + (p.real ? " · RESULTADO REAL" : " · SIMULADO POR MOTOR2");
  const cont = $("#partido-marcador");
  cont.innerHTML =
    `<div class="pt-eq"><canvas class="pixelado"></canvas><span>${esc(A.nombre)}</span></div>` +
    `<div class="pt-goles"><span id="pt-ga">0</span><em>-</em><span id="pt-gb">0</span></div>` +
    `<div class="pt-eq"><canvas class="pixelado"></canvas><span>${esc(B.nombre)}</span></div>`;
  const cvs = cont.querySelectorAll("canvas");
  pintarBanderaEn(cvs[0], A); pintarBanderaEn(cvs[1], B);
  $("#partido-eventos").innerHTML = "";
  $("#partido-pie").innerHTML = "";
  $("#partido-reloj").textContent = "0'";
  $("#partido-pelea").classList.remove("oculto");
  $("#partido-cerrar").textContent = "VOLVER AL TORNEO";
  $("#panel-partido").classList.add("activa");
  correrPartidoEnVivo(obj);
}

function abrirLlave(n) {
  if (!n) return;
  const ll = n.ll;
  if (!ll || (!ll.ida && !ll.global)) {
    avisoToast(ll || (n.eq[0] && n.eq[1]) ? "⏳ ESE CRUCE TODAVÍA NO SE JUEGA" : "⏳ ESE CRUCE TODAVÍA NO TIENE RIVALES");
    return;
  }
  // el último partido jugado de la llave (vuelta, ida o partido único)
  let elegido = null, ronda = null;
  for (const h of Torneo.estado.historial) for (const p of h.partidos) {
    if (p.fase === ll.fase && ((p.local === ll.a && p.visita === ll.b) || (p.local === ll.b && p.visita === ll.a))) { elegido = p; ronda = h.ronda; }
  }
  if (elegido) abrirPartidoTorneo(elegido, ronda);
}

// "VER EN PELEA": el partido abierto pasa al combate pixel art (app.js: verEnPelea)
function verPartidoEnPelea(obj) {
  if (!obj) return;
  pararAuto();
  cerrarPanelPartido();
  cerrarPanelesTorneo();
  const info = infoRonda(obj.ronda);
  const titulo = `${COMPETICIONES[Torneo.comp].corto} · ${info.largo}` + (obj.partido.grupo ? ` · GRUPO ${obj.partido.grupo}` : "") +
    (obj.partido.real ? " · resultado real" : " · simulado por Motor2");
  Sonido.asegurar(); Sonido.sfx.seleccion();
  transicionPixel(() => verEnPelea(obj.res, { titulo, volver: volverAlTorneo }));
}

function volverAlTorneo() {
  irAPantalla("torneo");
}

function panelTorneoAbierto() {
  return $("#panel-partido").classList.contains("activa") ||
    !$("#panel-equipo").classList.contains("oculto") || !$("#panel-campeon").classList.contains("oculto");
}

function cerrarPanelesTorneo() {
  $("#panel-equipo").classList.add("oculto");
  $("#panel-campeon").classList.add("oculto");
  Torneo.equipoAbierto = null;
}

/* — panel de equipo: Elo, λ, racha, goles, estado y P(campeón) con su curva — */
function abrirEquipo(id) {
  if (!id || !Torneo.estado) return;
  Sonido.asegurar(); Sonido.sfx.seleccion();
  Torneo.equipoAbierto = id;
  renderPanelEquipo();
  $("#panel-equipo").classList.remove("oculto");
}

// ¿sigue con vida? (false si ya perdió una llave o quedó fuera en liga/grupos)
function sigueVivo(id) {
  const e = Torneo.estado;
  if (Torneo.inst.terminado()) return id === e.campeon;
  if (e.tablaFinal) {
    const F = FASES_CUADRO[Torneo.comp];
    const enCuadro = F.some(f => (e.cuadro[f] || []).some(l => l.a === id || l.b === id));
    const cabeza = esChampions() && e.tabla.some(f => f.id === id && f.pos <= 8);
    if (!enCuadro && !cabeza) return false;
    for (const f of F) for (const l of e.cuadro[f] || []) if ((l.a === id || l.b === id) && l.ganador && l.ganador !== id) return false;
  }
  return true;
}

const curvaDe = (id) => Torneo.curva.map(c => (c.p ? c.p[id] || 0 : null));

function renderPanelEquipo() {
  const id = Torneo.equipoAbierto, e = Torneo.estado;
  if (!id || !e) return;
  const eq = eqT(id), d = e.equipos[id] || {}, pc = ultimaProbabilidad();
  let lugar = "";
  if (esChampions()) {
    const f = e.tabla.find(t => t.id === id);
    if (f) lugar = `${f.pos}º DE 36 EN LA LIGA · ${f.pts} PTS`;
  } else {
    for (const [g, fs] of Object.entries(e.grupos)) {
      const f = fs.find(t => t.id === id);
      if (f) lugar = `GRUPO ${g} · ${f.pos}º · ${f.pts} PTS`;
    }
  }
  const vivo = sigueVivo(id);
  pintarBanderaEn($("#pe-bandera"), eq);
  $("#pe-nombre").textContent = eq.nombre.toUpperCase();
  $("#pe-sub").textContent = [eq.code, eq.pais || eq.confederacion, lugar].filter(Boolean).join(" · ");
  $("#pe-estado").textContent = e.campeon === id ? "🏆 CAMPEÓN" : vivo ? "✔ SIGUE EN CARRERA" : "✘ ELIMINADO";
  $("#pe-estado").className = "pe-estado " + (e.campeon === id ? "campeon" : vivo ? "vivo" : "fuera");
  const elo = d.elo != null ? d.elo : eq.elo;
  const cambioElo = d.eloInicial != null && Math.round(d.eloInicial) !== Math.round(elo);
  const datos = [
    ["ELO", Math.round(elo), cambioElo ? `inicial ${Math.round(d.eloInicial)}` : "fijo durante la simulación (k = 0)"],
    ["λ ATAQUE", d.ataque != null ? d.ataque.toFixed(2) : "—", "goles a favor esperados vs. un rival promedio"],
    ["λ DEFENSA", d.defensa != null ? d.defensa.toFixed(2) : "—", "goles en contra esperados vs. un rival promedio"],
    ["PJ · GF · GC", `${d.pj || 0} · ${d.gf || 0} · ${d.gc || 0}`, "en este torneo"],
  ];
  $("#pe-datos").innerHTML = datos.map(([k, v, nota]) =>
    `<div class="pe-dato"><span class="pe-k">${k}</span><span class="pe-v">${v}</span><span class="pe-nota">${nota}</span></div>`).join("") +
    `<div class="pe-dato"><span class="pe-k">RACHA</span><span class="pe-v pe-forma">${formaHTML(d.forma) || "—"}</span><span class="pe-nota">últimos 5 (V/E/D)</span></div>`;
  $("#pe-pc").textContent = pct(pc ? pc[id] || 0 : null);
  dibujarCurvaTorneo($("#pe-curva"), [{ puntos: curvaDe(id), color: "#ffd400" }]);
  // sus partidos (clic = verlo minuto a minuto)
  const filas = [];
  (e.historial || []).forEach((h, k) => h.partidos.forEach((pt, i) => {
    if (pt.local !== id && pt.visita !== id) return;
    const gl = pt.gl + (pt.prorroga ? pt.prorroga[0] : 0), gv = pt.gv + (pt.prorroga ? pt.prorroga[1] : 0);
    const propios = pt.local === id ? gl : gv, ajenos = pt.local === id ? gv : gl;
    let res = propios > ajenos ? "V" : propios < ajenos ? "D" : "E";
    if (pt.penales) res = (pt.local === id) === (pt.penales[0] > pt.penales[1]) ? "V" : "D";
    filas.push(`<button class="t-partido" data-k="${k}" data-i="${i}"><span class="tp-ronda">${infoRonda(h.ronda).corto}</span>` +
      `<span class="tp-eq">${esc(eqT(pt.local).code)}</span><span class="tp-gol">${gl} - ${gv}</span>` +
      `<span class="tp-eq">${esc(eqT(pt.visita).code)}</span><span class="tp-marcas"><i class="fm-${res}">${res}</i>` +
      `${pt.penales ? "<b>PEN</b>" : ""}${pt.real ? '<b class="tp-real">REAL</b>' : ""}</span></button>`);
  }));
  $("#pe-partidos").innerHTML = filas.length ? filas.join("") : `<div class="t-vacio">TODAVÍA NO JUGÓ</div>`;
}

// curva de P(campeón) ronda a ronda (series = [{ puntos: [p | null], color, grueso }])
function dibujarCurvaTorneo(cv, series) {
  if (!cv) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
  const M = { izq: 34, der: 8, arr: 8, aba: 18 };
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0b0b1a"; ctx.fillRect(0, 0, W, H);
  const n = Torneo.curva.length;
  let max = 0;
  series.forEach(s => s.puntos.forEach(v => { if (v != null) max = Math.max(max, v); }));
  max = max > 0.5 ? 1 : max > 0.25 ? 0.5 : max > 0.1 ? 0.25 : 0.1;
  const x = (i) => M.izq + (n <= 1 ? 0 : (i / (n - 1)) * (W - M.izq - M.der));
  const y = (v) => H - M.aba - (v / max) * (H - M.arr - M.aba);
  ctx.font = "9px Consolas, monospace"; ctx.fillStyle = "#6a6a90"; ctx.textAlign = "right";
  ctx.strokeStyle = "#22224a"; ctx.lineWidth = 1;
  [0, max / 2, max].forEach(v => {
    ctx.beginPath(); ctx.moveTo(M.izq, y(v)); ctx.lineTo(W - M.der, y(v)); ctx.stroke();
    ctx.fillText(`${Math.round(v * 100)}%`, M.izq - 4, y(v) + 3);
  });
  ctx.textAlign = "center";
  const paso = Math.max(1, Math.ceil(n / 9));
  Torneo.curva.forEach((c, i) => {
    if (i === n - 1 || (i % paso === 0 && n - 1 - i >= paso)) ctx.fillText(c.etiqueta, x(i), H - 5);
  });
  for (const s of series) {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.grueso || 2.5;
    ctx.beginPath();
    let empezado = false;
    s.puntos.forEach((v, i) => {
      if (v == null) return;
      if (!empezado) { ctx.moveTo(x(i), y(v)); empezado = true; } else ctx.lineTo(x(i), y(v));
    });
    ctx.stroke();
    ctx.fillStyle = s.color;
    s.puntos.forEach((v, i) => { if (v != null) ctx.fillRect(x(i) - 2, y(v) - 2, 4, 4); });
  }
}

/* — celebración del campeón: copa, confeti, su camino y su curva de P(campeón) — */
function caminoDe(id) {
  const e = Torneo.estado, filas = [];
  if (esChampions()) {
    const f = e.tabla.find(t => t.id === id);
    if (f) filas.push(`<li><b>FASE DE LIGA</b> ${f.pos}º · ${f.g}V ${f.e}E ${f.p}D · ${f.pts} PTS</li>`);
  } else {
    for (const [g, fs] of Object.entries(e.grupos)) {
      const f = fs.find(t => t.id === id);
      if (f) filas.push(`<li><b>GRUPO ${esc(g)}</b> ${f.pos}º · ${f.g}V ${f.e}E ${f.p}D · ${f.pts} PTS</li>`);
    }
  }
  for (const fase of FASES_CUADRO[Torneo.comp]) {
    const ll = (e.cuadro[fase] || []).find(l => l.a === id || l.b === id);
    if (!ll || !ll.global) continue;
    const esA = ll.a === id, rival = eqT(esA ? ll.b : ll.a);
    const gf = esA ? ll.global[0] : ll.global[1], gc = esA ? ll.global[1] : ll.global[0];
    const g = golesEnLlave(ll, id), gr = golesEnLlave(ll, rival.id);
    const pen = g.pen != null ? ` · penales ${g.pen}-${gr.pen}` : "";
    filas.push(`<li><b>${NOMBRE_FASE[fase]}</b> vs ${esc(rival.nombre)} · ${gf}-${gc}${ll.unica ? "" : " (global)"}` +
      `${ll.prorroga ? " · prórroga" : ""}${pen}</li>`);
  }
  return filas.join("");
}

function celebrarCampeon() {
  const id = Torneo.estado && Torneo.estado.campeon;
  if (!id) return;
  const eq = eqT(id), c = COMPETICIONES[Torneo.comp];
  cerrarPanelPartido();
  $("#panel-equipo").classList.add("oculto");
  Torneo.equipoAbierto = null;
  $("#pc-titulo").textContent = `¡${eq.nombre.toUpperCase()} ${c.campeon}!`;
  const modo = Torneo.desde === "hoy" ? (esChampions() ? "DESDE HOY" : "MUNDIAL REAL") : "DESDE CERO";
  $("#pc-sub").textContent = `${c.nombre} · ${modo} · SEMILLA ${Torneo.semilla}`;
  $("#pc-camino").innerHTML = caminoDe(id);
  // curva: el campeón (dorado) contra los 3 favoritos del arranque
  const inicio = Torneo.curva[0].p || {}, final = Torneo.curva[Torneo.curva.length - 1].p || {};
  const favoritos = Object.entries(inicio).sort((a, b) => b[1] - a[1]).map(([k]) => k).filter(k => k !== id).slice(0, 3);
  const ids = [id, ...favoritos];
  $("#pc-leyenda").innerHTML = ids.map((k, i) =>
    `<span><i style="background:${COLORES_CURVA[i]}"></i>${esc(eqT(k).code)} ${pct(inicio[k] || 0)} → ${pct(final[k] || 0)}</span>`).join("");
  $("#panel-campeon").classList.remove("oculto");
  // el campeón se dibuja último (encima)
  dibujarCurvaTorneo($("#pc-curva"), ids.map((k, i) => ({ puntos: curvaDe(k), color: COLORES_CURVA[i], grueso: i ? 1.5 : 3 })).reverse());
  Torneo.confeti = Array.from({ length: 120 }, () => ({
    x: Math.random() * 420, y: -Math.random() * 220, vy: 30 + Math.random() * 70, vx: (Math.random() - 0.5) * 24,
    r: Math.random() * 6, tam: 2 + Math.random() * 3, c: azar(["#ffd400", "#ff2e63", "#21e6c1", "#ffffff", "#ff9a3c"]),
  }));
  cancelAnimationFrame(Torneo.rafCampeon);
  let previo = performance.now();
  const bucle = (ahora) => {
    if ($("#panel-campeon").classList.contains("oculto") || !pantallaTorneoActiva()) { Torneo.rafCampeon = null; return; }
    const dt = Math.min(50, ahora - previo); previo = ahora;
    dibujarEscenaCampeon(eq, dt, ahora);
    Torneo.rafCampeon = requestAnimationFrame(bucle);
  };
  Torneo.rafCampeon = requestAnimationFrame(bucle);
  Sonido.asegurar();
  Sonido.sfx.jingleVictoria();
  Sonido.sfx.publico();
  [0, 320, 660].forEach(d => setTimeout(() => Sonido.sfx.cohete(), d));
}

function dibujarEscenaCampeon(eq, dt, ahora) {
  const cv = $("#pc-lienzo"), ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
  ctx.imageSmoothingEnabled = false;
  const fondo = ctx.createLinearGradient(0, 0, 0, H);
  fondo.addColorStop(0, "#1b1640"); fondo.addColorStop(1, "#07070f");
  ctx.fillStyle = fondo; ctx.fillRect(0, 0, W, H);
  // haces de luz giratorios
  ctx.save();
  ctx.translate(W / 2, 92); ctx.rotate(ahora * 0.0004);
  for (let i = 0; i < 10; i++) {
    ctx.rotate(Math.PI / 5);
    ctx.fillStyle = i % 2 ? "rgba(255,212,0,0.06)" : "rgba(33,230,193,0.05)";
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-30, -260); ctx.lineTo(30, -260); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  dibujarCopaFifa(ctx, W / 2, 82, 3.4, 1, ahora);
  ctx.fillStyle = "#000"; ctx.fillRect(W / 2 - 50, 140, 108, 72);
  ctx.drawImage(getBandera(eq), W / 2 - 54, 136, 108, 72);
  ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 3; ctx.strokeRect(W / 2 - 54, 136, 108, 72);
  for (const c of Torneo.confeti) {
    c.y += c.vy * dt / 1000; c.x += c.vx * dt / 1000; c.r += dt * 0.006;
    if (c.y > H + 10) { c.y = -10; c.x = Math.random() * W; }
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r);
    ctx.fillStyle = c.c; ctx.fillRect(-c.tam / 2, -c.tam / 2, c.tam, c.tam * 1.6);
    ctx.restore();
  }
}

function verFinalEnPelea() {
  const hist = Torneo.estado.historial, h = hist[hist.length - 1];
  const p = h && h.partidos.find(x => x.fase === "final");
  if (!p) return;
  verPartidoEnPelea({ res: resultadoDePartido(p, eqT(p.local), eqT(p.visita)), partido: p, ronda: h.ronda });
}

function salirTorneo() {
  pararAuto();
  cerrarPanelPartido();
  cerrarPanelesTorneo();
  Sonido.asegurar(); Sonido.sfx.bloqueo();
  transicionPixel(() => { irAPantalla("juego"); setFase("start"); });
}

/* — enganches con app.js — */
function alCambiarPantallaTorneo(nombre) {
  if (nombre === "torneo") { if (Torneo.inst) renderTorneo(); return; }
  if (Torneo.auto) pararAuto();
  const pc = $("#panel-campeon");
  if (pc && !pc.classList.contains("oculto")) pc.classList.add("oculto");
}

// el modo demo no interrumpe un torneo que se está jugando o mirando en detalle
function torneoOcupadoParaDemo() {
  if (!pantallaTorneoActiva()) return false;
  return Torneo.auto || Torneo.pidiendo > 0 || panelTorneoAbierto();
}

function manejarTeclaTorneo(e) {
  const tag = e.target && e.target.tagName;
  if (tag === "INPUT") return;
  if ($("#panel-partido").classList.contains("activa")) {
    if (e.code === "Escape") { e.preventDefault(); cerrarPanelPartido(); }
    return;
  }
  if (!$("#panel-campeon").classList.contains("oculto") || !$("#panel-equipo").classList.contains("oculto")) {
    if (e.code === "Escape") { e.preventDefault(); cerrarPanelesTorneo(); }
    return;
  }
  if ((e.code === "Space" || e.code === "Enter") && tag !== "BUTTON") { e.preventDefault(); $("#t-siguiente").click(); }
  else if (e.code === "KeyA") { e.preventDefault(); alternarAuto(); }
}

/* — eventos de la pantalla (el DOM ya existe: los scripts van al final del body) — */
(function prepararTorneo() {
  $("#t-siguiente").addEventListener("click", () => {
    if (!Torneo.inst) return;
    if (Torneo.inst.terminado()) { celebrarCampeon(); return; }
    pararAuto();
    siguienteRonda();
  });
  $("#t-auto").addEventListener("click", alternarAuto);
  $("#t-vel").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.tick();
    Torneo.vel = (Torneo.vel + 1) % VELOCIDADES.length;
    actualizarControles();
  });
  $("#t-nueva").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    nuevaSimulacion(semillaAlAzar());
    avisoToast(`🎲 NUEVA SIMULACIÓN · SEMILLA ${Torneo.semilla}`);
  });
  $("#t-semilla").addEventListener("change", (e) => {
    const s = Math.floor(Number(e.target.value));
    if (!Torneo.inst || !Number.isFinite(s) || s < 1) { e.target.value = Torneo.semilla; return; }
    Sonido.asegurar(); Sonido.sfx.seleccion();
    nuevaSimulacion(s);
    avisoToast(`🎲 SEMILLA ${s}: MISMA SEMILLA = MISMO TORNEO`);
  });
  $("#t-salir").addEventListener("click", salirTorneo);
  $$(".t-pestana").forEach(b => b.addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.tick();
    Torneo.vista = b.dataset.vista;
    renderTorneo();
  }));
  $("#t-progreso").addEventListener("click", (e) => {
    const b = e.target.closest(".t-chip");
    if (!b || +b.dataset.i >= Torneo.hechas) return;
    Torneo.rondaVista = +b.dataset.i;
    renderProgreso(); renderPartidos();
  });
  const moverRonda = (paso) => {
    const n = Torneo.estado.historial.length, k = Torneo.rondaVista < 0 ? n - 1 : Torneo.rondaVista;
    Torneo.rondaVista = clamp(k + paso, 0, n - 1);
    renderProgreso(); renderPartidos();
  };
  $("#t-ronda-prev").addEventListener("click", () => moverRonda(-1));
  $("#t-ronda-next").addEventListener("click", () => moverRonda(1));
  const abrirDesdeLista = (e) => {
    const b = e.target.closest(".t-partido");
    if (!b) return;
    const h = Torneo.estado.historial[+b.dataset.k];
    if (h) abrirPartidoTorneo(h.partidos[+b.dataset.i], h.ronda);
  };
  $("#t-partidos").addEventListener("click", abrirDesdeLista);
  $("#pe-partidos").addEventListener("click", abrirDesdeLista);
  const abrirDesdeFila = (e) => {
    const f = e.target.closest("[data-id]");
    if (f && !f.classList.contains("t-cabecera")) abrirEquipo(f.dataset.id);
  };
  $("#t-vista-tabla").addEventListener("click", abrirDesdeFila);
  $("#t-top").addEventListener("click", abrirDesdeFila);
  // cuadro: hover y clic sobre un cruce
  const lienzo = $("#lienzo-torneo");
  lienzo.addEventListener("mousemove", (e) => {
    const { x, y } = coordsTorneo(e), n = nodoEnPunto(x, y);
    if (n !== Torneo.hover) { Torneo.hover = n; if (n) Sonido.sfx.tick(); dibujarCuadroTorneo(); }
  });
  lienzo.addEventListener("mouseleave", () => { if (Torneo.hover) { Torneo.hover = null; dibujarCuadroTorneo(); } });
  lienzo.addEventListener("click", (e) => { const { x, y } = coordsTorneo(e); abrirLlave(nodoEnPunto(x, y)); });
  // paneles
  $("#partido-pelea").addEventListener("click", () => { if (Fifa.panel && Fifa.panel.torneo) verPartidoEnPelea(Fifa.panel); });
  $("#pe-cerrar").addEventListener("click", () => { Sonido.sfx.bloqueo(); cerrarPanelesTorneo(); });
  $("#pc-pelea").addEventListener("click", verFinalEnPelea);
  $("#pc-cuadro").addEventListener("click", () => { cerrarPanelesTorneo(); Torneo.vista = "cuadro"; renderTorneo(); });
  $("#pc-nueva").addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); nuevaSimulacion(semillaAlAzar()); });
  $("#pc-salir").addEventListener("click", salirTorneo);
  // pruebas automáticas: estado resumido del torneo
  window.__estadoTorneo = () => ({
    comp: Torneo.comp, desde: Torneo.desde, semilla: Torneo.semilla, hechas: Torneo.hechas, total: Torneo.rondas.length,
    reales: Torneo.reales, terminado: !!(Torneo.inst && Torneo.inst.terminado()),
    campeon: Torneo.estado ? Torneo.estado.campeon : null, pidiendo: Torneo.pidiendo, auto: Torneo.auto,
  });
})();

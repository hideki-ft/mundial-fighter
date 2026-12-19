/* ════════════════════════════════════════════════════════════════════
   admin.js — MODO ADMIN: el torneo pantalla por pantalla
   (diseño: docs/diseno/Admin-*.dc.html). Fases: SORTEO (Mundial: grupos;
   Champions: bombos y rivales) → GRUPOS / LIGA → LLAVES → CAMPEÓN →
   ESTADÍSTICAS, con SIGUIENTE entre fases. Los partidos los juega Motor2.
   Script clásico: usa los globales de app.js (Juego, Sonido, DATOS…),
   sorteo.js (SORTEO) y arcade.js.
   ════════════════════════════════════════════════════════════════════ */
"use strict";

const PAGINA_TAB = { sorteo: 0, rivales: 0, grupos: 1, llaves: 2, campeon: 3, stats: 4 };
const AdminPorComp = { mundial: null, champions: null };
let Admin = null;          // estado de la competición abierta (se conserva al salir)
let _admTimer = null;
const quieto = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function nuevoAdmin(comp) {
  return {
    comp, pagina: "sorteo", alcanzada: 0, modo: "auto", sel: null, corre: false, nuevos: new Set(),
    grupos: Array.from({ length: 12 }, () => []),           // Mundial: índices de equipos por grupo
    orden: [...Array(36).keys()], n: 0, desde: 0,             // Champions: bombos (posición → club)
    rivales: null, partidosLiga: null, jornadas: null, vistos: 0, actual: 0,
    inst: null, registro: [], historialElo: {},
  };
}

// Lo que depende del sorteo se descarta si el sorteo cambia.
function reiniciarTorneoAdmin() {
  Object.assign(Admin, { alcanzada: 0, rivales: null, partidosLiga: null, jornadas: null, vistos: 0, actual: 0,
    inst: null, registro: [], historialElo: {} });
  actualizarTabs();
}

const equiposAdmin = () => EQUIPOS[Admin.comp];
const datosAdmin = () => DATOS[Admin.comp].equipos;
const rngAdmin = () => SORTEO.rngSemilla((Math.random() * 4294967296) >>> 0);

/* — insignias del kit como <img> (dataURL cacheado de sprites.js) —
   tam 48: escudo 48 / bandera 48×32 · tam 96: el escudo de 96 (dibujo propio), para cajas de 96 o más */
function urlInsignia(eq, tam = 48) {
  return Sprites.url(eq, tam) || getBandera(eq.code).toDataURL();
}
const htmlIns = (eq, clase = "", tam = /96/.test(clase) ? 96 : 48) => `<img class="ins ${clase}" src="${urlInsignia(eq, tam)}" alt="">`;
const corto = (eq) => (eq.corto || eq.nombre).toUpperCase();

/* ── marco: cabecera, pestañas y barra de acciones ───────────────── */
function abrirAdmin() {
  const comp = Juego.competicion;
  Admin = AdminPorComp[comp] || (AdminPorComp[comp] = nuevoAdmin(comp));
  $("#adm-comp").textContent = comp === "mundial" ? "MUNDIAL" : "CHAMPIONS";
  $("#adm-tab-grupos").textContent = comp === "mundial" ? "GRUPOS" : "LIGA";
  setFase("admin");
  irPagina(Admin.pagina);
}

function salirAdmin() {
  clearTimeout(_admTimer);
  Admin.corre = false;
  Sonido.asegurar(); Sonido.sfx.seleccion();
  transicionPixel(mostrarSeleccion);
}

function actualizarTabs() {
  if (!Admin) return;
  $$("#adm-nav button").forEach((b) => {
    const t = +b.dataset.tab;
    b.classList.toggle("on", t === PAGINA_TAB[Admin.pagina]);
    b.disabled = t > Admin.alcanzada;
  });
}

function irPagina(p) {
  clearTimeout(_admTimer);
  Admin.corre = false;
  Admin.pagina = p;
  Admin.alcanzada = Math.max(Admin.alcanzada, PAGINA_TAB[p]);
  actualizarTabs();
  cerrarPanelEquipo();
  $("#adm-titulo").classList.remove("s");
  $("#adm-cuerpo").innerHTML = "";
  $("#adm-acciones").innerHTML = "";
  $("#adm-pista").textContent = "";
  PAGINAS[p]();
}

// Botones de la barra: [{ txt, clase: 'b1' | 'b3', on, fn }]
function acciones(lista) {
  const cont = $("#adm-acciones");
  cont.innerHTML = "";
  for (const a of lista) {
    const b = document.createElement("button");
    b.className = `b ${a.clase || "b1"}${a.on ? " on" : ""}`;
    b.textContent = a.txt;
    if (a.id) b.id = a.id;
    b.addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); a.fn(); });
    cont.appendChild(b);
  }
}

function titulo(txt) { $("#adm-titulo").textContent = txt; }
function pista(txt) { $("#adm-pista").textContent = txt; }

/* ════════════════════════════════════════════════════════════════════
   SORTEO DEL MUNDIAL: 12 grupos (A–L) desde el bombo
   ════════════════════════════════════════════════════════════════════ */
const LETRAS_G = "ABCDEFGHIJKL";

function paginaSorteoMundial() {
  titulo("SORTEO DE GRUPOS");
  const L = equiposAdmin();
  const cuerpo = $("#adm-cuerpo");
  cuerpo.innerHTML =
    `<div class="adm-grupos">${LETRAS_G.split("").map((l, g) =>
      `<button class="adm-grupo" data-g="${g}" aria-label="Grupo ${l}"><span class="adm-letra">${l}</span>` +
      `<span class="adm-casillas">${[3, 2, 1, 0].map((p) => `<span class="adm-casilla" data-g="${g}" data-p="${p}"></span>`).join("")}</span></button>`
    ).join("")}</div>` +
    `<div class="adm-bombo" aria-label="Bombo">${L.map((eq, i) =>
      `<button data-i="${i}" aria-label="${eq.nombre}" title="${eq.nombre}">${htmlIns(eq, "f48")}</button>`).join("")}</div>`;
  cuerpo.querySelectorAll(".adm-grupo").forEach((b) => {
    const g = +b.dataset.g;
    b.addEventListener("click", () => clicGrupo(g));
    b.addEventListener("dragover", (e) => { if (Admin.modo === "manual") e.preventDefault(); });
    b.addEventListener("drop", (e) => { e.preventDefault(); if (Admin.modo === "manual") ponerEnGrupo(g, Admin.sel); });
  });
  cuerpo.querySelectorAll(".adm-bombo button").forEach((b) => {
    const i = +b.dataset.i;
    b.addEventListener("click", () => {
      if (Admin.modo !== "manual" || usadosMundial().has(i)) return;
      Admin.sel = Admin.sel === i ? null : i;
      Sonido.sfx.tick();
      refrescarSorteoMundial();
    });
    b.addEventListener("dragstart", (e) => {
      if (Admin.modo !== "manual" || usadosMundial().has(i)) { e.preventDefault(); return; }
      e.dataTransfer?.setData("text/plain", String(i));
      Admin.sel = i;
      refrescarSorteoMundial();
    });
  });
  refrescarSorteoMundial();
}

const usadosMundial = () => new Set(Admin.grupos.flat());

function refrescarSorteoMundial() {
  const L = equiposAdmin(), man = Admin.modo === "manual";
  const usados = usadosMundial(), n = usados.size;
  $$(".adm-casilla").forEach((c) => {
    const g = +c.dataset.g, p = +c.dataset.p, i = Admin.grupos[g][p];
    const clave = i === undefined ? "" : String(i);
    if (c.dataset.i === clave) return;
    c.dataset.i = clave;
    if (i === undefined) { c.innerHTML = '<span class="adm-vacio"></span>'; return; }
    const cae = Admin.nuevos.has(i) ? ` class="cae" style="--y:-${(4 - p) * 40}px"` : "";
    c.innerHTML = `<span${cae}>${htmlIns(L[i], "f48")}<span>${L[i].code}</span></span>`;
  });
  $$(".adm-grupo").forEach((b) => {
    b.classList.toggle("destino", man && Admin.sel !== null && Admin.grupos[+b.dataset.g].length < 4);
  });
  const bombo = $(".adm-bombo");
  bombo.classList.toggle("manual", man);
  bombo.querySelectorAll("button").forEach((b) => {
    const i = +b.dataset.i;
    b.classList.toggle("usado", usados.has(i));
    b.classList.toggle("sel", Admin.sel === i);
    b.draggable = man && !usados.has(i);
  });
  pista(man ? (n === 48 ? "Toca un grupo y saca una" : "Arrastra al grupo") : `En el bombo: ${48 - n}`);
  const lista = [];
  if (n === 48 && !Admin.corre) lista.push({ txt: "IR A GRUPOS", fn: () => empezarTorneoAdmin() });
  lista.push({ txt: n === 48 ? "REPETIR SORTEO" : "SORTEO AUTOMÁTICO", fn: sorteoAutoMundial });
  lista.push({ txt: "MANUAL", clase: "b3", on: man, fn: alternarManual });
  acciones(lista);
}

function alternarManual() {
  clearTimeout(_admTimer);
  Admin.corre = false; Admin.sel = null;
  Admin.modo = Admin.modo === "manual" ? "auto" : "manual";
  if (Admin.comp === "champions") { Admin.n = 36; Admin.desde = 36; refrescarBombos(); }
  else refrescarSorteoMundial();
}

function clicGrupo(g) {
  if (Admin.modo !== "manual") return;
  if (Admin.sel !== null) { ponerEnGrupo(g, Admin.sel); return; }
  if (!Admin.grupos[g].length) return;
  Admin.grupos[g].pop();            // sin selección: saca la última y vuelve al bombo
  Admin.nuevos = new Set();
  reiniciarTorneoAdmin();
  Sonido.sfx.tick();
  refrescarSorteoMundial();
}

function ponerEnGrupo(g, i) {
  if (i === null || i === undefined) return;
  const grupos = Admin.grupos.map((x) => x.filter((y) => y !== i));
  if (grupos[g].length > 3) return;
  grupos[g].push(i);
  Admin.grupos = grupos; Admin.sel = null; Admin.nuevos = new Set([i]);
  reiniciarTorneoAdmin();
  Sonido.sfx.tick();
  refrescarSorteoMundial();
}

// Completa un sorteo a medias (manual) sin deshacer lo puesto: cada selección que falta
// va, por bombos, a un grupo con hueco que no tenga ya una de su bombo y respete las
// confederaciones; si no hay, al primer grupo con hueco.
function completarGrupos(grupos) {
  const D = datosAdmin(), res = grupos.map((g) => g.slice());
  const usados = new Set(res.flat());
  const faltan = D.map((_, i) => i).filter((i) => !usados.has(i)).sort((a, b) => D[a].bombo - D[b].bombo);
  for (const i of faltan) {
    const conf = D[i].confederacion;
    const ok = (g) => g.length < 4 && !g.some((j) => D[j].bombo === D[i].bombo)
      && g.filter((j) => D[j].confederacion === conf).length < (conf === "UEFA" ? 2 : 1);
    const g = res.find(ok) || res.find((x) => x.length < 4);
    g.push(i);
  }
  return res;
}

function sorteoAutoMundial() {
  if (Admin.corre) return;
  const n = usadosMundial().size;
  let objetivo;
  if (n === 0 || n === 48) {
    objetivo = SORTEO.sorteoMundial(datosAdmin(), rngAdmin());
    Admin.grupos = Array.from({ length: 12 }, () => []);
  } else objetivo = completarGrupos(Admin.grupos);
  reiniciarTorneoAdmin();
  Object.assign(Admin, { modo: "auto", sel: null, corre: true, nuevos: new Set() });
  // orden del sorteo real: bombo por bombo, grupo A → L
  const cola = [];
  for (let p = 0; p < 4; p++) for (let g = 0; g < 12; g++) {
    const i = objetivo[g][p];
    if (i !== undefined && !Admin.grupos[g].includes(i)) cola.push([g, i]);
  }
  const paso = () => {
    if (!cola.length) { Admin.corre = false; Sonido.sfx.seleccion(); refrescarSorteoMundial(); return; }
    const [g, i] = cola.shift();
    Admin.grupos[g].push(i); Admin.nuevos.add(i);
    Sonido.sfx.tick();
    refrescarSorteoMundial();
    _admTimer = setTimeout(paso, quieto() ? 0 : 90);
  };
  refrescarSorteoMundial();
  _admTimer = setTimeout(paso, 60);
}

/* ════════════════════════════════════════════════════════════════════
   SORTEO DE LA CHAMPIONS: 4 bombos de 9 y los 8 rivales de cada club
   ════════════════════════════════════════════════════════════════════ */
function paginaBombos() {
  titulo("BOMBOS");
  const cuerpo = $("#adm-cuerpo");
  cuerpo.innerHTML = `<div class="adm-bombos">${[0, 1, 2, 3].map((b) =>
    `<section aria-label="Bombo ${b + 1}"><div class="cab"><b>${b + 1}</b><span class="s gris">Bombo</span></div>` +
    `<div class="fila">${Array.from({ length: 9 }, (_, k) => `<button data-pos="${b * 9 + k}"></button>`).join("")}</div></section>`
  ).join("")}</div>`;
  cuerpo.querySelectorAll(".adm-bombos .fila button").forEach((b) => {
    const p = +b.dataset.pos;
    b.addEventListener("click", () => {
      if (Admin.modo !== "manual") return;
      if (Admin.sel === null) { Admin.sel = p; Sonido.sfx.tick(); refrescarBombos(); }
      else cambiarBombo(Admin.sel, p);
    });
    b.addEventListener("dragstart", (e) => {
      if (Admin.modo !== "manual") { e.preventDefault(); return; }
      e.dataTransfer?.setData("text/plain", String(p));
      Admin.sel = p; refrescarBombos();
    });
    b.addEventListener("dragover", (e) => { if (Admin.modo === "manual") e.preventDefault(); });
    b.addEventListener("drop", (e) => { e.preventDefault(); if (Admin.modo === "manual" && Admin.sel !== null) cambiarBombo(Admin.sel, p); });
  });
  refrescarBombos();
}

function cambiarBombo(a, b) {
  const o = Admin.orden.slice();
  [o[a], o[b]] = [o[b], o[a]];
  Admin.orden = o; Admin.sel = null;
  reiniciarTorneoAdmin();
  Sonido.sfx.seleccion();
  $$(".adm-bombos .fila button").forEach((x) => { if (+x.dataset.pos === a || +x.dataset.pos === b) delete x.dataset.i; });
  refrescarBombos();
}

function refrescarBombos() {
  const L = equiposAdmin(), man = Admin.modo === "manual";
  $(".adm-bombos").classList.toggle("manual", man);
  $$(".adm-bombos .fila button").forEach((b) => {
    const p = +b.dataset.pos, i = Admin.orden[p], hay = p < Admin.n;
    const clave = hay ? String(i) : "";
    b.classList.toggle("sel", Admin.sel === p);
    b.draggable = man;
    b.setAttribute("aria-label", hay ? L[i].nombre : "vacío");
    if (b.dataset.i === clave) return;
    b.dataset.i = clave;
    b.innerHTML = hay ? `<img class="ins${p >= Admin.desde ? " cae" : ""}" style="--y:-128px" src="${urlInsignia(L[i], 96)}" alt="">` : "";
  });
  pista(man ? (Admin.sel === null ? "Elige un escudo" : "Elige el cambio") : `Escudos: ${Admin.n}/36`);
  const lista = [];
  if (Admin.n === 36 && !Admin.corre) lista.push({ txt: "VER RIVALES", fn: sortearRivales });
  lista.push({ txt: Admin.n === 36 ? "REPETIR SORTEO" : "SORTEO AUTOMÁTICO", fn: sorteoAutoBombos });
  lista.push({ txt: "MANUAL", clase: "b3", on: man, fn: alternarManual });
  acciones(lista);
}

// Automático: los bombos del coeficiente UEFA (el orden de datos/ucl2026.json), escudo a escudo.
function sorteoAutoBombos() {
  if (Admin.corre) return;
  if (Admin.n === 36) Admin.n = 0;
  reiniciarTorneoAdmin();
  Object.assign(Admin, { modo: "auto", sel: null, corre: true, desde: Admin.n, orden: [...Array(36).keys()] });
  $$(".adm-bombos .fila button").forEach((x) => delete x.dataset.i);
  const paso = () => {
    if (Admin.n === 36) { Admin.corre = false; Sonido.sfx.seleccion(); refrescarBombos(); return; }
    Admin.n++;
    Sonido.sfx.tick();
    refrescarBombos();
    _admTimer = setTimeout(paso, quieto() ? 0 : 90);
  };
  refrescarBombos();
  _admTimer = setTimeout(paso, 60);
}

function sortearRivales() {
  const D = datosAdmin();
  Admin.rivales = SORTEO.sorteoRivalesUCL(D, Admin.orden, rngAdmin());
  Admin.partidosLiga = SORTEO.partidosUCL(Admin.rivales, Admin.orden);
  Admin.jornadas = SORTEO.jornadasUCL(Admin.partidosLiga, rngAdmin());
  Admin.vistos = 0; Admin.actual = 0;
  irPagina("rivales");
}

function paginaRivales() {
  titulo("RIVALES");
  const L = equiposAdmin();
  const cuerpo = $("#adm-cuerpo");
  cuerpo.innerHTML =
    `<section class="adm-club" aria-label="Club"><div class="grande" id="adm-club-grande"></div>` +
    `<div class="mini">${Admin.orden.map((i, p) =>
      `<button data-pos="${p}" aria-label="${L[i].nombre}">${htmlIns(L[i])}</button>`).join("")}</div></section>` +
    `<section class="adm-rivales" aria-label="Ocho rivales"><div class="fila cab"><span></span>` +
    `<span class="s gris">En casa</span><span class="s gris">De visita</span></div>` +
    [0, 1, 2, 3].map((b) => `<div class="fila"><div class="num" aria-label="Bombo ${b + 1}">${b + 1}</div>` +
      `<div class="carta" data-b="${b}" data-k="0"></div><div class="carta" data-b="${b}" data-k="1"></div></div>`).join("") +
    `</section>`;
  cuerpo.querySelectorAll(".mini button").forEach((b) => b.addEventListener("click", () => verClubRivales(+b.dataset.pos)));
  if (Admin.vistos === 0) verClubRivales(0);
  else pintarRivales(false);
}

function verClubRivales(p) {
  Admin.actual = p;
  Admin.vistos = Math.max(Admin.vistos, p + 1);
  Sonido.sfx.tick();
  pintarRivales(true);
}

function pintarRivales(animar) {
  const L = equiposAdmin(), t = Admin.orden[Admin.actual], R = Admin.rivales;
  const mios = new Set([...R.casa[t], ...R.fuera[t]]);
  $("#adm-club-grande").innerHTML = `${htmlIns(L[t], "", 96)}<span>${L[t].nombre}</span>`;
  // nombre largo (p. ej. PARÍS SAINT-GERMAIN): 32 px → 24 px → nombre corto
  const nom = $("#adm-club-grande span"), ancho = $(".adm-club").clientWidth;
  if (nom.scrollWidth > ancho) nom.style.fontSize = "24px";
  if (nom.scrollWidth > ancho && L[t].corto) nom.textContent = L[t].corto;
  $$(".adm-club .mini button").forEach((b) => {
    const p = +b.dataset.pos, i = Admin.orden[p];
    b.classList.toggle("oculto-aun", p >= Admin.vistos);
    b.style.setProperty("--marco", p === Admin.actual ? "#ffd400" : mios.has(i) ? "#29d3ff" : "#2c2c4e");
  });
  $$(".adm-rivales .carta").forEach((c) => {
    const b = +c.dataset.b, k = +c.dataset.k, r = (k === 0 ? R.casa : R.fuera)[t][b];
    c.classList.remove("giro");
    if (animar) { void c.offsetWidth; c.classList.add("giro"); c.style.animationDelay = `${(b * 2 + k) * 90}ms`; }
    c.innerHTML = `${htmlIns(L[r], "", 96)}<span>${corto(L[r])}</span>`;
  });
  pista(`Sorteados: ${Admin.vistos}/36`);
  if (Admin.vistos < 36) {
    acciones([
      { txt: "SIGUIENTE CLUB", fn: () => verClubRivales(Math.min(35, Admin.vistos)) },
      { txt: "REVELAR TODO", clase: "b3", fn: revelarTodo },
    ]);
  } else acciones([{ txt: "IR A LA LIGA", fn: () => empezarTorneoAdmin() }]);
}

function revelarTodo() {
  clearTimeout(_admTimer);
  const paso = () => {
    if (Admin.vistos >= 36) return;
    verClubRivales(Admin.vistos);
    _admTimer = setTimeout(paso, quieto() ? 0 : 160);
  };
  paso();
}

/* ════════════════════════════════════════════════════════════════════
   TORNEO (Motor2): se crea al salir del sorteo
   ════════════════════════════════════════════════════════════════════ */
// Fórmula de Elo del motor (MODELO §2), solo para el panel del equipo.
let _deltaElo = null;
import("./motor2/partido.js").then((m) => { _deltaElo = m.deltaElo; }).catch(() => {});

const paramsAdmin = () => PARAMS[Admin.comp];
const eqPorId = (id) => equiposAdmin().find((e) => e.id === id);

// Una realización del torneo con el sorteo del admin. desde 'cero': el sorteo es propio, así que
// no hay resultados reales que respetar; incertidumbre false: se juega con θ̂ (los params publicados).
// Con `fijos` (partidos de grupos / liga ya jugados) esos resultados quedan fijos (desde 'hoy') y solo
// se vuelven a sortear y jugar las llaves: es el REINICIAR de la pantalla LLAVES.
function crearTorneoAdmin(fijos = null) {
  const D = datosAdmin(), semilla = (Math.random() * 4294967296) >>> 0;
  const op = { desde: fijos ? "hoy" : "cero", semilla, incertidumbre: false };
  const jugado = new Map((fijos || []).map((p) => [p.id, p]));
  if (Admin.comp === "mundial") {
    const grupos = {};
    LETRAS_G.split("").forEach((l, g) => { grupos[l] = Admin.grupos[g].map((i) => D[i].id); });
    const partidos = (fijos || []).map((p) => ({ id: p.id, fase: "grupos", grupo: p.grupo, local: p.local, visita: p.visita,
      fecha: null, estado: "jugado", gl: p.gl, gv: p.gv }));
    return Motor2.torneoMundial.crear(PARAMS.mundial,
      { formato: 48, grupos, anfitriones: ["mex", "usa", "can"], partidos }, op);
  }
  const porId = new Map(CALENDARIO_UCL.equipos.map((e) => [e.id, e]));
  const cal = {
    esquema: CALENDARIO_UCL.esquema, competicion: CALENDARIO_UCL.competicion, temporada: CALENDARIO_UCL.temporada,
    equipos: D.map((e) => porId.get(e.id)),
    partidos: Admin.partidosLiga.map(([l, v], k) => {
      const id = `J${Admin.jornadas[k]}-${D[l].id}-${D[v].id}`, j = jugado.get(id);
      return { id, fase: "liga", jornada: Admin.jornadas[k], pierna: 0, fecha: null, local: D[l].id, visita: D[v].id,
        neutral: false, estado: j ? "jugado" : "pendiente", gl: j ? j.gl : null, gv: j ? j.gv : null };
    }),
  };
  return Motor2.torneoUCL.crear(PARAMS.champions, cal, op);
}

function empezarTorneoAdmin(quedarse = false) {
  Admin.inst = crearTorneoAdmin();
  Admin.registro = [];
  Object.assign(Admin, { finGrupos: null, verOctavos: false, llavesVistas: false, animarFinal: false,
    campeonVisto: false, statsTab: null, statsSel: 0 });
  const elo = Admin.inst.estado().elo;
  Admin.eloVista = { ...elo };
  Admin.historialElo = Object.fromEntries(Object.entries(elo).map(([id, e]) => [id, [{ ronda: "inicio", elo: e }]]));
  Admin.alcanzada = Math.min(Admin.alcanzada, PAGINA_TAB.grupos);
  Sonido.sfx.seleccion();
  if (quedarse) { actualizarTabs(); PAGINAS.grupos(); } else irPagina("grupos");
}

// Juega la ronda siguiente de Motor2 y la anota: probabilidad previa y goles esperados (λ) de cada
// partido con el Elo de antes de la ronda, y el Elo "de vista" del panel del equipo.
function jugarRondaAdmin() {
  const inst = Admin.inst, P = paramsAdmin();
  const eloAntes = inst.estado().elo;
  const r = inst.siguiente();
  if (!r) return null;
  const ep = P.elo_params || { s: 400, k: 25, hfa: 70 }, E = Admin.eloVista, jugaron = new Set();
  for (const p of r.partidos) {
    const pr = Motor2.probPartido(p.local, p.visita, { neutral: p.neutral, params: P, elo: eloAntes });
    Admin.registro.push({
      id: p.id, ronda: r.ronda, fase: p.fase, jornada: p.jornada ?? null, grupo: p.grupo ?? null, pierna: p.pierna,
      local: p.local, visita: p.visita, neutral: p.neutral, gl: p.gl, gv: p.gv,
      prorroga: p.prorroga, penales: p.penales, eventos: p.eventos,
      lambdas: pr.lambdas, prob: [pr.pL, pr.pE, pr.pV],
    });
    // Racha (MODELO §7.6): el motor usa K_sim = 0 (validado). Este Elo usa la K estándar y solo se muestra.
    if (_deltaElo) {
      const d = _deltaElo(E[p.local], E[p.visita], p.gl, p.gv, p.neutral, ep.k, ep.s, ep.hfa, Admin.comp === "mundial");
      E[p.local] += d; E[p.visita] -= d;
    }
    jugaron.add(p.local); jugaron.add(p.visita);
  }
  for (const id of jugaron) Admin.historialElo[id].push({ ronda: r.ronda, elo: E[id] });
  // foto al cerrar grupos / liga: REINICIAR de las llaves vuelve aquí
  if (!Admin.finGrupos && !rondaEsDeGrupos(Admin.inst.rondaActual)) {
    Admin.finGrupos = { n: Admin.registro.length, elo: { ...E }, hist: JSON.parse(JSON.stringify(Admin.historialElo)),
      firma: firmaTabla(Admin.inst) };
  }
  return r;
}

// Orden final de grupos / liga (y de los terceros): REINICIAR lo exige igual, porque un empate total
// se decide por sorteo y otra semilla podría ordenar distinto a los equipos empatados.
function firmaTabla(inst) {
  const e = inst.estado();
  if (Admin.comp === "mundial") {
    return JSON.stringify([Object.values(e.grupos).map((f) => f.map((r) => r.id)), (e.terceros || []).map((t) => t.id)]);
  }
  return JSON.stringify(e.tabla.map((r) => r.id));
}

const rondaEsDeGrupos = (r) => !!r && (r.startsWith("grupos_") || r.startsWith("jornada_"));
const gruposTerminados = () => Admin.inst && !rondaEsDeGrupos(Admin.inst.rondaActual);

/* ── leyenda de la barra ── */
function leyenda(items) {
  $("#adm-pista").innerHTML = `<span class="adm-leyenda">${items.map(([c, t]) =>
    `<span><i style="background:${c}"></i><span class="s gris">${t}</span></span>`).join("")}</span>`;
}

function accionesGrupos() {
  if (Admin.corre) { acciones([]); return; }
  if (!gruposTerminados()) { acciones([{ txt: "SIMULAR JORNADA", fn: simularJornadaAdmin }]); return; }
  const lista = [];
  // REPETIR solo mientras no se jugó ninguna llave (vuelve a jugar la fase con el mismo sorteo)
  const ko = Admin.inst.rondaActual === Admin.inst.rondas.find((x) => !rondaEsDeGrupos(x));
  if (ko) lista.push({ txt: "REPETIR", clase: "b3", fn: () => empezarTorneoAdmin(true) });
  lista.push({ txt: "IR A LLAVES", fn: () => irPagina("llaves") });
  acciones(lista);
}

function paginaGrupos() {
  if (!Admin.inst) { empezarTorneoAdmin(true); return; }
  $("#adm-titulo").classList.add("s");
  if (Admin.comp === "mundial") paginaGruposMundial(); else paginaLiga();
}

function simularJornadaAdmin() {
  if (Admin.corre || gruposTerminados()) return;
  if (Admin.comp === "mundial") simularJornadaMundial(); else simularJornadaLiga();
}

// ── Mundial: 12 grupos de 4 ───────────────────────────────────────
// Colores de fila (diseño Admin-Grupos-Mundial): c clasificado · t mejor tercero · e eliminado ·
// n sin decidir · w tercero a la espera del cierre de los 12 grupos.
const ESTILO_FILA = {
  c: ["#123a22", "#ffffff", "#3ddc6a", "none"], t: ["#3a3000", "#ffffff", "#ffd400", "none"],
  e: ["#0f0f1e", "#7d7da0", "#7d7da0", "grayscale(1) brightness(.45)"],
  n: ["transparent", "#ffffff", "#ffffff", "none"], w: ["#1d1d3d", "#ffffff", "#ffffff", "none"],
};
const jornadaDe = (r) => (r ? +r.split("_")[1] : 0);

function paginaGruposMundial() {
  leyenda([["#3ddc6a", "Clasificado"], ["#ffd400", "Mejor tercero"], ["#4a4a66", "Eliminado"]]);
  const cuerpo = $("#adm-cuerpo");
  cuerpo.innerHTML = `<div class="adm-tgrupos">${LETRAS_G.split("").map((l) =>
    `<section class="adm-tg" data-l="${l}" aria-label="Grupo ${l}"><div class="adm-tl">${l}</div>` +
    `<div class="adm-tabla" role="table"><div class="cab s" role="row"><span></span><span>PJ</span><span>PTS</span><span>DG</span></div>` +
    `<div class="cuerpo"></div></div></section>`).join("")}</div>`;
  cuerpo.querySelector(".adm-tgrupos").addEventListener("click", clicFilaEquipo);
  const g = Admin.inst.estado().grupos;
  Admin.vistaGrupos = g;
  LETRAS_G.split("").forEach((l) => pintarGrupo(l, g[l], null, false));
  estadoGruposMundial(null);
}

function estadoGruposMundial(revelados) {
  const est = Admin.inst.estado(), j = Math.max(...Object.values(est.grupos).map((f) => f[0].pj));
  titulo(revelados === null
    ? (j === 3 ? "Jornada 3 completa" : j === 0 ? "Jornada 1: 0 de 12 grupos" : `Jornada ${j} completa`)
    : `Jornada ${j}: ${revelados} de 12 grupos`);
  accionesGrupos();
}

// Pinta la tabla de un grupo; `ant` (id → posición anterior) anima las filas que suben o bajan.
function pintarGrupo(l, filas, ant, recien) {
  const sec = $(`.adm-tg[data-l="${l}"]`);
  if (!sec) return;
  const L = equiposAdmin(), cerrado = filas.every((f) => f.pj === 3);
  const todos = gruposTerminados() && !Admin.corre;
  sec.style.setProperty("--borde", recien ? "#6a6a9c" : "#3a3a6a");
  sec.querySelector(".cuerpo").innerHTML = filas.map((f, r) => {
    const eq = L.find((e) => e.id === f.id);
    let k = "n";
    if (cerrado) k = r < 2 ? "c" : r === 3 ? "e" : !todos ? "w" : f.zona === "eliminado" ? "e" : "t";
    const [bg, tx, pt, fl] = ESTILO_FILA[k];
    const mov = ant && ant[f.id] !== undefined ? (ant[f.id] > r ? " sube" : ant[f.id] < r ? " baja" : "") : "";
    const dg = f.dg > 0 ? `+${f.dg}` : String(f.dg);
    return `<button class="fila${mov}" role="row" data-id="${f.id}" style="background:${bg};color:${tx}" ` +
      `aria-label="${eq.nombre}: ${f.pj} PJ, ${f.pts} puntos, diferencia ${dg}">` +
      `<span class="eq"><img class="ins f48" style="filter:${fl}" src="${urlInsignia(eq)}" alt="">${eq.code}</span>` +
      `<span>${f.pj}</span><span style="color:${pt}">${f.pts}</span><span>${dg}</span></button>`;
  }).join("");
}

function simularJornadaMundial() {
  const antes = Admin.inst.estado().grupos;
  jugarRondaAdmin();
  const despues = Admin.inst.estado().grupos;
  Admin.corre = true;
  acciones([]);
  let n = 0;
  const paso = () => {
    const l = LETRAS_G[n];
    const ant = Object.fromEntries(antes[l].map((f, r) => [f.id, r]));
    n++;
    if (n === 12) Admin.corre = false;   // el último grupo ya ve los terceros resueltos
    pintarGrupo(l, despues[l], ant, true);
    Sonido.sfx.tick();
    if (n < 12) { estadoGruposMundial(n); _admTimer = setTimeout(paso, quieto() ? 0 : 140); return; }
    if (gruposTerminados()) { LETRAS_G.split("").forEach((x) => pintarGrupo(x, despues[x], null, true)); Sonido.sfx.seleccion(); }
    estadoGruposMundial(null);
  };
  paso();
}

// ── Champions: liga de 36 en 4 columnas de 9 ──────────────────────
// Se ilumina quien ya aseguró su zona y se apaga quien ya no puede entrar entre los 24 (cotas
// seguras con los puntos que faltan por jugar; al final de la liga manda la posición).
function zonasLiga(tabla) {
  const max = tabla.map((f) => f.pts + 3 * (8 - f.pj)), fin = tabla.every((f) => f.pj === 8);
  return tabla.map((f, p) => {
    if (fin) return p < 8 ? "c8" : p < 24 ? "c24" : "e";
    const amenazas = max.filter((m, q) => q !== p && m >= f.pts).length;
    const encima = tabla.filter((g, q) => q !== p && g.pts > max[p]).length;
    return amenazas < 8 ? "c8" : amenazas < 24 ? "c24" : encima >= 24 ? "e" : "n";
  });
}

function paginaLiga() {
  leyenda([["#3ddc6a", "1-8 octavos"], ["#ffd400", "9-24 playoff"], ["#ff2e4d", "25-36 fuera"]]);
  const cuerpo = $("#adm-cuerpo");
  cuerpo.innerHTML = `<div class="adm-liga">${[0, 1, 2, 3].map((c) =>
    `<div class="adm-tabla col" role="table" aria-label="Puestos ${c * 9 + 1} a ${c * 9 + 9}">` +
    `<div class="cab s" role="row"><span></span><span></span><span>PJ</span><span>PTS</span><span>DG</span></div>` +
    `<div class="cuerpo" data-c="${c}"></div></div>`).join("")}</div>`;
  cuerpo.querySelector(".adm-liga").addEventListener("click", clicFilaEquipo);
  pintarLiga(null);
  estadoLiga();
}

function estadoLiga() {
  const j = jornadaDe(Admin.inst.rondaActual);
  titulo(`Jornada ${rondaEsDeGrupos(Admin.inst.rondaActual) ? j - 1 : 8} de 8`);
  accionesGrupos();
}

function pintarLiga(ant) {
  const L = equiposAdmin(), tabla = Admin.inst.estado().tabla, z = zonasLiga(tabla);
  $$(".adm-liga .cuerpo").forEach((col) => {
    const c = +col.dataset.c;
    col.innerHTML = tabla.slice(c * 9, c * 9 + 9).map((f, k) => {
      const p = c * 9 + k, zona = p < 8 ? "#3ddc6a" : p < 24 ? "#ffd400" : "#ff2e4d", e = z[p] === "e";
      const bg = z[p] === "c8" ? "#123a22" : z[p] === "c24" ? "#3a3000" : e ? "#0f0f1e" : "transparent";
      const mov = ant && ant[f.id] !== undefined ? (ant[f.id] > p ? " sube" : ant[f.id] < p ? " baja" : "") : "";
      const eq = L.find((x) => x.id === f.id), dg = f.dg > 0 ? `+${f.dg}` : String(f.dg);
      return `<button class="fila${mov}" role="row" data-id="${f.id}" style="background:${bg};color:${e ? "#7d7da0" : "#ffffff"}" ` +
        `aria-label="${p + 1}. ${eq.nombre}: ${f.pj} PJ, ${f.pts} puntos, diferencia ${dg}">` +
        `<span class="pos" style="background:${e ? "#5a1a28" : zona};color:${e ? "#c88a96" : "#0a0a14"}">${p + 1}</span>` +
        `<span class="eq"><img class="ins e48" style="filter:${e ? "grayscale(1) brightness(.45)" : "none"}" src="${urlInsignia(eq)}" alt=""></span>` +
        `<span>${f.pj}</span><span>${f.pts}</span><span>${dg}</span></button>`;
    }).join("");
  });
}

function simularJornadaLiga() {
  const ant = Object.fromEntries(Admin.inst.estado().tabla.map((f, p) => [f.id, p]));
  jugarRondaAdmin();
  Sonido.sfx.tick();
  pintarLiga(ant);
  if (gruposTerminados()) Sonido.sfx.seleccion();
  estadoLiga();
}

/* ── panel del equipo: Elo ronda a ronda ── */
function clicFilaEquipo(e) {
  const f = e.target.closest(".fila[data-id]");
  if (f) { Sonido.asegurar(); Sonido.sfx.tick(); abrirPanelEquipo(f.dataset.id); }
}

const RONDA_CORTA = {
  inicio: "INI", grupos_1: "G1", grupos_2: "G2", grupos_3: "G3", dieciseisavos: "16", octavos: "8", cuartos: "4",
  semis: "SF", final: "F", playoff_ida: "PO1", playoff_vuelta: "PO2", octavos_ida: "8-1", octavos_vuelta: "8-2",
  cuartos_ida: "4-1", cuartos_vuelta: "4-2", semis_ida: "SF1", semis_vuelta: "SF2",
};
const rondaCorta = (r) => RONDA_CORTA[r] || (r.startsWith("jornada_") ? `J${r.split("_")[1]}` : r);

function abrirPanelEquipo(id) {
  const eq = eqPorId(id), h = Admin.historialElo[id] || [], est = Admin.inst.estado().equipos[id];
  const k = paramsAdmin().elo_params?.k ?? 0, ini = h[0]?.elo ?? eq.elo, fin = h[h.length - 1]?.elo ?? ini;
  const d = Math.round(fin - ini), forma = (est?.forma || "").slice(-5);
  let panel = $("#adm-panel");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "adm-panel";
    panel.className = "adm-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    $("#fase-admin").appendChild(panel);
    panel.addEventListener("click", (e) => { if (e.target === panel || e.target.closest("[data-cerrar]")) cerrarPanelEquipo(); });
  }
  panel.innerHTML = `<div class="caja" aria-label="Elo de ${eq.nombre}">` +
    `<div class="cab">${htmlIns(eq, eq.tipo === "club" ? "e96" : "f96")}<div><h2 class="amarillo">${eq.nombre.toUpperCase()}</h2>` +
    `<span class="s gris">Elo inicial ${Math.round(ini)}</span>` +
    `<span class="s">Elo actual ${Math.round(fin)} (${d >= 0 ? "+" : ""}${d})</span>` +
    `<span class="adm-forma">${[...forma].map((r) => `<i style="background:${COLOR_FORMA[r] || "#c8c8dc"}">${r}</i>`).join("")}</span></div>` +
    `<button class="b b2" data-cerrar>CERRAR</button></div>` +
    `<span class="s gris">Elo ronda a ronda</span><canvas id="adm-elo" width="280" height="80" class="px"></canvas>` +
    `<p class="s gris nota">La simulación usa K_sim = 0, el valor validado (MODELO §7.6): la racha no cambia los goles esperados. ` +
    `Este Elo se calcula con K = ${k} y es solo para ver.</p></div>`;
  panel.classList.add("activa");
  dibujarEloPanel($("#adm-elo"), h);
  panel.querySelector("[data-cerrar]").focus();
}

function cerrarPanelEquipo() {
  const p = $("#adm-panel");
  if (p) p.classList.remove("activa");
}

// Escalones de Elo (pixel art): eje x = rondas jugadas, eje y = Elo.
function dibujarEloPanel(cv, h) {
  const c = cv.getContext("2d"), W = cv.width, H = cv.height, m = { l: 26, r: 6, t: 4, b: 12 };
  c.imageSmoothingEnabled = false;
  c.fillStyle = "#0f0f1e"; c.fillRect(0, 0, W, H);
  if (!h.length) return;
  const v = h.map((x) => x.elo);
  let lo = Math.min(...v), hi = Math.max(...v);
  if (hi - lo < 20) { const mid = (hi + lo) / 2; lo = mid - 10; hi = mid + 10; }
  const X = (i) => Math.round(m.l + (h.length === 1 ? 0 : i * (W - m.l - m.r) / (h.length - 1)));
  const Y = (e) => Math.round(m.t + (hi - e) * (H - m.t - m.b) / (hi - lo));
  c.font = "8px Silkscreen, monospace"; c.textBaseline = "middle";
  c.fillStyle = "#3a3a6a";
  [lo, (lo + hi) / 2, hi].forEach((e) => { c.fillRect(m.l, Y(e), W - m.l - m.r, 1); });
  c.fillStyle = "#9a9ac0";
  [lo, hi].forEach((e) => c.fillText(String(Math.round(e)), 1, Y(e)));
  c.fillStyle = "#29d3ff";
  for (let i = 1; i < h.length; i++) {          // escalón: horizontal y luego vertical, 2 px
    const x0 = X(i - 1), x1 = X(i), y0 = Y(v[i - 1]), y1 = Y(v[i]);
    c.fillRect(x0, y0, x1 - x0, 1);
    c.fillRect(x1, Math.min(y0, y1), 1, Math.abs(y1 - y0) + 1);
  }
  c.textAlign = "center"; c.textBaseline = "alphabetic";
  const cada = h.length > 10 ? 2 : 1;            // con muchas rondas, una etiqueta sí y otra no
  h.forEach((x, i) => {
    c.fillStyle = "#ffd400"; c.fillRect(X(i) - 1, Y(v[i]) - 1, 3, 3);
    if (i % cada === 0 || i === h.length - 1) { c.fillStyle = "#9a9ac0"; c.fillText(rondaCorta(x.ronda), X(i), H - 2); }
  });
}

const PAGINAS = {
  sorteo: () => (Admin.comp === "mundial" ? paginaSorteoMundial() : paginaBombos()),
  rivales: paginaRivales,
  grupos: paginaGrupos,
  // definidas en llaves.js y cierre.js, que cargan después
  llaves: () => paginaLlaves(),
  campeon: () => paginaCampeon(),
  stats: () => paginaStats(),
};

/* ── enlaces fijos ───────────────────────────────────────────────── */
(function enlazarAdmin() {
  $("#adm-salir").addEventListener("click", salirAdmin);
  $$("#adm-nav button").forEach((b) => b.addEventListener("click", () => {
    const t = +b.dataset.tab;
    if (t > Admin.alcanzada) return;
    Sonido.asegurar(); Sonido.sfx.tick();
    const paginas = ["sorteo", "grupos", "llaves", "campeon", "stats"];
    // la pestaña SORTEO de la Champions vuelve a los rivales si ya se sortearon
    irPagina(t === 0 && Admin.comp === "champions" && Admin.rivales ? "rivales" : paginas[t]);
  }));
  document.addEventListener("keydown", (e) => {
    if (Juego.fase === "admin" && e.code === "Escape" && $("#pantalla-juego").classList.contains("activa")) {
      e.preventDefault();
      if ($("#adm-panel")?.classList.contains("activa")) cerrarPanelEquipo(); else salirAdmin();
    }
  });
})();

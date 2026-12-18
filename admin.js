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

/* — insignias como <img> (dataURL cacheado de pixelart.js) — */
const _urlIns = new Map();
function urlInsignia(eq) {
  const k = `${eq.tipo}:${eq.code}`;
  if (!_urlIns.has(k)) _urlIns.set(k, getBandera(eq).toDataURL());
  return _urlIns.get(k);
}
const htmlIns = (eq, clase = "") => `<img class="ins ${clase}" src="${urlInsignia(eq)}" alt="">`;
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
    b.innerHTML = hay ? `<img class="ins${p >= Admin.desde ? " cae" : ""}" style="--y:-128px" src="${urlInsignia(L[i])}" alt="">` : "";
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
  $("#adm-club-grande").innerHTML = `${htmlIns(L[t])}<span>${L[t].nombre}</span>`;
  $$(".adm-club .mini button").forEach((b) => {
    const p = +b.dataset.pos, i = Admin.orden[p];
    b.classList.toggle("oculto-aun", p >= Admin.vistos);
    b.style.setProperty("--marco", p === Admin.actual ? "#ffd400" : mios.has(i) ? "#29d3ff" : "#2c2c4e");
  });
  $$(".adm-rivales .carta").forEach((c) => {
    const b = +c.dataset.b, k = +c.dataset.k, r = (k === 0 ? R.casa : R.fuera)[t][b];
    c.classList.remove("giro");
    if (animar) { void c.offsetWidth; c.classList.add("giro"); c.style.animationDelay = `${(b * 2 + k) * 90}ms`; }
    c.innerHTML = `${htmlIns(L[r])}<span>${corto(L[r])}</span>`;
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
function empezarTorneoAdmin() {
  Sonido.sfx.seleccion();
  irPagina("grupos");
}

function paginaPendiente(nombre) {
  return () => { titulo(nombre); pista("En construcción"); };
}

const PAGINAS = {
  sorteo: () => (Admin.comp === "mundial" ? paginaSorteoMundial() : paginaBombos()),
  rivales: paginaRivales,
  grupos: paginaPendiente("GRUPOS"),
  llaves: paginaPendiente("LLAVES"),
  campeon: paginaPendiente("CAMPEÓN"),
  stats: paginaPendiente("ESTADÍSTICAS"),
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
      e.preventDefault(); salirAdmin();
    }
  });
})();

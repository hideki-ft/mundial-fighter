/* ════════════════════════════════════════════════════════════════════
   datosapi.js — ACTUALIZAR DATOS (diseño Modal-Datos).

   El jugador pega SU API key; con ella el navegador descarga resultados y
   calendario de la Champions 2026-27 y del Mundial 2026, y actualiza en
   memoria (desde hoy): resultados jugados, calendario nuevo, Elo y forma.
   Antes recarga los params publicados más recientes de Simulador Champions
   (el ajuste completo del modelo sigue en GitHub Actions).

   La clave vive solo en esta variable del cierre (memoria de la página):
   nunca en localStorage/sessionStorage, ni en el repo, ni en la consola,
   ni en los mensajes de error. Recargar la página la borra.
   Sin clave, el juego usa los últimos datos publicados.
   ════════════════════════════════════════════════════════════════════ */
"use strict";

// Params y calendario publicados por actualizar.yml de Simulador Champions (repositorio público)
const PUBLICADOS = "https://raw.githubusercontent.com/hideki-ft/Simulador_Champions/main/public/data/";

// Fase de Motor2 → nombre de las APIs
const FASE_FD = {
  LEAGUE_STAGE: "liga", GROUP_STAGE: "grupos", PLAYOFFS: "playoff", LAST_32: "dieciseisavos", LAST_16: "octavos",
  QUARTER_FINALS: "cuartos", SEMI_FINALS: "semis", THIRD_PLACE: "tercer_puesto", FINAL: "final",
};

// API-Football: league.round (TODO(verificar) con una respuesta real de la temporada 2026)
function faseApiFootball(round) {
  const r = String(round || "");
  let m;
  if ((m = r.match(/League Stage\s*-\s*(\d+)/i))) return { fase: "liga", jornada: +m[1] };
  if ((m = r.match(/Group(?: Stage| [A-L])?\s*-\s*(\d+)/i))) return { fase: "grupos", jornada: +m[1] };
  if (/play-?offs?/i.test(r)) return { fase: "playoff" };
  if (/round of 32/i.test(r)) return { fase: "dieciseisavos" };
  if (/round of 16|8th finals/i.test(r)) return { fase: "octavos" };
  if (/quarter/i.test(r)) return { fase: "cuartos" };
  if (/semi/i.test(r)) return { fase: "semis" };
  if (/3rd place/i.test(r)) return { fase: "tercer_puesto" };
  if (/^final$/i.test(r.trim())) return { fase: "final" };
  return { fase: null };
}

const PROVEEDORES = {
  "api-football": {
    nombre: "API-FOOTBALL",
    // league 2 = Champions League, 1 = World Cup; season = año de inicio (TODO(verificar))
    url: (comp) => `https://v3.football.api-sports.io/fixtures?league=${comp === "champions" ? 2 : 1}&season=2026`,
    cabeceras: (k) => ({ "x-apisports-key": k }),
    leer(json) {
      const err = json && json.errors && (Array.isArray(json.errors) ? json.errors : Object.values(json.errors));
      if (err && err.length) throw new ErrorDatos(`API-FOOTBALL: ${String(err[0]).slice(0, 90).toUpperCase()}`);
      return (json.response || []).map((f) => {
        const { fase, jornada } = faseApiFootball(f.league && f.league.round);
        const s = f.score || {}, ft = s.fulltime || {}, et = s.extratime || {}, pen = s.penalty || {};
        const terminado = ["FT", "AET", "PEN"].includes(f.fixture && f.fixture.status && f.fixture.status.short);
        // fulltime = marcador a 90' y extratime = goles de la prórroga sola (TODO(verificar))
        const conET = terminado && et.home != null;
        return {
          fecha: String(f.fixture.date || "").slice(0, 10), fase, jornada: jornada ?? null, grupo: null,
          local: f.teams.home.name, visita: f.teams.away.name, tlaL: null, tlaV: null, terminado,
          gl: terminado ? ft.home : null, gv: terminado ? ft.away : null,
          gl120: conET ? ft.home + et.home : null, gv120: conET ? ft.away + et.away : null,
          pen_l: terminado && pen.home != null ? pen.home : null, pen_v: terminado && pen.away != null ? pen.away : null,
        };
      });
    },
  },
  "football-data": {
    nombre: "FOOTBALL-DATA.ORG",
    url: (comp) => `https://api.football-data.org/v4/competitions/${comp === "champions" ? "CL" : "WC"}/matches?season=2026`,
    cabeceras: (k) => ({ "X-Auth-Token": k }),
    leer(json) {
      return (json.matches || []).map((m) => {
        const s = m.score || {}, terminado = m.status === "FINISHED";
        // fullTime incluye prórroga y penales: el marcador a 90' es regularTime cuando existe
        // (verificado en el pipeline con la UCL 2025-26, ingesta/football_data_org.py)
        const rt = s.regularTime || (s.duration === "REGULAR" ? s.fullTime : null) || {};
        const et = s.extraTime || {}, pen = s.penalties || {};
        const conET = terminado && s.duration && s.duration !== "REGULAR";
        return {
          fecha: String(m.utcDate || "").slice(0, 10), fase: FASE_FD[m.stage] ?? null, jornada: m.matchday ?? null,
          grupo: m.group ? String(m.group).replace(/^GROUP_/, "") : null,
          local: m.homeTeam && m.homeTeam.name, visita: m.awayTeam && m.awayTeam.name,
          tlaL: m.homeTeam && m.homeTeam.tla, tlaV: m.awayTeam && m.awayTeam.tla, terminado,
          gl: terminado ? rt.home : null, gv: terminado ? rt.away : null,
          gl120: conET ? rt.home + (et.home || 0) : null, gv120: conET ? rt.away + (et.away || 0) : null,
          pen_l: terminado && pen.home != null ? pen.home : null, pen_v: terminado && pen.away != null ? pen.away : null,
        };
      });
    },
  },
};

class ErrorDatos extends Error {}

/* ── nombres de la API → ids de Motor2 ── */
const VACIAS = new Set(["fc", "cf", "sk", "fk", "ac", "as", "ssc", "kv", "sc", "afc", "club", "de", "rc", "the", "and", "y", "del"]);
const normalizar = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").split(" ").filter((t) => t && !VACIAS.has(t)).join(" ");

let ALIAS_API = null;
function buscadorEquipos(comp) {
  const porNombre = new Map(), porTla = new Map();
  for (const e of EQUIPOS[comp]) {
    porTla.set(e.code, e.id);
    for (const n of [e.nombre, e.corto, ...((ALIAS_API && ALIAS_API[comp][e.id]) || [])]) {
      const k = normalizar(n);
      if (k) porNombre.set(k, porNombre.has(k) && porNombre.get(k) !== e.id ? null : e.id);   // null = ambiguo
    }
  }
  return (nombre, tla) => {
    const k = normalizar(nombre);
    if (porNombre.get(k)) return porNombre.get(k);
    if (tla && porTla.has(tla) && comp === "champions") return porTla.get(tla);
    // último recurso: un único alias que contenga todas las palabras del nombre (o al revés)
    const t = new Set(k.split(" ")), cand = new Set();
    for (const [a, id] of porNombre) {
      if (!id) continue;
      const u = a.split(" ");
      if (u.every((x) => t.has(x)) || [...t].every((x) => u.includes(x))) cand.add(id);
    }
    return cand.size === 1 ? [...cand][0] : null;
  };
}

/* ── 1) params publicados más recientes ── */
async function leerJson(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Devuelve true si cambió algo. Solo acepta el mismo esquema que entiende esta copia de Motor2.
async function recargarParams() {
  const pares = [["champions", "params_ucl.json"], ["mundial", "params_mundial.json"]];
  let cambio = false, origen = "publicados";
  for (const [comp, archivo] of pares) {
    let p = null;
    try { p = await leerJson(PUBLICADOS + archivo); } catch { origen = "local"; }
    if (!p) { try { p = await leerJson(`motor2/datos/${archivo}`); } catch { /* se queda el actual */ } }
    if (p && p.esquema === PARAMS[comp].esquema && String(p.generado) > String(PARAMS[comp].generado)) {
      PARAMS[comp] = p; cambio = true;
      if (comp === "champions") {
        try { CALENDARIO_UCL = await leerJson(PUBLICADOS + "calendario_ucl.json"); }
        catch { try { CALENDARIO_UCL = await leerJson("motor2/datos/calendario_ucl.json"); } catch { /* el actual */ } }
      }
    }
  }
  return { cambio, origen };
}

/* ── 2) resultados y calendario nuevos ── */
const calendarioDe = (comp) => (comp === "champions" ? CALENDARIO_UCL.partidos : PARAMS.mundial.torneo.partidos);
const DOS_PIERNAS = new Set(["playoff", "octavos", "cuartos", "semis"]);

// Pone los partidos de la API en el calendario de Motor2. Devuelve los recién jugados (para el Elo).
function aplicarPartidos(comp, lista) {
  const cal = calendarioDe(comp), buscar = buscadorEquipos(comp), recien = [];
  const clave = (f, l, v) => `${f}|${l}|${v}`;
  const idx = new Map(cal.map((p) => [clave(p.fase, p.local, p.visita), p]));
  let sinMapear = 0;
  for (const x of lista) {
    if (!x.fase || x.fase === "tercer_puesto") continue;
    const l = buscar(x.local, x.tlaL), v = buscar(x.visita, x.tlaV);
    if (!l || !v) { sinMapear++; continue; }
    let p = idx.get(clave(x.fase, l, v));
    if (!p) {
      if (x.fase === "liga" || x.fase === "grupos") { sinMapear++; continue; }   // la fase de liga/grupos ya viene completa
      p = { id: `${x.fecha.replace(/-/g, "")}-${l}-${v}`, fase: x.fase, jornada: null,
        pierna: DOS_PIERNAS.has(x.fase) && comp === "champions" ? 1 : 0, fecha: x.fecha, local: l, visita: v,
        neutral: x.fase === "final", estado: "pendiente", gl: null, gv: null, gl120: null, gv120: null, pen_l: null, pen_v: null };
      if (comp === "mundial") p.neutral = true;
      cal.push(p); idx.set(clave(x.fase, l, v), p);
    }
    if (x.fecha && p.estado !== "jugado") p.fecha = x.fecha;
    if (x.terminado && p.estado !== "jugado" && x.gl != null && x.gv != null) {
      Object.assign(p, { estado: "jugado", gl: x.gl, gv: x.gv, gl120: x.gl120, gv120: x.gv120, pen_l: x.pen_l, pen_v: x.pen_v });
      recien.push(p);
    }
  }
  // ida y vuelta: la vuelta es el partido posterior del mismo cruce con los equipos al revés
  if (comp === "champions") {
    for (const p of cal) {
      if (!DOS_PIERNAS.has(p.fase)) continue;
      const otro = idx.get(clave(p.fase, p.visita, p.local));
      if (otro) p.pierna = String(p.fecha) <= String(otro.fecha) ? 1 : 2;
    }
  }
  return { recien, sinMapear };
}

/* ── 3) Elo y forma desde hoy ── */
// Solo los partidos posteriores al corte de los params: los anteriores ya están en el Elo publicado.
// Elo con el marcador a 90' y K de elo_params (igual que ratings/elo.py del pipeline).
function aplicarEloYForma(comp, recien) {
  const P = PARAMS[comp], ep = P.elo_params || { s: 400, k: 25, hfa: 70 }, sel = comp === "mundial";
  const forma = Object.fromEntries(EQUIPOS[comp].map((e) => [e.id, e.forma || ""]));
  const orden = recien.filter((p) => String(p.fecha) > String(P.fecha_corte)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  for (const p of orden) {
    const L = P.equipos[p.local], V = P.equipos[p.visita];
    if (!L || !V || !_deltaElo) continue;
    const d = _deltaElo(L.elo, V.elo, p.gl, p.gv, !!p.neutral, ep.k, ep.s, ep.hfa, sel);
    L.elo += d; V.elo -= d;
    const r = p.gl > p.gv ? ["V", "D"] : p.gl < p.gv ? ["D", "V"] : ["E", "E"];
    forma[p.local] = (forma[p.local] + r[0]).slice(-5);
    forma[p.visita] = (forma[p.visita] + r[1]).slice(-5);
  }
  return { n: orden.length, forma };
}

// Elo, ataque y defensa de la ficha desde los params vigentes (misma cuenta que herramientas/generar_datos.mjs)
function refrescarEquipos(comp, forma) {
  const P = PARAMS[comp];
  const panel = comp === "champions"
    ? Motor2.torneoUCL.crear(P, CALENDARIO_UCL, { desde: "cero", semilla: 1, incertidumbre: false }).estado().equipos
    : Motor2.torneoMundial.crear(P, null, { desde: "cero", semilla: 1, incertidumbre: false }).estado().equipos;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  for (const e of EQUIPOS[comp]) {
    const p = P.equipos[e.id], q = panel[e.id];
    if (p) e.elo = Math.round(p.elo);
    if (q) { e.gfEsperados = r3(q.ataque); e.gcEsperados = r3(q.defensa); }
    if (forma && forma[e.id] != null) e.forma = forma[e.id];
  }
}

/* ── modal ── */
const ModalDatos = (() => {
  let clave = null;              // ← la API key: solo aquí, en memoria de la página
  let ultima = null, nuevos = null, ocupado = false;

  const fmtFecha = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ` +
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  function pintarEstado() {
    const pub = PARAMS.champions && PARAMS.champions.generado ? new Date(PARAMS.champions.generado) : null;
    $("#md-ultima").textContent = ultima ? fmtFecha(ultima) : pub && !isNaN(pub) ? fmtFecha(pub) : "-";
    $("#md-nuevos").textContent = ocupado ? "..." : nuevos == null ? "-" : String(nuevos);
    const b = $("#md-ir");
    b.textContent = ocupado ? "CARGANDO..." : "ACTUALIZAR";
    b.classList.toggle("bl", ocupado);
    b.setAttribute("aria-busy", String(ocupado));
  }

  function mensaje(txt, tipo = "") {
    const m = $("#md-msg");
    m.textContent = txt;
    m.className = `s md-msg ${tipo}`;
  }

  // football-data.org solo autoriza al navegador desde el origen exacto http://localhost (sin
  // puerto: ni GitHub Pages ni localhost:8000 sirven). Verificado con su respuesta CORS.
  const ORIGEN_FD = "http://localhost";
  const AVISO_FD = "FOOTBALL-DATA.ORG SOLO RESPONDE AL JUEGO ABIERTO EN http://localhost (PUERTO 80, SIN NÚMERO). " +
    "AQUÍ NO FUNCIONA: ÁBRELO EN LOCAL CON  python -m http.server 80  O USA API-FOOTBALL.";

  function avisoProveedor() {
    const fd = $("#md-prov").value === "football-data";
    mensaje(fd && location.origin !== ORIGEN_FD ? AVISO_FD : "", fd ? "error" : "");
  }

  async function actualizar() {
    if (ocupado) return;
    const k = $("#md-clave").value.trim() || clave;
    if (!k) { mensaje("PEGA TU API KEY PARA DESCARGAR RESULTADOS.", "error"); $("#md-clave").focus(); return; }
    clave = k;
    $("#md-clave").value = "";            // el campo no la conserva: queda solo en memoria
    $("#md-clave").placeholder = "CLAVE EN MEMORIA (SOLO ESTA SESIÓN)";
    const prov = PROVEEDORES[$("#md-prov").value];
    ocupado = true; mensaje(""); pintarEstado();
    try {
      const { cambio, origen } = await recargarParams();
      let total = 0, sinMapear = 0;
      for (const comp of ["champions", "mundial"]) {
        let r;
        try { r = await fetch(prov.url(comp), { headers: prov.cabeceras(clave), cache: "no-store" }); }
        catch {
          throw new ErrorDatos(prov === PROVEEDORES["football-data"] && location.origin !== ORIGEN_FD
            ? AVISO_FD : "EL NAVEGADOR NO PUDO LLEGAR A LA API (RED O CORS).");
        }
        if (r.status === 401 || r.status === 403) throw new ErrorDatos("CLAVE NO VÁLIDA O SIN PERMISO PARA ESTA COMPETICIÓN.");
        if (r.status === 429) throw new ErrorDatos("LÍMITE DE PEDIDOS DE LA API: PRUEBA EN UN MINUTO.");
        if (!r.ok) throw new ErrorDatos(`LA API RESPONDIÓ HTTP ${r.status}.`);
        const lista = prov.leer(await r.json());
        const { recien, sinMapear: s } = aplicarPartidos(comp, lista);
        const { forma } = aplicarEloYForma(comp, recien);
        refrescarEquipos(comp, forma);
        total += recien.length; sinMapear += s;
      }
      nuevos = total; ultima = new Date();
      const partes = [`${prov.nombre}: ${total} ${total === 1 ? "PARTIDO NUEVO" : "PARTIDOS NUEVOS"}.`];
      if (cambio) partes.push(`PARAMS RECARGADOS (${origen === "publicados" ? "PUBLICADOS" : "COPIA LOCAL"}).`);
      if (sinMapear) partes.push(`${sinMapear} SIN EQUIPO RECONOCIDO.`);
      mensaje(partes.join(" "), "ok");
      if (typeof pintarSeleccion === "function" && Juego.fase === "seleccion") pintarSeleccion();
      Sonido.sfx.caramelo();
    } catch (e) {
      // nunca se muestra ni se registra la clave: solo el texto propio del error
      mensaje(e instanceof ErrorDatos ? e.message : "NO SE PUDO ACTUALIZAR: RESPUESTA INESPERADA.", "error");
      Sonido.sfx.bloqueo();
    } finally {
      ocupado = false; pintarEstado();
    }
  }

  function abrir() {
    const m = $("#modal-datos");
    m.classList.add("activa");
    m.setAttribute("aria-hidden", "false");
    $("#md-clave").type = "password"; $("#md-ver").textContent = "VER";
    if (clave) $("#md-clave").placeholder = "CLAVE EN MEMORIA (SOLO ESTA SESIÓN)";
    avisoProveedor(); pintarEstado();
    $("#md-prov").focus();
  }

  function cerrar() {
    const m = $("#modal-datos");
    if (!m.classList.contains("activa")) return;
    m.classList.remove("activa");
    m.setAttribute("aria-hidden", "true");
    $("#md-clave").value = "";
    $("#btn-actualizar").focus();
  }

  function enlazar() {
    $("#md-cerrar").addEventListener("click", () => { Sonido.sfx.tick(); cerrar(); });
    $("#md-ver").addEventListener("click", () => {
      const c = $("#md-clave"), ver = c.type === "password";
      c.type = ver ? "text" : "password";
      $("#md-ver").textContent = ver ? "OCULTAR" : "VER";
    });
    $("#md-prov").addEventListener("change", avisoProveedor);
    $("#md-ir").addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); actualizar(); });
    $("#md-clave").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); actualizar(); } });
    $("#modal-datos").addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); cerrar(); }
      if (e.key === "Tab") {                                   // el foco no sale del diálogo
        const f = [...$("#modal-datos").querySelectorAll("button, select, input")].filter((x) => !x.disabled);
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
  }

  return { abrir, cerrar, enlazar };
})();

function abrirModalDatos() { ModalDatos.abrir(); }

(function iniciarDatosApi() {
  ModalDatos.enlazar();
  fetch("datos/alias_api.json").then((r) => (r.ok ? r.json() : null)).then((a) => { ALIAS_API = a; }).catch(() => {});
})();

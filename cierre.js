/* ════════════════════════════════════════════════════════════════════
   cierre.js — CAMPEÓN y ESTADÍSTICAS del Modo Admin (diseño
   Admin-Campeon-* y Admin-Stats-*). Todo sale de Admin.registro: los
   partidos que jugó Motor2, con los goles esperados (λ a 90') y la
   probabilidad previa (1X2 a 90') calculados con el Elo de antes de la
   ronda (admin.js, jugarRondaAdmin).
   ════════════════════════════════════════════════════════════════════ */
"use strict";

const COLOR_CONFETI = ["#ffd400", "#29d3ff", "#ff2e4d", "#ffffff"];

// 60 papelitos fijos (semilla propia): misma idea que el diseño, sin azar en cada visita
const CONFETI = (() => {
  let s = 2026;
  const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  return Array.from({ length: 60 }, () => ({
    x: 40 + Math.floor(r() * 302) * 4, y: 84 + Math.floor(r() * 112) * 4,
    w: r() < 0.5 ? 8 : 12, h: r() < 0.5 ? 4 : 8, c: COLOR_CONFETI[Math.floor(r() * 4)], d: -100 * (1 + Math.floor(r() * 23)),
  }));
})();

/* ── utilidades ── */
const golesTot = (p) => [p.gl + (p.prorroga ? p.prorroga[0] : 0), p.gv + (p.prorroga ? p.prorroga[1] : 0)];

// Ganador de un partido suelto (0 local, 1 visita, -1 empate): goles con prórroga y, si hay, penales.
function ganadorPartido(p) {
  const [a, b] = golesTot(p);
  if (a !== b) return a > b ? 0 : 1;
  if (p.penales) return p.penales[0] > p.penales[1] ? 0 : 1;
  return -1;
}

// Insignia en <img> a escala entera: bandera 48×32 ×n, escudo 48 (cajas < 96) o 96 ×n.
function insigniaGrande(eq, ancho, alto) {
  return `<img class="ins" src="${urlInsignia(eq, alto >= 96 ? 96 : 48)}" alt="${eq.tipo === "club" ? "Escudo" : "Bandera"} de ${eq.nombre}" ` +
    `style="width:${ancho}px;height:${alto}px">`;
}

/* ════════════════════════════════════════════════════════════════════
   CAMPEÓN
   ════════════════════════════════════════════════════════════════════ */
const ETQ_FASE = { dieciseisavos: "16avos", playoff: "Playoff", octavos: "Octavos", cuartos: "Cuartos", semis: "Semis", final: "Final" };

// Tarjetas del recorrido: grupos (Mundial) o fase de liga (Champions) y cada llave con el rival y el marcador del campeón.
function recorridoCampeon(id) {
  const tarjetas = [], reg = Admin.registro.filter((p) => p.local === id || p.visita === id);
  const desde = (p) => (p.local === id ? [0, 1] : [1, 0]);   // índices [campeón, rival]
  if (Admin.comp === "mundial") {
    for (const p of reg.filter((q) => q.ronda.startsWith("grupos_"))) {
      const [c, r] = desde(p), g = golesTot(p), w = ganadorPartido(p);
      tarjetas.push({ etq: `Grupo ${p.grupo}`, rival: [p.local, p.visita][r], marc: `${g[c]}-${g[r]}`, pierde: w === r, pen: false });
    }
  } else {
    const fila = Admin.inst.estado().tabla.find((x) => x.id === id);
    tarjetas.push({ etq: "Fase de liga", liga: fila ? { pos: fila.pos, pts: fila.pts } : null });
  }
  for (const fase of ["dieciseisavos", "playoff", "octavos", "cuartos", "semis", "final"]) {
    const ps = reg.filter((q) => q.ronda.split("_")[0] === fase);
    if (!ps.length) continue;
    let gc = 0, gr = 0, pen = false, rival = null;
    for (const p of ps) {
      const [c, r] = desde(p), g = golesTot(p);
      gc += g[c]; gr += g[r]; pen = pen || !!p.penales; rival = [p.local, p.visita][r];
    }
    tarjetas.push({ etq: ETQ_FASE[fase], rival, marc: `${gc}-${gr}`, pierde: false, pen, final: fase === "final" });
  }
  return tarjetas;
}

function paginaCampeon() {
  titulo(""); pista("");
  const est = Admin.inst ? Admin.inst.estado() : null, id = est && est.campeon;
  if (!id) { titulo("CAMPEÓN"); pista("La final todavía no se jugó"); return; }
  acciones([{ txt: "ESTADÍSTICAS", fn: () => irPagina("stats") }]);
  const eq = eqPorId(id), mundial = Admin.comp === "mundial";
  const tarjetas = recorridoCampeon(id), ancho = mundial ? 141 : 180;
  const total = tarjetas.length * ancho + (tarjetas.length - 1) * 12, x0 = 34 + Math.max(0, (1212 - total) / 2);

  const htmlTarjeta = (t) => {
    const etq = `<span class="s" style="color:${t.final ? "#ffd400" : "#9a9ac0"}">${t.etq}</span>`;
    if (t.liga !== undefined) {
      return `<li style="width:${ancho}px">${etq}<span class="cam-pos">${t.liga ? `${t.liga.pos}.º` : "-"}</span>` +
        `<span>${t.liga ? `${t.liga.pts} PTS` : ""}</span></li>`;
    }
    const riv = eqPorId(t.rival);
    return `<li style="width:${ancho}px"${t.final ? ' class="final"' : ""}>${etq}` +
      insigniaGrande(riv, 48, mundial ? 32 : 48) +
      `<span style="color:${t.pierde ? "#ff2e4d" : "#ffffff"}">${t.marc}${t.pen ? ' <span class="s amarillo">PEN</span>' : ""}</span></li>`;
  };

  $("#adm-cuerpo").innerHTML =
    `<div class="cam-fondo" aria-hidden="true"></div>` +
    (mundial ? `<canvas class="cam-fuegos" id="cam-fuegos" width="640" height="360" aria-hidden="true"></canvas>` : "") +
    `<div class="cf" aria-hidden="true">${CONFETI.map((q) =>
      `<i style="left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px;background:${q.c};animation-delay:${q.d}ms"></i>`).join("")}</div>` +
    `<div class="cam-nombre"><span class="cam-etq">CAMPEÓN</span><h1 id="cam-h1">${eq.nombre.toUpperCase()}</h1></div>` +
    `<img class="cam-copa" src="img/trofeo-${mundial ? "oro" : "plata"}.png" alt="Copa">` +
    `<canvas class="cam-peleador" id="cam-peleador" width="${SPRITE_W * 12}" height="${SPRITE_H * 12}" aria-hidden="true"></canvas>` +
    `<div class="cam-ins" style="top:192px">` +
    (mundial ? `<div class="cam-marco">${insigniaGrande(eq, 288, 192)}</div>` : insigniaGrande(eq, 192, 192)) + `</div>` +
    `<div class="cam-linea" style="left:${x0}px;width:${total}px" aria-hidden="true"></div>` +
    `<ol class="cam-recorrido" aria-label="Recorrido del campeón" style="left:${x0}px">${tarjetas.map(htmlTarjeta).join("")}</ol>`;

  // peleador celebrando con la camiseta real del equipo (16×22 ×12 = 192×264, nativo)
  const cv = $("#cam-peleador"), c = cv.getContext("2d");
  c.imageSmoothingEnabled = false;
  c.drawImage(spritePeleador("win", eq, null, 12), 0, 0, cv.width, cv.height);

  // nombre: 64 px como el diseño; se achica si una palabra no cabe en 500 px o pasa de 3 líneas
  const h1 = $("#cam-h1");
  for (let t = 64; t > 32; t -= 8) {
    if (h1.scrollWidth <= 500 && h1.offsetHeight <= 240) break;
    h1.style.fontSize = `${t - 8}px`; h1.style.lineHeight = `${(t - 8) * 1.25}px`;
  }

  if (mundial) fuegosCampeonMundial(eq, !Admin.campeonVisto);
  if (!Admin.campeonVisto) {
    Admin.campeonVisto = true;
    if (mundial) Sonido.sfx.campeonMundial(); // ★ fanfarria, timbales, platillo y fuegos
    else { Sonido.sfx.jingleVictoria(); setTimeout(() => Sonido.sfx.publico(), 350); }
  }
}

// ★ Campeón del Mundial: rayos dorados que giran detrás de la copa, fuegos artificiales pixel con
// los colores del campeón y un destello con el platillo de la fanfarria. Lienzo 640×360 ×2 (nítido).
// Corre mientras la página siga en pantalla; con «reducir movimiento», un solo cuadro quieto.
function fuegosCampeonMundial(eq, estreno) {
  const cv = $("#cam-fuegos");
  if (!cv) return;
  const c = cv.getContext("2d");
  const v = eq.visual || {};
  const F = crearFuegos(640, 230, [v.color1 || "#ffd400", v.color2 || "#ffffff", "#ffd400", "#ff2e63", "#29d3ff"], 2, estreno ? 6500 : 0);
  F.prox = estreno ? 1400 : 0;
  const quieto = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t0 = performance.now();
  let previo = t0;
  const cuadro = (ahora) => {
    if (!cv.isConnected) return;
    const dt = ahora - previo; previo = ahora;
    c.clearRect(0, 0, 640, 360);
    dibujarRayos(c, 320, 84, 220, ahora);
    pasoFuegos(F, dt);
    dibujarFuegos(c, F);
    const td = ahora - t0;
    if (estreno && td > 1350 && td < 1700) { c.fillStyle = `rgba(255,255,255,${0.6 * (1 - (td - 1350) / 350)})`; c.fillRect(0, 0, 640, 360); }
    if (!quieto) requestAnimationFrame(cuadro);
  };
  if (quieto) { for (let i = 0; i < 60; i++) pasoFuegos(F, 40); F.sonar = 0; }
  requestAnimationFrame(cuadro);
}

/* ════════════════════════════════════════════════════════════════════
   ESTADÍSTICAS
   ════════════════════════════════════════════════════════════════════ */
const PESTANAS_STATS = {
  mundial: ["J1", "J2", "J3", "16AVOS", "OCTAVOS", "CUARTOS", "SEMIS", "FINAL"],
  champions: ["J1", "J2", "J3", "J4", "J5", "J6", "J7", "J8", "PLAYOFF", "OCTAVOS", "CUARTOS", "SEMIS", "FINAL"],
};
const KO_STATS = {
  mundial: { dieciseisavos: 3, octavos: 4, cuartos: 5, semis: 6, final: 7 },
  champions: { playoff: 8, octavos: 9, cuartos: 10, semis: 11, final: 12 },
};

function pestanaDe(p) {
  const [f, n] = p.ronda.split("_");
  if (f === "grupos" || f === "jornada") return +n - 1;
  return KO_STATS[Admin.comp][f];
}

// Partidos por pestaña, en el orden en que se jugaron (en la Champions, cada pierna es una tarjeta).
function partidosStats() {
  const tabs = PESTANAS_STATS[Admin.comp].map(() => []);
  for (const p of Admin.registro) { const k = pestanaDe(p); if (k != null && tabs[k]) tabs[k].push(p); }
  return tabs;
}

// Texto amarillo de la ficha: prórroga y penales; en la Champions, IDA o el global de la vuelta.
function extraPartido(p) {
  const pen = p.penales ? `PEN ${p.penales[0]}-${p.penales[1]}` : "";
  if (p.ronda.endsWith("_ida")) return "IDA";
  if (p.ronda.endsWith("_vuelta")) {
    const ida = Admin.registro.find((q) => q.ronda === p.ronda.replace("_vuelta", "_ida") && q.local === p.visita && q.visita === p.local);
    if (!ida) return pen || "VUELTA";
    const gi = golesTot(ida), gv = golesTot(p);
    const glob = `GLOBAL ${gv[0] + gi[1]}-${gv[1] + gi[0]}`;   // en el orden de la vuelta: local, visita
    return pen ? `${glob} ${pen}` : p.prorroga ? `${glob} PRÓR.` : glob;
  }
  if (pen) return `PENALES ${p.penales[0]}-${p.penales[1]}`;
  if (p.prorroga) return "PRÓRROGA";
  return "";
}

function paginaStats() {
  titulo(""); pista("");
  const tabs = partidosStats();
  if (Admin.statsTab == null || !tabs[Admin.statsTab]?.length) {
    Admin.statsTab = tabs.reduce((ult, l, k) => (l.length ? k : ult), 0);   // la última fase jugada
    Admin.statsSel = 0;
  }
  const mundial = Admin.comp === "mundial";
  $("#adm-cuerpo").innerHTML =
    `<h1 class="oculto-lector">Estadísticas</h1>` +
    `<div class="est-tabs${mundial ? "" : " ucl"}" role="tablist" aria-label="Fase">${PESTANAS_STATS[Admin.comp].map((t, k) =>
      `<button role="tab" data-k="${k}" aria-selected="${k === Admin.statsTab}"${tabs[k].length ? "" : " disabled"}` +
      `${k === Admin.statsTab ? ' class="on"' : ""}>${t}</button>`).join("")}</div>` +
    `<div class="est-lista${mundial ? "" : " ucl"}" id="est-lista"></div>` +
    `<section class="est-ficha" id="est-ficha" aria-label="Ficha del partido" aria-live="polite"></section>`;
  $$(".est-tabs button").forEach((b) => b.addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.tick();
    Admin.statsTab = +b.dataset.k; Admin.statsSel = 0;
    paginaStats();
  }));
  pintarListaStats(tabs[Admin.statsTab]);
}

function pintarListaStats(lista) {
  const mundial = Admin.comp === "mundial", cont = $("#est-lista");
  cont.innerHTML = lista.map((p, i) => {
    const A = eqPorId(p.local), B = eqPorId(p.visita), g = golesTot(p), w = ganadorPartido(p), sel = i === Admin.statsSel;
    const n = `${A.nombre} ${g[0]}-${g[1]} ${B.nombre}`;
    const ins = (e) => insigniaGrande(e, 48, mundial ? 32 : 48);
    const cuerpo = mundial
      ? `${ins(A)}<span class="cod" style="color:${w === 1 ? "#8c8cb0" : "#ffffff"}">${A.code}</span><span>${g[0]}-${g[1]}</span>` +
        `<span class="cod" style="color:${w === 0 ? "#8c8cb0" : "#ffffff"}">${B.code}</span>${ins(B)}`
      : `${ins(A)}<span class="marc">${g[0]}-${g[1]}</span>${ins(B)}`;
    return `<button data-i="${i}" aria-label="${n}"${sel ? ' class="on"' : ""}>${cuerpo}</button>`;
  }).join("");
  cont.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.tick();
    Admin.statsSel = +b.dataset.i;
    pintarListaStats(lista);
  }));
  pintarFichaStats(lista[Admin.statsSel]);
}

function pintarFichaStats(p) {
  const ficha = $("#est-ficha");
  if (!p) { ficha.innerHTML = ""; return; }
  const mundial = Admin.comp === "mundial", A = eqPorId(p.local), B = eqPorId(p.visita), g = golesTot(p);
  const ins = (e) => insigniaGrande(e, 96, mundial ? 64 : 96);
  const la = p.lambdas[0], lb = p.lambdas[1], wl = Math.round((la / (la + lb || 1)) * 100);
  const p1 = Math.round(p.prob[0] * 100), p2 = Math.round(p.prob[2] * 100), px = 100 - p1 - p2;
  ficha.innerHTML =
    `<div class="fila-ins">${ins(A)}${ins(B)}</div>` +
    `<div class="marcador"><span class="grande">${g[0]}-${g[1]}</span><span class="s amarillo extra">${extraPartido(p)}</span></div>` +
    `<div class="dato"><div class="fila"><span>${la.toFixed(1)}</span><span class="s gris">Goles esp.</span><span>${lb.toFixed(1)}</span></div>` +
    `<div class="barra"><div style="width:${wl}%;background:#ff2e4d"></div><div style="flex:1;background:#29d3ff"></div></div></div>` +
    `<div class="previa"><span class="s gris">Probabilidad previa</span>` +
    `<div class="barra alta"><div style="width:${p1}%;background:#ff2e4d"></div><div style="width:${px}%;background:#c8c8dc"></div>` +
    `<div style="flex:1;background:#29d3ff"></div></div>` +
    `<div class="fila"><span>${p1}%</span><span style="color:#c8c8dc">${px}%</span><span>${p2}%</span></div></div>`;
}

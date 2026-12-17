// torneoUCL.js — Champions League, formato suizo de 36 equipos (MODELO §7.1).
//
// Fase de liga con el calendario real (8 jornadas, puntos 3/1/0) → tabla con los desempates del
// Art. 18.01 → 1–8 a octavos, 9–24 al playoff, 25–36 eliminados → playoff → octavos → cuartos →
// semis (ida y vuelta) → final en sede neutral. Es la ÚNICA implementación del torneo (CLAUDE.md
// regla 8): la usan el Montecarlo (simular, montecarloDesde), la instancia paso a paso (crear), el
// Web Worker y el CLI de Node que corre en GitHub Actions.
//
// Cuadro, deducido de los cuadros reales 2024-25 y 2025-26 (test motor/tests/cuadroReal.test.mjs).
// TODO(verificar): Art. 19 contra el PDF oficial del reglamento UEFA 2026/27.
//   Playoff:  {9,10} v {23,24}, {11,12} v {21,22}, {13,14} v {19,20}, {15,16} v {17,18}; dentro de
//             cada par el rival se sortea 50/50; el mejor clasificado juega la vuelta en casa.
//   Octavos:  ganadores de {15/16 v 17/18} → {1,2}; de {13/14 v 19/20} → {3,4}; de {11/12 v 21/22}
//             → {5,6}; de {9/10 v 23/24} → {7,8}; qué cabeza de serie recibe a cuál llave se sortea.
//   Mitades:  cada par (1,2), (3,4), (5,6), (7,8) manda un equipo a cada mitad (sorteo). En cada
//             mitad: cuartos = línea del {1,2} v línea del {7,8} y línea del {3,4} v línea del {5,6};
//             semis = los ganadores de esos dos cuartos; final en sede neutral (h = 0).
//   Vuelta:   en casa del mejor clasificado; quien elimina a un cabeza de serie hereda su posición
//             (Art. 19.04). Así se jugó 2025-26 (por defecto). En 2024-25 el orden de cuartos y semis
//             fue por sorteo: opción ordenVuelta: 'sorteo'.
//
// Representación del cuadro: `orden` = 8 "líneas" (posiciones 1..8 de los cabezas de serie de
// octavos) en orden de cuadro; cuartos k = (orden[2k], orden[2k+1]); semis j = cuartos 2j y 2j+1;
// final = semis 0 v semis 1. Sorteo: orden = [1, x, y, z, 2, x', y', z'] con x ∈ {7,8}, y ∈ {3,4},
// z ∈ {5,6} (x' = 15 − x, y' = 7 − y, z' = 11 − z).

import { crearRNG, restaurarRNG, semillaAleatoria } from './rng.js';
import { Modelo, compilar, cdfOverride, repartir } from './modelo.js';
import { matriz as matrizDC, prob1x2, marcadorMasProbable, golesEsperados } from './dixonColes.js';
import { celda90, deltaElo, probPenalesLocal, definirLlave, definirUnico, eventosPartido } from './partido.js';

export const FASES_KO = ['playoff', 'octavos', 'cuartos', 'semis', 'final'];
/** Categoría alcanzada por un equipo (para P(etapa) y el TRPS). */
export const CATEGORIAS = ['liga', 'playoff', 'octavos', 'cuartos', 'semis', 'final', 'campeon'];
const N_UCL = 36;

const parClave = (i, j) => (i < j ? i * 1024 + j : j * 1024 + i);
const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Tabla de la fase de liga (Art. 18.01)
// ─────────────────────────────────────────────────────────────────────────────────────────────

function nuevosStats(N) {
  return {
    pj: new Int16Array(N), g: new Int16Array(N), e: new Int16Array(N), p: new Int16Array(N),
    gf: new Int16Array(N), gc: new Int16Array(N), gfv: new Int16Array(N), gvis: new Int16Array(N),
    pts: new Int16Array(N), dg: new Int16Array(N),
  };
}

/** Buffers reutilizables para clasificar sin reservar memoria en cada torneo del Montecarlo. */
function nuevoBufTabla(N) {
  return { stats: nuevosStats(N), v: new Float64Array(N), orden: new Int16Array(N) };
}

/** Estadísticas de liga por equipo con los partidos que tienen resultado (gl ≥ 0). */
export function estadisticasLiga(N, li, lv, gl, gv, s = nuevosStats(N)) {
  for (const k in s) s[k].fill(0);
  for (let k = 0; k < li.length; k++) {
    const x = gl[k], y = gv[k];
    if (x < 0) continue;
    const i = li[k], j = lv[k];
    s.pj[i]++; s.pj[j]++;
    s.gf[i] += x; s.gc[i] += y; s.gf[j] += y; s.gc[j] += x; s.gfv[j] += y;
    if (x > y) { s.g[i]++; s.p[j]++; s.pts[i] += 3; }
    else if (x < y) { s.g[j]++; s.gvis[j]++; s.p[i]++; s.pts[j] += 3; }
    else { s.e[i]++; s.e[j]++; s.pts[i]++; s.pts[j]++; }
  }
  for (let i = 0; i < N; i++) s.dg[i] = s.gf[i] - s.gc[i];
  return s;
}

function barajar(arr, desde, hasta, rng) {
  for (let i = hasta - 1; i > desde; i--) {
    const j = desde + Math.floor(rng() * (i - desde + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
}

/** Ordena arr[desde..hasta) por clave descendente y llama a `siguiente` en cada bloque empatado. */
function porBloques(arr, desde, hasta, clave, siguiente) {
  const sub = arr.slice(desde, hasta).sort((x, y) => clave(y) - clave(x));
  for (let k = 0; k < sub.length; k++) arr[desde + k] = sub[k];
  let i = desde;
  while (i < hasta) {
    let j = i + 1;
    while (j < hasta && clave(arr[j]) === clave(arr[i])) j++;
    if (j - i > 1) siguiente(i, j);
    i = j;
  }
}

/**
 * Tabla con los desempates del Art. 18.01 (MODELO §7.1), sin enfrentamiento directo:
 *   0) puntos  1) diferencia de goles  2) goles a favor  3) goles de visitante  4) victorias
 *   5) victorias de visitante  6) puntos de los rivales enfrentados  7) DG de esos rivales
 *   8) GF de esos rivales  9) disciplinario (no se modela: se salta)  10) coeficiente UEFA
 *   (solo si todos los empatados lo tienen)  y después sorteo con el RNG.
 * Con `completo: false` (tablas de las jornadas 1–7) solo aplican 1–5; los empates restantes se
 * muestran por coeficiente y luego por nombre. TODO(verificar) Art. 18.02 (tablas intermedias).
 * Cada criterio es una magnitud del equipo, así que aplicarlo en orden a todo el bloque empatado
 * es un orden lexicográfico. Devuelve { orden: índices de 1º a último, stats }.
 */
export function ordenarTabla(N, li, lv, gl, gv, opciones = {}) {
  const { completo = true, rng = null, coef = null, nombres = null, rivales = null, buf = null } = opciones;
  const s = estadisticasLiga(N, li, lv, gl, gv, buf ? buf.stats : undefined);
  const { pts, dg, gf, gfv, g, gvis } = s;
  const orden = buf ? buf.orden : new Int16Array(N);
  const cmp = (x, y) => (pts[y] - pts[x]) || (dg[y] - dg[x]) || (gf[y] - gf[x]) || (gfv[y] - gfv[x])
    || (g[y] - g[x]) || (gvis[y] - gvis[x]);
  // Criterios 0–5 empaquetados en un número (46 bits) + índice en los 6 bits bajos: orden numérico
  // nativo de Float64Array. Si algún valor se sale de rango, orden con comparador.
  const v = buf ? buf.v : new Float64Array(N);
  let rapido = N <= 64;
  for (let i = 0; i < N && rapido; i++) {
    const x = dg[i] + 128;
    if (pts[i] > 255 || x < 0 || x > 255 || gf[i] > 255 || gfv[i] > 255 || g[i] > 15 || gvis[i] > 15) rapido = false;
    else v[i] = (((((pts[i] * 256 + x) * 256 + gf[i]) * 256 + gfv[i]) * 16 + g[i]) * 16 + gvis[i]) * 64 + i;
  }
  if (rapido) {
    v.sort();
    for (let k = 0; k < N; k++) orden[k] = v[N - 1 - k] % 64;
  } else {
    for (let i = 0; i < N; i++) orden[i] = i;
    orden.sort(cmp);
  }
  const conCoef = (desde, hasta, despues) => {
    let todos = coef !== null;
    for (let k = desde; k < hasta && todos; k++) todos = coef[orden[k]] !== null && coef[orden[k]] !== undefined;
    if (todos) porBloques(orden, desde, hasta, (t) => coef[t], despues);
    else despues(desde, hasta);
  };
  let rivalesDe = rivales;
  let i = 0;
  while (i < N) {
    let j = i + 1;
    while (j < N && cmp(orden[i], orden[j]) === 0) j++;
    if (j - i > 1) {
      if (completo) {
        if (!rivalesDe) {
          rivalesDe = Array.from({ length: N }, () => []);
          for (let k = 0; k < li.length; k++) { rivalesDe[li[k]].push(lv[k]); rivalesDe[lv[k]].push(li[k]); }
        }
        const op = new Map();
        for (let k = i; k < j; k++) {
          const t = orden[k];
          let p6 = 0, p7 = 0, p8 = 0;
          for (const r of rivalesDe[t]) { p6 += pts[r]; p7 += dg[r]; p8 += gf[r]; }
          op.set(t, [p6, p7, p8]);
        }
        const sorteo = (a, b) => { if (rng) barajar(orden, a, b, rng); };
        porBloques(orden, i, j, (t) => op.get(t)[0], (a, b) =>
          porBloques(orden, a, b, (t) => op.get(t)[1], (c, d) =>
            porBloques(orden, c, d, (t) => op.get(t)[2], (e, f) => conCoef(e, f, sorteo))));
      } else {
        const porNombre = (a, b) => {
          const sub = orden.slice(a, b).sort((x, y) => (nombres ? String(nombres[x]).localeCompare(String(nombres[y])) : x - y));
          for (let k = 0; k < sub.length; k++) orden[a + k] = sub[k];
        };
        conCoef(i, j, porNombre);
      }
    }
    i = j;
  }
  return { orden, stats: s };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Contexto (calendario + params) y estado
// ─────────────────────────────────────────────────────────────────────────────────────────────

function prepararContexto(params, calendario, opciones = {}) {
  if (!calendario || !Array.isArray(calendario.equipos) || !Array.isArray(calendario.partidos)) {
    throw new Error('Motor2: calendario UCL inválido (faltan equipos o partidos)');
  }
  const desde = opciones.desde ?? 'hoy';
  if (desde !== 'hoy' && desde !== 'cero' && !esFecha(desde)) throw new Error(`Motor2: desde = '${desde}' no válido`);
  const ordenVuelta = opciones.ordenVuelta ?? 'clasificacion';
  const ids = calendario.equipos.map((e) => e.id);
  const N = ids.length;
  const kSim = opciones.kSim ?? params.k_sim ?? 0;
  const base = compilar(params, ids, { kSim });
  const ix = (id) => {
    const i = base.idx.get(id);
    if (i === undefined) throw new Error(`Motor2: el equipo '${id}' del partido no está en calendario.equipos`);
    return i;
  };
  const usaReal = desde !== 'cero';
  const esFijo = (p) => usaReal && p.estado === 'jugado' && p.gl != null && p.gv != null
    && (desde === 'hoy' || p.fecha < desde);
  // Lo que se sabía en el origen: con desde = fecha, solo partidos (y sorteos) anteriores a esa fecha.
  const conocido = (fecha) => usaReal && (desde === 'hoy' || (esFecha(fecha) && fecha < desde));
  const mercadoDe = (id) => (base.wMercado > 0 && base.mercado[id]) || null;

  const liga = calendario.partidos.filter((p) => p.fase === 'liga');
  const nL = liga.length;
  const li = new Int16Array(nL), lv = new Int16Array(nL), jor = new Int16Array(nL), neu = new Uint8Array(nL);
  const fgl = new Int16Array(nL).fill(-1), fgv = new Int16Array(nL).fill(-1);
  const ovr = new Array(nL).fill(null), mkt = new Array(nL).fill(null), idsL = new Array(nL);
  liga.forEach((p, k) => {
    li[k] = ix(p.local); lv[k] = ix(p.visita); jor[k] = p.jornada; neu[k] = p.neutral ? 1 : 0; idsL[k] = p.id;
    if (esFijo(p)) { fgl[k] = p.gl; fgv[k] = p.gv; }
    else {
      if (p.matriz) ovr[k] = cdfOverride(p.matriz, base.D2, p.id);
      mkt[k] = mercadoDe(p.id);
    }
  });
  const jornadas = [...new Set(liga.map((p) => p.jornada))].sort((x, y) => x - y);
  const porJornada = new Map(jornadas.map((j) => [j, []]));
  liga.forEach((p, k) => porJornada.get(p.jornada).push(k));
  const rivales = Array.from({ length: N }, () => []);
  for (let k = 0; k < nL; k++) { rivales[li[k]].push(lv[k]); rivales[lv[k]].push(li[k]); }

  // Llaves de eliminación directa ya conocidas en el calendario (sorteadas y/o jugadas).
  const ko = {}, koEquipos = {};
  for (const f of FASES_KO) { ko[f] = new Map(); koEquipos[f] = new Set(); }
  if (usaReal) {
    for (const p of calendario.partidos) {
      if (!ko[p.fase] || !conocido(p.fecha)) continue;
      const i = ix(p.local), j = ix(p.visita);
      const clave = parClave(i, j);
      const llave = ko[p.fase].get(clave) ?? { piernas: {} };
      const fijo = esFijo(p);
      llave.piernas[p.pierna ?? 0] = {
        id: p.id, local: i, visita: j, neutral: !!p.neutral,
        fijo: fijo ? [p.gl, p.gv] : null,
        prorroga: fijo && p.gl120 != null ? [p.gl120 - p.gl, p.gv120 - p.gv] : (fijo && p.pen_l != null ? [0, 0] : null),
        penales: fijo && p.pen_l != null ? [p.pen_l, p.pen_v] : null,
        override: !fijo && p.matriz ? cdfOverride(p.matriz, base.D2, p.id) : null,
        mkt: fijo ? null : mercadoDe(p.id),
      };
      ko[p.fase].set(clave, llave);
      koEquipos[p.fase].add(i); koEquipos[p.fase].add(j);
    }
  }
  const cuadro = calendario.cuadro;
  const cuadroOct = cuadro?.octavos && conocido(cuadro.fecha) ? cuadro.octavos.map(ix) : null;
  const rondas = [...jornadas.map((j) => `jornada_${j}`), 'playoff_ida', 'playoff_vuelta', 'octavos_ida',
    'octavos_vuelta', 'cuartos_ida', 'cuartos_vuelta', 'semis_ida', 'semis_vuelta', 'final'];
  const nombres = calendario.equipos.map((e) => e.nombre ?? e.id);
  return {
    params, calendario, opciones: { desde, kSim, ordenVuelta }, base, N, ids, nombres,
    nL, li, lv, jor, neu, fgl, fgv, ovr, mkt, idsL, jornadas, porJornada, rivales,
    ko, koEquipos, cuadroOct, rondas, nJornadas: jornadas.length, ordenVuelta, avisos: new Set(),
    buf: nuevoBufTabla(N), opcionesCuadro: OPCIONES_CUADRO,
  };
}

/** Las 8 configuraciones de mitades: [1, x, y, z, 2, x', y', z'] (ver encabezado). */
const OPCIONES_CUADRO = [];
for (const x of [7, 8]) for (const y of [3, 4]) for (const z of [5, 6]) {
  OPCIONES_CUADRO.push(Int16Array.from([1, x, y, z, 2, 15 - x, 7 - y, 11 - z]));
}

function estadoInicial(ctx) {
  const N = ctx.N;
  return {
    ronda: 0,
    gl: new Int16Array(ctx.nL).fill(-1), gv: new Int16Array(ctx.nL).fill(-1),
    tabla: null, posLiga: new Int16Array(N), ptsLiga: new Int16Array(N), pos: new Int16Array(N),
    llaves: { playoff: null, octavos: null, cuartos: null, semis: null, final: null },
    orden: null, elo: Float64Array.from(ctx.base.elo), alcance: new Int8Array(N), campeon: -1,
  };
}

function clonarLlave(l) {
  return {
    fase: l.fase, a: l.a, b: l.b, unica: l.unica, neutral: l.neutral, conocida: l.conocida,
    ida: l.ida && l.ida.slice(), vuelta: l.vuelta && l.vuelta.slice(), global: l.global && l.global.slice(),
    prorroga: l.prorroga && l.prorroga.slice(), penales: l.penales && l.penales.slice(), ganador: l.ganador,
  };
}

/** Copia src sobre dst reutilizando sus arreglos tipados (Montecarlo sin reservar memoria). */
function copiarEstado(d, s) {
  d.ronda = s.ronda; d.gl.set(s.gl); d.gv.set(s.gv);
  if (s.tabla) { if (!d._tabla) d._tabla = new Int16Array(s.tabla.length); d._tabla.set(s.tabla); d.tabla = d._tabla; }
  else d.tabla = null;
  d.posLiga.set(s.posLiga); d.ptsLiga.set(s.ptsLiga); d.pos.set(s.pos); d.elo.set(s.elo); d.alcance.set(s.alcance);
  for (const f of FASES_KO) d.llaves[f] = s.llaves[f] ? s.llaves[f].map(clonarLlave) : null;
  d.orden = s.orden; // solo se lee (nunca se modifica en el lugar)
  d.campeon = s.campeon;
  return d;
}

function clonarEstado(e) {
  const ll = {};
  for (const f of FASES_KO) ll[f] = e.llaves[f] ? e.llaves[f].map(clonarLlave) : null;
  return {
    ronda: e.ronda, gl: e.gl.slice(), gv: e.gv.slice(), tabla: e.tabla && e.tabla.slice(),
    posLiga: e.posLiga.slice(), ptsLiga: e.ptsLiga.slice(), pos: e.pos.slice(), llaves: ll,
    orden: e.orden && e.orden.slice(), elo: e.elo.slice(), alcance: e.alcance.slice(), campeon: e.campeon,
  };
}

/** Estado → objeto JSON (para la instantánea y el Worker). */
function serializar(e) {
  const ll = {};
  for (const f of FASES_KO) {
    ll[f] = e.llaves[f] ? e.llaves[f].map((l) => ({ ...clonarLlave(l), conocida: !!l.conocida })) : null;
  }
  return {
    ronda: e.ronda, gl: Array.from(e.gl), gv: Array.from(e.gv), tabla: e.tabla && Array.from(e.tabla),
    posLiga: Array.from(e.posLiga), ptsLiga: Array.from(e.ptsLiga), pos: Array.from(e.pos), llaves: ll,
    orden: e.orden && Array.from(e.orden), elo: Array.from(e.elo), alcance: Array.from(e.alcance), campeon: e.campeon,
  };
}

function deserializar(ctx, o) {
  const ll = {};
  for (const f of FASES_KO) {
    ll[f] = o.llaves[f] ? o.llaves[f].map((l) => ({
      ...clonarLlave(l), conocida: l.conocida ? ctx.ko[f].get(parClave(l.a, l.b)) ?? null : null,
    })) : null;
  }
  return {
    ronda: o.ronda, gl: Int16Array.from(o.gl), gv: Int16Array.from(o.gv), tabla: o.tabla && Int16Array.from(o.tabla),
    posLiga: Int16Array.from(o.posLiga), ptsLiga: Int16Array.from(o.ptsLiga), pos: Int16Array.from(o.pos), llaves: ll,
    orden: o.orden && Int16Array.from(o.orden), elo: Float64Array.from(o.elo), alcance: Int8Array.from(o.alcance),
    campeon: o.campeon,
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Sorteos (consistentes con lo que el calendario ya sabe)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Una opción de emparejamiento es consistente si cada par está en el calendario o ninguno de sus
 *  equipos aparece todavía en esa fase del calendario. */
function paresConsistentes(ctx, fase, pares) {
  const known = ctx.ko[fase], eqs = ctx.koEquipos[fase];
  if (!known.size) return true;
  for (const [x, y] of pares) {
    if (known.has(parClave(x, y))) continue;
    if (eqs.has(x) || eqs.has(y)) return false;
  }
  return true;
}

/** Elige al azar entre las opciones consistentes (si ninguna lo es, entre todas y se avisa). */
function elegir(ctx, opciones, consistente, rng, aviso) {
  if (consistente === null) return opciones[Math.floor(rng() * opciones.length)];
  const ok = opciones.filter(consistente);
  const pool = ok.length ? ok : opciones;
  if (!ok.length) ctx.avisos.add(aviso);
  return pool.length === 1 ? pool[0] : pool[Math.floor(rng() * pool.length)];
}

function nuevaLlave(ctx, fase, a, b, unica = false) {
  const conocida = ctx.ko[fase].get(parClave(a, b)) ?? null;
  if (conocida) {
    const p1 = conocida.piernas[unica ? 0 : 1] ?? conocida.piernas[1] ?? conocida.piernas[0];
    if (p1) { a = p1.local; b = p1.visita; }
  }
  return {
    fase, a, b, unica, neutral: unica, conocida,
    ida: null, vuelta: null, global: null, prorroga: null, penales: null, ganador: -1,
  };
}

function cerrarLiga(ctx, est, rng) {
  if (ctx.N !== N_UCL) throw new Error(`Motor2: la UCL necesita 36 equipos (hay ${ctx.N})`);
  const { orden, stats } = ordenarTabla(ctx.N, ctx.li, ctx.lv, est.gl, est.gv,
    { completo: true, rng, coef: ctx.base.coef, rivales: ctx.rivales, buf: ctx.buf });
  if (!est._tabla) est._tabla = new Int16Array(ctx.N);
  est._tabla.set(orden);
  est.tabla = est._tabla;
  for (let p = 0; p < ctx.N; p++) {
    const t = orden[p];
    est.posLiga[t] = p + 1; est.pos[t] = p + 1; est.ptsLiga[t] = stats.pts[t];
    est.alcance[t] = p < 8 ? 2 : p < 24 ? 1 : 0;
  }
  sortearPlayoff(ctx, est, rng);
}

/** Playoff: {9+2g, 10+2g} v {23−2g, 24−2g}, g = 0..3; rival 50/50 dentro del par. */
function sortearPlayoff(ctx, est, rng) {
  const t = est.tabla, ll = new Array(8);
  for (let g = 0; g < 4; g++) {
    const s1 = t[8 + 2 * g], s2 = t[9 + 2 * g], u1 = t[22 - 2 * g], u2 = t[23 - 2 * g];
    const op = elegir(ctx, [[[u1, s1], [u2, s2]], [[u2, s1], [u1, s2]]],
      ctx.ko.playoff.size ? (o) => paresConsistentes(ctx, 'playoff', o) : null, rng,
      'playoff del calendario incompatible con la tabla');
    ll[2 * g] = nuevaLlave(ctx, 'playoff', op[0][0], op[0][1]);     // la llave del 9+2g
    ll[2 * g + 1] = nuevaLlave(ctx, 'playoff', op[1][0], op[1][1]); // la llave del 10+2g
  }
  est.llaves.playoff = ll;
}

/** Octavos: ganadores de las llaves del grupo g contra los cabezas {7−2g, 8−2g}; luego el cuadro. */
function sortearOctavos(ctx, est, rng) {
  const t = est.tabla, W = est.llaves.playoff.map((l) => l.ganador), r16 = new Array(8);
  for (let g = 0; g < 4; g++) {
    const p1 = 7 - 2 * g, p2 = 8 - 2 * g, s1 = t[p1 - 1], s2 = t[p2 - 1], w1 = W[2 * g], w2 = W[2 * g + 1];
    const op = elegir(ctx, [[[w1, s1], [w2, s2]], [[w2, s1], [w1, s2]]],
      ctx.ko.octavos.size ? (o) => paresConsistentes(ctx, 'octavos', o) : null, rng,
      'octavos del calendario incompatibles con el playoff');
    r16[p1 - 1] = nuevaLlave(ctx, 'octavos', op[0][0], op[0][1]);
    r16[p2 - 1] = nuevaLlave(ctx, 'octavos', op[1][0], op[1][1]);
  }
  est.llaves.octavos = r16;
  est.orden = sortearCuadro(ctx, est, rng);
}

/** Mitades del cuadro (líneas 1..8), consistentes con calendario.cuadro y con cuartos/semis conocidos. */
function sortearCuadro(ctx, est, rng) {
  if (ctx.cuadroOct) {
    const orden = Int16Array.from(ctx.cuadroOct.map((t) => est.posLiga[t]));
    const ok = [...orden].sort((x, y) => x - y).every((p, k) => p === k + 1);
    if (ok) return orden;
    ctx.avisos.add('calendario.cuadro.octavos no son los 8 primeros de la tabla: se ignora');
  }
  if (!ctx.ko.cuartos.size && !ctx.ko.semis.size) return elegir(ctx, ctx.opcionesCuadro, null, rng, '');
  const linea = new Map(); // equipo → línea (cabeza de serie de su llave de octavos)
  est.llaves.octavos.forEach((l, k) => { linea.set(l.a, k + 1); linea.set(l.b, k + 1); });
  const qfConocidos = [...ctx.ko.cuartos.keys()].map((c) => [Math.floor(c / 1024), c % 1024]);
  const sfConocidos = [...ctx.ko.semis.keys()].map((c) => [Math.floor(c / 1024), c % 1024]);
  const opciones = ctx.opcionesCuadro;
  const consistente = (o) => {
    for (const [u, v] of qfConocidos) {
      const lu = linea.get(u), lv = linea.get(v);
      if (lu === undefined || lv === undefined) return false;
      let hay = false;
      for (let k = 0; k < 4; k++) {
        if ((o[2 * k] === lu && o[2 * k + 1] === lv) || (o[2 * k] === lv && o[2 * k + 1] === lu)) hay = true;
      }
      if (!hay) return false;
    }
    for (const [u, v] of sfConocidos) {
      const lu = linea.get(u), lv = linea.get(v);
      if (lu === undefined || lv === undefined) return false;
      let hay = false;
      for (let j = 0; j < 2; j++) {
        const A = [o[4 * j], o[4 * j + 1]], B = [o[4 * j + 2], o[4 * j + 3]];
        if ((A.includes(lu) && B.includes(lv)) || (A.includes(lv) && B.includes(lu))) hay = true;
      }
      if (!hay) return false;
    }
    return true;
  };
  return elegir(ctx, opciones, consistente, rng, 'cuartos/semis del calendario incompatibles con el cuadro');
}

/** Llave entre los equipos u, v: vuelta en casa del mejor posicionado (herencia) o por sorteo. */
function llaveOrdenada(ctx, est, fase, u, v, rng) {
  let mejor = est.pos[u] <= est.pos[v] ? u : v;
  if (ctx.ordenVuelta === 'sorteo' && !ctx.ko[fase].has(parClave(u, v))) mejor = rng() < 0.5 ? u : v;
  const otro = mejor === u ? v : u;
  return nuevaLlave(ctx, fase, otro, mejor);
}

function armarCuartos(ctx, est, rng) {
  const g = (p) => est.llaves.octavos[p - 1].ganador, o = est.orden;
  est.llaves.cuartos = [0, 1, 2, 3].map((k) => llaveOrdenada(ctx, est, 'cuartos', g(o[2 * k]), g(o[2 * k + 1]), rng));
}

function armarSemis(ctx, est, rng) {
  const q = est.llaves.cuartos;
  est.llaves.semis = [0, 1].map((j) => llaveOrdenada(ctx, est, 'semis', q[2 * j].ganador, q[2 * j + 1].ganador, rng));
}

function armarFinal(ctx, est) {
  const s = est.llaves.semis;
  est.llaves.final = [nuevaLlave(ctx, 'final', s[0].ganador, s[1].ganador, true)];
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Partidos y rondas
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** 90' simulados de local i contra visita j; actualiza el Elo (racha) si K_sim > 0. → [gl, gv, entrada] */
function simular90(ctx, mod, est, i, j, neutral, F, rng) {
  const D = ctx.base.D;
  const c = celda90(F, rng, 0, ctx.base.D2);
  const gl = (c / D) | 0, gv = c - gl * D;
  const k = ctx.base.kSim;
  if (k > 0) {
    const dl = deltaElo(est.elo[i], est.elo[j], gl, gv, neutral, k, ctx.base.eloS, ctx.base.eloHfa);
    est.elo[i] += dl; est.elo[j] -= dl;
  }
  return [gl, gv];
}

function jugarLiga(ctx, mod, est, k, rng, reg) {
  const i = ctx.li[k], j = ctx.lv[k], neutral = ctx.neu[k] === 1;
  let gl, gv, real = false;
  if (ctx.fgl[k] >= 0) { gl = ctx.fgl[k]; gv = ctx.fgv[k]; real = true; }
  else {
    const F = ctx.ovr[k] ? ctx.ovr[k].F
      : ctx.mkt[k] ? mod.mercado(i, j, neutral, est.elo, ctx.mkt[k]).F : mod.par(i, j, neutral, est.elo).F;
    [gl, gv] = simular90(ctx, mod, est, i, j, neutral, F, rng);
  }
  est.gl[k] = gl; est.gv[k] = gv;
  if (reg) {
    reg.partidos.push({
      id: ctx.idsL[k], fase: 'liga', jornada: ctx.jor[k], pierna: 0, local: ctx.ids[i], visita: ctx.ids[j],
      neutral, gl, gv, prorroga: null, penales: null, eventos: eventosPartido(rng, gl, gv), real,
    });
  }
}

/** Una pierna de una llave (o la final). Si es la vuelta o la final, define la llave. */
function jugarPierna(ctx, mod, est, ll, pierna, rng, reg) {
  const local = pierna === 2 ? ll.b : ll.a, visita = pierna === 2 ? ll.a : ll.b, neutral = ll.neutral;
  const leg = ll.conocida ? ll.conocida.piernas[ll.unica ? 0 : pierna] ?? null : null;
  let g, real = false, lam = null;
  if (leg && leg.fijo && leg.local === local) { g = leg.fijo.slice(); real = true; }
  else {
    let F;
    if (leg && leg.override) F = leg.override.F;
    else {
      const e = leg && leg.mkt ? mod.mercado(local, visita, neutral, est.elo, leg.mkt) : mod.par(local, visita, neutral, est.elo);
      F = e.F; lam = [e.lamL, e.lamV];
    }
    g = simular90(ctx, mod, est, local, visita, neutral, F, rng);
  }
  const base = ctx.base;
  let res = null;
  if (ll.unica) {
    ll.ida = g;
    if (g[0] === g[1] && !lam) lam = mod.lambdasPar(local, visita, neutral, est.elo);
    res = definirUnico(g, lam?.[0], lam?.[1], rng, {
      kappa: base.kappa, pPenL: probPenalesLocal(base.penales, est.elo[local], est.elo[visita]),
      cosmetico: !!reg, real: real ? { prorroga: leg.prorroga, penales: leg.penales } : null,
    });
    ll.global = [g[0] + (res.prorroga?.[0] ?? 0), g[1] + (res.prorroga?.[1] ?? 0)];
    ll.prorroga = res.prorroga; ll.penales = res.penales;
    ll.ganador = res.ganador === 0 ? ll.a : ll.b;
  } else if (pierna === 1) ll.ida = g;
  else {
    ll.vuelta = g;
    if (ll.ida[0] + g[1] === ll.ida[1] + g[0] && !lam) lam = mod.lambdasPar(local, visita, neutral, est.elo);
    res = definirLlave(ll.ida, g, lam?.[0], lam?.[1], rng, {
      kappa: base.kappa, pPen2L: probPenalesLocal(base.penales, est.elo[local], est.elo[visita]),
      cosmetico: !!reg, real: real ? { prorroga: leg.prorroga, penales: leg.penales } : null,
    });
    ll.global = res.global; ll.prorroga = res.prorroga; ll.penales = res.penales;
    ll.ganador = res.ganador === 0 ? ll.a : ll.b;
  }
  if (reg) {
    const pr = pierna === 1 && !ll.unica ? null : ll.prorroga;
    reg.partidos.push({
      id: leg?.id ?? null, fase: ll.fase, pierna: ll.unica ? 0 : pierna, local: ctx.ids[local], visita: ctx.ids[visita],
      neutral, gl: g[0], gv: g[1], prorroga: pr, penales: pierna === 1 && !ll.unica ? null : ll.penales,
      eventos: eventosPartido(rng, g[0], g[1], pr?.[0] ?? 0, pr?.[1] ?? 0), real,
    });
    if (ll.ganador >= 0) reg.llaves.push(vistaLlave(ctx, ll));
  }
}

/** Cierra una fase de eliminación: herencia de posición, alcance y sorteo/armado de la siguiente. */
function cerrarFase(ctx, est, fase, rng) {
  const sig = FASES_KO.indexOf(fase) + 1;
  for (const ll of est.llaves[fase]) {
    const w = ll.ganador;
    est.pos[w] = Math.min(est.pos[ll.a], est.pos[ll.b]);
    est.alcance[w] = sig + 1;
  }
  if (fase === 'playoff') sortearOctavos(ctx, est, rng);
  else if (fase === 'octavos') armarCuartos(ctx, est, rng);
  else if (fase === 'cuartos') armarSemis(ctx, est, rng);
  else if (fase === 'semis') armarFinal(ctx, est);
  else if (fase === 'final') est.campeon = est.llaves.final[0].ganador;
}

/** Juega la ronda actual (todas sus llaves o la jornada completa) y avanza. */
function jugarRonda(ctx, mod, est, rng, reg = null) {
  const nombre = ctx.rondas[est.ronda];
  if (nombre.startsWith('jornada_')) {
    for (const k of ctx.porJornada.get(Number(nombre.slice(8)))) jugarLiga(ctx, mod, est, k, rng, reg);
    est.ronda++;
    if (est.ronda === ctx.nJornadas) cerrarLiga(ctx, est, rng);
    return;
  }
  const [fase, tramo] = nombre.split('_');
  const pierna = fase === 'final' ? 0 : tramo === 'ida' ? 1 : 2;
  for (const ll of est.llaves[fase]) jugarPierna(ctx, mod, est, ll, pierna, rng, reg);
  est.ronda++;
  if (pierna !== 1) cerrarFase(ctx, est, fase, rng);
}

/** ¿La ronda actual está completamente fijada por resultados reales? */
function rondaFija(ctx, est) {
  const nombre = ctx.rondas[est.ronda];
  if (!nombre) return false;
  if (nombre.startsWith('jornada_')) return ctx.porJornada.get(Number(nombre.slice(8))).every((k) => ctx.fgl[k] >= 0);
  const [fase, tramo] = nombre.split('_');
  const pierna = fase === 'final' ? 0 : tramo === 'ida' ? 1 : 2;
  const ll = est.llaves[fase];
  return !!ll && ll.every((l) => {
    const leg = l.conocida?.piernas[pierna];
    return leg && leg.fijo && leg.local === (pierna === 2 ? l.b : l.a);
  });
}

/** Avanza sin simular por las rondas ya jugadas (modo 'hoy' o fecha). */
function avanzarFijos(ctx, mod, est, rng) {
  while (rondaFija(ctx, est)) jugarRonda(ctx, mod, est, rng, null);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Montecarlo S × M (MODELO §7.5)
// ─────────────────────────────────────────────────────────────────────────────────────────────

function montecarlo(ctx, est0, opciones = {}) {
  const n = Math.max(1, Math.floor(opciones.n ?? 10000));
  const semilla = (opciones.semilla ?? semillaAleatoria()) >>> 0;
  const base = ctx.base, N = ctx.N;
  const conCov = !!base.cov && opciones.incertidumbre !== false;
  const { S, M } = repartir(n, { s: opciones.s, m: opciones.m, conCov });
  const mod = new Modelo(base, { dinamico: base.kSim > 0 && base.gamma !== 0 });
  const rng = crearRNG(semilla);
  const dist = new Float64Array(N * N), alc = new Float64Array(N * 7), pts = new Float64Array(N);
  // Partidos de liga que se simulan (ni fijos ni ya jugados en est0): goles medios para los chequeos.
  const sim = [];
  for (let k = 0; k < ctx.nL; k++) if (ctx.fgl[k] < 0 && est0.gl[k] < 0) sim.push(k);
  let goles = 0, t = 0, sorteos = 0;
  const e = estadoInicial(ctx);
  for (let s = 0; s < S && t < n; s++) {
    mod.fijarTheta(conCov ? rng : null); sorteos++;
    for (let k = 0; k < M && t < n; k++, t++) {
      copiarEstado(e, est0);
      while (e.ronda < ctx.rondas.length) jugarRonda(ctx, mod, e, rng, null);
      for (const x of sim) goles += e.gl[x] + e.gv[x];
      for (let i = 0; i < N; i++) {
        dist[i * N + e.posLiga[i] - 1]++;
        pts[i] += e.ptsLiga[i];
        for (let q = 0, c = e.alcance[i]; q <= c; q++) alc[i * 7 + q]++;
      }
    }
  }
  const equipos = ctx.ids.map((id, i) => {
    let top8 = 0, med = 0;
    const dp = new Array(N);
    for (let p = 0; p < N; p++) {
      const v = dist[i * N + p] / n; dp[p] = v;
      if (p < 8) top8 += v; else if (p < 24) med += v;
    }
    return {
      id, p_top8: top8, p_9_24: med, p_eliminado: Math.max(0, 1 - top8 - med),
      p_octavos: alc[i * 7 + 2] / n, p_cuartos: alc[i * 7 + 3] / n, p_semis: alc[i * 7 + 4] / n,
      p_final: alc[i * 7 + 5] / n, p_campeon: alc[i * 7 + 6] / n, pts_esperados: pts[i] / n, dist_posicion: dp,
    };
  });
  const pCampeon = Object.fromEntries(equipos.map((e) => [e.id, e.p_campeon]));
  const suma = (k) => equipos.reduce((a, x) => a + x[k], 0);
  const nSim = sim.length * n;
  return {
    esquema: 1, competicion: 'UCL', temporada: ctx.calendario.temporada ?? ctx.params.temporada ?? null,
    corte: ctx.params.fecha_corte ?? null, n_torneos: n, semilla, s_sorteos: sorteos, m_por_sorteo: M,
    k_sim: base.kSim, desde: ctx.opciones.desde, equipos, pCampeon,
    partidos: partidosPendientes(ctx, est0), avisos: [...ctx.avisos],
    chequeos: { // MODELO §7.5: Σ P(top 8) = 8, Σ P(campeón) = 1; goles a 90' de los partidos de liga simulados
      suma_p_top8: suma('p_top8'), suma_p_campeon: suma('p_campeon'), suma_p_octavos: suma('p_octavos'),
      goles_medios_simulados: nSim ? goles / nSim : null, n_partidos_simulados: nSim,
    },
  };
}

/** 1X2, λ y marcador más probable de los partidos ya definidos y sin jugar (θ̂ y Elo vigente). */
function partidosPendientes(ctx, est) {
  const base = ctx.base, out = [];
  const mod = new Modelo(base);
  const fila = (id, i, j, neutral, ovr, mkt) => {
    let m, lamL, lamV;
    if (ovr) { m = ovr.matriz; [lamL, lamV] = golesEsperados(m); }
    else {
      const lg = mod.logLambdas(i, j, neutral, est.elo, mkt);
      lamL = Math.exp(lg[0]); lamV = Math.exp(lg[1]);
      m = matrizDC(lamL, lamV, base.rho, base.D - 1);
    }
    const [pL, pE, pV] = prob1x2(m), [x, y] = marcadorMasProbable(m);
    return { id, local: ctx.ids[i], visita: ctx.ids[j], p_l: pL, p_e: pE, p_v: pV, lambda_l: lamL, lambda_v: lamV,
      marcador_mas_probable: `${x}-${y}` };
  };
  for (let k = 0; k < ctx.nL; k++) {
    if (est.gl[k] >= 0 || ctx.fgl[k] >= 0) continue;
    out.push({ ...fila(ctx.idsL[k], ctx.li[k], ctx.lv[k], ctx.neu[k] === 1, ctx.ovr[k], ctx.mkt[k]), fase: 'liga', jornada: ctx.jor[k] });
  }
  const vistos = new Set(), cubiertas = new Set();
  for (const f of FASES_KO) {
    for (const ll of est.llaves[f] ?? []) {
      cubiertas.add(`${f}:${parClave(ll.a, ll.b)}`);
      const piernas = ll.unica ? [0] : [1, 2];
      for (const p of piernas) {
        const leg = ll.conocida?.piernas[p] ?? null;
        if (leg?.id) vistos.add(leg.id);
        if ((p === 0 || p === 1) ? ll.ida : ll.vuelta) continue;
        if (leg?.fijo) continue;
        const i = p === 2 ? ll.b : ll.a, j = p === 2 ? ll.a : ll.b;
        out.push({ ...fila(leg?.id ?? null, i, j, ll.neutral, leg?.override ?? null, leg?.mkt ?? null), fase: f, pierna: p });
      }
    }
    // Llaves ya sorteadas en el calendario que el estado todavía no alcanzó (p. ej. desde 'hoy').
    for (const [clave, ll] of ctx.ko[f]) {
      if (cubiertas.has(`${f}:${clave}`)) continue;
      for (const [p, leg] of Object.entries(ll.piernas)) {
        if (leg.fijo || vistos.has(leg.id)) continue;
        out.push({ ...fila(leg.id, leg.local, leg.visita, leg.neutral, leg.override, leg.mkt), fase: f, pierna: Number(p) });
      }
      // Con desde = fecha la vuelta puede no estar "conocida" todavía, pero la llave sí: se agrega.
      const ida = ll.piernas[1];
      if (f !== 'final' && ida && !ll.piernas[2]) {
        out.push({ ...fila(null, ida.visita, ida.local, ida.neutral, null, null), fase: f, pierna: 2 });
      }
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Vistas para la UI (estado, llaves, tabla)
// ─────────────────────────────────────────────────────────────────────────────────────────────

function vistaLlave(ctx, ll) {
  const id = (i) => (i >= 0 ? ctx.ids[i] : null);
  return {
    fase: ll.fase, a: id(ll.a), b: id(ll.b), unica: ll.unica, neutral: ll.neutral,
    ida: ll.ida, vuelta: ll.vuelta, global: ll.global, prorroga: ll.prorroga, penales: ll.penales,
    ganador: id(ll.ganador),
  };
}

/** Resultados de un equipo en orden (liga por jornada y luego eliminación directa) → [gf, gc]. */
function secuencia(ctx, est, t) {
  const out = [];
  const ks = [];
  for (let k = 0; k < ctx.nL; k++) if (est.gl[k] >= 0 && (ctx.li[k] === t || ctx.lv[k] === t)) ks.push(k);
  ks.sort((x, y) => ctx.jor[x] - ctx.jor[y]);
  for (const k of ks) out.push(ctx.li[k] === t ? [est.gl[k], est.gv[k]] : [est.gv[k], est.gl[k]]);
  for (const f of FASES_KO) {
    for (const ll of est.llaves[f] ?? []) {
      if (ll.a !== t && ll.b !== t) continue;
      if (ll.ida) out.push(ll.a === t ? [ll.ida[0], ll.ida[1]] : [ll.ida[1], ll.ida[0]]);
      if (ll.vuelta) out.push(ll.b === t ? [ll.vuelta[0], ll.vuelta[1]] : [ll.vuelta[1], ll.vuelta[0]]);
    }
  }
  return out;
}

/** Panel de equipo: forma (V/E/D), EWMA de GF/GC (solo para mostrar, MODELO §7.6), λ vs rival promedio. */
export function panelEquipos(base, ids, elo, secuencias, alfa = 0.3, alcance = null) {
  const N = ids.length;
  let ma = 0, md = 0, ml = 0, me = 0;
  for (let i = 0; i < N; i++) { ma += base.a[i] / N; md += base.d[i] / N; ml += base.l[i] / N; me += elo[i] / N; }
  const out = {};
  for (let i = 0; i < N; i++) {
    const seq = secuencias[i];
    let gf = 0, gc = 0, eGF = null, eGC = null;
    for (const [x, y] of seq) {
      gf += x; gc += y;
      eGF = eGF === null ? x : alfa * x + (1 - alfa) * eGF;
      eGC = eGC === null ? y : alfa * y + (1 - alfa) * eGC;
    }
    const dE = base.gamma * (elo[i] - me) / 100;
    out[ids[i]] = {
      elo: elo[i], eloInicial: base.elo[i],
      forma: seq.slice(-5).map(([x, y]) => (x > y ? 'V' : x === y ? 'E' : 'D')).join(''),
      pj: seq.length, gf, gc, ewmaGF: eGF, ewmaGC: eGC,
      ataque: Math.exp(base.c + base.a[i] + md + (base.l[i] - ml) + dE),
      defensa: Math.exp(base.c + ma + base.d[i] + (ml - base.l[i]) - dE),
      alcance: alcance ? alcance(i) : null,
    };
  }
  return out;
}

function vistaEstado(ctx, est, historial, alfaForma) {
  let filas;
  const pos = new Int16Array(ctx.N);
  let stats;
  if (est.tabla) {
    stats = estadisticasLiga(ctx.N, ctx.li, ctx.lv, est.gl, est.gv);
    filas = Array.from(est.tabla);
  } else {
    const r = ordenarTabla(ctx.N, ctx.li, ctx.lv, est.gl, est.gv, { completo: false, coef: ctx.base.coef, nombres: ctx.nombres });
    stats = r.stats; filas = Array.from(r.orden);
  }
  filas.forEach((t, p) => { pos[t] = p + 1; });
  const seqs = ctx.ids.map((_, i) => secuencia(ctx, est, i));
  const forma = (t) => seqs[t].slice(-5).map(([x, y]) => (x > y ? 'V' : x === y ? 'E' : 'D')).join('');
  const tabla = filas.map((t, p) => ({
    pos: p + 1, id: ctx.ids[t], nombre: ctx.nombres[t], codigo: ctx.calendario.equipos[t].codigo ?? null,
    pj: stats.pj[t], g: stats.g[t], e: stats.e[t], p: stats.p[t], gf: stats.gf[t], gc: stats.gc[t],
    dg: stats.dg[t], pts: stats.pts[t], gfv: stats.gfv[t], gv: stats.gvis[t], forma: forma(t),
    zona: p < 8 ? 'octavos' : p < 24 ? 'playoff' : 'eliminado',
  }));
  const cuadro = { orden: est.orden ? Array.from(est.orden) : null };
  for (const f of FASES_KO) cuadro[f] = est.llaves[f] ? est.llaves[f].map((l) => vistaLlave(ctx, l)) : null;
  const elo = Object.fromEntries(ctx.ids.map((id, i) => [id, est.elo[i]]));
  return {
    ronda: ctx.rondas[est.ronda] ?? null, terminado: est.ronda >= ctx.rondas.length,
    tablaFinal: !!est.tabla, tabla, cuadro, elo,
    equipos: panelEquipos(ctx.base, ctx.ids, est.elo, seqs, alfaForma,
      (i) => (est.tabla || est.alcance[i] ? CATEGORIAS[est.alcance[i]] : null)),
    historial, campeon: est.campeon >= 0 ? ctx.ids[est.campeon] : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// API pública
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Montecarlo completo (MODELO §7.5): n torneos = S sorteos θ^(s) × M torneos por sorteo.
 * opciones: { n = 10000, semilla, s = 200, m, kSim = params.k_sim, desde: 'hoy' | 'cero' | 'AAAA-MM-DD',
 *             ordenVuelta: 'clasificacion' | 'sorteo', incertidumbre = true }
 * Devuelve el esquema de probabilidades_ucl.json (docs/esquemas.md §4) + pCampeon y avisos.
 */
export function simular(params, calendario, opciones = {}) {
  const ctx = prepararContexto(params, calendario, opciones);
  // Cada torneo arranca del estado inicial: lo jugado se repite sin azar (≈ 1 µs) y los sorteos que
  // el calendario todavía no conoce (playoff, octavos, mitades) cambian en cada simulación.
  return montecarlo(ctx, estadoInicial(ctx), opciones);
}

/**
 * Instancia paso a paso (Mundial Fighter, web): una realización del torneo con un sorteo θ^(1)
 * (si hay cov e incertidumbre ≠ false). opciones: { semilla, kSim, desde, ordenVuelta, alfaForma }.
 *   .rondas · .rondaActual · .siguiente() → { ronda, partidos, llaves } · .estado() · .terminado()
 *   .instantanea() (JSON) para montecarloDesde y para restaurar().
 */
export function crear(params, calendario, opciones = {}) {
  const ctx = prepararContexto(params, calendario, opciones);
  return instancia(ctx, opciones, null);
}

/** Reconstruye una instancia desde instantanea() (misma secuencia de azar desde ese punto). */
export function restaurar(inst) {
  const ctx = prepararContexto(inst.params, inst.calendario, inst.opciones);
  return instancia(ctx, inst.opciones, inst);
}

function instancia(ctx, opciones, guardado) {
  const semilla = guardado ? guardado.semilla : (opciones.semilla ?? semillaAleatoria()) >>> 0;
  const rng = guardado ? restaurarRNG(guardado.rng) : crearRNG(semilla);
  const mod = new Modelo(ctx.base, { dinamico: ctx.base.kSim > 0 && ctx.base.gamma !== 0 });
  if (guardado?.theta) mod.fijarThetaGuardado(guardado.theta);
  else if (opciones.incertidumbre !== false && ctx.base.cov) mod.fijarTheta(rng);
  const est = guardado ? deserializar(ctx, guardado.estado) : estadoInicial(ctx);
  if (!guardado) avanzarFijos(ctx, mod, est, rng);
  const historial = [];
  const alfa = opciones.alfaForma ?? 0.3;
  return {
    competicion: 'UCL', semilla, rondas: ctx.rondas.slice(), rondaInicial: ctx.rondas[est.ronda] ?? null,
    get rondaActual() { return ctx.rondas[est.ronda] ?? null; },
    terminado: () => est.ronda >= ctx.rondas.length,
    siguiente() {
      if (est.ronda >= ctx.rondas.length) return null;
      const ronda = ctx.rondas[est.ronda], reg = { partidos: [], llaves: [] };
      jugarRonda(ctx, mod, est, rng, reg);
      const r = { ronda, partidos: reg.partidos, llaves: reg.llaves };
      historial.push(r);
      return r;
    },
    estado: () => vistaEstado(ctx, est, historial, alfa),
    instantanea: () => ({
      tipo: 'UCL', version: 1, params: ctx.params, calendario: ctx.calendario, opciones: ctx.opciones,
      semilla, rng: rng.estado(), theta: mod.theta(), estado: serializar(est),
    }),
  };
}

/**
 * Montecarlo desde una instantánea (P(campeón) en vivo, panel de equipo): mismas probabilidades
 * por etapa que simular(). opciones: { s, m, incertidumbre } (por defecto S = min(200, n)).
 */
export function montecarloDesde(inst, n = 2000, semilla, opciones = {}) {
  const ctx = prepararContexto(inst.params, inst.calendario, { ...inst.opciones, ...opciones });
  const est = deserializar(ctx, inst.estado);
  return montecarlo(ctx, est, { ...opciones, n, semilla: semilla ?? 2026 });
}

/** Interno, para tests y el CLI de backtest. */
export const _interno = { prepararContexto, estadoInicial, avanzarFijos, jugarRonda, clonarEstado, Modelo };

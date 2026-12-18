// torneoMundial.js — Copa del Mundo de 32 (2018, 2022) y 48 selecciones (2026) (MODELO §7.2).
//
// Grupos de 4 a una vuelta (3/1/0) → tablas con los desempates FIFA → eliminación directa a partido
// único (prórroga κ y penales, MODELO §7.4) hasta la final. Misma maquinaria que torneoUCL.js:
// modelo.js (params, sorteos θ^(s), caché), partido.js, Montecarlo S × M (§7.5), racha K_sim (§7.6),
// override de matriz por partido e instancia paso a paso (Mundial Fighter).
//
// Formato 32: grupos A–H; pasan 1.º y 2.º → octavos en orden de cuadro 1A-2B, 1C-2D, 1E-2F, 1G-2H,
//   1B-2A, 1D-2C, 1F-2E, 1H-2G; cada ronda siguiente cruza a los ganadores de llaves consecutivas
//   (comprobado con los cuadros reales de 2018 y 2022 en motor/tests/torneoMundial.test.mjs).
// Formato 48: grupos A–L; pasan 1.º, 2.º y los 8 mejores terceros → dieciseisavos (partidos 73–88
//   del calendario FIFA 2026) → octavos (89–96) → cuartos (97–100) → semis (101–102) → final (104).
//   TODO(verificar): plazas y sedes de DIECISEISAVOS_48 y SEDES_48 contra el calendario oficial FIFA.
//   TODO(verificar): asignación de terceros a plazas (anexo del reglamento, 495 combinaciones): aquí
//   es el primer emparejamiento válido en orden fijo; si el calendario ya trae los dieciseisavos,
//   manda el calendario.
// Desempates de grupo (TODO(verificar) contra los reglamentos FIFA; fair play y ranking FIFA no
// tienen datos aquí, así que se pasa directo al sorteo):
//   'fifa2018' (2018, 2022): puntos, DG, GF; entre los que sigan empatados: puntos, DG y GF en los
//      partidos entre ellos; fair play; sorteo.
//   'fifa2026' (2026): puntos; entre los empatados: puntos, DG y GF entre ellos, reaplicados solo a
//      los que sigan empatados; luego DG y GF en todo el grupo; fair play; ranking FIFA → sorteo.
//   Mejores terceros: puntos, DG, GF; fair play; sorteo.
//   Consistencia con el calendario: un sorteo pone primero a los equipos que ya figuran en la
//   primera ronda eliminatoria conocida (p. ej. Japón sobre Senegal en 2018, decidido por fair play).
// Localía (docs/esquemas.md §2): neutral salvo que un anfitrión juegue en su país (pais_sede = su id
//   en mayúsculas); los anfitriones juegan sus partidos de grupo en casa y, con un solo anfitrión
//   (2018, 2022), todo el torneo es en su país. Cruces simulados sin sede conocida: neutrales.
// El partido por el tercer puesto no se simula: no cambia ninguna probabilidad que se publica.

import { crearRNG, restaurarRNG, semillaAleatoria } from './rng.js';
import { Modelo, compilar, cdfOverride, repartir } from './modelo.js';
import { matriz as matrizDC, prob1x2, marcadorMasProbable, golesEsperados } from './dixonColes.js';
import { celda90, deltaElo, probPenalesLocal, definirUnico, eventosPartido } from './partido.js';
import { panelEquipos } from './torneoUCL.js';

export const FASES_KO_32 = ['octavos', 'cuartos', 'semis', 'final'];
export const FASES_KO_48 = ['dieciseisavos', 'octavos', 'cuartos', 'semis', 'final'];
/** Categorías ordenadas de ronda alcanzada (las usa el TRPS, MODELO §8). */
export const categorias = (formato) => ['grupos', ...(formato === 48 ? FASES_KO_48 : FASES_KO_32), 'campeon'];

const LETRAS = 'ABCDEFGHIJKL';
const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const parClave = (i, j) => (i < j ? i * 1024 + j : j * 1024 + i);
/** Clave de orden "más es mejor" con puntos, diferencia de goles y goles a favor. */
const clave3 = (p, d, f) => p * 1e6 + (d + 500) * 1e3 + f;

/** Nombres de fase aceptados en torneo.partidos. */
const ALIAS_FASE = {
  grupos: 'grupos', grupo: 'grupos', group: 'grupos',
  dieciseisavos: 'dieciseisavos', treintaidosavos: 'dieciseisavos', r32: 'dieciseisavos',
  octavos: 'octavos', r16: 'octavos', cuartos: 'cuartos', qf: 'cuartos',
  semis: 'semis', semifinal: 'semis', semifinales: 'semis', sf: 'semis', final: 'final',
  tercer_puesto: 'tercer_puesto', tercero: 'tercer_puesto', '3er_puesto': 'tercer_puesto',
};

/** Jornadas de un grupo [p1, p2, p3, p4] (orden del sorteo): [local, visita, jornada]. */
const PATRON = [[0, 1, 1], [2, 3, 1], [0, 2, 2], [3, 1, 2], [3, 0, 3], [1, 2, 3]];

/** Octavos del formato 32 en orden de cuadro: [grupo del 1.º, grupo del 2.º] (A = 0). */
export const OCTAVOS_32 = [[0, 1], [2, 3], [4, 5], [6, 7], [1, 0], [3, 2], [5, 4], [7, 6]];

/**
 * Dieciseisavos de 2026 en orden de cuadro (cada ronda siguiente cruza llaves consecutivas):
 * [n.º de partido FIFA, plaza local, plaza visita, país sede]. Plaza '1E' = 1.º del grupo E, '2A' =
 * 2.º del A, '3ABCDF' = un tercero de A, B, C, D o F. TODO(verificar) contra el calendario FIFA.
 */
export const DIECISEISAVOS_48 = [
  [74, '1E', '3ABCDF', 'USA'], [77, '1I', '3CDFGH', 'USA'], [73, '2A', '2B', 'USA'], [75, '1F', '2C', 'MEX'],
  [83, '2K', '2L', 'CAN'], [84, '1H', '2J', 'USA'], [81, '1D', '3BEFIJ', 'USA'], [82, '1G', '3AEHIJ', 'USA'],
  [76, '1C', '2F', 'USA'], [78, '2E', '2I', 'USA'], [79, '1A', '3CEFHI', 'MEX'], [80, '1L', '3EHIJK', 'USA'],
  [86, '1J', '2H', 'USA'], [88, '2D', '2G', 'USA'], [85, '1B', '3EFGIJ', 'CAN'], [87, '1K', '3DEIJL', 'USA'],
];
/** Sedes de las rondas siguientes en orden de cuadro: octavos 89, 90, 93, 94, 91, 92, 95, 96; cuartos
 *  97, 98, 99, 100; semis 101, 102; final 104. TODO(verificar). */
export const SEDES_48 = {
  octavos: ['USA', 'USA', 'USA', 'USA', 'USA', 'MEX', 'USA', 'CAN'],
  cuartos: ['USA', 'USA', 'USA', 'USA'], semis: ['USA', 'USA'], final: ['USA'],
};

const mascara = (letras) => [...letras].reduce((m, g) => m | (1 << LETRAS.indexOf(g)), 0);
/** Plazas de terceros en orden de n.º de partido: { k: índice en el cuadro, cod, elegibles (bits A = 1) }. */
export const PLAZAS_3 = DIECISEISAVOS_48.map(([num, , y], k) => ({ num, k, cod: y }))
  .filter((x) => x.cod[0] === '3').sort((x, y) => x.num - y.num)
  .map(({ k, cod }) => ({ k, cod, elegibles: mascara(cod.slice(1)) }));
const decodificar = (c) => (c[0] === '3' ? { s: PLAZAS_3.findIndex((p) => p.cod === c) }
  : { r: Number(c[0]) - 1, g: LETRAS.indexOf(c[1]) });
const CUADRO_48 = DIECISEISAVOS_48.map(([num, x, y, pais]) => ({ num, x: decodificar(x), y: decodificar(y), pais }));

let TABLA_TERCEROS = null;
/**
 * Grupo del tercero que va a cada plaza (orden de PLAZAS_3) cuando clasifican los terceros de los
 * grupos de `mask` (bits A = 1, B = 2, …; 8 bits encendidos). Primer emparejamiento válido probando
 * las plazas en orden de partido y los grupos en orden alfabético. TODO(verificar) con el anexo FIFA.
 */
export function asignacionTerceros(mask) {
  if (!TABLA_TERCEROS) {
    TABLA_TERCEROS = new Map();
    for (let m = 0; m < 4096; m++) {
      let bits = 0;
      for (let x = m; x; x &= x - 1) bits++;
      if (bits === 8) TABLA_TERCEROS.set(m, emparejar(m));
    }
  }
  return TABLA_TERCEROS.get(mask) ?? null;
}

function emparejar(mask) {
  const res = new Int8Array(PLAZAS_3.length).fill(-1);
  const buscar = (s, libres) => {
    if (s === PLAZAS_3.length) return true;
    for (let g = 0; g < 12; g++) {
      const b = 1 << g;
      if ((libres & b) && (PLAZAS_3[s].elegibles & b)) {
        res[s] = g;
        if (buscar(s + 1, libres & ~b)) return true;
      }
    }
    return false;
  };
  return buscar(0, mask) ? res : null;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Contexto (lo que no cambia entre simulaciones)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** (params, torneo, opciones) o (params, opciones): el torneo por defecto es params.torneo. */
function argumentos(params, torneo, opciones) {
  const esTorneo = (x) => !!x && (x.grupos !== undefined || x.partidos !== undefined || x.formato !== undefined);
  if (opciones === undefined && torneo && !esTorneo(torneo)) return [params, null, torneo];
  return [params, torneo ?? null, opciones ?? {}];
}

function prepararContexto(params, torneoArg, opciones = {}) {
  const torneo = torneoArg ?? params?.torneo;
  if (!torneo || !torneo.grupos || typeof torneo.grupos !== 'object') {
    throw new Error('Motor2: torneo del Mundial inválido (faltan los grupos; ver docs/esquemas.md §2)');
  }
  const letras = Object.keys(torneo.grupos).sort();
  const formato = torneo.formato ?? (letras.length === 12 ? 48 : 32);
  const nGr = formato === 48 ? 12 : formato === 32 ? 8 : 0;
  if (!nGr) throw new Error(`Motor2: formato del Mundial ${formato} no soportado (32 o 48)`);
  if (letras.join('') !== LETRAS.slice(0, nGr)
    || letras.some((g) => !Array.isArray(torneo.grupos[g]) || torneo.grupos[g].length !== 4)) {
    throw new Error(`Motor2: el Mundial de ${formato} necesita ${nGr} grupos (A–${LETRAS[nGr - 1]}) de 4 equipos`);
  }
  const desde = opciones.desde ?? 'hoy';
  if (desde !== 'hoy' && desde !== 'cero' && !esFecha(desde)) throw new Error(`Motor2: desde = '${desde}' no válido`);
  const reglas = opciones.desempates ?? torneo.desempates ?? (formato === 48 ? 'fifa2026' : 'fifa2018');
  if (reglas !== 'fifa2018' && reglas !== 'fifa2026') throw new Error(`Motor2: desempates '${reglas}' desconocidos`);
  const ids = letras.flatMap((g) => torneo.grupos[g]);
  const N = ids.length;
  if (new Set(ids).size !== N) throw new Error('Motor2: hay un equipo repetido en los grupos');
  const kSim = opciones.kSim ?? params.k_sim ?? 0;
  const base = compilar(params, ids, { kSim });
  const grupoDe = new Int8Array(N);
  for (let t = 0; t < N; t++) grupoDe[t] = t >> 2; // índice t = 4·grupo + puesto en el sorteo
  const ix = (id) => {
    const i = base.idx.get(id);
    if (i === undefined) throw new Error(`Motor2: el equipo '${id}' del partido no está en los grupos`);
    return i;
  };
  const anfitriones = (torneo.anfitriones ?? []).map(String);
  const anf = new Uint8Array(N);
  for (const h of anfitriones) { const i = base.idx.get(h); if (i !== undefined) anf[i] = 1; }
  const sedeUnica = anfitriones.length === 1 ? anfitriones[0].toUpperCase() : null;
  const casaDe = (i, j) => (anf[i] ? ids[i].toUpperCase() : anf[j] ? ids[j].toUpperCase() : null);
  /** 0 = neutral, 1 = localía del local, 2 = localía de la visita (anfitrión en su país). */
  const ventaja = (i, j, pais) => {
    const P = pais ?? sedeUnica;
    if (!P) return 0;
    const p = String(P).toLowerCase();
    if (anf[i] && ids[i] === p) return 1;
    if (anf[j] && ids[j] === p) return 2;
    return 0;
  };
  const usaReal = desde !== 'cero';
  const conocido = (fecha) => usaReal && (desde === 'hoy' || (esFecha(fecha) && fecha < desde));
  const esFijo = (p) => conocido(p.fecha) && p.estado === 'jugado' && p.gl != null && p.gv != null;
  const mercadoDe = (id) => (base.wMercado > 0 && id != null && base.mercado[id]) || null;
  const fasesKO = formato === 48 ? FASES_KO_48 : FASES_KO_32;

  // Partidos del calendario: los de grupo por par de equipos; los eliminatorios conocidos por fase.
  const delGrupo = new Map(), ko = {}, koEq = {};
  for (const f of fasesKO) { ko[f] = new Map(); koEq[f] = new Map(); }
  for (const p of torneo.partidos ?? []) {
    const f = ALIAS_FASE[String(p.fase ?? (p.grupo != null ? 'grupos' : '')).toLowerCase()];
    if (!f) {
      throw new Error(`Motor2: fase '${p.fase}' desconocida en '${p.id}' (grupos, dieciseisavos, octavos, cuartos, semis, tercer_puesto o final)`);
    }
    if (f === 'tercer_puesto') continue;
    const i = ix(p.local), j = ix(p.visita);
    if (f === 'grupos') {
      if (grupoDe[i] !== grupoDe[j]) throw new Error(`Motor2: '${p.id}' cruza equipos de grupos distintos`);
      const c = parClave(i, j);
      if (delGrupo.has(c)) throw new Error(`Motor2: partido de grupo repetido: ${p.local}–${p.visita}`);
      delGrupo.set(c, p);
      continue;
    }
    if (!ko[f]) throw new Error(`Motor2: la fase '${f}' no existe en el formato ${formato}`);
    if (!conocido(p.fecha)) continue;
    const fijo = esFijo(p);
    const leg = {
      id: p.id ?? null, local: i, visita: j, pais: p.pais_sede ?? null,
      fijo: fijo ? [p.gl, p.gv] : null,
      prorroga: fijo && p.gl120 != null ? [p.gl120 - p.gl, p.gv120 - p.gv] : (fijo && p.pen_l != null ? [0, 0] : null),
      penales: fijo && p.pen_l != null ? [p.pen_l, p.pen_v] : null,
      override: !fijo && p.matriz ? cdfOverride(p.matriz, base.D2, p.id) : null,
      mkt: fijo ? null : mercadoDe(p.id),
    };
    ko[f].set(parClave(i, j), leg); koEq[f].set(i, leg); koEq[f].set(j, leg);
  }

  // Fase de grupos: 6 partidos por grupo (del calendario si están; si no, el patrón FIFA).
  const nG = nGr * 6;
  const li = new Int16Array(nG), lv = new Int16Array(nG), jor = new Int8Array(nG), vent = new Int8Array(nG);
  const fgl = new Int16Array(nG).fill(-1), fgv = new Int16Array(nG).fill(-1);
  const ovr = new Array(nG).fill(null), mkt = new Array(nG).fill(null), idsG = new Array(nG);
  for (let q = 0; q < nGr; q++) {
    const cal = PATRON.map(([x, y]) => delGrupo.get(parClave(4 * q + x, 4 * q + y)) ?? null);
    let jornadas = PATRON.map((p) => p[2]);
    if (cal.every(Boolean)) { // grupo completo en el calendario: jornada por orden de fecha
      const orden = [0, 1, 2, 3, 4, 5].sort((x, y) => String(cal[x].fecha ?? '').localeCompare(String(cal[y].fecha ?? ''))
        || String(cal[x].id).localeCompare(String(cal[y].id)));
      jornadas = new Array(6);
      orden.forEach((s, r) => { jornadas[s] = (r >> 1) + 1; });
    }
    for (let s = 0; s < 6; s++) {
      const k = q * 6 + s, p = cal[s];
      let i, j;
      if (p) { i = ix(p.local); j = ix(p.visita); idsG[k] = p.id ?? null; }
      else {
        i = 4 * q + PATRON[s][0]; j = 4 * q + PATRON[s][1];
        idsG[k] = `${LETRAS[q]}${jornadas[s]}-${ids[i]}-${ids[j]}`;
      }
      li[k] = i; lv[k] = j; jor[k] = jornadas[s];
      vent[k] = ventaja(i, j, p?.pais_sede ?? casaDe(i, j));
      if (p && esFijo(p)) { fgl[k] = p.gl; fgv[k] = p.gv; }
      else if (p) {
        if (p.matriz) ovr[k] = cdfOverride(p.matriz, base.D2, p.id);
        mkt[k] = mercadoDe(p.id);
      }
    }
  }
  const porJornada = [[], [], []];
  for (let k = 0; k < nG; k++) porJornada[jor[k] - 1].push(k);
  const primera = koEq[fasesKO[0]];
  return {
    params, torneo, opciones: { desde, kSim, desempates: reglas }, base, N, ids, formato, nGr, letras,
    nombres: ids.map((id) => params.equipos[id]?.nombre ?? id),
    codigos: ids.map((id) => params.equipos[id]?.codigo ?? id.toUpperCase()),
    grupoDe, anf, sedeUnica, ventaja, usaReal, reglas,
    nG, li, lv, jor, vent, fgl, fgv, ovr, mkt, idsG, porJornada,
    ko, koEq, prefiere: primera.size ? new Set(primera.keys()) : null,
    fasesKO, categorias: categorias(formato), rondas: ['grupos_1', 'grupos_2', 'grupos_3', ...fasesKO],
    avisos: new Set(),
    buf: {
      pts: new Int32Array(N), dg: new Int32Array(N), gf: new Int32Array(N), hp: new Int32Array(N),
      hd: new Int32Array(N), hf: new Int32Array(N), en: new Uint8Array(N), key: new Float64Array(N),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Tablas de grupo con los desempates FIFA
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Ordena out[a..b) por key[t] descendente (inserción, estable: con empate queda el orden previo). */
function ordenarRango(out, a, b, key) {
  for (let x = a + 1; x < b; x++) {
    const t = out[x], v = key[t];
    let y = x - 1;
    while (y >= a && key[out[y]] < v) { out[y + 1] = out[y]; y--; }
    out[y + 1] = t;
  }
}

/** Llama fn(x, y) para cada bloque out[x..y) de 2 o más con la misma clave. */
function porEmpates(out, a, b, key, fn) {
  let x = a;
  while (x < b) {
    const v = key[out[x]];
    let y = x + 1;
    while (y < b && key[out[y]] === v) y++;
    if (y - x > 1) fn(x, y);
    x = y;
  }
}

/** Puntos, DG y GF de los equipos del grupo q con los partidos ya jugados (en ctx.buf). */
function statsGrupo(ctx, q, gl, gv) {
  const { pts, dg, gf } = ctx.buf;
  for (let t = 4 * q; t < 4 * q + 4; t++) { pts[t] = 0; dg[t] = 0; gf[t] = 0; }
  for (let k = 6 * q; k < 6 * q + 6; k++) {
    if (gl[k] < 0) continue;
    const i = ctx.li[k], j = ctx.lv[k], x = gl[k], y = gv[k];
    gf[i] += x; gf[j] += y; dg[i] += x - y; dg[j] += y - x;
    if (x > y) pts[i] += 3; else if (x < y) pts[j] += 3; else { pts[i]++; pts[j]++; }
  }
}

/** Clave de enfrentamiento directo (puntos, DG, GF solo entre out[a..b)) en ctx.buf.key. */
function claveDirecta(ctx, q, gl, gv, out, a, b) {
  const { hp, hd, hf, en, key } = ctx.buf;
  for (let x = a; x < b; x++) { const t = out[x]; en[t] = 1; hp[t] = 0; hd[t] = 0; hf[t] = 0; }
  for (let k = 6 * q; k < 6 * q + 6; k++) {
    const i = ctx.li[k], j = ctx.lv[k];
    if (gl[k] < 0 || !en[i] || !en[j]) continue;
    const x = gl[k], y = gv[k];
    hf[i] += x; hf[j] += y; hd[i] += x - y; hd[j] += y - x;
    if (x > y) hp[i] += 3; else if (x < y) hp[j] += 3; else { hp[i]++; hp[j]++; }
  }
  for (let x = a; x < b; x++) { const t = out[x]; en[t] = 0; key[t] = clave3(hp[t], hd[t], hf[t]); }
}

/** Sorteo de out[a..b) (sin rng: queda el orden previo) y, si hay, primero los que ya están en la
 *  primera ronda eliminatoria del calendario (consistencia con lo real). */
function sorteo(ctx, out, a, b, rng) {
  if (rng) {
    for (let x = b - 1; x > a; x--) {
      const y = a + Math.floor(rng() * (x - a + 1));
      const t = out[x]; out[x] = out[y]; out[y] = t;
    }
  }
  const Q = ctx.prefiere;
  if (Q) {
    const sub = Array.from(out.slice(a, b));
    let z = a;
    for (const t of sub) if (Q.has(t)) out[z++] = t;
    for (const t of sub) if (!Q.has(t)) out[z++] = t;
  }
}

/** 'fifa2018': entre los empatados en puntos, DG y GF: puntos, DG y GF directos; luego sorteo. */
function directo2018(ctx, q, gl, gv, out, a, b, rng) {
  claveDirecta(ctx, q, gl, gv, out, a, b);
  ordenarRango(out, a, b, ctx.buf.key);
  porEmpates(out, a, b, ctx.buf.key, (x, y) => sorteo(ctx, out, x, y, rng));
}

/** 'fifa2026': entre los empatados en puntos: directos (reaplicados a los que sigan empatados), luego
 *  DG y GF de todo el grupo, luego sorteo. */
function directo2026(ctx, q, gl, gv, out, a, b, rng) {
  const { key, dg, gf } = ctx.buf;
  claveDirecta(ctx, q, gl, gv, out, a, b);
  ordenarRango(out, a, b, key);
  porEmpates(out, a, b, key, (x, y) => {
    if (y - x < b - a) { directo2026(ctx, q, gl, gv, out, x, y, rng); return; }
    for (let z = x; z < y; z++) { const t = out[z]; key[t] = clave3(0, dg[t], gf[t]); }
    ordenarRango(out, x, y, key);
    porEmpates(out, x, y, key, (u, v) => sorteo(ctx, out, u, v, rng));
  });
}

/**
 * Tabla del grupo q: escribe en out[off..off+4) los índices de los equipos del 1.º al 4.º.
 * Deja en ctx.buf.pts/dg/gf los totales del grupo. rng = null → sin sorteo (vista provisional).
 */
export function ordenarGrupo(ctx, q, gl, gv, rng, out, off = 0) {
  statsGrupo(ctx, q, gl, gv);
  const { pts, dg, gf, key } = ctx.buf;
  const r2026 = ctx.reglas === 'fifa2026';
  for (let r = 0; r < 4; r++) {
    const t = 4 * q + r;
    out[off + r] = t;
    key[t] = r2026 ? pts[t] : clave3(pts[t], dg[t], gf[t]);
  }
  ordenarRango(out, off, off + 4, key);
  porEmpates(out, off, off + 4, key, (x, y) => (r2026 ? directo2026 : directo2018)(ctx, q, gl, gv, out, x, y, rng));
}

/** Ranking de los 12 terceros (formato 48): puntos, DG, GF y sorteo. */
function ordenarTerceros(ctx, est, rng) {
  const ter = est.terceros, { pts, dg, gf, key } = ctx.buf;
  for (let q = 0; q < 12; q++) { const t = est.tablas[4 * q + 2]; ter[q] = t; key[t] = clave3(pts[t], dg[t], gf[t]); }
  ordenarRango(ter, 0, 12, key);
  porEmpates(ter, 0, 12, key, (x, y) => sorteo(ctx, ter, x, y, rng));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Estado de un torneo
// ─────────────────────────────────────────────────────────────────────────────────────────────

function estadoInicial(ctx) {
  const N = ctx.N;
  return {
    ronda: 0, gl: new Int16Array(ctx.nG).fill(-1), gv: new Int16Array(ctx.nG).fill(-1),
    elo: Float64Array.from(ctx.base.elo), pos: new Int8Array(N), pts: new Int16Array(N), alcance: new Int8Array(N),
    tablas: null, terceros: null, _tablas: null, _terceros: null, llaves: {}, campeon: -1,
  };
}

const clonarLlave = (l) => ({ ...l });

/** Copia s en d reutilizando los arreglos de d (Montecarlo: sin asignar memoria por torneo). */
function copiarEstado(d, s) {
  d.ronda = s.ronda; d.gl.set(s.gl); d.gv.set(s.gv); d.elo.set(s.elo);
  d.pos.set(s.pos); d.pts.set(s.pts); d.alcance.set(s.alcance);
  if (s.tablas) { (d._tablas ??= new Int16Array(s.tablas.length)).set(s.tablas); d.tablas = d._tablas; } else d.tablas = null;
  if (s.terceros) { (d._terceros ??= new Int16Array(12)).set(s.terceros); d.terceros = d._terceros; } else d.terceros = null;
  d.llaves = {};
  for (const f in s.llaves) d.llaves[f] = s.llaves[f].map(clonarLlave);
  d.campeon = s.campeon;
}

function serializar(e) {
  const llaves = {};
  for (const f in e.llaves) llaves[f] = e.llaves[f].map(({ conocida, ...r }) => r);
  return {
    ronda: e.ronda, gl: Array.from(e.gl), gv: Array.from(e.gv), elo: Array.from(e.elo), pos: Array.from(e.pos),
    pts: Array.from(e.pts), alcance: Array.from(e.alcance), tablas: e.tablas ? Array.from(e.tablas) : null,
    terceros: e.terceros ? Array.from(e.terceros) : null, llaves, campeon: e.campeon,
  };
}

function deserializar(ctx, o) {
  const e = estadoInicial(ctx);
  e.ronda = o.ronda; e.gl.set(o.gl); e.gv.set(o.gv); e.elo.set(o.elo);
  e.pos.set(o.pos); e.pts.set(o.pts); e.alcance.set(o.alcance);
  e.tablas = e._tablas = o.tablas ? Int16Array.from(o.tablas) : null;
  e.terceros = e._terceros = o.terceros ? Int16Array.from(o.terceros) : null;
  for (const f in o.llaves) {
    e.llaves[f] = o.llaves[f].map((l) => ({ ...l, conocida: ctx.usaReal ? ctx.ko[f].get(parClave(l.a, l.b)) ?? null : null }));
  }
  e.campeon = o.campeon;
  return e;
}

/** Llave a partido único a–b; si el calendario la conoce, toma su orientación, sede y resultado. */
function nuevaLlave(ctx, fase, a, b, pais) {
  let leg = null;
  if (ctx.usaReal) {
    leg = ctx.ko[fase].get(parClave(a, b)) ?? null;
    if (leg) { a = leg.local; b = leg.visita; }
    else if (ctx.koEq[fase].has(a) || ctx.koEq[fase].has(b)) {
      ctx.avisos.add(`${fase}: el cruce simulado ${ctx.ids[a]}–${ctx.ids[b]} no está en el calendario`);
    }
  }
  return {
    fase, a, b, vent: ctx.ventaja(a, b, leg?.pais ?? pais), conocida: leg,
    g: null, global: null, prorroga: null, penales: null, ganador: -1,
  };
}

/** Terceros a plazas según los dieciseisavos del calendario (null si no hay o no es consistente). */
function tercerosDelCalendario(ctx, est, mask) {
  const cal = ctx.koEq.dieciseisavos;
  if (!cal.size) return null;
  const res = new Int8Array(PLAZAS_3.length);
  let usados = 0;
  for (let s = 0; s < PLAZAS_3.length; s++) {
    const c = CUADRO_48[PLAZAS_3[s].k].x; // el 1.º de grupo que recibe a ese tercero
    const w = est.tablas[4 * c.g + c.r];
    const leg = cal.get(w);
    const o = leg ? (leg.local === w ? leg.visita : leg.local) : -1;
    const b = o >= 0 ? 1 << ctx.grupoDe[o] : 0;
    if (!leg || est.pos[o] !== 3 || !(mask & b) || !(PLAZAS_3[s].elegibles & b) || (usados & b)) {
      ctx.avisos.add('dieciseisavos: los terceros del calendario no coinciden con la simulación; se usa la asignación aproximada');
      return null;
    }
    usados |= b; res[s] = ctx.grupoDe[o];
  }
  return res;
}

/** Cierre de la fase de grupos: tablas, mejores terceros y primera ronda eliminatoria. */
function cerrarGrupos(ctx, est, rng) {
  const tablas = est.tablas = est._tablas ?? (est._tablas = new Int16Array(ctx.nGr * 4));
  for (let q = 0; q < ctx.nGr; q++) ordenarGrupo(ctx, q, est.gl, est.gv, rng, tablas, 4 * q);
  const { pts } = ctx.buf;
  for (let x = 0; x < tablas.length; x++) { const t = tablas[x]; est.pos[t] = (x & 3) + 1; est.pts[t] = pts[t]; }
  let llaves;
  if (ctx.formato === 32) {
    llaves = OCTAVOS_32.map(([g1, g2]) => nuevaLlave(ctx, 'octavos', tablas[4 * g1], tablas[4 * g2 + 1], ctx.sedeUnica));
  } else {
    est.terceros = est._terceros ?? (est._terceros = new Int16Array(12));
    ordenarTerceros(ctx, est, rng);
    let mask = 0;
    for (let r = 0; r < 8; r++) mask |= 1 << ctx.grupoDe[est.terceros[r]];
    const asign = tercerosDelCalendario(ctx, est, mask) ?? asignacionTerceros(mask);
    const plaza = (c) => (c.s !== undefined ? tablas[4 * asign[c.s] + 2] : tablas[4 * c.g + c.r]);
    llaves = CUADRO_48.map((c) => nuevaLlave(ctx, 'dieciseisavos', plaza(c.x), plaza(c.y), c.pais));
  }
  est.llaves[ctx.fasesKO[0]] = llaves;
  for (const l of llaves) { est.alcance[l.a] = 1; est.alcance[l.b] = 1; }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Partidos
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Marcador a 90' de i (local del calendario) – j (MODELO §7.3): de la matriz fijada (override) o de
 * la CDF del modelo con la localía de quien la tenga (vent = 2 → se simula j–i y se da vuelta).
 * Con K_sim > 0 actualiza el Elo de la racha (MODELO §7.6). Devuelve [goles i, goles j].
 */
function jugar90(ctx, mod, est, i, j, vent, ovr, mkt, rng) {
  const base = ctx.base, D = base.D;
  const swap = vent === 2, L = swap ? j : i, V = swap ? i : j, neutral = vent === 0;
  let gL, gV;
  if (ovr) {
    const c = celda90(ovr.F, rng, 0, base.D2), x = (c / D) | 0, y = c - x * D;
    gL = swap ? y : x; gV = swap ? x : y;
  } else {
    const m = mkt && swap ? [mkt[1], mkt[0]] : mkt;
    const F = m ? mod.mercado(L, V, neutral, est.elo, m).F : mod.par(L, V, neutral, est.elo).F;
    const c = celda90(F, rng, 0, base.D2);
    gL = (c / D) | 0; gV = c - gL * D;
  }
  if (base.kSim > 0) {
    // G de selecciones (MODELO §2): el Elo del Mundial es la réplica de eloratings (auditoría 2026-12-17)
    const dl = deltaElo(est.elo[L], est.elo[V], gL, gV, neutral, base.kSim, base.eloS, base.eloHfa, true);
    est.elo[L] += dl; est.elo[V] -= dl;
  }
  return swap ? [gV, gL] : [gL, gV];
}

/** λ a 90' de a y b (para la prórroga), con la localía que corresponda. */
function lambdasOrientados(mod, est, a, b, vent) {
  if (vent === 2) { const r = mod.lambdasPar(b, a, false, est.elo); return [r[1], r[0]]; }
  return mod.lambdasPar(a, b, vent === 0, est.elo);
}

function jugarGrupo(ctx, mod, est, k, rng, reg) {
  const i = ctx.li[k], j = ctx.lv[k];
  let gi, gj, real = false;
  if (ctx.fgl[k] >= 0) { gi = ctx.fgl[k]; gj = ctx.fgv[k]; real = true; }
  else [gi, gj] = jugar90(ctx, mod, est, i, j, ctx.vent[k], ctx.ovr[k], ctx.mkt[k], rng);
  est.gl[k] = gi; est.gv[k] = gj;
  if (reg) {
    reg.partidos.push({
      id: ctx.idsG[k], fase: 'grupos', grupo: ctx.letras[ctx.grupoDe[i]], jornada: ctx.jor[k], pierna: 0,
      local: ctx.ids[i], visita: ctx.ids[j], neutral: ctx.vent[k] === 0, gl: gi, gv: gj,
      prorroga: null, penales: null, eventos: eventosPartido(rng, gi, gj), real,
    });
  }
}

/** Partido eliminatorio: 90', prórroga y penales (MODELO §7.4) o el resultado real si se conoce. */
function jugarLlave(ctx, mod, est, ll, rng, reg) {
  const a = ll.a, b = ll.b, leg = ll.conocida, base = ctx.base;
  let g, real = false;
  if (leg && leg.fijo) { g = leg.fijo; real = true; }
  else g = jugar90(ctx, mod, est, a, b, ll.vent, leg?.override ?? null, leg?.mkt ?? null, rng);
  const lam = g[0] === g[1] && !(real && leg.prorroga) ? lambdasOrientados(mod, est, a, b, ll.vent) : null;
  const res = definirUnico(g, lam?.[0], lam?.[1], rng, {
    kappa: base.kappa, pPenL: probPenalesLocal(base.penales, est.elo[a], est.elo[b]),
    cosmetico: !!reg, real: real ? { prorroga: leg.prorroga, penales: leg.penales } : null,
  });
  ll.g = g; ll.prorroga = res.prorroga; ll.penales = res.penales;
  ll.global = [g[0] + (res.prorroga?.[0] ?? 0), g[1] + (res.prorroga?.[1] ?? 0)];
  ll.ganador = res.ganador === 0 ? a : b;
  if (reg) {
    reg.partidos.push({
      id: leg?.id ?? null, fase: ll.fase, pierna: 0, local: ctx.ids[a], visita: ctx.ids[b], neutral: ll.vent === 0,
      gl: g[0], gv: g[1], prorroga: res.prorroga, penales: res.penales,
      eventos: eventosPartido(rng, g[0], g[1], res.prorroga?.[0] ?? 0, res.prorroga?.[1] ?? 0), real,
    });
    reg.llaves.push(vistaLlave(ctx, ll));
  }
}

/** Cierra una ronda eliminatoria: alcance de los ganadores y cruces de la siguiente. */
function cerrarFase(ctx, est, fase) {
  const f = ctx.fasesKO.indexOf(fase), ll = est.llaves[fase];
  for (const l of ll) est.alcance[l.ganador] = f + 2;
  if (fase === 'final') { est.campeon = ll[0].ganador; return; }
  const sig = ctx.fasesKO[f + 1], sedes = ctx.formato === 48 ? SEDES_48[sig] : null;
  const nuevas = new Array(ll.length >> 1);
  for (let k = 0; k < nuevas.length; k++) {
    nuevas[k] = nuevaLlave(ctx, sig, ll[2 * k].ganador, ll[2 * k + 1].ganador, sedes ? sedes[k] : ctx.sedeUnica);
  }
  est.llaves[sig] = nuevas;
}

/** Juega la ronda actual (una jornada de grupos o una ronda eliminatoria) y avanza. */
function jugarRonda(ctx, mod, est, rng, reg = null) {
  const nombre = ctx.rondas[est.ronda];
  if (nombre.startsWith('grupos_')) {
    for (const k of ctx.porJornada[Number(nombre.slice(7)) - 1]) jugarGrupo(ctx, mod, est, k, rng, reg);
    est.ronda++;
    if (est.ronda === 3) cerrarGrupos(ctx, est, rng);
    return;
  }
  for (const ll of est.llaves[nombre]) jugarLlave(ctx, mod, est, ll, rng, reg);
  est.ronda++;
  cerrarFase(ctx, est, nombre);
}

/** ¿La ronda actual está completamente fijada por resultados reales? */
function rondaFija(ctx, est) {
  const nombre = ctx.rondas[est.ronda];
  if (!nombre) return false;
  if (nombre.startsWith('grupos_')) return ctx.porJornada[Number(nombre.slice(7)) - 1].every((k) => ctx.fgl[k] >= 0);
  const ll = est.llaves[nombre];
  return !!ll && ll.every((l) => l.conocida && l.conocida.fijo);
}

function avanzarFijos(ctx, mod, est, rng) {
  while (rondaFija(ctx, est)) jugarRonda(ctx, mod, est, rng, null);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Montecarlo S × M (MODELO §7.5)
// ─────────────────────────────────────────────────────────────────────────────────────────────

function montecarlo(ctx, est0, opciones = {}) {
  const n = Math.max(1, Math.floor(opciones.n ?? 10000));
  const semilla = (opciones.semilla ?? semillaAleatoria()) >>> 0;
  const base = ctx.base, N = ctx.N, C = ctx.categorias.length;
  const conCov = !!base.cov && opciones.incertidumbre !== false;
  const { S, M } = repartir(n, { s: opciones.s, m: opciones.m, conCov });
  const mod = new Modelo(base, { dinamico: base.kSim > 0 && base.gamma !== 0 });
  const rng = crearRNG(semilla);
  const dist = new Float64Array(N * 4), alc = new Float64Array(N * C), pts = new Float64Array(N), ter = new Float64Array(N);
  // Partidos de grupo que se simulan (ni fijos ni ya jugados en est0): goles medios para los chequeos.
  const sim = [];
  for (let k = 0; k < ctx.nG; k++) if (ctx.fgl[k] < 0 && est0.gl[k] < 0) sim.push(k);
  let goles = 0, t = 0, sorteos = 0;
  const e = estadoInicial(ctx), R = ctx.rondas.length;
  for (let s = 0; s < S && t < n; s++) {
    mod.fijarTheta(conCov ? rng : null); sorteos++;
    for (let k = 0; k < M && t < n; k++, t++) {
      copiarEstado(e, est0);
      while (e.ronda < R) jugarRonda(ctx, mod, e, rng, null);
      for (const x of sim) goles += e.gl[x] + e.gv[x];
      for (let i = 0; i < N; i++) {
        const c = e.alcance[i];
        dist[i * 4 + e.pos[i] - 1]++;
        pts[i] += e.pts[i];
        for (let q = 0; q <= c; q++) alc[i * C + q]++;
        if (e.pos[i] === 3 && c >= 1) ter[i]++;
      }
    }
  }
  const cat = (nombre) => ctx.categorias.indexOf(nombre);
  const es48 = ctx.formato === 48;
  const equipos = ctx.ids.map((id, i) => {
    const P = (nombre) => alc[i * C + cat(nombre)] / n;
    return {
      id, grupo: ctx.letras[ctx.grupoDe[i]],
      p_mejor_tercero: es48 ? ter[i] / n : null, p_dieciseisavos: es48 ? P('dieciseisavos') : null,
      p_octavos: P('octavos'), p_cuartos: P('cuartos'), p_semis: P('semis'), p_final: P('final'),
      p_campeon: P('campeon'), pts_esperados: pts[i] / n, dist_posicion: [0, 1, 2, 3].map((r) => dist[i * 4 + r] / n),
    };
  });
  const suma = (k) => equipos.reduce((a, x) => a + x[k], 0);
  const nSim = sim.length * n;
  return {
    esquema: 1, competicion: 'MUNDIAL', temporada: ctx.torneo.temporada ?? ctx.params.temporada ?? null,
    corte: ctx.params.fecha_corte ?? null, formato: ctx.formato, n_torneos: n, semilla, s_sorteos: sorteos,
    m_por_sorteo: M, k_sim: base.kSim, desde: ctx.opciones.desde, equipos,
    pCampeon: Object.fromEntries(equipos.map((x) => [x.id, x.p_campeon])),
    partidos: partidosPendientes(ctx, est0), avisos: [...ctx.avisos],
    chequeos: {
      suma_p_top8: null, suma_p_campeon: suma('p_campeon'), suma_p_octavos: suma('p_octavos'),
      suma_p_dieciseisavos: es48 ? suma('p_dieciseisavos') : null,
      goles_medios_simulados: nSim ? goles / nSim : null, n_partidos_simulados: nSim,
    },
  };
}

/** 1X2, λ y marcador más probable de los partidos ya definidos y sin jugar (θ̂ y Elo vigente). */
function partidosPendientes(ctx, est) {
  const base = ctx.base, mod = new Modelo(base), out = [];
  const fila = (id, i, j, vent, ovr, mkt) => {
    let m, lamL, lamV;
    if (ovr) { m = ovr.matriz; [lamL, lamV] = golesEsperados(m); }
    else {
      const swap = vent === 2;
      const lg = mod.logLambdas(swap ? j : i, swap ? i : j, vent === 0, est.elo, mkt && swap ? [mkt[1], mkt[0]] : mkt);
      lamL = Math.exp(lg[swap ? 1 : 0]); lamV = Math.exp(lg[swap ? 0 : 1]);
      m = matrizDC(lamL, lamV, base.rho, base.D - 1); // DC es simétrica al dar vuelta local y visita
    }
    const [pL, pE, pV] = prob1x2(m), [x, y] = marcadorMasProbable(m);
    return { id, local: ctx.ids[i], visita: ctx.ids[j], p_l: pL, p_e: pE, p_v: pV, lambda_l: lamL, lambda_v: lamV,
      marcador_mas_probable: `${x}-${y}` };
  };
  for (let k = 0; k < ctx.nG; k++) {
    if (est.gl[k] >= 0 || ctx.fgl[k] >= 0) continue;
    out.push({ ...fila(ctx.idsG[k], ctx.li[k], ctx.lv[k], ctx.vent[k], ctx.ovr[k], ctx.mkt[k]),
      fase: 'grupos', grupo: ctx.letras[ctx.grupoDe[ctx.li[k]]], jornada: ctx.jor[k] });
  }
  const cubiertos = new Set();
  for (const f of ctx.fasesKO) {
    for (const ll of est.llaves[f] ?? []) {
      cubiertos.add(`${f}:${parClave(ll.a, ll.b)}`);
      if (ll.ganador >= 0 || ll.conocida?.fijo) continue;
      out.push({ ...fila(ll.conocida?.id ?? null, ll.a, ll.b, ll.vent, ll.conocida?.override ?? null, ll.conocida?.mkt ?? null),
        fase: f, pierna: 0 });
    }
    for (const [clave, leg] of ctx.ko[f]) { // cruces del calendario que el estado todavía no alcanzó
      if (leg.fijo || cubiertos.has(`${f}:${clave}`)) continue;
      out.push({ ...fila(leg.id, leg.local, leg.visita, ctx.ventaja(leg.local, leg.visita, leg.pais), leg.override, leg.mkt),
        fase: f, pierna: 0 });
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Vistas para la UI (grupos, terceros, cuadro)
// ─────────────────────────────────────────────────────────────────────────────────────────────

function vistaLlave(ctx, ll) {
  const id = (i) => (i >= 0 ? ctx.ids[i] : null);
  return {
    fase: ll.fase, id: ll.conocida?.id ?? null, a: id(ll.a), b: id(ll.b), unica: true, neutral: ll.vent === 0,
    localia: ll.vent === 0 ? null : id(ll.vent === 1 ? ll.a : ll.b),
    ida: ll.g, vuelta: null, global: ll.global, prorroga: ll.prorroga, penales: ll.penales, ganador: id(ll.ganador),
  };
}

/** Resultados de un equipo en orden (grupos por jornada y luego eliminación directa) → [gf, gc]. */
function secuencia(ctx, est, t) {
  const ks = [];
  for (let k = 6 * ctx.grupoDe[t]; k < 6 * ctx.grupoDe[t] + 6; k++) {
    if (est.gl[k] >= 0 && (ctx.li[k] === t || ctx.lv[k] === t)) ks.push(k);
  }
  ks.sort((x, y) => ctx.jor[x] - ctx.jor[y]);
  const out = ks.map((k) => (ctx.li[k] === t ? [est.gl[k], est.gv[k]] : [est.gv[k], est.gl[k]]));
  for (const f of ctx.fasesKO) {
    for (const ll of est.llaves[f] ?? []) {
      if (ll.g && (ll.a === t || ll.b === t)) out.push(ll.a === t ? [ll.g[0], ll.g[1]] : [ll.g[1], ll.g[0]]);
    }
  }
  return out;
}

function vistaEstado(ctx, est, historial, alfaForma) {
  const N = ctx.N, st = Array.from({ length: N }, () => ({ pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 }));
  for (let k = 0; k < ctx.nG; k++) {
    if (est.gl[k] < 0) continue;
    const x = est.gl[k], y = est.gv[k], A = st[ctx.li[k]], B = st[ctx.lv[k]];
    A.pj++; B.pj++; A.gf += x; A.gc += y; B.gf += y; B.gc += x;
    if (x > y) { A.g++; B.p++; A.pts += 3; } else if (x < y) { B.g++; A.p++; B.pts += 3; } else { A.e++; B.e++; A.pts++; B.pts++; }
  }
  const seqs = ctx.ids.map((_, t) => secuencia(ctx, est, t));
  const forma = (t) => seqs[t].slice(-5).map(([x, y]) => (x > y ? 'V' : x === y ? 'E' : 'D')).join('');
  const terceroPasa = new Set(est.terceros ? Array.from(est.terceros.subarray(0, 8)) : []);
  const zona = (t, r) => (r < 2 || terceroPasa.has(t) ? ctx.fasesKO[0]
    : r === 2 && ctx.formato === 48 && !est.terceros ? 'tercero' : 'eliminado');
  const grupos = {}, terceros3 = [];
  const tmp = new Int16Array(4);
  for (let q = 0; q < ctx.nGr; q++) {
    let orden;
    if (est.tablas) orden = est.tablas.subarray(4 * q, 4 * q + 4);
    else { ordenarGrupo(ctx, q, est.gl, est.gv, null, tmp, 0); orden = tmp; }
    terceros3.push(orden[2]);
    grupos[ctx.letras[q]] = Array.from(orden, (t, r) => ({
      pos: r + 1, id: ctx.ids[t], nombre: ctx.nombres[t], codigo: ctx.codigos[t], ...st[t], dg: st[t].gf - st[t].gc,
      forma: forma(t), zona: zona(t, r),
    }));
  }
  let terceros = null;
  if (ctx.formato === 48) {
    const cl = (t) => clave3(st[t].pts, st[t].gf - st[t].gc, st[t].gf);
    const lista = est.terceros ? Array.from(est.terceros) : terceros3.slice().sort((x, y) => cl(y) - cl(x));
    terceros = lista.map((t, r) => ({ pos: r + 1, id: ctx.ids[t], grupo: ctx.letras[ctx.grupoDe[t]], pts: st[t].pts,
      dg: st[t].gf - st[t].gc, gf: st[t].gf, clasifica: r < 8 }));
  }
  const cuadro = {};
  for (const f of ctx.fasesKO) cuadro[f] = est.llaves[f] ? est.llaves[f].map((l) => vistaLlave(ctx, l)) : null;
  return {
    ronda: ctx.rondas[est.ronda] ?? null, terminado: est.ronda >= ctx.rondas.length, formato: ctx.formato,
    tablaFinal: !!est.tablas, grupos, terceros, cuadro,
    elo: Object.fromEntries(ctx.ids.map((id, i) => [id, est.elo[i]])),
    equipos: panelEquipos(ctx.base, ctx.ids, est.elo, seqs, alfaForma,
      (i) => (est.tablas ? ctx.categorias[est.alcance[i]] : null)),
    historial, campeon: est.campeon >= 0 ? ctx.ids[est.campeon] : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// API pública (mismo patrón que torneoUCL.js)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Montecarlo completo (MODELO §7.5). simular(params, torneo = params.torneo, opciones) o
 * simular(params, opciones). opciones: { n = 10000, semilla, s = 200, m, kSim = params.k_sim,
 * desde: 'hoy' | 'cero' | 'AAAA-MM-DD', desempates: 'fifa2018' | 'fifa2026', incertidumbre = true }.
 * Devuelve { esquema, competicion: 'MUNDIAL', formato, n_torneos, …, equipos: [{ id, grupo,
 * p_mejor_tercero, p_dieciseisavos, p_octavos, p_cuartos, p_semis, p_final, p_campeon, pts_esperados,
 * dist_posicion: [4] }], pCampeon, partidos, avisos, chequeos } (p_mejor_tercero y p_dieciseisavos:
 * null en el formato 32).
 */
export function simular(params, torneo, opciones) {
  const [p, t, o] = argumentos(params, torneo, opciones);
  const ctx = prepararContexto(p, t, o);
  return montecarlo(ctx, estadoInicial(ctx), o);
}

/**
 * Instancia paso a paso con un sorteo θ^(1) (si hay cov e incertidumbre ≠ false).
 *   .rondas ('grupos_1', 'grupos_2', 'grupos_3', ['dieciseisavos'], 'octavos', 'cuartos', 'semis', 'final')
 *   .siguiente() → { ronda, partidos, llaves } · .estado() → { grupos, terceros, cuadro, elo, equipos, … }
 *   .terminado() · .instantanea() (JSON) para montecarloDesde() y restaurar().
 */
export function crear(params, torneo, opciones) {
  const [p, t, o] = argumentos(params, torneo, opciones);
  return instancia(prepararContexto(p, t, o), o, null);
}

/** Reconstruye una instancia desde instantanea() (misma secuencia de azar desde ese punto). */
export function restaurar(inst) {
  return instancia(prepararContexto(inst.params, inst.torneo, inst.opciones), inst.opciones, inst);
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
    competicion: 'MUNDIAL', formato: ctx.formato, semilla, rondas: ctx.rondas.slice(),
    rondaInicial: ctx.rondas[est.ronda] ?? null,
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
      tipo: 'MUNDIAL', version: 1, params: ctx.params, torneo: ctx.torneo === ctx.params.torneo ? null : ctx.torneo,
      opciones: ctx.opciones, semilla, rng: rng.estado(), theta: mod.theta(), estado: serializar(est),
    }),
  };
}

/** Montecarlo desde una instantánea: mismas probabilidades por etapa que simular(). */
export function montecarloDesde(inst, n = 2000, semilla, opciones = {}) {
  const ctx = prepararContexto(inst.params, inst.torneo, { ...inst.opciones, ...opciones });
  return montecarlo(ctx, deserializar(ctx, inst.estado), { ...opciones, n, semilla: semilla ?? 2026 });
}

/** Interno, para tests y el CLI de backtest. */
export const _interno = { prepararContexto, estadoInicial, avanzarFijos, jugarRonda, Modelo, CUADRO_48 };

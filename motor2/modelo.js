// modelo.js — Contexto de simulación que comparten torneoUCL.js y torneoMundial.js:
//   · params del esquema (docs/esquemas.md §1) compilados a Float64Array para los equipos del torneo
//   · sorteos de parámetros θ^(s) = θ̂ + L·z, z ~ N(0, I) (MODELO §7.5) en el orden de cov.orden
//     (prefijos a:, d:, l: y escalares c, h; las entradas desconocidas se ignoran)
//   · CDF de la matriz por partido con caché (i, j, neutral) que se vacía en cada sorteo
//   · Elo dentro del torneo (racha, MODELO §7.6): si K_sim > 0 y γ ≠ 0 los λ dependen del Elo
//     vigente y la caché se apaga (cada partido calcula su matriz).

import { logLambdasDC, mezclarMercado, cdf as cdfDC, cdfDesdeMatriz, MAX_GOLES } from './dixonColes.js';
import { normal } from './rng.js';

const T_IGNORAR = 0, T_C = 1, T_H = 2, T_A = 3, T_D = 4, T_L = 5;

/**
 * Compila los params para los equipos `ids` (en ese orden, índice i = posición en `ids`).
 * Lanza un error si falta algún equipo: los params deben cubrir todo el torneo.
 */
export function compilar(params, ids, opciones = {}) {
  const N = ids.length;
  const idx = new Map(ids.map((id, i) => [id, i]));
  const gamma = params.gamma ?? 0;
  const a = new Float64Array(N), d = new Float64Array(N), l = new Float64Array(N), elo = new Float64Array(N);
  const liga = new Array(N), coef = new Array(N);
  const faltan = ids.filter((id) => !params.equipos?.[id]);
  if (faltan.length) throw new Error(`Motor2: faltan en los params los equipos ${faltan.join(', ')}`);
  const ligas = params.ligas ?? {};
  for (let i = 0; i < N; i++) {
    const e = params.equipos[ids[i]];
    a[i] = e.a; d[i] = e.d; liga[i] = e.liga ?? null; l[i] = ligas[e.liga] ?? 0;
    coef[i] = typeof e.coef_uefa === 'number' ? e.coef_uefa : null;
    if (typeof e.elo === 'number') elo[i] = e.elo;
    else if (gamma !== 0) throw new Error(`Motor2: γ ≠ 0 y falta el Elo de '${ids[i]}'`);
    else elo[i] = 1500; // sin γ el Elo solo se muestra; 1500 = valor inicial del Elo propio
  }
  const D = (params.max_goles ?? MAX_GOLES) + 1;
  const ep = params.elo_params ?? {};
  const base = {
    N, ids, idx, a, d, l, elo, liga, coef, D, D2: D * D,
    c: params.c, h: params.h, rho: params.rho ?? 0, gamma,
    wMercado: params.w_mercado ?? 0, mercado: params.lambdas_mercado ?? {},
    kappa: params.prorroga_kappa ?? 0.9,
    penales: params.penales ?? { modo: '50_50', beta_elo: 0.0005 },
    eloS: ep.s ?? 400, eloHfa: ep.hfa ?? 70, eloK: ep.k ?? null,
    kSim: opciones.kSim ?? params.k_sim ?? 0,
    cov: null,
  };
  const cov = params.cov;
  if (cov && Array.isArray(cov.orden) && Array.isArray(cov.L) && cov.orden.length) {
    const n = cov.orden.length;
    const L = new Float64Array(n * (n + 1) / 2);
    for (let i = 0, off = 0; i < n; off += ++i) {
      const fila = cov.L[i] ?? [];
      for (let k = 0; k <= i; k++) L[off + k] = fila[k] ?? 0;
    }
    const tipo = new Int8Array(n), obj = new Int32Array(n);
    const ligaEq = new Map(); // liga → índices de sus equipos
    for (let i = 0; i < N; i++) {
      if (!ligaEq.has(liga[i])) ligaEq.set(liga[i], []);
      ligaEq.get(liga[i]).push(i);
    }
    const listasLiga = [];
    for (let k = 0; k < n; k++) {
      const nombre = String(cov.orden[k]);
      if (nombre === 'c') tipo[k] = T_C;
      else if (nombre === 'h') tipo[k] = T_H;
      else if (nombre.startsWith('a:') && idx.has(nombre.slice(2))) { tipo[k] = T_A; obj[k] = idx.get(nombre.slice(2)); }
      else if (nombre.startsWith('d:') && idx.has(nombre.slice(2))) { tipo[k] = T_D; obj[k] = idx.get(nombre.slice(2)); }
      else if (nombre.startsWith('l:') && ligaEq.has(nombre.slice(2))) {
        tipo[k] = T_L; obj[k] = listasLiga.length; listasLiga.push(Int32Array.from(ligaEq.get(nombre.slice(2))));
      } else tipo[k] = T_IGNORAR;
    }
    base.cov = { n, L, tipo, obj, listasLiga };
  }
  return base;
}

/** Entrada de caché: CDF de la matriz y λ del partido (para la prórroga). */
function nuevaEntrada(D2) {
  return { F: new Float64Array(D2), lamL: 0, lamV: 0, gen: 0 };
}

/**
 * Modelo vigente durante un sorteo θ^(s). Uso:
 *     const mod = new Modelo(base, { dinamico });
 *     mod.fijarTheta(rng)      // sorteo nuevo θ̂ + L·z (o θ̂ si rng es null o no hay cov)
 *     const e = mod.par(i, j, neutral, elo)   // { F, lamL, lamV } (no guardar: se reutiliza)
 * `dinamico` = el Elo cambia durante el torneo y γ ≠ 0 → sin caché.
 */
export class Modelo {
  constructor(base, { dinamico = false } = {}) {
    this.base = base;
    const N = base.N;
    this.a = new Float64Array(N); this.d = new Float64Array(N); this.l = new Float64Array(N);
    this.c = base.c; this.h = base.h;
    this.dinamico = dinamico && base.gamma !== 0;
    this.gen = 1;
    this.cache = new Array(N * N * 2);
    this.tmp = nuevaEntrada(base.D2);
    this._z = base.cov ? new Float64Array(base.cov.n) : null;
    this._logs = [0, 0];
    this.fijarTheta(null);
  }

  /** θ^(s) = θ̂ + L·z con z ~ N(0, I) (MODELO §7.5); con rng = null o sin cov, θ̂. */
  fijarTheta(rng) {
    const b = this.base;
    this.a.set(b.a); this.d.set(b.d); this.l.set(b.l);
    this.c = b.c; this.h = b.h;
    this.gen++;
    if (!rng || !b.cov) return this;
    const { n, L, tipo, obj, listasLiga } = b.cov, z = this._z;
    for (let k = 0; k < n; k++) z[k] = normal(rng);
    for (let i = 0, off = 0; i < n; off += ++i) {
      let s = 0;
      for (let k = 0; k <= i; k++) s += L[off + k] * z[k];
      switch (tipo[i]) {
        case T_C: this.c += s; break;
        case T_H: this.h += s; break;
        case T_A: this.a[obj[i]] += s; break;
        case T_D: this.d[obj[i]] += s; break;
        case T_L: for (const t of listasLiga[obj[i]]) this.l[t] += s; break;
        default: break;
      }
    }
    return this;
  }

  /** θ actual serializable (para la instantánea de una instancia). */
  theta() {
    return { a: Array.from(this.a), d: Array.from(this.d), l: Array.from(this.l), c: this.c, h: this.h };
  }

  /** Restaura un θ guardado con theta(). */
  fijarThetaGuardado(t) {
    this.a.set(t.a); this.d.set(t.d); this.l.set(t.l); this.c = t.c; this.h = t.h; this.gen++;
    return this;
  }

  /** [log λ_L, log λ_V] con el θ vigente (MODELO §3.1) y, si hay, mezcla con el mercado (§4.3). */
  logLambdas(i, j, neutral, elo, mkt = null) {
    const b = this.base;
    const out = logLambdasDC(this.c, this.h, this.a[i], this.d[i], this.l[i], this.a[j], this.d[j], this.l[j],
      b.gamma, elo[i], elo[j], neutral, this._logs);
    return mezclarMercado(out, mkt, b.wMercado);
  }

  _llenar(e, i, j, neutral, elo, mkt) {
    const lg = this.logLambdas(i, j, neutral, elo, mkt);
    e.lamL = Math.exp(lg[0]); e.lamV = Math.exp(lg[1]);
    cdfDC(e.lamL, e.lamV, this.base.rho, this.base.D - 1, e.F);
    return e;
  }

  /** CDF y λ del partido i (local) – j (visita); caché por (i, j, neutral) salvo Elo dinámico. */
  par(i, j, neutral, elo) {
    if (this.dinamico) return this._llenar(this.tmp, i, j, neutral, elo, null);
    const k = ((i * this.base.N + j) << 1) | (neutral ? 1 : 0);
    let e = this.cache[k];
    if (e === undefined) e = this.cache[k] = nuevaEntrada(this.base.D2);
    if (e.gen !== this.gen) { this._llenar(e, i, j, neutral, elo, null); e.gen = this.gen; }
    return e;
  }

  /** Igual que par() pero con λ mezclados con el mercado para un partido real (sin caché). */
  mercado(i, j, neutral, elo, mkt) {
    return this._llenar(this.tmp, i, j, neutral, elo, mkt);
  }

  /** λ de un partido para la prórroga cuando el 90' viene de una matriz fijada (override). */
  lambdasPar(i, j, neutral, elo) {
    const lg = this.logLambdas(i, j, neutral, elo, null);
    return [Math.exp(lg[0]), Math.exp(lg[1])];
  }
}

/**
 * Matriz fijada para un partido (override de "¿qué pasa si…?" o del modo en vivo): 121
 * probabilidades del marcador a 90' (fila = goles del local). Se valida y se normaliza a 1.
 * Devuelve { F: CDF (Float64Array), matriz: normalizada } o lanza un error.
 */
export function cdfOverride(m, D2 = 121, idPartido = '') {
  if (!Array.isArray(m) && !(m instanceof Float64Array)) throw new Error(`Motor2: matriz inválida en '${idPartido}'`);
  if (m.length !== D2) throw new Error(`Motor2: la matriz de '${idPartido}' debe tener ${D2} celdas`);
  let s = 0;
  for (let k = 0; k < D2; k++) {
    const p = m[k];
    if (!(p >= 0) || !Number.isFinite(p)) throw new Error(`Motor2: la matriz de '${idPartido}' tiene celdas negativas o no numéricas`);
    s += p;
  }
  if (!(s > 0)) throw new Error(`Motor2: la matriz de '${idPartido}' suma 0`);
  const norm = new Float64Array(D2);
  for (let k = 0; k < D2; k++) norm[k] = m[k] / s;
  return { F: cdfDesdeMatriz(norm), matriz: norm };
}

/** Divide n torneos en S sorteos × M torneos (MODELO §7.5: por defecto S = 200, M = 50). */
export function repartir(n, { s, m, conCov = true } = {}) {
  if (!conCov) return { S: 1, M: n, n };
  if (s && m) return { S: Math.min(s, Math.ceil(n / m)), M: m, n };
  if (m) return { S: Math.ceil(n / m), M: m, n };
  const S = Math.max(1, Math.min(s ?? 200, n));
  return { S, M: Math.ceil(n / S), n };
}

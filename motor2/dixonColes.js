// dixonColes.js — Matriz de marcadores Dixon-Coles (MODELO §3.2), CDF y muestreo (MODELO §7.3),
// intensidades λ (MODELO §3.1 y docs/esquemas.md §1) y mezcla con el mercado (MODELO §4.3).
//
// La matriz replica OPERACIÓN POR OPERACIÓN el algoritmo de pipeline/simchamp/modelos/matriz.py
// (paridad a 1e-12, test motor/tests/dixonColes.test.mjs contra fixtures generados en Python):
//   1. pmf_L[0] = exp(−λ_L);  pmf_L[k] = pmf_L[k−1] · λ_L / k   (k = 1..10). Igual para λ_V.
//   2. P[x][y] = pmf_L[x] · pmf_V[y]                            (x = fila = goles del local)
//   3. P[0][0] *= 1 − λ_L·λ_V·ρ;  P[0][1] *= 1 + λ_L·ρ;  P[1][0] *= 1 + λ_V·ρ;  P[1][1] *= 1 − ρ
//   4. s = Σ_x Σ_y P[x][y] (fila por fila);  P[x][y] /= s
//   5. p_L = Σ_{x>y} P,  p_E = Σ_{x=y} P,  p_V = Σ_{x<y} P
// Almacenamiento: Float64Array de (max+1)² celdas en orden fila-mayor, celda k = x·(max+1) + y.

export const MAX_GOLES = 10;

const _pmfL = new Float64Array(64);
const _pmfV = new Float64Array(64);

/** pmf de Poisson 0..maxGoles por recurrencia (paso 1): p[0] = e^(−λ), p[k] = p[k−1]·λ/k. */
export function pmfPoisson(lam, maxGoles = MAX_GOLES, out = new Float64Array(maxGoles + 1)) {
  out[0] = Math.exp(-lam);
  for (let k = 1; k <= maxGoles; k++) out[k] = out[k - 1] * lam / k;
  return out;
}

/**
 * Matriz de marcadores (pasos 1–4, MODELO §3.2):
 *     P(x, y) = τ_ρ(x, y) · Pois(x; λ_L) · Pois(y; λ_V),  x, y = 0..max,  renormalizada a 1
 * Devuelve Float64Array((max+1)²), fila = goles del local. `out` permite reutilizar memoria.
 */
export function matriz(lamL, lamV, rho = 0, maxGoles = MAX_GOLES, out) {
  const n = maxGoles + 1;
  const m = out ?? new Float64Array(n * n);
  pmfPoisson(lamL, maxGoles, _pmfL);
  pmfPoisson(lamV, maxGoles, _pmfV);
  for (let x = 0; x < n; x++) {
    const px = _pmfL[x], fila = x * n;
    for (let y = 0; y < n; y++) m[fila + y] = px * _pmfV[y];
  }
  m[0] *= 1.0 - lamL * lamV * rho;
  m[1] *= 1.0 + lamL * rho;
  m[n] *= 1.0 + lamV * rho;
  m[n + 1] *= 1.0 - rho;
  let s = 0;
  for (let k = 0; k < n * n; k++) s += m[k];
  for (let k = 0; k < n * n; k++) m[k] /= s;
  return m;
}

/** (P(local), P(empate), P(visita)) desde la matriz (paso 5). */
export function prob1x2(m) {
  const n = Math.round(Math.sqrt(m.length));
  let pL = 0, pE = 0, pV = 0;
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      const p = m[x * n + y];
      if (x > y) pL += p; else if (x === y) pE += p; else pV += p;
    }
  }
  return [pL, pE, pV];
}

/** E[x] y E[y] de la matriz truncada. */
export function golesEsperados(m) {
  const n = Math.round(Math.sqrt(m.length));
  let eL = 0, eV = 0;
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { const p = m[x * n + y]; eL += x * p; eV += y * p; }
  }
  return [eL, eV];
}

/** Marcador de mayor probabilidad [x, y]. */
export function marcadorMasProbable(m) {
  const n = Math.round(Math.sqrt(m.length));
  let k = 0;
  for (let i = 1; i < m.length; i++) if (m[i] > m[k]) k = i;
  return [Math.floor(k / n), k % n];
}

/**
 * CDF acumulada de la matriz en orden fila-mayor: F[k] = Σ_{i≤k} P[i]. La última celda se fija en
 * 1 exacto para que el muestreo nunca se salga de rango (la diferencia es de redondeo, ~1e-16).
 */
export function cdfDesdeMatriz(m, out = new Float64Array(m.length)) {
  let s = 0;
  for (let k = 0; k < m.length; k++) { s += m[k]; out[k] = s; }
  out[m.length - 1] = 1;
  return out;
}

/** Matriz + CDF en un paso (lo usa la simulación). `out` recibe la CDF. */
export function cdf(lamL, lamV, rho = 0, maxGoles = MAX_GOLES, out) {
  const n = maxGoles + 1;
  const c = out ?? new Float64Array(n * n);
  matriz(lamL, lamV, rho, maxGoles, c);
  let s = 0;
  for (let k = 0; k < n * n; k++) { s += c[k]; c[k] = s; }
  c[n * n - 1] = 1;
  return c;
}

/**
 * Muestreo por búsqueda binaria (MODELO §7.3): primer k con F[k] > u, u ∈ [0, 1).
 * `desde` y `largo` permiten muestrear una CDF guardada dentro de un arreglo más grande.
 * Devuelve el índice de celda k (x = ⌊k/(max+1)⌋, y = k mod (max+1)).
 */
export function muestrear(F, u, desde = 0, largo = F.length - desde) {
  let lo = desde, hi = desde + largo - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (F[mid] > u) hi = mid; else lo = mid + 1;
  }
  return lo - desde;
}

/**
 * log λ de Dixon-Coles extendido (MODELO §3.1; docs/esquemas.md §1):
 *     log λ_L = c + h·(1 − n) + a_i + d_j + (δ_liga(i) − δ_liga(j)) + γ·(Elo_i − Elo_j)/100
 *     log λ_V = c             + a_j + d_i + (δ_liga(j) − δ_liga(i)) − γ·(Elo_i − Elo_j)/100
 * i = local, j = visita, n = 1 si la sede es neutral. Escribe [log λ_L, log λ_V] en `out`.
 */
export function logLambdasDC(c, h, aI, dI, lI, aJ, dJ, lJ, gamma, eloI, eloJ, neutral, out = [0, 0]) {
  const dE = gamma === 0 ? 0 : gamma * (eloI - eloJ) / 100;
  out[0] = c + (neutral ? 0 : h) + aI + dJ + (lI - lJ) + dE;
  out[1] = c + aJ + dI + (lJ - lI) - dE;
  return out;
}

/**
 * Mezcla con el mercado en espacio log-λ (MODELO §4.3):
 *     log λ_mix = (1 − w)·log λ_DC + w·log λ_mkt
 * `mkt` = [λ_L^mkt, λ_V^mkt] o null (cruces hipotéticos → λ_DC puro).
 */
export function mezclarMercado(logs, mkt, w) {
  if (!mkt || !(w > 0)) return logs;
  logs[0] = (1 - w) * logs[0] + w * Math.log(mkt[0]);
  logs[1] = (1 - w) * logs[1] + w * Math.log(mkt[1]);
  return logs;
}

/** Datos de un equipo para λ: { a, d, elo, liga } desde los params o un objeto explícito. */
export function datosEquipo(params, equipo) {
  if (typeof equipo === 'string') {
    const e = params.equipos?.[equipo];
    if (!e) throw new Error(`Motor2: el equipo '${equipo}' no está en los parámetros`);
    return { a: e.a, d: e.d, elo: e.elo, liga: e.liga };
  }
  if (equipo && equipo.id !== undefined && params.equipos?.[equipo.id]
      && equipo.a === undefined && equipo.ataque === undefined) {
    return datosEquipo(params, equipo.id);
  }
  // Objeto explícito: { ataque, defensa, elo } (o { a, d, elo, liga }) en la escala log de los params.
  const a = equipo?.a ?? equipo?.ataque;
  const d = equipo?.d ?? equipo?.defensa;
  if (typeof a !== 'number' || typeof d !== 'number') {
    throw new Error('Motor2: el equipo debe ser un id de los params o { ataque, defensa, elo }');
  }
  return { a, d, elo: equipo.elo ?? null, liga: equipo.liga ?? null };
}

/**
 * [λ_L, λ_V] para un partido con los params del esquema (docs/esquemas.md §1).
 * opciones: neutral (false), elo ({id: elo} o [elo_L, elo_V] para la racha), idPartido (mezcla
 * con lambdas_mercado si existe y w_mercado > 0).
 */
export function lambdas(params, idL, idV, opciones = {}) {
  const eL = datosEquipo(params, idL), eV = datosEquipo(params, idV);
  let eloL = eL.elo, eloV = eV.elo;
  const elo = opciones.elo;
  if (Array.isArray(elo)) { eloL = elo[0]; eloV = elo[1]; }
  else if (elo && typeof idL === 'string') { eloL = elo[idL] ?? eloL; eloV = elo[idV] ?? eloV; }
  const gamma = params.gamma ?? 0;
  if (gamma !== 0 && (typeof eloL !== 'number' || typeof eloV !== 'number')) {
    throw new Error('Motor2: γ ≠ 0 y falta el Elo de algún equipo');
  }
  const ligas = params.ligas ?? {};
  const logs = logLambdasDC(params.c, params.h, eL.a, eL.d, ligas[eL.liga] ?? 0,
    eV.a, eV.d, ligas[eV.liga] ?? 0, gamma, eloL ?? 0, eloV ?? 0, !!opciones.neutral);
  const mkt = opciones.idPartido != null ? params.lambdas_mercado?.[opciones.idPartido] : null;
  mezclarMercado(logs, mkt, params.w_mercado ?? 0);
  return [Math.exp(logs[0]), Math.exp(logs[1])];
}

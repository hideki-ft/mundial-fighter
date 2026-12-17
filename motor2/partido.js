// partido.js — Un partido simulado: 90' (MODELO §7.3), prórroga y penales (MODELO §7.4),
// eventos para animar (perfil H(t) de MODELO §6) y Elo dentro del torneo (MODELO §7.6).
//
// Las piezas "calientes" (celda90, poisson, ganaLocalPenales) no reservan memoria: las usa el
// Montecarlo de torneo. jugarPartido() arma el objeto completo con eventos (duelo y modo paso a paso).

import { matriz as matrizDC, prob1x2, muestrear, MAX_GOLES } from './dixonColes.js';

/** Exponente del perfil temporal H(t) = (t/90)^γ_w, γ_w = 1.13 (MODELO §6, [calibrar]). */
export const GAMMA_W = 1.13;
/** Probabilidad de convertir un penal en la tanda cosmética (MODELO §7.4). */
export const P_GOL_PENAL = 0.75;

/** Marcador a 90': índice de celda muestreado de la CDF (un uniforme, búsqueda binaria). */
export function celda90(F, rng, desde = 0, largo = 121) {
  return muestrear(F, rng(), desde, largo);
}

/** Poisson(λ) por inversión secuencial con un uniforme: menor k con F(k) > u. */
export function poisson(rng, lam, max = 40) {
  const u = rng();
  let p = Math.exp(-lam), F = p, k = 0;
  while (u >= F && k < max) { k++; p *= lam / k; F += p; }
  return k;
}

/**
 * Prórroga (MODELO §7.4): λ_ET = κ · λ_90 / 3 por lado, Poisson independientes.
 * Devuelve [goles local, goles visita] de los 30'.
 */
export function jugarProrroga(lamL, lamV, kappa, rng) {
  return [poisson(rng, kappa * lamL / 3), poisson(rng, kappa * lamV / 3)];
}

/**
 * P(gana el local la tanda) (MODELO §7.4): 50/50, u opcionalmente
 *     P = invlogit(β · (Elo_L − Elo_V))     (+200 Elo ≈ 52.5% con β = 0.0005)
 * si penales.modo lo pide ('elo'). El orden de tiro y la localía no cuentan.
 */
export function probPenalesLocal(penales, eloL, eloV) {
  if (!penales || penales.modo === '50_50' || penales.modo == null) return 0.5;
  if (penales.modo === 'elo' || penales.modo === 'invlogit_elo') {
    const beta = penales.beta_elo ?? 0.0005;
    return 1 / (1 + Math.exp(-beta * (eloL - eloV)));
  }
  throw new Error(`Motor2: penales.modo desconocido '${penales.modo}'`);
}

/** Quién gana la tanda: true = local (un uniforme). */
export function ganaLocalPenales(rng, pLocal) {
  return rng() < pLocal;
}

/**
 * Marcador cosmético de la tanda (MODELO §7.4): 5 tiros por lado alternados (tira primero el
 * local), p_gol = 0.75, fin anticipado cuando uno ya no puede alcanzar al otro, y muerte súbita.
 * El ganador ya está decidido: se repite la tanda hasta que coincide (muestreo por rechazo,
 * 2 intentos en promedio). Devuelve [penales local, penales visita].
 */
export function tandaPenales(rng, ganaLocal, pGol = P_GOL_PENAL) {
  for (let intento = 0; intento < 200; intento++) {
    let a = 0, b = 0, fin = false;
    for (let r = 0; r < 5 && !fin; r++) {
      if (rng() < pGol) a++;
      if (a > b + (5 - r) || b > a + (4 - r)) { fin = true; break; }
      if (rng() < pGol) b++;
      if (a > b + (4 - r) || b > a + (4 - r)) fin = true;
    }
    while (a === b) {
      const ga = rng() < pGol, gb = rng() < pGol;
      a += ga; b += gb;
    }
    if ((a > b) === ganaLocal) return [a, b];
  }
  return ganaLocal ? [5, 4] : [4, 5]; // inalcanzable en la práctica
}

/**
 * Minuto de un gol en los 90' con el perfil H(t) = (t/90)^1.13 (MODELO §6) como CDF del instante:
 *     t = 90 · U^(1/1.13)  →  minuto = ⌈t⌉ ∈ 1..90
 */
export function minutoGol(rng) {
  const t = 90 * Math.pow(rng(), 1 / GAMMA_W);
  return Math.min(90, Math.max(1, Math.ceil(t)));
}

const _H90 = Math.pow(90, GAMMA_W), _H120 = Math.pow(120, GAMMA_W);
/**
 * Minuto de un gol de prórroga: el mismo perfil continuado en [90, 120] (intensidad ∝ t^0.13):
 *     t = (90^1.13 + U·(120^1.13 − 90^1.13))^(1/1.13)  →  minuto = ⌈t⌉ ∈ 91..120
 */
export function minutoGolProrroga(rng) {
  const t = Math.pow(_H90 + rng() * (_H120 - _H90), 1 / GAMMA_W);
  return Math.min(120, Math.max(91, Math.ceil(t)));
}

/**
 * Eventos para animar (formato v1): [{ minuto, lado: 'home' | 'away' }] ordenados por minuto.
 * 'home' = local del partido. Los minutos son cosméticos: el marcador ya está decidido.
 */
export function eventosPartido(rng, gl, gv, el = 0, ev = 0) {
  const eventos = [];
  for (let k = 0; k < gl; k++) eventos.push({ minuto: minutoGol(rng), lado: 'home' });
  for (let k = 0; k < gv; k++) eventos.push({ minuto: minutoGol(rng), lado: 'away' });
  for (let k = 0; k < el; k++) eventos.push({ minuto: minutoGolProrroga(rng), lado: 'home' });
  for (let k = 0; k < ev; k++) eventos.push({ minuto: minutoGolProrroga(rng), lado: 'away' });
  eventos.sort((x, y) => x.minuto - y.minuto);
  return eventos;
}

/**
 * Factor G por diferencia de goles N = |x − y| (MODELO §2, tabla de Elo):
 *     clubes:      G = sqrt(max(1, N))
 *     selecciones: G = 1 si N ≤ 1 · 1.5 si N = 2 · (11 + N)/8 si N ≥ 3   (réplica de eloratings.net,
 *                  la misma de pipeline/simchamp/ratings/elo_selecciones.py: factor_g)
 */
export function factorG(dif, selecciones = false) {
  const N = Math.abs(dif);
  if (!selecciones) return Math.sqrt(Math.max(1, N));
  return N <= 1 ? 1 : N === 2 ? 1.5 : (11 + N) / 8;
}

/**
 * Cambio de Elo del local tras un partido simulado (MODELO §2, usado por la racha §7.6):
 *     E_L = 1 / (1 + 10^(−(R_L − R_V + HFA·(1−n)) / s)),  S_L ∈ {1, ½, 0} con el marcador a 90'
 *     ΔR_L = K_sim · G · (S_L − E_L),  G = factorG(x − y);  el visitante recibe −ΔR_L
 * `selecciones` elige el G de selecciones (Mundial); por defecto, el de clubes (UCL).
 */
export function deltaElo(eloL, eloV, gl, gv, neutral, kSim, s = 400, hfa = 70, selecciones = false) {
  const E = 1 / (1 + Math.pow(10, -(eloL - eloV + (neutral ? 0 : hfa)) / s));
  const S = gl > gv ? 1 : gl === gv ? 0.5 : 0;
  return kSim * factorG(gl - gv, selecciones) * (S - E);
}

/**
 * Partido único completo (duelo, Mundial, final): 90' de la CDF `F`; si empata y `alargue`,
 * prórroga con λ_ET = κ·λ/3 y, si sigue el empate, penales con P(local) = pPenL.
 * Devuelve { gl, gv, prorroga: [el, ev] | null, penales: [pl, pv] | null, ganador: 0 | 1 | null,
 *            eventos } — gl/gv son los goles a 90' (sin prórroga).
 */
export function jugarPartido(F, lamL, lamV, rng, opciones = {}) {
  const { alargue = true, kappa = 0.9, pPenL = 0.5, eventos = true, n = MAX_GOLES + 1 } = opciones;
  const k = celda90(F, rng, 0, n * n);
  const gl = Math.floor(k / n), gv = k % n;
  let prorroga = null, penales = null, ganador = gl > gv ? 0 : gv > gl ? 1 : null;
  if (ganador === null && alargue) {
    ({ ganador, prorroga, penales } = definirUnico([gl, gv], lamL, lamV, rng, { kappa, pPenL, cosmetico: eventos }));
  }
  const ev = eventos ? eventosPartido(rng, gl, gv, prorroga?.[0] ?? 0, prorroga?.[1] ?? 0) : null;
  return { gl, gv, prorroga, penales, ganador, eventos: ev };
}

/**
 * Llave a ida y vuelta (MODELO §7.1). A es local en la ida y B en la vuelta.
 *     ida = [goles A, goles B];  vuelta = [goles B, goles A]   (a 90', el local primero)
 * Global a 90' (sin gol de visitante). Si empata: prórroga en la vuelta con λ_ET = κ·λ_vuelta/3
 * y, si sigue el empate, penales con P(gana B, local de la vuelta) = pPen2L.
 * `real` = { prorroga: [eB, eA] | null, penales: [pB, pA] | null } fija lo que ya se jugó.
 * Devuelve { ganador: 0 (A) | 1 (B), global: [A, B] (con prórroga), prorroga, penales } con
 * prorroga y penales en el orden de la vuelta (local B primero).
 */
export function definirLlave(ida, vuelta, lam2L, lam2V, rng, opciones = {}) {
  const { kappa = 0.9, pPen2L = 0.5, cosmetico = true, real = null } = opciones;
  let A = ida[0] + vuelta[1], B = ida[1] + vuelta[0];
  if (A !== B) return { ganador: A > B ? 0 : 1, global: [A, B], prorroga: null, penales: null };
  const prorroga = real?.prorroga ?? jugarProrroga(lam2L, lam2V, kappa, rng);
  A += prorroga[1]; B += prorroga[0];
  if (A !== B) return { ganador: A > B ? 0 : 1, global: [A, B], prorroga, penales: null };
  const penales = real?.penales ?? _penales(rng, pPen2L, cosmetico);
  return { ganador: penales[0] > penales[1] ? 1 : 0, global: [A, B], prorroga, penales };
}

function _penales(rng, pLocal, cosmetico) {
  const ganaLocal = ganaLocalPenales(rng, pLocal);
  return cosmetico ? tandaPenales(rng, ganaLocal) : (ganaLocal ? [1, 0] : [0, 1]);
}

/**
 * Partido único ya jugado a 90' (final de la UCL, eliminatorias del Mundial): g = [local, visita].
 * Si empata: prórroga (λ_ET = κ·λ/3) y penales con P(local) = pPenL. `real` fija lo jugado.
 * Devuelve { ganador: 0 (local) | 1 (visita), prorroga: [el, ev] | null, penales: [pl, pv] | null }.
 */
export function definirUnico(g, lamL, lamV, rng, opciones = {}) {
  const { kappa = 0.9, pPenL = 0.5, cosmetico = true, real = null } = opciones;
  if (g[0] !== g[1]) return { ganador: g[0] > g[1] ? 0 : 1, prorroga: null, penales: null };
  const prorroga = real?.prorroga ?? jugarProrroga(lamL, lamV, kappa, rng);
  if (prorroga[0] !== prorroga[1]) return { ganador: prorroga[0] > prorroga[1] ? 0 : 1, prorroga, penales: null };
  const penales = real?.penales ?? _penales(rng, pPenL, cosmetico);
  return { ganador: penales[0] > penales[1] ? 0 : 1, prorroga, penales };
}

/** pmf de Poisson 0..max por recurrencia. */
function _pmf(lam, max) {
  const p = new Float64Array(max + 1);
  p[0] = Math.exp(-lam);
  for (let k = 1; k <= max; k++) p[k] = p[k - 1] * lam / k;
  return p;
}

/**
 * P(gana el local) EXACTA en un partido único con prórroga y penales:
 *     P = p_L + p_E · [P_ET(L) + P_ET(E) · p_pen]
 * p_L, p_E de la matriz a 90'; P_ET con Poisson independientes de media κ·λ/3 (hasta 30 goles).
 */
export function probGanaLocalUnico(m, lamL, lamV, kappa, pPenL) {
  const [pL, pE] = prob1x2(m);
  const max = 30, a = _pmf(kappa * lamL / 3, max), b = _pmf(kappa * lamV / 3, max);
  let etL = 0, etE = 0;
  for (let x = 0; x <= max; x++) {
    for (let y = 0; y <= max; y++) {
      const p = a[x] * b[y];
      if (x > y) etL += p; else if (x === y) etE += p;
    }
  }
  return pL + pE * (etL + etE * pPenL);
}

/** Matriz de un partido (atajo para el duelo): Float64Array(121). */
export function matrizPartido(lamL, lamV, rho) {
  return matrizDC(lamL, lamV, rho);
}

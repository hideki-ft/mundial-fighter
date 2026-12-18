// index.js — API pública Motor2 (docs/esquemas.md §5). ES module sin dependencias ni build.
//
//   import * as Motor2 from './motor/index.js';
//
// Compatibilidad con Motor v1 de Mundial Fighter (CLAUDE.md regla 7): simularDuelo y calcularCuotas
// tienen las mismas firmas y el mismo formato de retorno que legacy/motor_v1.js (incluido
// `eventos`); cambia el modelo de goles: Dixon-Coles con los params estimados (MODELO §3) en lugar
// del GLM de 5 stats.

import { crearRNG, semillaAleatoria } from './rng.js';
import { matriz, cdfDesdeMatriz, prob1x2, lambdas, datosEquipo } from './dixonColes.js';
import { jugarPartido, probGanaLocalUnico, probPenalesLocal } from './partido.js';
import * as torneoUCL from './torneoUCL.js';
import * as torneoMundial from './torneoMundial.js';

export const VERSION = '2.0.0';
export { crearRNG, semillaAleatoria, lambdas, matriz, torneoUCL, torneoMundial };

let PARAMS = null;
let CALENDARIO = null;

const esUrl = (x) => typeof x === 'string' || (typeof URL !== 'undefined' && x instanceof URL);
async function leerJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Motor2: no se pudo leer ${url} (${r.status})`);
  return r.json();
}

function fijarParams(p) {
  if (!p || typeof p !== 'object' || !p.equipos || typeof p.c !== 'number' || typeof p.h !== 'number') {
    throw new Error('Motor2: params inválidos (ver docs/esquemas.md §1)');
  }
  PARAMS = p;
  return p;
}

/** Fija los params por defecto (docs/esquemas.md §1). Con una URL devuelve una promesa. */
export function cargarParametros(urlOObjeto) {
  if (esUrl(urlOObjeto)) return leerJSON(urlOObjeto).then(fijarParams);
  return fijarParams(urlOObjeto);
}

/** Fija el calendario UCL por defecto (docs/esquemas.md §3) para simularTorneo. URL → promesa. */
export function cargarCalendario(urlOObjeto) {
  if (esUrl(urlOObjeto)) return leerJSON(urlOObjeto).then((c) => (CALENDARIO = c));
  CALENDARIO = urlOObjeto;
  return CALENDARIO;
}

/** Params por defecto vigentes (o null). */
export const parametros = () => PARAMS;

function paramsDe(opciones) {
  const p = opciones?.params ?? PARAMS;
  if (!p) throw new Error('Motor2: no hay params cargados (usa cargarParametros o pasa { params })');
  return p;
}

/**
 * Probabilidades de un partido (MODELO §3.1–3.2):
 *     log λ_L = c + h·(1 − neutral) + a_A + d_B + (δ_A − δ_B) + γ·(Elo_A − Elo_B)/100   (λ_V simétrico)
 *     matriz 0..10 × 0..10 de Dixon-Coles renormalizada (fila = goles de A).
 * opciones: { neutral = false, params, elo }. Equipos: id de los params o { ataque, defensa, elo }.
 * → { pL, pE, pV, matriz: Float64Array(121), lambdas: [λ_A, λ_B] }
 */
export function probPartido(idA, idB, opciones = {}) {
  const params = paramsDe(opciones);
  const lam = lambdas(params, idA, idB, { neutral: !!opciones.neutral, elo: opciones.elo });
  const m = matriz(lam[0], lam[1], params.rho ?? 0, params.max_goles ?? 10);
  const [pL, pE, pV] = prob1x2(m);
  return { pL, pE, pV, matriz: m, lambdas: lam };
}

/** λ, matriz y P(penales) de un duelo A (local nominal) – B. */
function duelo(teamA, teamB, opciones) {
  const params = paramsDe(opciones);
  const neutral = opciones.isNeutral ?? true; // como v1: el duelo es en cancha neutral
  const [lamA, lamB] = lambdas(params, teamA, teamB, { neutral });
  const m = matriz(lamA, lamB, params.rho ?? 0, params.max_goles ?? 10);
  const eA = datosEquipo(params, teamA).elo, eB = datosEquipo(params, teamB).elo;
  const pPen = probPenalesLocal(params.penales ?? { modo: '50_50' }, eA ?? 0, eB ?? 0);
  return { params, m, lamA, lamB, pPen, kappa: params.prorroga_kappa ?? 0.9, n: (params.max_goles ?? 10) + 1 };
}

/**
 * Duelo a partido único (Mundial Fighter, MODELO §7.3–7.4 y §6): 90' de la matriz DC, si hay
 * empate prórroga con λ_ET = κ·λ/3 y luego penales; goles con minuto según H(t) = (t/90)^1.13.
 * opciones: { seed, isNeutral = true, params }. Mismo retorno que v1:
 * { seed, teamA, teamB, golesA, golesB (con prórroga), ganador, perdedor (los objetos recibidos),
 *   ganadorIdx (0 | 1), huboProrroga, huboPenales, marcadorPenales ([pA, pB] | null),
 *   eventos: [{ minuto, lado: 'home' | 'away' }] ordenados, marcador: 'gA - gB' }
 */
export function simularDuelo(teamA, teamB, opciones = {}) {
  const seed = (opciones.seed ?? semillaAleatoria()) >>> 0;
  const rng = crearRNG(seed);
  const d = duelo(teamA, teamB, opciones);
  const r = jugarPartido(cdfDesdeMatriz(d.m), d.lamA, d.lamB, rng,
    { alargue: true, kappa: d.kappa, pPenL: d.pPen, eventos: true, n: d.n });
  const golesA = r.gl + (r.prorroga?.[0] ?? 0), golesB = r.gv + (r.prorroga?.[1] ?? 0);
  const ganadorIdx = r.ganador;
  return {
    seed, teamA, teamB, golesA, golesB,
    ganador: ganadorIdx === 0 ? teamA : teamB, perdedor: ganadorIdx === 0 ? teamB : teamA, ganadorIdx,
    huboProrroga: r.prorroga !== null, huboPenales: r.penales !== null, marcadorPenales: r.penales,
    eventos: r.eventos, marcador: `${golesA} - ${golesB}`,
  };
}

/**
 * Cuotas estilo casa de apuestas, con la probabilidad EXACTA (no Montecarlo):
 *     P(A) = p_A + p_E · [P_ET(A) + P_ET(E) · p_pen]   (matriz a 90', prórroga Poisson κ·λ/3, penales)
 *     p recortada a [0.015, 0.985]; cuota = max(1.05, 1 / (p · (1 + margen))) a 2 decimales (igual que v1)
 * opciones: { nSims = 2000 (se devuelve tal cual, por compatibilidad), margen = 0.06, isNeutral = true,
 *             params }. → { nSims, probA, probB, cuotaA, cuotaB, favorito: 'A' | 'B' }
 */
export function calcularCuotas(teamA, teamB, opciones = {}) {
  const nSims = opciones.nSims ?? 2000;
  const margen = opciones.margen ?? 0.06;
  const d = duelo(teamA, teamB, opciones);
  let pA = probGanaLocalUnico(d.m, d.lamA, d.lamB, d.kappa, d.pPen);
  let pB = 1 - pA;
  pA = Math.min(0.985, Math.max(0.015, pA));
  pB = Math.min(0.985, Math.max(0.015, pB));
  const PISO = 1.05;
  return {
    nSims,
    probA: +pA.toFixed(3), probB: +pB.toFixed(3),
    cuotaA: +Math.max(PISO, 1 / (pA * (1 + margen))).toFixed(2),
    cuotaB: +Math.max(PISO, 1 / (pB * (1 + margen))).toFixed(2),
    favorito: pA >= pB - 1e-12 ? 'A' : 'B', // empate (también numérico) → 'A', como v1 con pA ≥ pB
  };
}

/**
 * Montecarlo del torneo con los params por defecto (MODELO §7.5): UCL con el calendario cargado
 * (o opciones.calendario) y Mundial con params.torneo (o opciones.calendario).
 * opciones: { n = 10000, semilla, s, m, kSim, desde, competicion = params.competicion, params, calendario }
 * → mismo objeto que torneoUCL.simular / torneoMundial.simular (equipos, partidos, chequeos, …).
 */
export function simularTorneo(opciones = {}) {
  const params = paramsDe(opciones);
  const comp = String(opciones.competicion ?? params.competicion ?? 'UCL').toUpperCase();
  if (comp === 'UCL') {
    const cal = opciones.calendario ?? CALENDARIO;
    if (!cal) throw new Error('Motor2: falta el calendario UCL (cargarCalendario o { calendario })');
    return torneoUCL.simular(params, cal, opciones);
  }
  if (comp === 'MUNDIAL') return torneoMundial.simular(params, opciones.calendario ?? null, opciones);
  throw new Error(`Motor2: competición '${comp}' desconocida (UCL o MUNDIAL)`);
}

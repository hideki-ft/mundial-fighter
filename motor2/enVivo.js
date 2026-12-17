/**
 * motor/enVivo.js — Etapa 2: probabilidades en vivo (MODELO §6). ES module sin dependencias.
 *
 * Idea: antes del partido cada equipo tiene una tasa de gol λ_0 para los 90' (Etapa 1, mezclada
 * con el mercado). Durante el partido:
 *   1. se corrige λ con el xG acumulado (actualización Gamma-Poisson, §6.1 y §6.3);
 *   2. la intensidad que falta se reparte con el perfil temporal H(t) (§6.2);
 *   3. se multiplica por el efecto del marcador y de las rojas (§6.4);
 *   4. una programación dinámica minuto a minuto da la distribución del marcador final (§6.5).
 *
 * Fórmulas (texto plano):
 *   T_eff  = 90 + a_1 + a_2,   a_1 = 2,   a_2 = 4.5 + 1.0·[|Δg| ≤ 1] + 0.5·(goles + rojas)   (§6.2)
 *   H(t)   = (t / T_eff)^γ_w,  γ_w = 1.13: fracción de la intensidad del partido ya consumida (§6.2)
 *   prior  λ ~ Gamma(α_0 = β_0·λ_0, β_0);  con X_t = xG acumulado (pseudo-goles) y exposición H(t):
 *   λ_post = (β_0·λ_0 + X_t) / (β_0 + H(t))       (media de la Gamma a posteriori; §6.3)
 *   tasa en el minuto [t, t+1):  r = λ_post · (H(t+1) − H(t)) · m(Δg) · 0.68^(rojas propias) · 1.30^(rojas rival)
 *   goles en [t, t+1): Poisson(r_L) y Poisson(r_V) independientes, con Δg el del inicio del minuto
 *   m(Δg) (Δg = goles propios − rivales): +1 → 0.80 · −1 → 1.20 · +2 → 0.96 · −2 → 1.10 · |Δg| ≥ 3 → 1.00
 *
 * Escalares y vectores: λ_0 = [λ_L, λ_V] (vector de 2, viene de la Etapa 1); β_0, γ_w, a_1, a_2 y
 * los multiplicadores son escalares FIJOS (calibrados con StatsBomb, public/data/envivo.json); el
 * estado (minuto, goles, rojas, xG) son los DATOS del momento; lo que se calcula es la matriz del
 * marcador final P(g_L, g_V).
 *
 * Algoritmo exacto (pipeline/simchamp/modelos/en_vivo.py lo replica; paridad a 1e-12):
 *   - Rejilla de goles ADICIONALES (a, b) ∈ [0, golesMax]²; empieza con P[0][0] = 1.
 *   - Pasos de `paso` minutos desde τ (tiempo transcurrido) hasta T_eff; el último puede ser corto.
 *   - En cada paso, para cada celda: núcleo Poisson w[k] = e^(−r)·r^k/k! para k < K = golesPorPaso,
 *     w[K] = 1 − Σ_{k<K} w[k] (la cola se pliega en K); destino (min(a+i, G), min(b+j, G)) (el
 *     desborde se pliega en el borde). Así la masa total se conserva exactamente.
 *   - Con m ≡ 1 y sin rojas, el resultado es Poisson(λ_L·(1 − H(τ))) × Poisson(λ_V·(1 − H(τ))).
 *
 * Estado (lo que se sabe en el minuto t):
 *   minuto        reloj: 0–45 en el 1T y 45–90 en el 2T; en el descuento sigue (47 en el 1T, 93 en el 2T)
 *   periodo       '1T' | 'DES' (descanso) | '2T' | 'FIN' (terminó el tiempo regular). Opcional: si
 *                 falta, minuto ≤ 45 → '1T' y si no '2T'.
 *   gL, gV        goles a 90' (CLAUDE.md regla 9: la prórroga y los penales se modelan aparte)
 *   rojasL, rojasV  expulsados (roja directa o doble amarilla)
 *   xgL, xgV      xG acumulado (xgSintetico() con los conteos de la API, o el xG de la API).
 *                 null/undefined = sin dato → no se actualiza λ (xG = 0 sí la baja).
 *   descuento1    (opcional) descuento real del 1T si se conoce; si no, a_1
 *   descuento2    (opcional) descuento oficial del 2T cuando se anuncia; si no, â_2
 */

export const VERSION = '2.0.0';

/** Valores iniciales de MODELO §6 ([calibrar]); los calibrados viven en public/data/envivo.json. */
export const PARAMS_DEFECTO = Object.freeze({
  beta0: 3.25,          // §6.1: "partidos equivalentes" del prior, rango [2.5, 4]
  gammaW: 1.13,         // §6.2: exponente del perfil H(t)
  a1: 2.0,              // §6.2: descuento esperado del 1T (min)
  a2Base: 4.5,          // §6.2: â_2 = a2Base + a2Cerrado·[|Δg| ≤ 1] + a2PorEvento·(goles + rojas)
  a2Cerrado: 1.0,
  a2PorEvento: 0.5,
  multMarcador: Object.freeze({ '-3': 1.0, '-2': 1.10, '-1': 1.20, '0': 1.0, '1': 0.80, '2': 0.96, '3': 1.0 }),
  rojaPropia: 0.68,     // §6.4: cada roja propia
  rojaRival: 1.30,      // §6.4: cada roja del rival
  golesMax: 15,         // goles adicionales por lado que sigue la DP
  golesPorPaso: 5,      // K del núcleo de Poisson por paso (la cola se pliega)
  paso: 1,              // minutos por paso de la DP
  usarXg: true,         // §6.3: corregir λ con el xG (false → λ_0 fijo, como "sin xG")
});

const PERIODOS = new Set(['1T', 'DES', '2T', 'FIN']);

/** H(t) = (t / T_eff)^γ_w, acotado a [0, 1]. */
export function perfilH(t, tEff, gammaW = PARAMS_DEFECTO.gammaW) {
  if (t <= 0) return 0;
  if (t >= tEff) return 1;
  return Math.pow(t / tEff, gammaW);
}

/** m(Δg) de MODELO §6.4; |Δg| ≥ 3 usa la entrada de ±3. */
export function multiplicadorMarcador(dg, params = PARAMS_DEFECTO) {
  const k = Math.max(-3, Math.min(3, dg));
  return params.multMarcador[String(k)];
}

/** 0.68^(rojas propias) · 1.30^(rojas del rival). */
export function multiplicadorRojas(propias, rivales, params = PARAMS_DEFECTO) {
  return Math.pow(params.rojaPropia, propias) * Math.pow(params.rojaRival, rivales);
}

/** â_2 = 4.5 + 1.0·[|Δg| ≤ 1] + 0.5·(goles + rojas), o el descuento oficial si viene en el estado. */
export function descuentoSegundo(estado, params = PARAMS_DEFECTO) {
  if (Number.isFinite(estado.descuento2)) return estado.descuento2;
  const gL = estado.gL ?? 0, gV = estado.gV ?? 0;
  const eventos = gL + gV + (estado.rojasL ?? 0) + (estado.rojasV ?? 0);
  return params.a2Base + (Math.abs(gL - gV) <= 1 ? params.a2Cerrado : 0) + params.a2PorEvento * eventos;
}

/**
 * Tiempo transcurrido τ (minutos jugados contando el descuento) y duración total T_eff.
 *   1T: τ = min(minuto, 45 + a_1) · DES: τ = 45 + a_1 · 2T: τ = max(minuto, 45) + a_1 · FIN: τ = T_eff
 * Si el 2T sigue más allá de lo esperado, T_eff se estira para dejar al menos 1 minuto.
 */
export function tiempos(estado, params = PARAMS_DEFECTO) {
  const minuto = estado.minuto ?? 0;
  const periodo = estado.periodo ?? (minuto <= 45 ? '1T' : '2T');
  if (!PERIODOS.has(periodo)) throw new Error(`periodo desconocido: ${periodo}`);
  const a1 = Number.isFinite(estado.descuento1) ? estado.descuento1 : params.a1;
  const a2 = descuentoSegundo(estado, params);
  let tEff = 90 + a1 + a2;
  let tau;
  if (periodo === 'FIN') tau = tEff;
  else if (periodo === 'DES') tau = 45 + a1;
  else if (periodo === '1T') tau = Math.min(Math.max(minuto, 0), 45 + a1);
  else {
    tau = Math.max(minuto, 45) + a1;
    if (tau > tEff - 1) tEff = tau + 1;
  }
  return { tau, tEff, a1, a2, periodo };
}

/** Media a posteriori Gamma-Poisson: (β_0·λ_0 + X) / (β_0 + H). Sin xG (null) devuelve λ_0. */
export function lambdaPosterior(lambda0, xg, H, beta0 = PARAMS_DEFECTO.beta0) {
  if (xg === null || xg === undefined) return lambda0;
  return (beta0 * lambda0 + xg) / (beta0 + H);
}

/** Núcleo de Poisson truncado: w[k] = e^(−r) r^k / k! (k < K) y w[K] = 1 − Σ w[k]. */
function nucleo(r, K, w) {
  let s = 0;
  w[0] = Math.exp(-r);
  s += w[0];
  for (let k = 1; k < K; k++) {
    w[k] = (w[k - 1] * r) / k;
    s += w[k];
  }
  w[K] = Math.max(1 - s, 0);
  return w;
}

/**
 * Predicción en vivo: 1X2 a 90' y distribución del marcador final.
 * @param {object} estado  ver el encabezado del módulo
 * @param {number[]} lambda0  [λ_L, λ_V] pre-partido para los 90'
 * @param {object} params  sobrescribe PARAMS_DEFECTO (p. ej. el bloque `params` de envivo.json)
 * @returns {{pL:number,pE:number,pV:number,matriz:Float64Array,filas:number,columnas:number,
 *            golesEsperados:number[],masProbable:{gL:number,gV:number,p:number},
 *            lambdaPost:number[],tau:number,tEff:number,H:number}}
 *   matriz[gL·columnas + gV] = P(marcador final a 90' = gL-gV); filas = gL actual + golesMax + 1.
 */
export function predecir(estado, lambda0, params = {}) {
  const p = { ...PARAMS_DEFECTO, ...params };
  const gL0 = estado.gL ?? 0, gV0 = estado.gV ?? 0;
  const rL = estado.rojasL ?? 0, rV = estado.rojasV ?? 0;
  const { tau, tEff } = tiempos(estado, p);
  const H0 = perfilH(tau, tEff, p.gammaW);
  const conXg = p.usarXg !== false;
  const lamL = conXg ? lambdaPosterior(lambda0[0], estado.xgL, H0, p.beta0) : lambda0[0];
  const lamV = conXg ? lambdaPosterior(lambda0[1], estado.xgV, H0, p.beta0) : lambda0[1];

  const G = p.golesMax, K = p.golesPorPaso, n = G + 1;
  const mRojL = multiplicadorRojas(rL, rV, p), mRojV = multiplicadorRojas(rV, rL, p);
  const mL = new Float64Array(n * n), mV = new Float64Array(n * n);
  for (let a = 0; a <= G; a++) {
    for (let b = 0; b <= G; b++) {
      const dg = gL0 + a - (gV0 + b);
      mL[a * n + b] = multiplicadorMarcador(dg, p) * mRojL;
      mV[a * n + b] = multiplicadorMarcador(-dg, p) * mRojV;
    }
  }

  let P = new Float64Array(n * n), Q = new Float64Array(n * n);
  P[0] = 1;
  const wL = new Float64Array(K + 1), wV = new Float64Array(K + 1);
  let t = tau, Ht = H0;
  while (t < tEff - 1e-9) {
    const t1 = Math.min(t + p.paso, tEff);
    const H1 = perfilH(t1, tEff, p.gammaW);
    const dH = H1 - Ht;
    Q.fill(0);
    for (let a = 0; a <= G; a++) {
      for (let b = 0; b <= G; b++) {
        const pr = P[a * n + b];
        if (pr === 0) continue;
        nucleo(lamL * dH * mL[a * n + b], K, wL);
        nucleo(lamV * dH * mV[a * n + b], K, wV);
        for (let i = 0; i <= K; i++) {
          const ai = Math.min(a + i, G);
          const pi = pr * wL[i];
          for (let j = 0; j <= K; j++) {
            Q[ai * n + Math.min(b + j, G)] += pi * wV[j];
          }
        }
      }
    }
    [P, Q] = [Q, P];
    t = t1;
    Ht = H1;
  }

  const filas = gL0 + n, columnas = gV0 + n;
  const matriz = new Float64Array(filas * columnas);
  let pL = 0, pE = 0, pV = 0, eL = 0, eV = 0;
  let masProbable = { gL: gL0, gV: gV0, p: -1 };
  for (let a = 0; a <= G; a++) {
    for (let b = 0; b <= G; b++) {
      const pr = P[a * n + b];
      const gl = gL0 + a, gv = gV0 + b;
      matriz[gl * columnas + gv] = pr;
      if (gl > gv) pL += pr; else if (gl === gv) pE += pr; else pV += pr;
      eL += gl * pr;
      eV += gv * pr;
      if (pr > masProbable.p) masProbable = { gL: gl, gV: gv, p: pr };
    }
  }
  return { pL, pE, pV, matriz, filas, columnas, golesEsperados: [eL, eV], masProbable,
           lambdaPost: [lamL, lamV], tau, tEff, H: H0 };
}

/**
 * xG sintético (MODELO §6.6) con los conteos ACUMULADOS de un equipo:
 *   xG = b_minutos·minutos + b_puerta·tirosPuerta + b_area·tirosArea + b_penal·penales
 * @param {{minutos:number,tirosPuerta:number,tirosArea:number,penales:number}} conteos
 * @param {object} pesos  public/data/xg_sintetico.json (o su bloque `coeficientes`)
 */
export function xgSintetico(conteos, pesos) {
  const c = pesos.coeficientes ?? pesos;
  return c.minutos * (conteos.minutos ?? 0) + c.tiros_puerta * (conteos.tirosPuerta ?? 0)
    + c.tiros_area * (conteos.tirosArea ?? 0) + c.penales * (conteos.penales ?? 0);
}

const PERIODO_API = { '1H': '1T', HT: 'DES', '2H': '2T', ET: 'FIN', BT: 'FIN', P: 'FIN', AET: 'FIN',
                      PEN: 'FIN', FT: 'FIN' };

/**
 * Estado a partir de la respuesta del proxy (`GET ${PROXY_URL}/partido?id=…`, proxy/src/index.js; contrato en docs/esquemas.md §8).
 * El xG es el sintético con `pesos`; con { usarXgApi: true } se usa el de la API si viene.
 * Devuelve null si el partido no empezó o no es un estado conocido.
 */
export function estadoDesdeProxy(datos, pesos, { usarXgApi = false } = {}) {
  const periodo = PERIODO_API[datos?.fixture?.estado];
  if (!periodo) return null;
  const minuto = periodo === 'FIN' ? 90 : (datos.fixture.minuto ?? 0) + (datos.fixture.extra ?? 0);
  const g90 = datos.goles90 ?? datos.goles ?? {};
  const xg = (lado) => {
    const e = datos.estadisticas?.[lado] ?? {};
    if (usarXgApi && Number.isFinite(e.xg)) return e.xg;
    if (!pesos) return null;
    return xgSintetico({ minutos: Math.min(minuto, 90), tirosPuerta: e.tiros_puerta ?? 0,
                         tirosArea: e.tiros_area ?? 0, penales: datos.penales?.[lado] ?? 0 }, pesos);
  };
  return { minuto, periodo, gL: g90.local ?? 0, gV: g90.visita ?? 0,
           rojasL: datos.rojas?.local ?? 0, rojasV: datos.rojas?.visita ?? 0,
           xgL: xg('local'), xgV: xg('visita') };
}

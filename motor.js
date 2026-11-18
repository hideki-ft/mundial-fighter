/* ============================================================================
 *  motor.js — Motor de simulación para el minijuego "Mundial Fighter"
 * ----------------------------------------------------------------------------
 *  Port directo a JavaScript del motor GLM estocástico de `motor_simulacion.py`
 *  (proyecto original Champions League Simulator / Final_Hideki_Funciones).
 *
 *  Cada selección trae 5 estadísticas que describen su perfil de juego:
 *      tiros_arco        ∈ [3.0, 8.0]   disparos a puerta por partido
 *      conversion        ∈ [0.10, 0.35] goles / disparos a puerta
 *      tiros_concedidos  ∈ [2.0, 6.0]   disparos del rival (menor = mejor defensa)
 *      posesion          ∈ [0.30, 0.70] fracción media de posesión
 *      racha             ∈ [-0.15,0.15] forma reciente (ajuste log-aditivo)
 *
 *  La λ (goles esperados) se calcula partido a partido con un modelo log-lineal
 *  renormalizado, y el partido se juega en 6 bloques de 15 min con "efecto
 *  marcador" (quien va perdiendo ataca más pero defiende peor).
 *
 *  Para el minijuego se usa UNA SOLA VIDA: un único partido. Si termina
 *  empatado → prórroga (2 bloques ×1.15) → penales. Siempre hay un ganador.
 *
 *  Todo es determinista si se le pasa una semilla: misma semilla → mismo duelo.
 *  Funciona en navegador (window.Motor) y en Node (module.exports).
 * ==========================================================================*/

(function (global) {
  "use strict";

  // ── PRNG con semilla (mulberry32) ─────────────────────────────────────────
  // Reemplaza al `random` de Python. Permite reproducibilidad (semilla fija).
  function crearRNG(seed) {
    let a = (seed >>> 0) || 1;
    const rng = function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    rng.randint = (min, max) => min + Math.floor(rng() * (max - min + 1)); // inclusivo
    rng.uniform = (min, max) => min + rng() * (max - min);
    return rng;
  }

  // semilla "aleatoria" cuando el usuario no fija una
  function semillaAleatoria() {
    return (Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
  }

  // ── Constantes del motor (idénticas al .rar) ──────────────────────────────
  const ATTACK_REF = 1.0;            // producto medio tiros_arco × conversion
  const DEFENSE_REF = 4.0;           // tiros_concedidos medio
  const MEDIA_XG_LIGA_DEFAULT = 1.2; // ⚽ Mundial real ≈ 1.2 (UCL ≈ 1.25; default app club = 1.5)

  // factorial cacheado para el sampler de Poisson
  const _fact = [1];
  function factorial(n) {
    for (let i = _fact.length; i <= n; i++) _fact[i] = _fact[i - 1] * i;
    return _fact[n];
  }

  // ── Poisson (inverse-CDF, igual a poisson_goles) ──────────────────────────
  function poissonGoles(rng, lam, maxGoals = 10) {
    const r = rng();
    let acum = 0;
    for (let x = 0; x <= maxGoals; x++) {
      acum += (Math.pow(lam, x) * Math.exp(-lam)) / factorial(x);
      if (r <= acum) return x;
    }
    return maxGoals;
  }

  // ── λ del motor GLM (compute_lambda_glm) ──────────────────────────────────
  function computeLambdaGlm(self, rival, isHome, isNeutral = false, mediaXg = MEDIA_XG_LIGA_DEFAULT) {
    const xgOfensivo = Math.max(0.1, self.tiros_arco * self.conversion);
    const alpha = Math.log(xgOfensivo / ATTACK_REF);

    const tirosConc = Math.max(0.1, rival.tiros_concedidos);
    const beta = Math.log(tirosConc / DEFENSE_REF);

    const posTotal = self.posesion + rival.posesion;
    const control = posTotal > 0 ? (self.posesion / posTotal) - 0.50 : 0.0;

    const gamma = (isHome && !isNeutral) ? 0.20 : 0.0;
    const racha = self.racha;

    const base = Math.log(Math.max(0.1, mediaXg));
    const exponente = base + alpha + beta + control + gamma + racha;
    return Math.max(0.1, Math.min(Math.exp(exponente), 5.0));
  }

  // ── 90 minutos en 6 bloques con efecto marcador ───────────────────────────
  // Devuelve { gh, gv, eventos } donde eventos = [{minuto, lado:'home'|'away'}]
  // para que la UI pueda animar gol a gol a lo largo del "tiempo".
  function play90(rng, homeStats, awayStats, mediaXg = MEDIA_XG_LIGA_DEFAULT, isNeutral = false, minutoBase = 0) {
    let gh = 0, gv = 0;
    const eventos = [];
    for (let b = 0; b < 6; b++) {
      let lamH = computeLambdaGlm(homeStats, awayStats, true, isNeutral, mediaXg);
      let lamV = computeLambdaGlm(awayStats, homeStats, false, isNeutral, mediaXg);
      if (gh > gv) {
        const dif = gh - gv;
        lamV *= (1 + dif * 0.12);
        lamH *= (1 + dif * 0.18);
      } else if (gv > gh) {
        const dif = gv - gh;
        lamH *= (1 + dif * 0.12);
        lamV *= (1 + dif * 0.18);
      }
      const nh = poissonGoles(rng, lamH / 6);
      const nv = poissonGoles(rng, lamV / 6);
      for (let k = 0; k < nh; k++) eventos.push({ minuto: minutoBase + b * 15 + rng.randint(1, 15), lado: "home" });
      for (let k = 0; k < nv; k++) eventos.push({ minuto: minutoBase + b * 15 + rng.randint(1, 15), lado: "away" });
      gh += nh; gv += nv;
    }
    return { gh, gv, eventos };
  }

  // ── Prórroga: 2 bloques de 15 con λ ×1.15 (play_extra_time) ────────────────
  function playExtraTime(rng, homeStats, awayStats, currentH, currentV, mediaXg = MEDIA_XG_LIGA_DEFAULT, isNeutral = false) {
    let eh = 0, ev = 0;
    const eventos = [];
    for (let b = 0; b < 2; b++) {
      let lamH = computeLambdaGlm(homeStats, awayStats, true, isNeutral, mediaXg) * 1.15;
      let lamV = computeLambdaGlm(awayStats, homeStats, false, isNeutral, mediaXg) * 1.15;
      const mH = currentH + eh, mV = currentV + ev;
      if (mH > mV) {
        const dif = mH - mV;
        lamV *= (1 + dif * 0.12);
        lamH *= (1 + dif * 0.18);
      } else if (mV > mH) {
        const dif = mV - mH;
        lamH *= (1 + dif * 0.12);
        lamV *= (1 + dif * 0.18);
      }
      const nh = poissonGoles(rng, lamH / 6);
      const nv = poissonGoles(rng, lamV / 6);
      for (let k = 0; k < nh; k++) eventos.push({ minuto: 90 + b * 15 + rng.randint(1, 15), lado: "home" });
      for (let k = 0; k < nv; k++) eventos.push({ minuto: 90 + b * 15 + rng.randint(1, 15), lado: "away" });
      eh += nh; ev += nv;
    }
    return { eh, ev, eventos };
  }

  // ── Penales (shootout_winner_idx_hideki): 3-5 + muerte súbita ──────────────
  // Devuelve { ganadorIdx (0|1), marcador:[p1,p2] }
  function penales(rng) {
    let p1 = rng.randint(3, 5);
    let p2 = rng.randint(3, 5);
    while (p1 === p2) {
      p1 += rng.randint(0, 1);
      p2 += rng.randint(0, 1);
    }
    return { ganadorIdx: p1 > p2 ? 0 : 1, marcador: [p1, p2] };
  }

  // ── DUELO 1vs1 a una sola vida ────────────────────────────────────────────
  // teamA / teamB: objetos con { Equipo/nombre, ...5 stats }
  // opciones: { mediaXg, isNeutral (default true: pelea en cancha neutral),
  //             seed }  →  si no hay seed se genera una aleatoria.
  // Devuelve un objeto rico para alimentar la animación y el resultado.
  function simularDuelo(teamA, teamB, opciones = {}) {
    const mediaXg = opciones.mediaXg ?? MEDIA_XG_LIGA_DEFAULT;
    const isNeutral = opciones.isNeutral ?? true; // duelo = cancha neutral (pelea justa)
    const seed = (opciones.seed ?? semillaAleatoria()) >>> 0;
    const rng = crearRNG(seed);

    const sA = _stats(teamA), sB = _stats(teamB);

    // 90'
    const r90 = play90(rng, sA, sB, mediaXg, isNeutral, 0);
    let golesA = r90.gh, golesB = r90.gv;
    let eventos = r90.eventos.slice();

    let huboProrroga = false, huboPenales = false, marcadorPenales = null;
    let ganadorIdx;

    if (golesA !== golesB) {
      ganadorIdx = golesA > golesB ? 0 : 1;
    } else {
      // Empate → prórroga
      huboProrroga = true;
      const rEx = playExtraTime(rng, sA, sB, golesA, golesB, mediaXg, isNeutral);
      golesA += rEx.eh; golesB += rEx.ev;
      eventos = eventos.concat(rEx.eventos);
      if (golesA !== golesB) {
        ganadorIdx = golesA > golesB ? 0 : 1;
      } else {
        // Sigue empatado → penales
        huboPenales = true;
        const pen = penales(rng);
        ganadorIdx = pen.ganadorIdx;
        marcadorPenales = pen.marcador;
      }
    }

    eventos.sort((x, y) => x.minuto - y.minuto);
    const ganador = ganadorIdx === 0 ? teamA : teamB;
    const perdedor = ganadorIdx === 0 ? teamB : teamA;

    return {
      seed,
      teamA, teamB,
      golesA, golesB,
      ganador, perdedor, ganadorIdx,
      huboProrroga, huboPenales, marcadorPenales,
      eventos,                  // línea de tiempo de goles para animar
      marcador: `${golesA} - ${golesB}`,
    };
  }

  // ── CUOTAS estilo casa de apuestas (Monte Carlo sobre el motor) ────────────
  // Corre nSims duelos y deriva probabilidad de victoria → cuota decimal.
  // margen = overround de la "casa" (ej. 0.06 = 6% a favor de la casa).
  function calcularCuotas(teamA, teamB, opciones = {}) {
    const nSims = opciones.nSims ?? 2000;
    const mediaXg = opciones.mediaXg ?? MEDIA_XG_LIGA_DEFAULT;
    const isNeutral = opciones.isNeutral ?? true;
    const margen = opciones.margen ?? 0.06;
    // semilla base distinta a la del duelo real para no "spoilear" el resultado
    const baseSeed = (opciones.seed ?? semillaAleatoria()) >>> 0;

    let winsA = 0;
    for (let i = 0; i < nSims; i++) {
      const d = simularDuelo(teamA, teamB, { mediaXg, isNeutral, seed: (baseSeed + i * 2654435761) >>> 0 });
      if (d.ganadorIdx === 0) winsA++;
    }
    let pA = winsA / nSims;
    let pB = 1 - pA;
    // evita cuotas infinitas en extremos
    pA = Math.min(0.985, Math.max(0.015, pA));
    pB = Math.min(0.985, Math.max(0.015, pB));

    // Overround estándar de casa de apuestas: la cuota = 1 / (p · (1+margen)),
    // de modo que la suma de probabilidades implícitas = 1+margen (la ganancia
    // de la casa). Piso de 1.05 para que un favorito extremo igual "pague algo",
    // tal como hacen las casas reales.
    const PISO = 1.05;
    const cuotaA = +Math.max(PISO, 1 / (pA * (1 + margen))).toFixed(2);
    const cuotaB = +Math.max(PISO, 1 / (pB * (1 + margen))).toFixed(2);

    return {
      nSims,
      probA: +pA.toFixed(3), probB: +pB.toFixed(3),
      cuotaA, cuotaB,
      favorito: pA >= pB ? "A" : "B",
    };
  }

  // ── helpers ───────────────────────────────────────────────────────────────
  const GLM_KEYS = ["tiros_arco", "conversion", "tiros_concedidos", "posesion", "racha"];
  function _stats(team) {
    // acepta el equipo entero o un sub-objeto .stats; toma sólo las 5 claves GLM
    const src = team.stats ? team.stats : team;
    const out = {};
    for (const k of GLM_KEYS) out[k] = src[k];
    return out;
  }

  // ── exporta ───────────────────────────────────────────────────────────────
  const API = {
    crearRNG, semillaAleatoria,
    computeLambdaGlm, poissonGoles,
    play90, playExtraTime, penales,
    simularDuelo, calcularCuotas,
    MEDIA_XG_LIGA_DEFAULT, GLM_KEYS,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else global.Motor = API;

})(typeof window !== "undefined" ? window : globalThis);

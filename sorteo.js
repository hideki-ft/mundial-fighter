/* ════════════════════════════════════════════════════════════════════
   sorteo.js — sorteos del Modo Admin (funciones puras, sin DOM)
   · sorteoMundial: 12 grupos de 4 respetando bombos, anfitriones y
     confederaciones (sorteo FIFA 2026).
   · sorteoRivalesUCL: 8 rivales por club en la fase de liga (2 por bombo,
     1 en casa y 1 fuera, sin rivales del propio país, máx. 2 de un país).
   · jornadasUCL: reparte los 144 partidos en 8 jornadas (cada club juega
     una vez por jornada).
   Todos usan backtracking con presupuesto de pasos y reinicio si se traban.
   Script clásico (global SORTEO) y módulo CommonJS para los tests de Node.
   ════════════════════════════════════════════════════════════════════ */
(function (raiz) {
  "use strict";

  // mulberry32: el mismo generador con semilla del motor v1 y de Motor2
  function rngSemilla(semilla) {
    let a = semilla >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function barajar(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ── Mundial 2026: 12 grupos (A–L) de 4, uno de cada bombo ─────────
     Reglas del sorteo real (FIFA, diciembre de 2025):
       · los anfitriones van fijos: México A1, Canadá B1, Estados Unidos D1;
       · máximo una selección por confederación en cada grupo, salvo UEFA:
         al menos una y como mucho dos por grupo.
     No se aplica la regla de los caminos de los cuatro primeros del ranking
     (España, Argentina, Francia, Inglaterra en mitades distintas del cuadro).
     equipos: [{ id, bombo (1–4), confederacion, anfitrion }].
     Devuelve 12 listas de índices de `equipos`, en orden de bombo. */
  const ANFITRION_GRUPO = { mex: 0, can: 1, usa: 3 };

  function sorteoMundial(equipos, rng = Math.random, { maxPasos = 200000, maxReinicios = 50 } = {}) {
    const n = equipos.length;
    if (n !== 48) throw new Error("sorteoMundial: hacen falta 48 selecciones");
    const bombos = [[], [], [], []];
    equipos.forEach((e, i) => bombos[e.bombo - 1].push(i));
    if (bombos.some((b) => b.length !== 12)) throw new Error("sorteoMundial: cada bombo debe tener 12 selecciones");
    const uefa = equipos.map((e) => e.confederacion === "UEFA");
    const uefaPendiente = (desdeBombo) => bombos.slice(desdeBombo).flat().filter((i) => uefa[i]).length;

    for (let intento = 0; intento < maxReinicios; intento++) {
      const grupos = Array.from({ length: 12 }, () => []);
      const conf = Array.from({ length: 12 }, () => ({}));
      let pasos = 0;
      const poner = (g, i) => { grupos[g].push(i); const c = equipos[i].confederacion; conf[g][c] = (conf[g][c] || 0) + 1; };
      const quitar = (g, i) => { grupos[g].pop(); conf[g][equipos[i].confederacion]--; };
      const cabe = (g, i) => {
        const c = equipos[i].confederacion, ya = conf[g][c] || 0;
        return c === "UEFA" ? ya < 2 : ya < 1;
      };
      // bombo 1: anfitriones fijos y el resto al azar en los grupos libres
      const fijos = new Set();
      for (const i of bombos[0]) {
        const g = ANFITRION_GRUPO[equipos[i].id];
        if (g !== undefined) { poner(g, i); fijos.add(i); }
      }
      const orden = [barajar(bombos[0].filter((i) => !fijos.has(i)), rng), ...bombos.slice(1).map((b) => barajar(b, rng))];
      const colocar = (b, k) => {
        if (++pasos > maxPasos) return false;
        if (k === orden[b].length) {
          // poda: los grupos sin UEFA no pueden superar a los UEFA que faltan por salir
          const sinUefa = grupos.filter((gr) => !gr.some((i) => uefa[i])).length;
          if (sinUefa > uefaPendiente(b + 1)) return false;
          return b === 3 ? true : colocar(b + 1, 0);
        }
        const i = orden[b][k];
        for (const g of barajar([...Array(12).keys()], rng)) {
          if (grupos[g].length !== b || !cabe(g, i)) continue; // un equipo de cada bombo por grupo
          poner(g, i);
          if (colocar(b, k + 1)) return true;
          quitar(g, i);
        }
        return false;
      };
      if (colocar(0, 0)) return grupos;
    }
    throw new Error("sorteoMundial: no se encontró un sorteo válido");
  }

  /* ── Champions 2026-27: 8 rivales por club ─────────────────────────
     orden: 36 índices de `equipos`; las posiciones 0–8 son el bombo 1, 9–17 el 2, etc.
     Cada club recibe, de cada bombo, un rival en casa y otro de visita (8 distintos).
     Prohibido el rival del mismo país; máximo 2 rivales de un mismo país.
     Devuelve { casa, fuera }: casa[t][b] = club (índice de equipos) que t recibe del bombo b;
     fuera[t][b] = club del bombo b que recibe a t. */
  function sorteoRivalesUCL(equipos, orden, rng = Math.random, { maxPasos = 4000, maxReinicios = 200 } = {}) {
    if (orden.length !== 36) throw new Error("sorteoRivalesUCL: hacen falta 36 clubes");
    const N = equipos.length;
    const bombo = new Int8Array(N).fill(-1);
    orden.forEach((t, p) => { bombo[t] = Math.floor(p / 9); });
    const delBombo = [0, 1, 2, 3].map((b) => orden.slice(b * 9, b * 9 + 9));
    const pais = equipos.map((e) => e.pais);

    for (let intento = 0; intento < maxReinicios; intento++) {
      const casa = Array.from({ length: N }, () => [-1, -1, -1, -1]);
      const fuera = Array.from({ length: N }, () => [-1, -1, -1, -1]);
      const rivales = Array.from({ length: N }, () => new Set());
      const porPais = Array.from({ length: N }, () => ({}));
      let pasos = 0;
      // huecos a llenar: (club, bombo, en casa?) en orden de bombos
      const huecos = [];
      for (const t of orden) for (let b = 0; b < 4; b++) { huecos.push([t, b, true]); huecos.push([t, b, false]); }
      const compatible = (t, u) => u !== t && !rivales[t].has(u) && pais[u] !== pais[t]
        && (porPais[t][pais[u]] || 0) < 2 && (porPais[u][pais[t]] || 0) < 2;
      const enlazar = (t, u, local, signo) => {
        // local: t recibe a u (casa[t][bombo u] = u y fuera[u][bombo t] = t)
        const [L, V] = local ? [t, u] : [u, t];
        casa[L][bombo[V]] = signo > 0 ? V : -1;
        fuera[V][bombo[L]] = signo > 0 ? L : -1;
        if (signo > 0) { rivales[t].add(u); rivales[u].add(t); } else { rivales[t].delete(u); rivales[u].delete(t); }
        porPais[t][pais[u]] = (porPais[t][pais[u]] || 0) + signo;
        porPais[u][pais[t]] = (porPais[u][pais[t]] || 0) + signo;
      };
      const candidatos = ([t, b, local]) => {
        const bt = bombo[t];
        // el rival necesita libre el hueco simétrico (fuera o casa del bombo de t)
        return delBombo[b].filter((u) => (local ? fuera : casa)[u][bt] === -1 && compatible(t, u));
      };
      // Siempre se llena el hueco con menos candidatos (y si alguno se queda sin ninguno, se retrocede).
      const llenar = () => {
        if (++pasos > maxPasos) return false;
        let mejor = null, ops = null;
        for (const hueco of huecos) {
          const [t, b, local] = hueco;
          if ((local ? casa : fuera)[t][b] !== -1) continue;
          const c = candidatos(hueco);
          if (!c.length) return false;
          if (!ops || c.length < ops.length) { mejor = hueco; ops = c; if (c.length === 1) break; }
        }
        if (!mejor) return true;
        const [t, , local] = mejor;
        for (const u of barajar(ops, rng)) {
          enlazar(t, u, local, +1);
          if (llenar()) return true;
          enlazar(t, u, local, -1);
        }
        return false;
      };
      if (llenar()) return { casa, fuera, intentos: intento + 1 };
    }
    throw new Error("sorteoRivalesUCL: no se encontró un sorteo válido");
  }

  // Lista de los 144 partidos [local, visita] a partir de casa[t][b].
  function partidosUCL(rivales, orden) {
    const lista = [];
    for (const t of orden) for (let b = 0; b < 4; b++) lista.push([t, rivales.casa[t][b]]);
    return lista;
  }

  /* ── Jornadas: 8 rondas de 18 partidos, cada club una vez por ronda ─
     Es colorear las aristas de un grafo 8-regular con 8 colores: por ronda se busca
     un emparejamiento perfecto (el club con menos opciones primero) y, si una ronda
     se traba, se vuelve a empezar con otro orden al azar.
     partidos: [[local, visita], …]. Devuelve un arreglo paralelo con la jornada (1–8). */
  function jornadasUCL(partidos, rng = Math.random, { rondas = 8, maxPasos = 40000, maxReinicios = 300 } = {}) {
    const equiposSet = new Set(partidos.flat());
    const equipos = [...equiposSet];
    for (let intento = 0; intento < maxReinicios; intento++) {
      const jornada = new Array(partidos.length).fill(0);
      let ok = true;
      for (let r = 1; r <= rondas && ok; r++) {
        const libres = barajar(partidos.map((_, k) => k).filter((k) => !jornada[k]), rng);
        const porEquipo = new Map(equipos.map((e) => [e, []]));
        for (const k of libres) { porEquipo.get(partidos[k][0]).push(k); porEquipo.get(partidos[k][1]).push(k); }
        const usado = new Set();
        const elegidos = [];
        let pasos = 0;
        const buscar = () => {
          if (++pasos > maxPasos) return false;
          // club sin partido en esta ronda con menos opciones
          let mejor = null, opciones = null;
          for (const e of equipos) {
            if (usado.has(e)) continue;
            const ops = porEquipo.get(e).filter((k) => !usado.has(partidos[k][0]) && !usado.has(partidos[k][1]));
            if (!ops.length) return false;
            if (!opciones || ops.length < opciones.length) { mejor = e; opciones = ops; }
          }
          if (mejor === null) return true;
          for (const k of opciones) {
            const [a, b] = partidos[k];
            usado.add(a); usado.add(b); elegidos.push(k);
            if (buscar()) return true;
            usado.delete(a); usado.delete(b); elegidos.pop();
          }
          return false;
        };
        if (!buscar()) { ok = false; break; }
        for (const k of elegidos) jornada[k] = r;
      }
      if (ok) return jornada;
    }
    throw new Error("jornadasUCL: no se encontró un calendario válido");
  }

  const API = { rngSemilla, barajar, sorteoMundial, sorteoRivalesUCL, partidosUCL, jornadasUCL, ANFITRION_GRUPO };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else raiz.SORTEO = API;
})(typeof window !== "undefined" ? window : globalThis);

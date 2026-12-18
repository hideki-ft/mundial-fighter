// Tests de sorteo.js: reglas de los tres sorteos del Modo Admin en muchas semillas.
// node --test pruebas/sorteo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const S = require('../sorteo.js');
const mundial = JSON.parse(readFileSync(new URL('../datos/mundial2026.json', import.meta.url))).equipos;
const ucl = JSON.parse(readFileSync(new URL('../datos/ucl2026.json', import.meta.url))).equipos;

test('Mundial: 12 grupos con un equipo por bombo, anfitriones fijos y confederaciones', () => {
  for (let s = 1; s <= 100; s++) {
    const g = S.sorteoMundial(mundial, S.rngSemilla(s));
    assert.equal(g.length, 12);
    assert.equal(new Set(g.flat()).size, 48);
    g.forEach((gr, k) => {
      assert.deepEqual(gr.map((i) => mundial[i].bombo), [1, 2, 3, 4], `grupo ${k}`);
      const conf = {};
      for (const i of gr) conf[mundial[i].confederacion] = (conf[mundial[i].confederacion] || 0) + 1;
      for (const [c, n] of Object.entries(conf)) assert.ok(c === 'UEFA' ? n <= 2 : n <= 1, `grupo ${k}: ${c}×${n}`);
      assert.ok((conf.UEFA || 0) >= 1, `grupo ${k} sin UEFA`);
    });
    const grupoDe = (id) => g.findIndex((gr) => gr.some((i) => mundial[i].id === id));
    assert.equal(grupoDe('mex'), 0); assert.equal(grupoDe('can'), 1); assert.equal(grupoDe('usa'), 3);
  }
});

test('Champions: 8 rivales, 2 por bombo (casa y fuera), sin compatriotas, máx. 2 por país', () => {
  const orden = ucl.map((_, i) => i); // datos en el orden de los bombos reales
  for (let s = 1; s <= 200; s++) {
    const r = S.sorteoRivalesUCL(ucl, orden, S.rngSemilla(s));
    const partidos = S.partidosUCL(r, orden);
    assert.equal(partidos.length, 144);
    assert.equal(new Set(partidos.map(([a, b]) => Math.min(a, b) + '-' + Math.max(a, b))).size, 144, 'par repetido');
    for (let t = 0; t < 36; t++) {
      const loc = partidos.filter(([a]) => a === t).map(([, b]) => b);
      const vis = partidos.filter(([, b]) => b === t).map(([a]) => a);
      assert.equal(loc.length, 4); assert.equal(vis.length, 4);
      assert.deepEqual(loc.map((u) => Math.floor(u / 9)).sort(), [0, 1, 2, 3]);
      assert.deepEqual(vis.map((u) => Math.floor(u / 9)).sort(), [0, 1, 2, 3]);
      const todos = [...loc, ...vis];
      assert.equal(new Set(todos).size, 8);
      const paises = {};
      for (const u of todos) {
        assert.notEqual(ucl[u].pais, ucl[t].pais, `${ucl[t].codigo} contra ${ucl[u].codigo}`);
        paises[ucl[u].pais] = (paises[ucl[u].pais] || 0) + 1;
      }
      assert.ok(Object.values(paises).every((n) => n <= 2));
    }
    // jornadas: 8 rondas de 18, cada club una vez por ronda
    const jor = S.jornadasUCL(partidos, S.rngSemilla(s));
    for (let j = 1; j <= 8; j++) {
      const ks = jor.map((x, k) => (x === j ? k : -1)).filter((k) => k >= 0);
      assert.equal(ks.length, 18);
      assert.equal(new Set(ks.flatMap((k) => partidos[k])).size, 36);
    }
  }
});

test('Champions con bombos cambiados a mano: el sorteo sigue encontrando solución', () => {
  for (let s = 1; s <= 50; s++) {
    const orden = S.barajar(ucl.map((_, i) => i), S.rngSemilla(1000 + s));
    const r = S.sorteoRivalesUCL(ucl, orden, S.rngSemilla(s));
    assert.equal(S.partidosUCL(r, orden).length, 144);
  }
});

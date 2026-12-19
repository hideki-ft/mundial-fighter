/* ════════════════════════════════════════════════════════════════════
   generar_datos.mjs — datos/ucl2026.json (36) y datos/mundial2026.json (48)
   a partir de la copia fijada de Motor2 (motor2/datos/*.json).

   Por equipo: nombre, código, colores, bombo (y grupo en el Mundial), parámetros visuales
   del kit de insignias (campo "visual", ver abajo), y desde los
   params de Motor2: Elo, λ de ataque y de defensa contra un rival promedio en cancha
   neutral (panel de Motor2 en el estado inicial, sin sorteo de incertidumbre) y forma
   (últimos 5 resultados a 90', forma.json del pipeline).

     ataque  = exp(c + a_i + d̄ + (l_i − l̄) + γ·(Elo_i − Elo̅)/100)   goles a favor esperados
     defensa = exp(c + ā + d_i + (l̄ − l_i) − γ·(Elo_i − Elo̅)/100)   goles en contra esperados
     (MODELO §2; ā, d̄, l̄ = promedios de la competición)

   Uso (desde la raíz de mundial-fighter): node herramientas/generar_datos.mjs
   Lo corre también scripts/sincronizar_motor.sh de Simulador Champions tras copiar motor2/.
   ════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Motor2 from '../motor2/index.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (r) => JSON.parse(readFileSync(join(RAIZ, r), 'utf8'));
const r3 = (x) => Math.round(x * 1000) / 1000;
const version = readFileSync(join(RAIZ, 'motor2/VERSION'), 'utf8').split('\n')[0];

const pUcl = leer('motor2/datos/params_ucl.json');
const calUcl = leer('motor2/datos/calendario_ucl.json');
const pMun = leer('motor2/datos/params_mundial.json');
let forma = { clubes: { equipos: {} }, selecciones: { equipos: {} } };
try { forma = leer('motor2/datos/forma.json'); } catch { console.warn('AVISO: falta motor2/datos/forma.json (forma vacía)'); }

/* ── Champions 2026-27 ──────────────────────────────────────────────
   Bombos del sorteo real de la fase de liga, en el orden de la rejilla del diseño.
   Comprobado abajo contra el calendario: cada club enfrenta a 2 rivales de cada bombo,
   1 en casa y 1 fuera. */
const BOMBOS_UCL = [
  'PSG BAY RMA LIV INT MCI ARS BAR ATM',
  'BVB ROM SCP AVL FCP MUN BRU BET PSV',
  'FEY LIL BOD NAP RBL VIL FEN SHA GAL',
  'SLA SLO VFB AEK LAS COM LEN VIK SAB',
].map((s) => s.split(' '));

const panelUcl = Motor2.torneoUCL.crear(pUcl, calUcl, { desde: 'cero', semilla: 1, incertidumbre: false }).estado().equipos;
const idPorCodigo = Object.fromEntries(Object.entries(pUcl.equipos).map(([id, e]) => [e.codigo, id]));
const clubes = [];
BOMBOS_UCL.forEach((bombo, b) => bombo.forEach((cod) => {
  const id = idPorCodigo[cod];
  if (!id) throw new Error(`El código ${cod} no está en params_ucl.json`);
  const e = pUcl.equipos[id];
  clubes.push({
    id, nombre: e.nombre, codigo: cod, pais: e.pais, colores: e.colores, bombo: b + 1,
    elo: Math.round(e.elo), ataque: r3(panelUcl[id].ataque), defensa: r3(panelUcl[id].defensa),
    forma: forma.clubes.equipos[id] ?? '',
  });
}));
if (clubes.length !== Object.keys(pUcl.equipos).length) throw new Error('params_ucl tiene clubes fuera de los bombos');
// comprobación de los bombos contra el calendario real
const bomboDe = Object.fromEntries(clubes.map((c) => [c.id, c.bombo]));
const cuenta = {};
for (const p of calUcl.partidos.filter((x) => x.fase === 'liga')) {
  const k1 = `${p.local}|${bomboDe[p.visita]}|L`, k2 = `${p.visita}|${bomboDe[p.local]}|V`;
  cuenta[k1] = (cuenta[k1] ?? 0) + 1; cuenta[k2] = (cuenta[k2] ?? 0) + 1;
}
const malos = clubes.filter((c) => [1, 2, 3, 4].some((b) => cuenta[`${c.id}|${b}|L`] !== 1 || cuenta[`${c.id}|${b}|V`] !== 1));
if (malos.length) console.warn('AVISO: bombos que no cuadran con el calendario:', malos.map((c) => c.codigo).join(' '));

/* ── Mundial 2026 ───────────────────────────────────────────────────
   Bombos del sorteo real (5-dic-2025): anfitriones + 9 mejores del ranking en el 1; el 4 con
   los 6 de repechaje. Comprobado abajo: cada grupo real tiene exactamente uno de cada bombo. */
const BOMBOS_MUN = [
  'MEX CAN USA ESP ARG FRA ENG BRA POR NED BEL GER',
  'CRO MAR COL URU SUI JPN SEN IRN KOR ECU AUT AUS',
  'NOR PAN EGY ALG SCO PAR TUN CIV UZB QAT KSA RSA',
  'JOR CPV GHA CUW HAI NZL CZE BIH TUR SWE IRQ COD',
].map((s) => s.split(' '));
const CONF = { UEFA: 'UEFA', CONMEBOL: 'CONMEBOL', CONCACAF: 'CONCACAF', CAF: 'CAF', AFC: 'AFC', OFC: 'OFC' };
const v1 = new Map(leer('selecciones_mundial2026.json').selecciones.map((s) => [s.code, s]));
const panelMun = Motor2.torneoMundial.crear(pMun, null, { desde: 'cero', semilla: 1, incertidumbre: false }).estado().equipos;
const grupoDe = {};
for (const [g, ids] of Object.entries(pMun.torneo.grupos)) for (const id of ids) grupoDe[id] = g;
const bomboSel = {};
BOMBOS_MUN.forEach((b, i) => b.forEach((cod) => { bomboSel[cod] = i + 1; }));
const selecciones = [];
for (const [g, ids] of Object.entries(pMun.torneo.grupos)) {
  const bombosGrupo = ids.map((id) => bomboSel[pMun.equipos[id].codigo]).sort().join('');
  if (bombosGrupo !== '1234') console.warn(`AVISO: el grupo ${g} no tiene un equipo por bombo (${bombosGrupo})`);
  for (const id of ids) {
    const e = pMun.equipos[id], s = v1.get(e.codigo) ?? {};
    selecciones.push({
      id, nombre: e.nombre, codigo: e.codigo, confederacion: CONF[e.liga] ?? e.liga,
      colores: e.colores ?? [s.colorPrimario ?? '#cccccc', s.colorSecundario ?? '#333333'],
      grupo: g, bombo: bomboSel[e.codigo] ?? null, anfitrion: pMun.torneo.anfitriones.includes(id),
      elo: Math.round(e.elo), ataque: r3(panelMun[id].ataque), defensa: r3(panelMun[id].defensa),
      forma: forma.selecciones?.equipos?.[id] ?? '',
    });
  }
}

// Nombres cortos (bajo los peleadores de la selección), los del diseño; el resto usa el nombre.
const CORTO = {
  KOR: 'Corea Sur', BIH: 'Bosnia', USA: 'EE. UU.', CIV: 'C. de Marfil', NED: 'P. Bajos', NZL: 'N. Zelanda',
  KSA: 'Arabia S.', COD: 'RD Congo',
  PSG: 'París SG', BAY: 'Bayern', MCI: 'Man. City', ATM: 'Atlético', BVB: 'Dortmund', SCP: 'Sporting',
  MUN: 'Man. United', BRU: 'Brujas', BET: 'Betis', RBL: 'Leipzig', SHA: 'Shakhtar', SLA: 'Slavia P.', SLO: 'Slovan B.',
};
for (const e of [...clubes, ...selecciones]) e.corto = CORTO[e.codigo] ?? e.nombre;

/* ── Parámetros visuales (S3) ───────────────────────────────────────
   Del kit de insignias de Claude Design, leídos de sus hojas por herramientas/extraer_insignias.py
   (herramientas/insignias_params.json) con el esquema de las fichas Patron-* y Forma-*:
   patron, color1 (tela o primera raya), color2, color3 (escudito y acento del escudo), ancho,
   onda, doble, cuello, color_cuello, punos, mangas, costados, hombros, detalle, short, medias;
   y en los clubes forma_escudo, simbolo (null = el diseño no dibuja símbolo: forma corona y PSG)
   y borde del escudo. Lo que falta se reporta, no se inventa. */
const PARAMS_VIS = leer('herramientas/insignias_params.json');
const OBLIGATORIOS = ['patron', 'color1', 'color2', 'color3', 'cuello', 'color_cuello', 'punos', 'short', 'medias'];
const faltantes = [];
// Perú (extra del modo inca, fuera de los 48) también tiene camiseta y bandera en el diseño.
const extrasVisual = [{ codigo: 'PER' }];
for (const e of [...clubes, ...selecciones, ...extrasVisual]) {
  const pv = PARAMS_VIS[e.codigo];
  if (!pv) { faltantes.push(`${e.codigo}: sin parámetros visuales`); continue; }
  const c = pv.camiseta, v = {};
  if (pv.escudo) {
    v.forma_escudo = pv.escudo.forma;
    v.simbolo = pv.escudo.simbolo;
    v.borde_escudo = pv.escudo.borde;
  }
  for (const k of ['patron', 'color1', 'color2', 'color3', 'ancho', 'onda', 'doble', 'color_doble', 'cuello', 'color_cuello',
    'punos', 'mangas', 'costados', 'hombros']) if (c[k] != null) v[k] = c[k];
  if (c.detalle) v.detalle = { color: c.detalle.color };
  v.short = pv.kit.short;
  v.medias = pv.kit.medias;
  const req = pv.escudo ? [...OBLIGATORIOS, 'forma_escudo'] : OBLIGATORIOS;
  for (const k of req) if (v[k] == null) faltantes.push(`${e.codigo}: falta ${k}`);
  e.visual = v;
}
if (faltantes.length) console.warn('AVISO: parámetros visuales incompletos:\n  ' + faltantes.join('\n  '));
const sinSimbolo = clubes.filter((e) => e.visual && e.visual.simbolo == null).map((e) => `${e.codigo} (${e.visual.forma_escudo})`);
console.log(`visual: ${clubes.length + selecciones.length + extrasVisual.length - faltantes.length} equipos completos (84 + PER); sin símbolo por diseño: ${sinSimbolo.join(', ')}`);

const comun = (p, f) => ({ esquema: 1, fecha_corte: p.fecha_corte, forma_corte: f?.corte ?? null, modelo: p.modelo, motor2: version });
writeFileSync(join(RAIZ, 'datos/ucl2026.json'), JSON.stringify({
  ...comun(pUcl, forma.clubes), competicion: 'champions', temporada: '2026-27', equipos: clubes,
}, null, 1) + '\n');
writeFileSync(join(RAIZ, 'datos/mundial2026.json'), JSON.stringify({
  ...comun(pMun, forma.selecciones), competicion: 'mundial', temporada: '2026',
  anfitriones: pMun.torneo.anfitriones, equipos: selecciones,
  visual_extras: Object.fromEntries(extrasVisual.map((e) => [e.codigo, e.visual])),
}, null, 1) + '\n');
console.log(`datos/ucl2026.json (${clubes.length}) y datos/mundial2026.json (${selecciones.length}) generados`);

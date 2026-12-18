/* ════════════════════════════════════════════════════════════════════
   generar_alias.mjs — datos/alias_api.json: nombres con que las APIs de
   resultados llaman a los 36 clubes y 48 selecciones del juego, para que
   ACTUALIZAR DATOS (datosapi.js) los lleve a los ids de Motor2.

   Fuente: data/ref/alias_equipos.csv y data/ref/selecciones.csv de
   Simulador Champions (los mismos alias que usa el pipeline) más unos
   pocos nombres de API-Football escritos a mano (TODO(verificar): no se
   pudieron comparar con respuestas reales de API-Football).

   Uso (desde la raíz de mundial-fighter):
     node herramientas/generar_alias.mjs ../Simulador_Champions/data/ref
   ════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const REF = process.argv[2];
if (!REF) { console.error('Uso: node herramientas/generar_alias.mjs <ruta a data/ref de Simulador Champions>'); process.exit(1); }

// CSV mínimo con comillas dobles
function csv(ruta) {
  const filas = readFileSync(ruta, 'utf8').trim().split(/\r?\n/).map((linea) => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < linea.length; i++) {
      const ch = linea[i];
      if (q) { if (ch === '"' && linea[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out;
  });
  const cab = filas.shift();
  return filas.map((f) => Object.fromEntries(cab.map((c, i) => [c, f[i] ?? ''])));
}

const ucl = JSON.parse(readFileSync(join(RAIZ, 'datos/ucl2026.json'), 'utf8')).equipos;
const mun = JSON.parse(readFileSync(join(RAIZ, 'datos/mundial2026.json'), 'utf8')).equipos;

// Nombres de API-Football que no salen de los alias del pipeline (a mano; TODO(verificar))
const MANUAL = {
  'bayern-munchen': ['Bayern Munich', 'Bayern München'], inter: ['Inter'], 'atletico-madrid': ['Atletico Madrid'],
  'paris-saint-germain': ['Paris Saint Germain'], 'sporting-cp': ['Sporting CP'], 'bodo-glimt': ['Bodo/Glimt'],
  'real-betis': ['Real Betis'], 'shakhtar-donetsk': ['Shakhtar Donetsk'], 'psv': ['PSV Eindhoven'],
  'aek-athen': ['AEK Athens FC', 'AEK Athens'], 'slavia-praha': ['Slavia Praha', 'Slavia Prague'],
  'slovan-bratislava': ['Slovan Bratislava'], stuttgart: ['VfB Stuttgart'], 'club-brugge': ['Club Brugge KV'],
  usa: ['USA'], kor: ['South Korea', 'Korea Republic'], cze: ['Czech Republic', 'Czechia'], irn: ['Iran'],
  cod: ['Congo DR', 'DR Congo'], cpv: ['Cape Verde Islands', 'Cape Verde'], civ: ['Ivory Coast', "Côte d'Ivoire"],
  tur: ['Türkiye', 'Turkey'], bih: ['Bosnia & Herzegovina', 'Bosnia and Herzegovina'], cuw: ['Curacao', 'Curaçao'],
};

const alias = { champions: {}, mundial: {} };
const agregar = (comp, id, ...nombres) => {
  const s = new Set(alias[comp][id] || []);
  for (const n of nombres) if (n) s.add(n);
  alias[comp][id] = [...s].sort();
};

const idsUcl = new Set(ucl.map((e) => e.id));
for (const e of ucl) agregar('champions', e.id, e.nombre, e.corto, ...(MANUAL[e.id] || []));
for (const r of csv(join(REF, 'alias_equipos.csv'))) if (idsUcl.has(r.id)) agregar('champions', r.id, r.nombre_fuente);

const sel = new Map(csv(join(REF, 'selecciones.csv')).map((r) => [r.id, r]));
for (const e of mun) {
  const r = sel.get(e.id);
  agregar('mundial', e.id, e.nombre, e.corto, r?.nombre, r?.nombre_fuente, ...(r?.alias ? r.alias.split('|') : []), ...(MANUAL[e.id] || []));
}

const faltan = [...ucl, ...mun].filter((e) => !(alias.champions[e.id] || alias.mundial[e.id]));
if (faltan.length) throw new Error(`Sin alias: ${faltan.map((e) => e.id).join(', ')}`);
writeFileSync(join(RAIZ, 'datos/alias_api.json'), JSON.stringify({ esquema: 1, ...alias }, null, 1) + '\n');
console.log(`datos/alias_api.json: ${Object.keys(alias.champions).length} clubes, ${Object.keys(alias.mundial).length} selecciones`);

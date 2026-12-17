// pruebas/probar_mf.mjs — prueba de punta a punta de Mundial Fighter con Playwright.
//
// Uso:  node pruebas/probar_mf.mjs [--capturas <carpeta>]
//
//  · Levanta su propio servidor estático (sin dependencias) sobre la raíz del repo.
//  · Juega las 4 combinaciones hasta el final: Champions / Mundial × Apuesta / Torneo
//    (Torneo Champions "desde hoy", Torneo Mundial "desde cero" y además el "Mundial real").
//  · Falla ante cualquier error de consola, excepción de la página o respuesta HTTP ≥ 400,
//    y ante cualquier comprobación que no se cumpla.
//  · Verifica los extras: Perú solo en el Mundial, matemática del duelo, perfiles, cromo,
//    iniciales/TOP DEL DÍA, modo demo, Konami, Modo FIFA, Sonido.estadoMusica(), combos y
//    remates forzados, "ver en pelea", semilla reproducible.
//  · Mide la P(campeón) en vivo (2000 torneos por ronda en el Web Worker de motor2/).
//  · Con --capturas guarda PNG a deviceScaleFactor 2 con nombres mf_*.png.
//
// Playwright no es dependencia del juego: se usa el que tenga instalado la máquina.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iCap = process.argv.indexOf("--capturas");
const CAPTURAS = iCap > 0 ? path.resolve(process.argv[iCap + 1]) : null;
if (CAPTURAS) fs.mkdirSync(CAPTURAS, { recursive: true });

/* — servidor estático propio — */
const TIPOS = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
};
const servidor = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split("?")[0]);
  const archivo = path.join(RAIZ, rel.endsWith("/") ? rel + "index.html" : rel);
  if (!archivo.startsWith(RAIZ) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) {
    res.writeHead(404); res.end("no existe"); return;
  }
  res.writeHead(200, { "content-type": TIPOS[path.extname(archivo).toLowerCase()] || "application/octet-stream" });
  fs.createReadStream(archivo).pipe(res);
});
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
const URL_JUEGO = `http://127.0.0.1:${servidor.address().port}/index.html`;

/* — registro de fallos — */
const errores = [];
const fallos = [];
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s]`, ...a);
function afirmar(cond, msg) {
  if (!cond) { fallos.push(msg); log("✘", msg); } else log("✔", msg);
}

const navegador = await chromium.launch();
const contexto = await navegador.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
const page = await contexto.newPage();
page.on("console", (m) => { if (m.type() === "error") errores.push(`consola: ${m.text()}`); });
page.on("pageerror", (e) => errores.push(`excepción: ${e.message}`));
page.on("response", (r) => { if (r.status() >= 400) errores.push(`HTTP ${r.status()}: ${r.url()}`); });

const capturas = [];
async function captura(nombre, opciones = {}) {
  if (!CAPTURAS) return;
  const ruta = path.join(CAPTURAS, `mf_${nombre}.png`);
  // que un aviso (toast) pasajero no tape la captura
  if (nombre !== "ERROR") {
    await page.waitForFunction(() => !document.querySelector("#toast")?.classList.contains("visible"),
      null, { timeout: 8000 }).catch(() => {});
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: ruta, ...opciones });
  capturas.push(ruta);
  log("📸", path.basename(ruta));
}
const evaluar = (fn, arg) => page.evaluate(fn, arg);
const esperar = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout });

async function irAlSelector() {
  await page.click(".nav-btn-juego");
  await page.waitForSelector("#pantalla-juego.activa");
  await page.waitForSelector("#fase-start.activa");
  await page.click("#btn-start");
  await page.waitForSelector("#fase-selector.activa");
}
async function esperarPrediccion() {
  await page.waitForSelector("#panel-prediccion:not(.oculto)", { timeout: 30000 });
  await page.waitForTimeout(300);
}
async function llenarIniciales(letras = "MFT") {
  await page.waitForSelector("#panel-iniciales.activa", { timeout: 10000 });
  for (const l of letras) await page.keyboard.press(`Key${l}`);
  await page.keyboard.press("Enter");
  // el panel sin .activa queda oculto: se espera la clase, no la visibilidad
  await page.waitForFunction(() => !document.querySelector("#panel-iniciales").classList.contains("activa"));
}
// juega una ronda ya en predicción: elige el lado de Perú si está (la leyenda gana) o A
async function jugarRonda() {
  const lado = await evaluar(() => (Juego.esLeyenda ? Juego.ladoLeyenda : 0));
  await page.click(lado === 0 ? "#carta-a" : "#carta-b");
  await page.waitForSelector("#fase-resultado.activa", { timeout: 120000 });
  await page.waitForTimeout(300);
}
// sigue la escalera hasta que termina (GAME OVER, victoria total o retirada) y vuelve al START
async function terminarEscalera() {
  for (let i = 0; i < 4; i++) {
    if (await evaluar(() => document.querySelector("#panel-iniciales").classList.contains("activa"))) await llenarIniciales();
    const texto = await page.textContent("#btn-continuar");
    await page.click("#btn-continuar");
    if (/VOLVER AL START/.test(texto)) { await page.waitForSelector("#fase-start.activa"); return texto; }
    await esperarPrediccion();
    await jugarRonda();
  }
  throw new Error("la escalera no terminó en 3 rondas");
}
async function esperarTorneoQuieto() {
  await esperar(() => window.__estadoTorneo().pidiendo === 0, null, 60000);
  await page.waitForTimeout(250);
}
async function torneoHastaElFinal() {
  await evaluar(() => { window.__torneoTurbo = true; });
  await page.click("#t-auto");
  await esperar(() => window.__estadoTorneo().terminado, null, 240000);
  await page.waitForSelector("#panel-campeon:not(.oculto)", { timeout: 15000 });
  await page.waitForTimeout(1200); // confeti en el aire
  return evaluar(() => window.__estadoTorneo());
}

try {
  await page.goto(URL_JUEGO);
  await esperar(() => window.__mfListo === true, null, 30000);
  log("juego cargado (Motor2 listo)");

  /* ── 1. extras globales: música, Konami, modo demo ───────────────── */
  const musica = await evaluar(() => Sonido.estadoMusica());
  afirmar(musica && typeof musica === "object", "Sonido.estadoMusica() responde");
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "KeyB", "KeyA"];
  for (const k of KONAMI) await page.keyboard.press(k);
  afirmar(await evaluar(() => Juego.modoGigante === true), "Konami activa el modo gigante");
  for (const k of KONAMI) await page.keyboard.press(k);
  afirmar(await evaluar(() => Juego.modoGigante === false), "Konami otra vez lo desactiva");
  await evaluar(() => { window.__demoMs = 1200; programarDemo(); });
  await page.waitForSelector("#banner-demo:not(.oculto)", { timeout: 15000 });
  await page.waitForTimeout(1800);
  afirmar(await evaluar(() => Demo.activo && Juego.demo), "el modo demo arranca solo tras la inactividad");
  await page.keyboard.press("Shift");
  await esperar(() => !Demo.activo, null, 5000);
  afirmar(true, "una tecla corta el modo demo");
  await evaluar(() => { window.__demoMs = 10 * 60 * 1000; programarDemo(); }); // que no vuelva durante la prueba

  /* ── 2. Modo FIFA (pantalla secreta) ─────────────────────────────── */
  await page.click('.nav-btn[data-pantalla="inicio"]');
  await page.waitForSelector("#pantalla-inicio.activa");
  await evaluar(() => document.querySelector("#btn-modo-fifa").click());
  await page.waitForSelector("#pantalla-fifa.activa");
  for (let r = 0; r < 5; r++) {
    await page.click("#fifa-siguiente");
    await page.waitForTimeout(150);
    await esperar(() => !Fifa.anim, null, 20000);
  }
  afirmar(await evaluar(() => !!Fifa.campeon), "Modo FIFA: 5 rondas hasta el campeón");
  await page.click("#fifa-salir");
  await page.waitForSelector("#pantalla-inicio.activa");
  // el aviso del campeón dura 4,6 s: que no salga en las capturas siguientes
  await page.waitForFunction(() => !document.querySelector("#toast")?.classList.contains("visible"), null, { timeout: 10000 });

  /* ── 3. APUESTA · CHAMPIONS ─────────────────────────────────────── */
  await irAlSelector();
  await captura("selector");
  await page.click('[data-comp="champions"]');
  await page.waitForSelector("#selector-paso-modo:not(.oculto)");
  await captura("selector_modo");
  await evaluar(() => { window.__peruTest = true; }); // en la Champions NO debe aparecer Perú
  await page.click('[data-modo="apuesta"]');
  await esperarPrediccion();
  const duelo = await evaluar(() => ({ a: Juego.equipoA, b: Juego.equipoB, leyenda: Juego.esLeyenda, chip: document.querySelector("#comp-chip").textContent }));
  afirmar(!duelo.leyenda && duelo.a.code !== "PER" && duelo.b.code !== "PER", "Champions: sin Perú aunque __peruTest esté activo");
  afirmar(duelo.a.tipo === "club" && duelo.b.tipo === "club", `Champions: las ruletas eligen clubes (${duelo.a.code} vs ${duelo.b.code})`);
  afirmar(/CHAMPIONS/.test(duelo.chip), "chip de competición visible sobre las ruletas");
  await evaluar(() => { window.__peruTest = false; });
  await captura("apuesta");
  await page.click("#btn-perfiles");
  await page.waitForSelector("#panel-perfiles.activa");
  afirmar(await evaluar(() => /ELO/.test(document.querySelector("#panel-perfiles").textContent)), "perfiles de juego con Elo y λ de Motor2");
  await page.click("#perfiles-cerrar");
  // pelea a velocidad normal para la captura, con combo y remate forzados
  await evaluar(() => { window.__comboTest = "energia"; window.__fatalityTest = 1; window.__velocidadCombate = 1; });
  await page.click("#carta-a");
  await page.waitForTimeout(5200);
  await captura("pelea");
  await evaluar(() => { window.__velocidadCombate = 14; });
  await page.waitForSelector("#fase-resultado.activa", { timeout: 120000 });
  await evaluar(() => { delete window.__comboTest; delete window.__fatalityTest; });
  const res1 = await evaluar(() => ({ m: Juego.resultado.marcador, g: Juego.resultado.ganador.nombre, ga: Juego.resultado.golesA, gb: Juego.resultado.golesB }));
  afirmar(res1.ga <= 9 && res1.gb <= 9, `Champions: marcador razonable de Motor2 (${res1.m}, gana ${res1.g})`);
  await page.click("#btn-matematica");
  await page.waitForSelector("#panel-matematica.activa");
  afirmar(await evaluar(() => /CUOTAS/.test(document.querySelector("#mate-contenido").textContent)), "panel de la matemática con probabilidades y cuotas de Motor2");
  await page.click("#btn-mate-cerrar");
  await page.click("#btn-cromo");
  await page.waitForSelector("#panel-cromo.activa", { timeout: 10000 });
  afirmar(await evaluar(() => document.querySelector("#cromo-img").src.startsWith("data:image/png")), "cromo descargable generado");
  await page.click("#cromo-cerrar");
  const finChampions = await terminarEscalera();
  afirmar(true, `Apuesta Champions jugada hasta el final (${finChampions.trim()})`);

  /* ── 4. APUESTA · MUNDIAL con el easter egg de Perú → retirada → iniciales ─ */
  await page.click("#btn-start");
  await page.waitForSelector("#fase-selector.activa");
  await page.click('[data-comp="mundial"]');
  await page.waitForSelector("#selector-paso-modo:not(.oculto)");
  await evaluar(() => { window.__peruTest = true; window.__velocidadCombate = 14; });
  await page.click('[data-modo="apuesta"]');
  await esperarPrediccion();
  const dueloM = await evaluar(() => ({ a: Juego.equipoA.code, b: Juego.equipoB.code, leyenda: Juego.esLeyenda, tipo: Juego.equipoA.tipo }));
  afirmar(dueloM.leyenda && (dueloM.a === "PER" || dueloM.b === "PER"), `Mundial: aparece Perú con __peruTest (${dueloM.a} vs ${dueloM.b})`);
  await evaluar(() => { window.__peruTest = false; });
  await jugarRonda();
  afirmar(await evaluar(() => /ACERTASTE/.test(document.querySelector("#res-titulo").textContent)), "la leyenda inca gana y la predicción acierta");
  await page.click("#btn-matematica");
  await page.waitForSelector("#panel-matematica.activa");
  await page.click("#btn-mate-cerrar");
  await page.click("#btn-retirarse");
  await llenarIniciales("MFT");
  const finMundial = await terminarEscalera();
  afirmar(/START/.test(finMundial), "Apuesta Mundial jugada hasta el final (retirada con bote)");
  afirmar(await evaluar(() => /MFT/.test(document.querySelector("#tabla-campeones").textContent)), "las iniciales entran al TOP DEL DÍA");

  /* ── 5. TORNEO · CHAMPIONS desde hoy ───────────────────────────── */
  await page.click("#btn-start");
  await page.waitForSelector("#fase-selector.activa");
  await page.click('[data-comp="champions"]');
  await page.waitForSelector("#selector-paso-modo:not(.oculto)");
  await page.click("#btn-torneo-hoy");
  await page.waitForSelector("#pantalla-torneo.activa");
  await esperarTorneoQuieto();
  let et = await evaluar(() => window.__estadoTorneo());
  afirmar(et.hechas > 0 && et.reales === et.hechas, `Champions desde hoy: ${et.reales} jornadas reales cargadas solas`);
  const zonas = await evaluar(() => ["octavos", "playoff", "eliminado"].map(z => document.querySelectorAll(`#t-tabla .t-fila.z-${z}`).length));
  afirmar(zonas.join() === "8,16,12", `tabla de 36 con zonas 1-8 / 9-24 / 25-36 (${zonas.join("/")})`);
  const antes = await evaluar(() => Torneo.estado.tabla.map(f => `${f.id}:${f.pj}:${f.pts}`).join());
  const pcAntes = await evaluar(() => JSON.stringify(ultimaProbabilidad()));
  await page.click("#t-siguiente");
  await esperarTorneoQuieto();
  await page.waitForTimeout(900); // las filas terminan de deslizarse
  const despues = await evaluar(() => Torneo.estado.tabla.map(f => `${f.id}:${f.pj}:${f.pts}`).join());
  const pcDespues = await evaluar(() => JSON.stringify(ultimaProbabilidad()));
  afirmar(antes !== despues && pcAntes !== pcDespues, "tras SIGUIENTE cambian la tabla y la P(campeón)");
  const flechas = await evaluar(() => document.querySelectorAll("#t-tabla .tf-flecha.sube, #t-tabla .tf-flecha.baja").length);
  afirmar(flechas > 0, `la tabla marca subidas y bajadas (${flechas} flechas)`);
  await captura("tabla_liga");
  // panel de equipo desde el top 10
  await page.click("#t-top .t-top-fila");
  await page.waitForSelector("#panel-equipo:not(.oculto)");
  const pe = await evaluar(() => ({ txt: document.querySelector("#pe-datos").textContent, pc: document.querySelector("#pe-pc").textContent }));
  afirmar(/ELO/.test(pe.txt) && /λ ATAQUE/.test(pe.txt) && /RACHA/.test(pe.txt) && /%/.test(pe.pc), `panel de equipo con Elo, λ, racha y P(campeón) ${pe.pc}`);
  await captura("panel_equipo");
  await page.click("#pe-cerrar");
  // un partido minuto a minuto y luego en pelea (si hay un empate, mejor: prueba el "¡EMPATE!")
  const iEmpate = await evaluar(() => {
    const h = Torneo.estado.historial.at(-1);
    return Math.max(0, h.partidos.findIndex(p => p.gl === p.gv));
  });
  await page.click(`#t-partidos .t-partido[data-i="${iEmpate}"]`);
  await page.waitForSelector("#panel-partido.activa");
  await page.waitForTimeout(1600);
  await captura("partido");
  const esEmpate = await evaluar(() => Fifa.panel.res.ganadorIdx == null);
  await page.click("#partido-pelea");
  await page.waitForSelector("#fase-resultado.activa.exhibicion, #fase-resultado.exhibicion.activa", { timeout: 120000 });
  const titulo = await page.textContent("#res-titulo");
  afirmar(esEmpate ? /EMPATE/.test(titulo) : /GANA/.test(titulo), `"ver en pelea" respeta el resultado del torneo (${titulo.trim()})`);
  await captura("exhibicion");
  await page.click("#btn-continuar");
  await page.waitForSelector("#pantalla-torneo.activa");
  afirmar(await evaluar(() => window.__estadoTorneo().hechas) === et.hechas + 1, "VOLVER AL TORNEO conserva el torneo en curso");
  et = await torneoHastaElFinal();
  afirmar(et.terminado && !!et.campeon, `Torneo Champions hasta la final: campeón ${et.campeon}`);
  const coherente = await evaluar(() => {
    const f = Torneo.estado.cuadro.final[0];
    const ult = Torneo.curva.at(-1).p;
    return f.ganador === Torneo.estado.campeon && ult[Torneo.estado.campeon] === 1 && Torneo.curva.length === Torneo.rondas.length + 1;
  });
  afirmar(coherente, "campeón = ganador de la final y curva de P(campeón) completa");
  await captura("celebracion");
  await page.click("#pc-cuadro");
  await page.waitForSelector("#panel-campeon.oculto", { state: "attached" });
  await captura("cuadro");

  /* ── 6. TORNEO · MUNDIAL desde cero (+ semilla reproducible) ───── */
  await page.click("#t-salir");
  await page.waitForSelector("#pantalla-juego.activa");
  await page.waitForSelector("#fase-start.activa");
  await page.click("#btn-start");
  await page.waitForSelector("#fase-selector.activa");
  await page.click('[data-comp="mundial"]');
  await page.waitForSelector("#selector-paso-modo:not(.oculto)");
  await page.click("#btn-torneo-cero");
  await page.waitForSelector("#pantalla-torneo.activa");
  await esperarTorneoQuieto();
  await page.keyboard.press("Space"); // ESPACIO = siguiente ronda
  await esperarTorneoQuieto();
  await page.click("#t-siguiente");
  await esperarTorneoQuieto();
  const grupos = await evaluar(() => ({ g: document.querySelectorAll(".t-grupo").length, t: document.querySelectorAll("#t-terceros .t-gfila").length, h: window.__estadoTorneo().hechas }));
  afirmar(grupos.g === 12 && grupos.t === 12 && grupos.h === 2, "Mundial: 12 grupos y ranking de terceros tras 2 fechas");
  await captura("grupos_mundial", { fullPage: true });
  et = await torneoHastaElFinal();
  afirmar(et.terminado && !!et.campeon, `Torneo Mundial desde cero hasta la final: campeón ${et.campeon}`);
  await page.click("#pc-cuadro");
  await captura("cuadro_mundial");
  // misma semilla = mismo torneo
  const campeones = [];
  for (let k = 0; k < 2; k++) {
    await page.click("#t-nueva"); // otra semilla al azar, para que escribir 4242 sea un cambio
    await esperarTorneoQuieto();
    await page.fill("#t-semilla", "4242");
    await page.press("#t-semilla", "Enter");
    await esperarTorneoQuieto();
    const e = await torneoHastaElFinal();
    campeones.push(e.campeon);
    await page.click("#pc-cuadro");
  }
  afirmar(campeones[0] === campeones[1], `semilla 4242 dos veces → mismo campeón (${campeones.join(" = ")})`);

  /* ── 7. TORNEO · MUNDIAL REAL (los 104 partidos reales) ─────────── */
  await page.click("#t-salir");
  await page.waitForSelector("#fase-start.activa");
  await page.click("#btn-start");
  await page.waitForSelector("#fase-selector.activa");
  await page.click('[data-comp="mundial"]');
  await page.waitForSelector("#selector-paso-modo:not(.oculto)");
  await page.click("#btn-torneo-hoy");
  await page.waitForSelector("#pantalla-torneo.activa");
  await esperarTorneoQuieto();
  et = await torneoHastaElFinal();
  const real = await evaluar(() => {
    const f = PARAMS.mundial.torneo.partidos.find(p => p.fase === "final");
    const gl = f.gl120 != null ? f.gl120 : f.gl, gv = f.gv120 != null ? f.gv120 : f.gv;
    return gl > gv ? f.local : gl < gv ? f.visita : (f.pen_l > f.pen_v ? f.local : f.visita);
  });
  afirmar(et.reales === et.total && et.campeon === real, `Mundial real: ${et.reales}/${et.total} rondas reales y campeón real (${et.campeon})`);
  await page.click("#pc-salir");
  await page.waitForSelector("#fase-start.activa");

  /* ── 8. tiempos del Montecarlo en el Web Worker ─────────────────── */
  const mc = await evaluar(() => window.__mfMetricas.montecarlo);
  afirmar(mc.length > 0 && mc.every(m => m.worker), `P(campeón): ${mc.length} cálculos de 2000 torneos, todos en el Web Worker`);
  for (const comp of ["UCL", "MUNDIAL"]) {
    const ms = mc.filter(m => m.competicion === comp).map(m => m.ms).sort((a, b) => a - b);
    if (!ms.length) continue;
    const med = ms[Math.floor(ms.length / 2)], max = ms.at(-1), lentos = ms.filter(v => v > 300).length;
    log(`⏱ ${comp}: ${ms.length} rondas · mediana ${med} ms · máx ${max} ms · >300 ms: ${lentos}`);
    afirmar(med < 300, `${comp}: mediana del Montecarlo por ronda < 300 ms (${med} ms)`);
  }
} catch (e) {
  fallos.push(`la prueba se interrumpió: ${e.message.split("\n")[0]}`);
  log("✘", e.stack);
  await captura("ERROR").catch(() => {});
} finally {
  await navegador.close();
  servidor.close();
}

console.log("\n──────── RESUMEN ────────");
if (capturas.length) console.log(`capturas (${capturas.length}): ${capturas.map(c => path.basename(c)).join(", ")}`);
if (errores.length) console.log(`errores de la página (${errores.length}):\n  ${errores.join("\n  ")}`);
if (fallos.length) console.log(`comprobaciones fallidas (${fallos.length}):\n  ${fallos.join("\n  ")}`);
const ok = !errores.length && !fallos.length;
console.log(ok ? "✔ TODO OK" : "✘ FALLÓ");
process.exit(ok ? 0 : 1);

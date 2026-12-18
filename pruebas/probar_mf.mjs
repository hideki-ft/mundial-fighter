// pruebas/probar_mf.mjs — prueba de punta a punta de Mundial Fighter con Playwright.
//
// Uso:  node pruebas/probar_mf.mjs [--capturas <carpeta>]
//
//  · Levanta su propio servidor estático (sin dependencias) sobre la raíz del repo.
//  · Pasada 1 (animaciones normales, capturas):
//      extras (sonido procedural, Konami, Modo FIFA, modo demo con ruletas),
//      Apuesta Champions con la rejilla hasta que termina la escalera,
//      Apuesta Mundial con la leyenda de Perú, retirada, iniciales y TOP DEL DÍA,
//      Admin Mundial con sorteo MANUAL (arrastrar y clic) hasta el campeón y las estadísticas,
//      Admin Champions con sorteo AUTOMÁTICO hasta el campeón y las estadísticas,
//      ACTUALIZAR DATOS con respuestas simuladas (la API no se llama de verdad).
//  · Pasada 2 (prefers-reduced-motion, sin capturas): Admin Mundial con sorteo AUTOMÁTICO y
//    Admin Champions con bombos MANUALES, las dos hasta el campeón.
//  · Falla ante cualquier error de consola, excepción, respuesta HTTP ≥ 400, pedido a un host
//    externo no simulado o comprobación que no se cumpla.
//  · Con --capturas guarda PNG del escenario (deviceScaleFactor 2) con nombres mf_*.png.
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
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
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
const ORIGEN = `http://127.0.0.1:${servidor.address().port}`;

/* — registro de fallos — */
const errores = [];
const fallos = [];
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s]`, ...a);
function afirmar(cond, msg) {
  if (!cond) { fallos.push(msg); log("✘", msg); } else log("✔", msg);
}

const CLAVE = "clave-de-prueba-123";
const EXTERNO = /^https?:\/\/(?!127\.0\.0\.1[:/])/;
const navegador = await chromium.launch();
let page; // página de la pasada en curso
const consola = [];

async function nuevaPagina(opciones) {
  const ctx = await navegador.newContext({ viewport: { width: 1366, height: 900 }, ...opciones });
  const p = await ctx.newPage();
  p.on("console", (m) => { consola.push(m.text()); if (m.type() === "error") errores.push(`consola: ${m.text()}`); });
  p.on("pageerror", (e) => errores.push(`excepción: ${e.message}`));
  p.on("response", (r) => { if (r.status() >= 400) errores.push(`HTTP ${r.status()}: ${r.url()}`); });
  p.on("request", (r) => {
    if (/\.(mp3|ogg|wav|m4a|flac)(\?|$)/i.test(r.url())) errores.push(`audio externo pedido: ${r.url()}`);
  });
  // ningún host externo sin simular: el juego funciona con los datos del repo
  await p.route(EXTERNO, (r) => { errores.push(`pedido externo no simulado: ${r.request().url()}`); r.abort(); });
  await p.goto(`${ORIGEN}/index.html`);
  await p.waitForFunction(() => window.__mfListo === true, null, { timeout: 30000 });
  return p;
}

const capturas = [];
async function captura(nombre) {
  if (!CAPTURAS) return;
  const ruta = path.join(CAPTURAS, `mf_${nombre}.png`);
  await page.waitForFunction(() => !document.querySelector("#toast")?.classList.contains("visible"),
    null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(200);
  await page.locator("#escenario").screenshot({ path: ruta });
  capturas.push(ruta);
  log("📸", path.basename(ruta));
}
const evaluar = (fn, arg) => page.evaluate(fn, arg);
const esperar = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout });
const fase = (f) => esperar((x) => Juego.fase === x, f, 120000);
const quieto = () => esperar(() => !Admin.corre, null, 60000);
const accion = (txt) => page.locator("#adm-acciones button", { hasText: new RegExp(`^${txt}$`) }).click();
const llave = (txt) => page.locator("#llv-botones button", { hasText: new RegExp(`^${txt}$`) }).click();
const hayLlave = (txt) => evaluar((t) => [...document.querySelectorAll("#llv-botones button")].some((b) => b.textContent === t), txt);
const panelActivo = (sel) => evaluar((s) => document.querySelector(s).classList.contains("activa"), sel);

async function irAlJuego() {
  await page.click(".nav-btn-juego");
  await page.waitForSelector("#pantalla-juego.activa");
  await fase("start");
}
async function elegirComp(comp) {
  await page.click(`#btn-${comp}`);
  await fase("seleccion");
  await page.waitForTimeout(400); // transición pixelada
}
async function volverAInicio() {
  await page.click("#adm-salir");
  await fase("seleccion");
  await page.click("#sel-inicio");
  await fase("start");
}
// índices de la rejilla: el de más Elo (1P) y el de menos (2P)
const extremos = () => evaluar(() => {
  const e = SELECCIONES.map((x, i) => [x.elo, i]).sort((a, b) => b[0] - a[0]);
  return [e[0][1], e.at(-1)[1]];
});
async function elegirEnRejilla(i1, i2) {
  await page.click(`#sel-rejilla .sel-casilla >> nth=${i1}`);
  await page.click(`#sel-rejilla .sel-casilla >> nth=${i2}`);
  await page.mouse.move(5, 5);
  const sel = await evaluar(() => [Sel.p1, Sel.p2]);
  afirmar(sel[0] === i1 && sel[1] === i2, `rejilla: quedan elegidos 1P y 2P (${sel.join(" vs ")})`);
}
async function llenarIniciales(letras) {
  await page.waitForSelector("#panel-iniciales.activa", { timeout: 10000 });
  for (const l of letras) await page.keyboard.press(`Key${l}`);
  await page.keyboard.press("Enter");
  await esperar(() => !document.querySelector("#panel-iniciales").classList.contains("activa"));
}

try {
  /* ════════════════ PASADA 1: animaciones normales y capturas ════════════════ */
  page = await nuevaPagina({ deviceScaleFactor: 2 });
  log("juego cargado (Motor2 listo)");

  /* ── 1. sonido procedural, Konami, Modo FIFA ───────────────────────── */
  const audio = await evaluar(() => ({
    estado: Sonido.estadoMusica(), etiquetas: document.querySelectorAll("audio, video").length,
    pie: document.querySelector("#pie").textContent,
  }));
  afirmar(audio.estado && "chiptune" in audio.estado && audio.etiquetas === 0,
    "audio: Sonido.estadoMusica() responde y no hay <audio>/<video> en la página");
  afirmar(/procedural/i.test(audio.pie) && !/capcom|street fighter/i.test(audio.pie), "pie: audio 100 % procedural, sin créditos de terceros");
  await page.click("#btn-mute");
  const mute = await evaluar(() => Sonido.estadoMusica().muteado);
  await page.click("#btn-mute");
  afirmar(mute === true && (await evaluar(() => Sonido.estadoMusica().muteado)) === false, "el botón de sonido silencia y reactiva");
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "KeyB", "KeyA"];
  for (const k of KONAMI) await page.keyboard.press(k);
  afirmar(await evaluar(() => Juego.modoGigante === true), "Konami activa el modo gigante");
  for (const k of KONAMI) await page.keyboard.press(k);
  afirmar(await evaluar(() => Juego.modoGigante === false), "Konami otra vez lo desactiva");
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
  await page.waitForFunction(() => !document.querySelector("#toast")?.classList.contains("visible"), null, { timeout: 10000 });

  /* ── 2. modo demo: arranca solo, usa las ruletas y una tecla lo corta ── */
  await irAlJuego();
  await captura("inicio");
  await evaluar(() => { window.__demoMs = 1200; window.__velocidadCombate = 1; programarDemo(); });
  await page.waitForSelector("#banner-demo:not(.oculto)", { timeout: 15000 });
  await page.waitForTimeout(2600);
  const demo = await evaluar(() => ({ activo: Demo.activo && Juego.demo, fase: Juego.fase }));
  afirmar(demo.activo && ["ruletas", "prediccion", "combate"].includes(demo.fase), `el modo demo arranca solo y juega con las ruletas (${demo.fase})`);
  await captura("demo_ruletas");
  await page.keyboard.press("Shift");
  await esperar(() => !Demo.activo, null, 5000);
  afirmar(await evaluar(() => Juego.fase === "start"), "una tecla corta el modo demo y vuelve a INICIO");
  await evaluar(() => { window.__demoMs = 30 * 60 * 1000; programarDemo(); }); // que no vuelva durante la prueba

  /* ── 3. APUESTA · CHAMPIONS con la rejilla, hasta el final de la escalera ── */
  await elegirComp("champions");
  const rejC = await evaluar(() => ({
    n: document.querySelectorAll("#sel-rejilla .sel-casilla").length,
    peru: SELECCIONES.some((e) => e.code === "PER"), clubes: SELECCIONES.every((e) => e.tipo === "club"),
  }));
  afirmar(rejC.n === 36 && !rejC.peru && rejC.clubes, "Champions: rejilla de 36 clubes, sin Perú");
  await page.hover("#sel-rejilla .sel-casilla >> nth=3");
  await page.waitForTimeout(250);
  const ficha = await evaluar(() => ({
    elo: document.querySelector("#ficha-elo").textContent, atq: document.querySelector("#ficha-atq").textContent,
    def: document.querySelector("#ficha-def").textContent, forma: document.querySelector("#ficha-forma").children.length,
    nombre: document.querySelector("#sel-nombre").textContent, eloDato: SELECCIONES[3].elo,
  }));
  afirmar(+ficha.elo === ficha.eloDato && /\d/.test(ficha.atq) && /\d/.test(ficha.def) && ficha.forma === 5,
    `ficha al pasar el mouse: ${ficha.nombre.trim()} · Elo ${ficha.elo} · ataque ${ficha.atq} · defensa ${ficha.def} · forma (5)`);
  await captura("seleccion_champions");
  await page.mouse.move(5, 5);
  await evaluar(() => { window.__peruTest = true; }); // en la Champions no debe irrumpir Perú
  let [fuerte, debil] = await extremos();
  let finC = "";
  for (let ronda = 1; ronda <= 3; ronda++) {
    await elegirEnRejilla(fuerte, debil);
    await evaluar((r) => { window.__velocidadCombate = r === 1 ? 1 : 14; }, ronda);
    await page.click("#sel-play");
    if (ronda === 1) {
      await fase("combate");
      afirmar(await evaluar(() => !Juego.esLeyenda && Juego.equipoA.tipo === "club"), "Champions: PLAY va directo al combate, sin Perú");
      await page.waitForTimeout(2350); await captura("vs_champions");
      await page.waitForTimeout(5000); await captura("combate_champions");
      await evaluar(() => { window.__velocidadCombate = 14; window.__peruTest = false; });
    }
    await fase("resultado");
    await page.waitForTimeout(400);
    const r = await evaluar(() => ({ m: Juego.resultado.marcador, ga: Juego.resultado.golesA, gb: Juego.resultado.golesB, boton: document.querySelector("#btn-continuar").textContent }));
    afirmar(r.ga <= 9 && r.gb <= 9, `Champions ronda ${ronda}: ${r.m} → ${r.boton.trim()}`);
    if (ronda === 1) {
      await captura("resultado_champions");
      await page.click("#btn-matematica");
      await page.waitForSelector("#panel-matematica.activa");
      afirmar(await evaluar(() => document.querySelector("#mate-contenido").textContent.length > 50), "panel de la matemática con probabilidades de Motor2");
      await page.click("#btn-mate-cerrar");
      await page.click("#btn-cromo");
      await page.waitForSelector("#panel-cromo.activa", { timeout: 10000 });
      afirmar(await evaluar(() => document.querySelector("#cromo-img").src.startsWith("data:image/png")), "cromo descargable generado");
      await captura("cromo");
      await page.click("#cromo-cerrar");
    }
    if (await panelActivo("#panel-iniciales")) await llenarIniciales("UCL");
    finC = await page.textContent("#btn-continuar");
    await page.click("#btn-continuar");
    if (/START/.test(finC)) break;
    await fase("seleccion");
    await page.waitForTimeout(400);
    if (ronda === 1) await captura("seleccion_riesgo");
  }
  await fase("start");
  afirmar(/START/.test(finC), `Apuesta Champions jugada hasta el final de la escalera (${finC.trim()})`);

  /* ── 4. APUESTA · MUNDIAL: rejilla, leyenda de Perú, retirada, TOP DEL DÍA ── */
  await elegirComp("mundial");
  afirmar(await evaluar(() => document.querySelectorAll("#sel-rejilla .sel-casilla").length === 48), "Mundial: rejilla de 48 selecciones");
  [fuerte, debil] = await extremos();
  await page.hover(`#sel-rejilla .sel-casilla >> nth=${fuerte}`);
  await page.waitForTimeout(250);
  await captura("seleccion_mundial");
  await elegirEnRejilla(fuerte, debil);
  await evaluar(() => { window.__velocidadCombate = 1; });
  await page.click("#sel-play");
  await fase("combate");
  await page.waitForTimeout(2350); await captura("vs_mundial");
  await page.waitForTimeout(5000); await captura("combate_mundial");
  await evaluar(() => { window.__velocidadCombate = 14; });
  await fase("resultado");
  let boton = await page.textContent("#btn-continuar");
  log("Mundial ronda 1:", await evaluar(() => Juego.resultado.marcador), "→", boton.trim());
  await page.click("#btn-continuar");
  if (/START/.test(boton)) { await fase("start"); await elegirComp("mundial"); } else await fase("seleccion");
  // la leyenda: con __peruTest el PLAY trae a Perú y vuelven las cartas de predicción
  await evaluar(() => { window.__peruTest = true; });
  await elegirEnRejilla(fuerte, debil);
  await page.click("#sel-play");
  await page.waitForSelector("#panel-prediccion:not(.oculto)", { timeout: 30000 });
  await evaluar(() => { window.__peruTest = false; });
  const ley = await evaluar(() => ({ ley: Juego.esLeyenda, b: Juego.equipoB.code, lado: Juego.ladoLeyenda }));
  afirmar(ley.ley && ley.b === "PER", "Mundial: irrumpe la leyenda de Perú como rival de 1P");
  await page.waitForTimeout(400);
  await captura("leyenda_peru");
  await page.click("#btn-perfiles");
  await page.waitForSelector("#panel-perfiles.activa");
  afirmar(await evaluar(() => /ELO/i.test(document.querySelector("#perfiles-contenido").textContent)), "perfiles de la leyenda con Elo");
  await page.click("#perfiles-cerrar");
  await page.click(ley.lado === 1 ? "#carta-b" : "#carta-a");
  await fase("resultado");
  afirmar(await evaluar(() => /ACERTASTE|VICTORIA/.test(document.querySelector("#res-titulo").textContent)), "la leyenda inca gana y la predicción acierta");
  if (await page.isVisible("#btn-retirarse")) {
    await page.click("#btn-retirarse");
    await llenarIniciales("MFT");
  } else if (await panelActivo("#panel-iniciales")) {
    await llenarIniciales("MFT");
  }
  boton = await page.textContent("#btn-continuar");
  await page.click("#btn-continuar");
  await fase("start");
  afirmar(/START/.test(boton), `Apuesta Mundial jugada hasta el final (${boton.trim()})`);
  await page.click("#btn-record");
  await page.waitForSelector("#panel-top.activa");
  afirmar(await evaluar(() => /MFT/.test(document.querySelector("#tabla-campeones").textContent)), "las iniciales entran al TOP DEL DÍA");
  await captura("top_del_dia");
  await page.click("#top-cerrar");

  /* ── 5. ADMIN · MUNDIAL con sorteo MANUAL, hasta el campeón ─────────── */
  await elegirComp("mundial");
  await page.click("#sel-admin");
  await fase("admin");
  await page.waitForTimeout(500);
  await captura("admin_sorteo_mundial_vacio");
  await accion("MANUAL");
  // bombo por bombo, grupo A → L; anfitriones en A, B y D como en el sorteo real.
  // Los tres primeros se arrastran (HTML5 drag & drop); el resto, clic en la bandera y clic en el grupo.
  const destino = await evaluar(() => {
    const D = DATOS.mundial.equipos;
    return [1, 2, 3, 4].map((b) => {
      const lista = D.map((e, i) => [e, i]).filter(([e]) => e.bombo === b);
      if (b > 1) return lista.map(([, i]) => i);
      const host = (id) => lista.find(([e]) => e.id === id)[1];
      const resto = lista.filter(([e]) => !["mex", "can", "usa"].includes(e.id)).map(([, i]) => i);
      return [host("mex"), host("can"), resto[0], host("usa"), ...resto.slice(1)];
    });
  });
  let arrastres = 0;
  for (let b = 0; b < 4; b++) for (let g = 0; g < 12; g++) {
    const i = destino[b][g];
    if (arrastres < 3) {
      await page.locator(`.adm-bombo button[data-i="${i}"]`).dragTo(page.locator(`.adm-grupo[data-g="${g}"]`));
      arrastres++;
    } else {
      await page.click(`.adm-bombo button[data-i="${i}"]`);
      await page.click(`.adm-grupo[data-g="${g}"]`);
    }
    if (b === 1 && g === 5) await captura("admin_sorteo_mundial_manual");
  }
  const man = await evaluar(() => ({ n: Admin.grupos.flat().length, ok: Admin.grupos.every((g) => g.length === 4), modo: Admin.modo }));
  afirmar(man.n === 48 && man.ok && man.modo === "manual", "sorteo manual: 48 selecciones arrastradas o colocadas en 12 grupos de 4");
  await captura("admin_sorteo_mundial_completo");
  await accion("IR A GRUPOS");
  await page.waitForTimeout(500);
  for (let j = 1; j <= 3; j++) {
    await accion("SIMULAR JORNADA");
    if (j === 2) { await page.waitForTimeout(700); await captura("admin_grupos_animacion"); }
    await quieto();
    await page.waitForTimeout(300);
  }
  const filas = await evaluar(() => document.querySelectorAll(".adm-tg .fila").length);
  afirmar(filas === 48, `fase de grupos: 12 tablas de 4 (${filas} filas)`);
  await captura("admin_grupos_fin");
  await page.click('.adm-tg[data-l="A"] .fila >> nth=0');
  await page.waitForTimeout(300);
  afirmar(await panelActivo("#adm-panel"), "panel del equipo con su Elo ronda a ronda");
  await captura("admin_panel_equipo");
  await page.keyboard.press("Escape");
  await adminLlaves("mundial", true);

  /* ── 6. ADMIN · CHAMPIONS con sorteo AUTOMÁTICO, hasta el campeón ────── */
  await volverAInicio();
  await elegirComp("champions");
  await page.click("#sel-admin");
  await fase("admin");
  await page.waitForTimeout(400);
  await accion("SORTEO AUTOMÁTICO");
  await page.waitForTimeout(1200);
  await captura("admin_bombos_animacion");
  await esperar(() => !Admin.corre && Admin.n === 36);
  await captura("admin_bombos");
  await accion("VER RIVALES");
  await page.waitForTimeout(500);
  await captura("admin_rivales");
  await accion("REVELAR TODO");
  await esperar(() => Admin.vistos === 36);
  await validarRivales();
  await accion("IR A LA LIGA");
  await page.waitForTimeout(400);
  for (let j = 1; j <= 8; j++) {
    await accion("SIMULAR JORNADA");
    if (j === 5) { await page.waitForTimeout(500); await captura("admin_liga_animacion"); }
    await quieto();
    await page.waitForTimeout(200);
  }
  const liga = await evaluar(() => document.querySelectorAll(".adm-liga .fila").length);
  afirmar(liga === 36, `fase de liga: tabla de 36 (${liga})`);
  await captura("admin_liga_fin");
  await adminLlaves("champions", true);

  /* ── 7. ACTUALIZAR DATOS con API-Football simulada ───────────────── */
  await volverAInicio();
  await probarActualizarDatos();

  /* ════════════════ PASADA 2: movimiento reducido, los otros sorteos ════════════════ */
  await page.context().close();
  page = await nuevaPagina({ reducedMotion: "reduce" });
  log("pasada 2 (prefers-reduced-motion)");
  await evaluar(() => { window.__demoMs = 30 * 60 * 1000; programarDemo(); window.__velocidadCombate = 14; });
  await irAlJuego();

  // Mundial con sorteo AUTOMÁTICO: bombos, anfitriones y confederaciones
  await elegirComp("mundial");
  await page.click("#sel-admin");
  await fase("admin");
  await accion("SORTEO AUTOMÁTICO");
  await esperar(() => !Admin.corre && Admin.grupos.flat().length === 48);
  const reglas = await evaluar(() => {
    const D = DATOS.mundial.equipos, G = Admin.grupos, malos = [];
    G.forEach((g, k) => {
      if (g.map((i) => D[i].bombo).join() !== "1,2,3,4") malos.push(`grupo ${k}: bombos`);
      const c = {};
      g.forEach((i) => { c[D[i].confederacion] = (c[D[i].confederacion] || 0) + 1; });
      for (const [conf, n] of Object.entries(c)) if (conf === "UEFA" ? n > 2 : n > 1) malos.push(`grupo ${k}: ${conf}×${n}`);
      if (!c.UEFA) malos.push(`grupo ${k}: sin UEFA`);
    });
    const de = (id) => G.findIndex((g) => g.some((i) => D[i].id === id));
    if (de("mex") !== 0 || de("can") !== 1 || de("usa") !== 3) malos.push("anfitriones");
    return malos;
  });
  afirmar(!reglas.length, `sorteo automático del Mundial: bombos, anfitriones y confederaciones ${reglas.join("; ") || "OK"}`);
  await accion("IR A GRUPOS");
  for (let j = 1; j <= 3; j++) { await accion("SIMULAR JORNADA"); await quieto(); }
  await adminLlaves("mundial", false);

  // Champions con bombos MANUALES: dos cambios (uno arrastrando y otro con clic)
  await volverAInicio();
  await elegirComp("champions");
  await page.click("#sel-admin");
  await fase("admin");
  await accion("MANUAL");
  const antes = await evaluar(() => Admin.orden.slice());
  await page.locator('.adm-bombos .fila button[data-pos="0"]').dragTo(page.locator('.adm-bombos .fila button[data-pos="27"]'));
  await page.click('.adm-bombos .fila button[data-pos="4"]');
  await page.click('.adm-bombos .fila button[data-pos="13"]');
  const despues = await evaluar(() => Admin.orden.slice());
  afirmar(despues[0] === antes[27] && despues[27] === antes[0] && despues[4] === antes[13] && despues[13] === antes[4],
    "bombos manuales: un cambio arrastrando y otro con clic");
  await accion("VER RIVALES");
  await accion("REVELAR TODO");
  await esperar(() => Admin.vistos === 36);
  await validarRivales();
  await accion("IR A LA LIGA");
  for (let j = 1; j <= 8; j++) { await accion("SIMULAR JORNADA"); await quieto(); }
  await adminLlaves("champions", false);
} catch (e) {
  fallos.push(`la prueba se interrumpió: ${e.message.split("\n")[0]}`);
  log("✘", e.stack);
  if (CAPTURAS && page) await page.screenshot({ path: path.join(CAPTURAS, "mf_ERROR.png") }).catch(() => {});
} finally {
  await navegador.close();
  servidor.close();
}

/* — Champions: 8 rivales por club, 2 por bombo (casa y fuera), sin compatriotas — */
async function validarRivales() {
  const malos = await evaluar(() => {
    const D = DATOS.champions.equipos, P = Admin.partidosLiga, o = Admin.orden, malos = [];
    const bombo = (i) => Math.floor(o.indexOf(i) / 9);
    if (P.length !== 144) malos.push(`${P.length} partidos`);
    for (let t = 0; t < 36; t++) {
      const loc = P.filter(([a]) => a === t).map(([, b]) => b), vis = P.filter(([, b]) => b === t).map(([a]) => a);
      if (loc.map(bombo).sort().join() !== "0,1,2,3" || vis.map(bombo).sort().join() !== "0,1,2,3") malos.push(`${D[t].codigo}: bombos`);
      const todos = [...loc, ...vis], paises = {};
      if (new Set(todos).size !== 8) malos.push(`${D[t].codigo}: rival repetido`);
      todos.forEach((u) => { if (D[u].pais === D[t].pais) malos.push(`${D[t].codigo}-${D[u].codigo}`); paises[D[u].pais] = (paises[D[u].pais] || 0) + 1; });
      if (Object.values(paises).some((n) => n > 2)) malos.push(`${D[t].codigo}: >2 de un país`);
    }
    return malos;
  });
  afirmar(!malos.length, `calendario de 8 rivales: 2 por bombo, casa y fuera, sin compatriotas ${malos.slice(0, 4).join("; ") || "OK"}`);
}

/* — LLAVES → final como combate → celebración → CAMPEÓN → ESTADÍSTICAS — */
async function adminLlaves(comp, conCapturas) {
  const cap = (n) => (conCapturas ? captura(n) : null);
  await accion("IR A LLAVES");
  await quieto();
  await page.waitForTimeout(200);
  await cap(`admin_llaves_${comp}_inicio`);
  if (comp === "champions") {
    await llave("SIMULAR PLAYOFF"); await quieto();
    await cap("admin_llaves_champions_playoff");
    await llave("VER OCTAVOS"); await quieto();
  }
  let rondas = 0;
  while (await hayLlave("SIMULAR RONDA")) {
    await llave("SIMULAR RONDA");
    if (rondas === 1) { await page.waitForTimeout(900); await cap(`admin_llaves_${comp}_animacion`); }
    await quieto();
    await page.waitForTimeout(150);
    rondas++;
  }
  afirmar(rondas === (comp === "mundial" ? 4 : 3), `${comp}: llaves en un solo lienzo, ${rondas} rondas antes de la final`);
  await cap(`admin_llaves_${comp}_final`);
  await evaluar((v) => { window.__velocidadCombate = v; }, conCapturas ? 1 : 14);
  await llave("JUGAR FINAL");
  await fase("combate");
  if (conCapturas) {
    await page.waitForTimeout(5200); await cap(`admin_final_${comp}_combate`);
    await evaluar(() => { window.__velocidadCombate = 14; });
  }
  await esperar(() => Combate.celebrado, null, 120000);
  if (conCapturas) { await page.waitForTimeout(1500); await cap(`admin_final_${comp}_celebracion`); }
  await fase("resultado");
  const res = await evaluar(() => [document.querySelector("#res-titulo").textContent, document.querySelector("#res-marcador").textContent]);
  afirmar(/GANA/.test(res[0]), `${comp}: la final se juega como combate (${res.join(" · ")})`);
  await page.click("#btn-continuar");
  await fase("admin");
  await page.waitForTimeout(conCapturas ? 1200 : 100);
  await quieto();
  const campeon = await evaluar(() => Admin.inst.estado().campeon);
  afirmar(!!campeon, `${comp}: campeón ${campeon}`);
  await cap(`admin_llaves_${comp}_campeon`);
  await llave("VER CAMPEÓN");
  await page.waitForTimeout(conCapturas ? 1500 : 200);
  const cam = await evaluar(() => ({ h1: document.querySelector("#cam-h1").textContent, rec: document.querySelectorAll(".cam-recorrido li").length }));
  afirmar(cam.rec >= 5, `${comp}: página del campeón (${cam.h1}, ${cam.rec} pasos del recorrido)`);
  await cap(`admin_campeon_${comp}`);
  await accion("ESTADÍSTICAS");
  await page.waitForTimeout(300);
  const est = await evaluar(() => ({
    tabs: [...document.querySelectorAll(".est-tabs button")].filter((b) => !b.disabled).length,
    lista: document.querySelectorAll("#est-lista button").length, ficha: document.querySelector("#est-ficha").textContent,
  }));
  afirmar(est.tabs >= (comp === "mundial" ? 8 : 13) && est.lista > 0 && /goles esp/i.test(est.ficha) && /probabilidad previa/i.test(est.ficha),
    `${comp}: estadísticas por fase con marcador, goles esperados y probabilidad previa (${est.tabs} pestañas)`);
  await page.click(".est-tabs button >> nth=0");
  await page.click("#est-lista button >> nth=2");
  await page.waitForTimeout(200);
  await cap(`admin_estadisticas_${comp}`);
}

/* — ACTUALIZAR DATOS: API-Football y los params publicados, simulados — */
async function probarActualizarDatos() {
  const pedidos = [];
  const pendiente = await evaluar(() => {
    const corte = PARAMS.champions.fecha_corte;
    const p = CALENDARIO_UCL.partidos.find((x) => x.fase === "liga" && x.estado !== "jugado");
    const n = (id) => EQUIPOS.champions.find((e) => e.id === id);
    return { id: p.id, local: p.local, visita: p.visita, nl: n(p.local).nombre, nv: n(p.visita).nombre,
      fecha: (p.fecha && p.fecha > corte ? p.fecha : "2027-01-20") + "T20:00:00Z", jornada: p.jornada || 7,
      elo: [n(p.local).elo, n(p.visita).elo] };
  });
  // respuesta sintética con el formato documentado de API-Football (TODO(verificar) con una real)
  const af = { get: "fixtures", errors: [], results: 1, response: [{
    fixture: { id: 1, date: pendiente.fecha, status: { short: "FT" } },
    league: { id: 2, round: `League Stage - ${pendiente.jornada}` },
    teams: { home: { id: 1, name: pendiente.nl }, away: { id: 2, name: pendiente.nv } },
    goals: { home: 2, away: 1 },
    score: { halftime: { home: 1, away: 0 }, fulltime: { home: 2, away: 1 }, extratime: { home: null, away: null }, penalty: { home: null, away: null } },
  }] };
  await page.unroute(EXTERNO);
  await page.route("https://v3.football.api-sports.io/**", (r) => {
    pedidos.push(r.request().headers()["x-apisports-key"]);
    const body = r.request().url().includes("league=2") ? af : { errors: [], response: [] };
    r.fulfill({ status: 200, body: JSON.stringify(body), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  });
  await page.route("https://raw.githubusercontent.com/**", (r) => {
    const f = path.join(RAIZ, "motor2", "datos", path.basename(new URL(r.request().url()).pathname));
    r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|v3\.football\.api-sports\.io\/|raw\.githubusercontent\.com\/)/, (r) => {
    errores.push(`pedido externo no simulado: ${r.request().url()}`); r.abort();
  });
  await page.click("#btn-actualizar");
  await page.waitForSelector("#modal-datos.activa");
  afirmar(await evaluar(() => /solo en esta sesión y no se guarda/i.test(document.querySelector("#modal-datos").textContent)),
    "ACTUALIZAR DATOS: aviso visible de que la clave no se guarda");
  await page.click("#md-ir");
  afirmar(/PEGA/.test(await page.textContent("#md-msg")) && !pedidos.length, "sin clave el modal la pide y no llama a la API");
  await page.selectOption("#md-prov", "api-football");
  await page.fill("#md-clave", CLAVE);
  await captura("actualizar_datos");
  await page.click("#md-ir");
  await esperar(() => document.querySelector("#md-ir").textContent === "ACTUALIZAR", null, 20000);
  const tras = await evaluar((pd) => {
    const n = (id) => EQUIPOS.champions.find((e) => e.id === id);
    const p = CALENDARIO_UCL.partidos.find((x) => x.id === pd.id);
    return { msg: document.querySelector("#md-msg").textContent, vacio: document.querySelector("#md-clave").value === "",
      elo: [n(pd.local).elo, n(pd.visita).elo], p: p && [p.estado, p.gl, p.gv] };
  }, pendiente);
  afirmar(/1 PARTIDO NUEVO/.test(tras.msg) && tras.p?.join() === "jugado,2,1" && tras.elo[0] > pendiente.elo[0] && tras.elo[1] < pendiente.elo[1] && tras.vacio,
    `API-Football (simulada): ${pendiente.nl} 2-1 ${pendiente.nv} entra al calendario y mueve el Elo (${pendiente.elo.join("/")} → ${tras.elo.join("/")}) · ${tras.msg}`);
  await captura("actualizar_datos_ok");
  await page.keyboard.press("Escape");
  const fuga = await evaluar((k) => JSON.stringify(localStorage).includes(k) || JSON.stringify(sessionStorage).includes(k)
    || document.documentElement.outerHTML.includes(k), CLAVE);
  afirmar(!fuga && !consola.some((t) => t.includes(CLAVE)) && pedidos.length >= 1 && pedidos.every((k) => k === CLAVE),
    `la clave solo viaja en la cabecera (${pedidos.length} pedidos): ni storage, ni DOM, ni consola`);
}

console.log("\n──────── RESUMEN ────────");
if (capturas.length) console.log(`capturas (${capturas.length}): ${capturas.map((c) => path.basename(c)).join(", ")}`);
if (errores.length) console.log(`errores de la página (${errores.length}):\n  ${errores.join("\n  ")}`);
if (fallos.length) console.log(`comprobaciones fallidas (${fallos.length}):\n  ${fallos.join("\n  ")}`);
const ok = !errores.length && !fallos.length;
console.log(ok ? "✔ TODO OK" : "✘ FALLÓ");
process.exit(ok ? 0 : 1);

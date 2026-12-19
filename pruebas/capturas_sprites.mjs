// Capturas, rendimiento y sonido de los sprites del kit de Claude Design (S7).
// Uso (desde la raíz de mundial-fighter):  node pruebas/capturas_sprites.mjs [--salida docs/figuras]
//
//  · Capturas (deviceScaleFactor 2) en <salida>/sprites_*.png:
//      rejilla Mundial y Champions, ficha con hover, VS y combate de dos equipos de colores parecidos
//      (Bayern–Liverpool: los dos rojos → el 2P viste el suplente; Argentina–Uruguay: los dos celestes)
//      y el campeón del Modo FIFA con los fuegos artificiales.
//  · Rendimiento: la rejilla (página fría, sin caché de sprites) debe quedar pintada en < 1 s; el combate,
//    a 60 fps (cuadros por segundo con requestAnimationFrame y costo de actualizar + dibujar cada cuadro).
//  · Sonido: el tema de combate avanza con el reloj de audio, el K.O. arcade y la fanfarria del campeón
//    del Mundial se programan sin errores, y no se pide ningún archivo de audio.
//  · Cero errores de consola y cero pedidos externos. Escribe <salida>/sprites_rendimiento.json.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iSal = process.argv.indexOf("--salida");
const SALIDA = path.resolve(RAIZ, iSal > 0 ? process.argv[iSal + 1] : "docs/figuras");
fs.mkdirSync(SALIDA, { recursive: true });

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

const errores = [], fallos = [], informe = {};
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s]`, ...a);
const afirmar = (cond, msg) => { if (!cond) { fallos.push(msg); log("✘", msg); } else log("✔", msg); };
const EXTERNO = /^https?:\/\/(?!127\.0\.0\.1[:/])/;

// el sonido arranca sin gesto del usuario solo para poder medirlo aquí
const navegador = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });

async function nuevaPagina(escala = 2) {
  const ctx = await navegador.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: escala });
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error") errores.push(`consola: ${m.text()}`); });
  p.on("pageerror", (e) => errores.push(`excepción: ${e.message}`));
  p.on("response", (r) => { if (r.status() >= 400) errores.push(`HTTP ${r.status()}: ${r.url()}`); });
  p.on("request", (r) => { if (/\.(mp3|ogg|wav|m4a|flac)(\?|$)/i.test(r.url())) errores.push(`audio externo pedido: ${r.url()}`); });
  await p.route(EXTERNO, (r) => { errores.push(`pedido externo: ${r.request().url()}`); r.abort(); });
  await p.goto(`${ORIGEN}/index.html`);
  await p.waitForFunction(() => window.__mfListo === true, null, { timeout: 30000 });
  return p;
}
async function captura(p, nombre, selector = "#escenario") {
  await p.waitForFunction(() => !document.querySelector("#toast")?.classList.contains("visible"), null, { timeout: 8000 }).catch(() => {});
  const ruta = path.join(SALIDA, `sprites_${nombre}.png`);
  await p.locator(selector).screenshot({ path: ruta });
  log("📸", path.basename(ruta));
}
const fase = (p, f) => p.waitForFunction((x) => Juego.fase === x, f, { timeout: 120000 });
async function irAlJuego(p) {
  await p.click(".nav-btn-juego");
  await p.waitForSelector("#pantalla-juego.activa");
  await fase(p, "start");
  await p.waitForTimeout(500); // cortinilla pixel
}

// Tiempo desde el clic en la competición hasta la rejilla pintada (todas las casillas con su insignia).
async function medirRejilla(comp, n) {
  const p = await nuevaPagina(1);
  await irAlJuego(p);
  const ms = await p.evaluate(({ comp, n }) => new Promise((ok) => {
    const t = performance.now();
    document.querySelector(`#btn-${comp}`).click();
    const mirar = () => {
      const cvs = [...document.querySelectorAll("#sel-rejilla .sel-casilla canvas")];
      const listo = Juego.fase === "seleccion" && cvs.length === n && cvs.every((c) => c.width >= 48)
        && document.querySelector("#ficha-camiseta").width === 64 && getComputedStyle(document.querySelector("#fase-seleccion")).display !== "none";
      if (listo) ok(performance.now() - t); else requestAnimationFrame(mirar);
    };
    mirar();
  }), { comp, n });
  // costo puro de construir la rejilla y la ficha con la caché de sprites ya llena
  const caliente = await p.evaluate(() => {
    const t = performance.now();
    Sel.comp = null; mostrarSeleccion();
    return performance.now() - t;
  });
  await p.context().close();
  return { ms, caliente };
}

// Elige 1P y 2P por código en la rejilla de la competición en pantalla.
async function elegir(p, c1, c2) {
  const [i1, i2] = await p.evaluate(([a, b]) => [SELECCIONES.findIndex((e) => e.code === a), SELECCIONES.findIndex((e) => e.code === b)], [c1, c2]);
  await p.click(`#sel-rejilla .sel-casilla >> nth=${i1}`);
  await p.click(`#sel-rejilla .sel-casilla >> nth=${i2}`);
  await p.mouse.move(5, 5);
  return p.evaluate(() => [Sel.p1, Sel.p2].map((i) => SELECCIONES[i].code));
}

// Cuadros por segundo del combate y costo de actualizar + dibujar cada cuadro, durante ms milisegundos.
async function medirCombate(p, ms = 4000) {
  return p.evaluate((ms) => new Promise((ok) => {
    const costos = [];
    const act = window.actualizarCombate, dib = window.dibujarCombate;
    let tA = 0;
    window.actualizarCombate = function (...a) { tA = performance.now(); return act.apply(this, a); };
    window.dibujarCombate = function (...a) { const r = dib.apply(this, a); costos.push(performance.now() - tA); return r; };
    const deltas = [];
    let previo = performance.now();
    const ini = previo;
    const f = (t) => {
      deltas.push(t - previo); previo = t;
      if (t - ini < ms) requestAnimationFrame(f);
      else {
        window.actualizarCombate = act; window.dibujarCombate = dib;
        const orden = [...costos].sort((a, b) => a - b), q = (x) => orden[Math.min(orden.length - 1, Math.floor(x * orden.length))] || 0;
        ok({
          fps: (deltas.length - 1) * 1000 / (t - ini),
          cuadrosLentos: deltas.filter((d) => d > 1000 / 50).length, cuadros: deltas.length,
          costoMedio: costos.reduce((a, b) => a + b, 0) / Math.max(1, costos.length), costoP95: q(0.95), costoMax: orden.at(-1) || 0,
        });
      }
    };
    requestAnimationFrame(f);
  }), ms);
}

try {
  /* ── 1. rendimiento de la rejilla (página fría, sin caché de sprites) ── */
  for (const [comp, n] of [["mundial", 48], ["champions", 36]]) {
    const r = await medirRejilla(comp, n);
    informe[`rejilla_${comp}`] = { ms: +r.ms.toFixed(1), caliente_ms: +r.caliente.toFixed(1) };
    afirmar(r.ms < 1000, `rejilla ${comp}: pintada en ${r.ms.toFixed(0)} ms desde el clic (< 1 s; con caché: ${r.caliente.toFixed(1)} ms)`);
  }

  /* ── 2. rejillas, ficha con hover, VS y combate de colores parecidos ── */
  const p = await nuevaPagina(2);
  await irAlJuego(p);
  await p.click("#btn-champions"); await fase(p, "seleccion"); await p.waitForTimeout(500);
  await p.mouse.move(5, 5);
  await captura(p, "rejilla_champions");
  const iBay = await p.evaluate(() => SELECCIONES.findIndex((e) => e.code === "BAY"));
  await p.hover(`#sel-rejilla .sel-casilla >> nth=${iBay}`);
  await p.waitForTimeout(250);
  const ficha = await p.evaluate(() => ({
    nombre: document.querySelector("#sel-nombre").textContent.trim(),
    ins: [document.querySelector("#ficha-insignia").width, document.querySelector("#ficha-insignia").height],
    cam: [document.querySelector("#ficha-camiseta").width, document.querySelector("#ficha-camiseta").height],
    css: getComputedStyle(document.querySelector("#ficha-camiseta")).width,
  }));
  afirmar(ficha.nombre === "Bayern Múnich" || /BAYERN/i.test(ficha.nombre), `ficha con hover: ${ficha.nombre}`);
  afirmar(ficha.ins.join() === "96,96" && ficha.cam.join() === "64,64" && ficha.css === "128px",
    `ficha: escudo ${ficha.ins.join("×")} ×1 y camiseta ${ficha.cam.join("×")} a ${ficha.css} (×2)`);
  await captura(p, "ficha_hover");

  // Bayern (rojo) contra Liverpool (rojo): el 2P debe vestir el suplente
  const par = await elegir(p, "BAY", "LIV");
  const pal = await p.evaluate(() => paletasConContraste(SELECCIONES[Sel.p1], SELECCIONES[Sel.p2]));
  afirmar(par.join() === "BAY,LIV" && pal[1].sup === true, `Bayern–Liverpool: Liverpool viste el suplente (${pal[1].c1})`);
  await p.evaluate(() => { window.__velocidadCombate = 1; });
  await p.click("#sel-play");
  await fase(p, "combate");
  await p.waitForTimeout(2350); await captura(p, "vs_parecidos");
  await p.waitForTimeout(2600);
  const rc = await medirCombate(p, 4000);
  informe.combate = Object.fromEntries(Object.entries(rc).map(([k, v]) => [k, +v.toFixed(2)]));
  afirmar(rc.fps >= 58 && rc.costoP95 < 8,
    `combate: ${rc.fps.toFixed(1)} fps (${rc.cuadrosLentos}/${rc.cuadros} cuadros > 20 ms) · actualizar + dibujar: media ${rc.costoMedio.toFixed(2)} ms, p95 ${rc.costoP95.toFixed(2)} ms, máx ${rc.costoMax.toFixed(1)} ms`);
  await captura(p, "combate_parecidos");
  const mus = await p.evaluate(() => new Promise((ok) => {
    const a = Sonido.estadoMusica();
    setTimeout(() => ok({ a, b: Sonido.estadoMusica() }), 1000);
  }));
  afirmar(mus.a.chiptune && mus.b.paso - mus.a.paso >= 8,
    `tema de combate sonando con el reloj de audio (${mus.b.paso - mus.a.paso} semicorcheas en 1 s; a 152 BPM son ≈ 10)`);
  informe.musica_semicorcheas_por_segundo = mus.b.paso - mus.a.paso;

  // K.O. arcade y fanfarria: se programan sin errores
  const ko = await p.evaluate(async () => {
    const ok = typeof Sonido.sfx.koArcade === "function" && typeof Sonido.sfx.campeonMundial === "function";
    Sonido.asegurar(); Sonido.sfx.koArcade(); Sonido.sfx.gana(); Sonido.sfx.campeonMundial(); Sonido.sfx.estallido();
    await new Promise((r) => setTimeout(r, 300));
    return ok;
  });
  afirmar(ko, "K.O. arcade, «¡GANA!», fanfarria del campeón del Mundial y estallidos programados sin errores");
  await p.evaluate(() => { window.__velocidadCombate = 14; });
  await fase(p, "resultado");
  await p.evaluate(() => { Combate.activo = false; });
  await p.context().close();

  // Argentina (celeste y blanco) contra Uruguay (celeste)
  const q = await nuevaPagina(2);
  await irAlJuego(q);
  await q.click("#btn-mundial"); await fase(q, "seleccion"); await q.waitForTimeout(500);
  await q.mouse.move(5, 5);
  await captura(q, "rejilla_mundial");
  await q.evaluate(() => { window.__peruTest = false; });
  const par2 = await elegir(q, "ARG", "URU");
  const pal2 = await q.evaluate(() => paletasConContraste(SELECCIONES[Sel.p1], SELECCIONES[Sel.p2]));
  afirmar(par2.join() === "ARG,URU", `Argentina–Uruguay elegidos (2P: ${pal2[1].sup ? "suplente" : pal2[1].osc ? "oscurecido" : "titular"})`);
  await q.evaluate(() => { window.__velocidadCombate = 1; });
  await q.click("#sel-play");
  await q.waitForFunction(() => Juego.fase === "combate" || Juego.esLeyenda, null, { timeout: 30000 });
  if (await q.evaluate(() => Juego.fase === "combate")) {
    await q.waitForTimeout(2350); await captura(q, "vs_mundial");
    await q.waitForTimeout(5000); await captura(q, "combate_mundial");
  } else log("· irrumpió la leyenda de Perú: sin VS de Argentina–Uruguay en esta corrida");
  await q.context().close();

  /* ── 3. campeón del Modo FIFA: fuegos artificiales, rayos y fanfarria ── */
  const r = await nuevaPagina(2);
  await r.evaluate(() => document.querySelector("#btn-modo-fifa").click());
  await r.waitForSelector("#pantalla-fifa.activa");
  for (let k = 0; k < 5; k++) {
    await r.click("#fifa-siguiente");
    await r.waitForTimeout(150);
    await r.waitForFunction(() => !Fifa.anim, null, { timeout: 20000 });
  }
  afirmar(await r.evaluate(() => !!Fifa.campeon && !!Fifa.fuegos), "Modo FIFA: campeón coronado con fuegos artificiales");
  await r.waitForTimeout(3200);
  const chispas = await r.evaluate(() => Fifa.fuegos.chispas.length);
  afirmar(chispas > 20, `fuegos artificiales en pantalla (${chispas} chispas)`);
  await captura(r, "campeon_fifa", "#lienzo-fifa");
  await r.context().close();
} catch (e) {
  fallos.push(`excepción en la prueba: ${e.message}`);
  log("✘", e.stack);
} finally {
  await navegador.close();
  servidor.close();
}

afirmar(errores.length === 0, `sin errores de consola ni pedidos externos${errores.length ? ": " + errores.slice(0, 5).join(" | ") : ""}`);
informe.errores = errores;
informe.fallos = fallos;
fs.writeFileSync(path.join(SALIDA, "sprites_rendimiento.json"), JSON.stringify(informe, null, 2) + "\n");
console.log("\n──────── RESUMEN ────────");
console.log(fallos.length ? `✘ ${fallos.length} FALLO(S):\n  - ${fallos.join("\n  - ")}` : "✔ TODO OK");
process.exit(fallos.length ? 1 : 0);

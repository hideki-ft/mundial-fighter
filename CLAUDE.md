# CLAUDE.md — Mundial Fighter

Memoria de proyecto para Claude Code. Lee esto antes de escribir o modificar código.

## Qué es este proyecto

Web en **HTML + CSS + JavaScript vanilla** (sin frameworks, sin build). Se ejecuta con la
extensión **Live Server** de VS Code (servida por HTTP). Una sola app con **3 pantallas**
y una **navegación superior** para moverse entre ellas:

1. **Inicio** — presenta el proyecto y su **impacto**. Es la pantalla de aterrizaje.
2. **Línea de tiempo** — la **evolución** del proyecto (`customtkinter` + Gauss–Poisson →
   `PyQt6` + motor GLM doble → este minijuego web), en formato timeline.
3. **Minijuego "Mundial Fighter"** *(lo más importante, máximo pulido)* — **2 competiciones ×
   2 modos**. Tras START se elige **CHAMPIONS 2026-27** (36 clubes) o **MUNDIAL 2026**
   (48 selecciones) y luego el modo:
   - **APUESTA**: juego de pelea 2D pixelart con mecánica de predicción y **caramelos**.
   - **TORNEO**: la competición entera ronda a ronda (tabla/grupos, cuadro, P(campeón) en vivo),
     "desde hoy" (resultados reales) o "desde cero" (`torneo.js`, ver sección Modo Torneo).

## Reglas duras (no negociables)

1. **NO reimplementar la matemática.** Toda la matemática (Dixon–Coles, λ, Elo, cuotas,
   prórroga, penales, torneos, Montecarlo) es de **Motor2**, el motor del proyecto
   *Simulador Champions*, estimado con datos y validado fuera de muestra. El juego usa una
   **copia fijada en `motor2/`** (ES modules) que se carga con `import("./motor2/index.js")`
   dentro de `init()` (global `Motor2`) y el Web Worker `motor2/worker.js`. Nunca reescribas
   Poisson, λ, cuotas ni penales en la UI.
2. **`motor2/` NO se edita a mano.** Se actualiza solo con
   `bash scripts/sincronizar_motor.sh <ruta a mundial-fighter>` desde el repo Simulador
   Champions (`--verificar` comprueba la copia; `motor2/VERSION` dice de qué commit viene).
   Si encuentras un bug de Motor2, se arregla allá y se vuelve a sincronizar.
   Los datos también son de Motor2: `motor2/datos/params_ucl.json`, `calendario_ucl.json`,
   `params_mundial.json` (con el bloque `torneo`: 12 grupos y los 104 partidos) y `elo.json`.
   `selecciones_mundial2026.json` sigue siendo entrada fija (solo colores/banderas y el extra
   Perú) y `motor.js` (motor v1) queda en el repo como **pieza histórica** de la LÍNEA DE
   TIEMPO: el juego ya no lo carga. No se modifican.
3. **Carga de datos por `fetch`** (el proyecto corre con Live Server, hay HTTP): `init()` lee
   los JSON de `motor2/datos/` y `selecciones_mundial2026.json` y arma los equipos del juego
   (`construirClubes` / `construirSelecciones`). No existe `datos.js`.
4. **Sin dependencias externas ni CDNs.** Todo local/offline; Live Server solo sirve archivos.
5. **Sin `localStorage` ni `sessionStorage`.** Todo el estado (caramelos, ronda actual) en
   variables JS en memoria.

## Estructura de archivos

```
index.html        # nav superior + pantallas (inicio, timeline, juego, fifa, torneo) + paneles
estilos.css       # estética retro/pixel, responsive razonable (desktop primero)
app.js            # router + selector + Modo Apuesta (ruletas, combate, caramelos) + Modo FIFA
torneo.js         # Modo Torneo (Champions / Mundial completos) — script clásico tras app.js
motor2/           # [COPIA FIJADA] Motor2 (ES modules + worker.js + datos/) — NO TOCAR a mano
motor.js          # [DADO] motor v1, solo pieza histórica de la línea de tiempo — NO TOCAR
selecciones_mundial2026.json  # [DADO] colores/banderas de las 48 + Perú extra — NO TOCAR
pruebas/probar_mf.mjs  # prueba de punta a punta con Playwright (las 4 combinaciones)
CLAUDE.md         # este archivo
```
Prueba: `node pruebas/probar_mf.mjs [--capturas <carpeta>]` (servidor estático propio; falla
ante errores de consola, excepciones o HTTP ≥ 400). Mantén pocos archivos.

## Extras de feria (implementados en app.js)

- **Modo demo / attract mode**: tras 60 s sin actividad (`DEMO_ESPERA_MS`), el juego se juega
  solo en bucle con banner "TOCA PARA JUGAR"; cualquier toque/tecla lo corta. El reloj de
  inactividad se reinicia con clics/teclas **y con cada cambio de fase** (si la partida avanza,
  alguien juega); el demo nunca interrumpe un combate en curso ni un panel abierto. Sus
  partidas NO cuentan en el marcador del día. Flag de prueba: `window.__demoMs = 1500`.
- **Marcador del día** (`Dia`): aciertos, victorias totales, caramelos repartidos y mejor racha.
  Solo en memoria (se reinicia al recargar) — regla de no-storage intacta.
- **Panel "la matemática del duelo"**: botón en el resultado; repite el duelo 400 veces con
  `Motor2.simularDuelo` (Monte Carlo, solo API pública) y muestra % de victoria, prórroga/penales,
  λ̂ e histogramas de goles con el resultado real resaltado, más la probabilidad exacta del
  modelo y las cuotas (`Motor2.calcularCuotas`). Con Perú (sin parámetros en Motor2) explica
  la leyenda en vez de calcular.
- **Arenas por confederación** (`ARENAS`): cielo/tribuna/silueta según la confederación de uno
  de los dos países (UEFA ciudad nocturna, CONMEBOL montañas, Concacaf rascacielos, CAF sabana,
  AFC neón, OFC mar) + lluvia ambiental aleatoria (22%). El modo inca de Perú tiene prioridad.
- **Pulido de peleadores**: sombras elípticas, frames `walk`/`block`, polvo al lanzarse,
  estrellitas orbitando al caído y saltitos de festejo del ganador.
- **Pantalla VS** (paso `vs` del guion): ceremonia previa al combate con fondo diagonal en los
  colores de ambos países, banderas y peleadores gigantes y el "VS" estallando al centro.
- **Retratos en el HUD**: cabeza del sprite recoloreada junto a cada barra; se ladea con una
  estrellita al llegar a 0 de vida.
- **Celebración de victoria total** (`iniciarCelebracion`): podio con copa dorada, fuegos
  artificiales y lluvia de caramelos antes del panel de resultado.
- **Cromo descargable** (`generarCromo`/`descargarCromo`): tarjeta coleccionable PNG del duelo.
  Cascada de guardado: diálogo nativo `showSaveFilePicker` → ancla con Blob → panel de vista
  previa con "clic derecho → guardar". Si el servidor responde con la cabecera
  `X-Servidor-Feria` (servidor node de pruebas, NO Live Server), además se guarda una copia
  vía `POST /guardar-cromo` en la carpeta `cromos/` (los webviews embebidos bloquean descargas).
  Con Live Server la descarga normal del navegador funciona y el extra no se activa.
- **Tabla de campeones del día** (`Dia.campeones`, top 5): al lograr victoria total o retirarse
  con bote, se piden **iniciales arcade** (3 letras, ▲▼/flechas/letras del teclado). El "TOP DEL
  DÍA" es una **marquesina HIGH SCORE protagonista** del START: siempre visible (slots vacíos
  "– – –" + CTA si no hay campeones), lado a lado con las reglas y sin scroll en desktop, con
  medallas 🥇🥈🥉, el #1 dorado con 👑 y glow pulsante; la entrada nueva destella (`recien`).
  El récord vigente también aparece como **chip en Inicio** (`#record-inicio`, junto a INSERT
  COIN) y en el **banner del modo demo** ("¡TOCA Y SUPÉRALO!"). Solo en memoria.
- **Bonus de marcador exacto** (`Juego.apuestaExacta`): apuesta opcional en la fase de
  predicción; si acierta ganador Y marcador exacto (goles finales, sin contar penales) gana
  **+1 caramelo extra** sobre el premio de la escalera.
- **Perfiles de juego** (`mostrarPerfiles`): ATAQUE y DEFENSA (goles a favor / en contra
  esperados ante un rival promedio, de Motor2) y ELO de ambos equipos en barras enfrentadas
  (defensa invertida: menos goles en contra = barra más larga). Es la herramienta de scouting
  del jugador — datos sí, probabilidades no.
- **Pantalla completa** (botón ⛶ en la nav) y **controles de teclado**: ESPACIO/ENTER avanza
  (start/continuar), ←/→ predicen en la fase de predicción.
- **Código Konami** (↑↑↓↓←→←→BA): alterna el "modo gigante" (peleadores a escala 1.45×,
  solo visual). Hacerlo fuera de la fase de predicción (las flechas ahí predicen).
- **Modo FIFA** (`Fifa` en `app.js`): pantalla secreta con el **cuadro completo del torneo**
  (dieciseisavos → final, 32 selecciones, 31 partidos) dibujada en el canvas `#lienzo-fifa`.
  Se entra por un **botón casi invisible al pie de INICIO** (`#btn-modo-fifa`, se revela al pasar
  el mouse); no está en la nav. El botón **SIGUIENTE** (o ESPACIO) simula la ronda entera con
  animación: choque, marcador, el eliminado se hunde/tacha y la **línea dorada del ganador avanza**
  hasta su casilla de la ronda siguiente, que aparece con un pop. Con el mouse se puede **ver un
  cruce concreto** (ficha flotante al pasar por encima; clic = partido en vivo minuto a minuto con
  los `eventos` del motor, prórroga y penales, en `#panel-partido`); lo ya visto conserva su
  resultado cuando se simula la ronda. **NUEVO SORTEO** rebaraja las 32 clasificadas (evitando
  cruces del mismo grupo en la primera ronda). Al final: copa, marquesina del campeón y confeti.
  Todo con `Motor2.simularDuelo` (params del Mundial, sede neutral) y SFX ya existentes; no
  toca el minijuego ni los caramelos.
- **Cursor de guante** + **cortinilla pixel** entre pantallas/fases (`transicionPixel`) +
  **CRT enriquecido** (viñeta y flicker en CSS) + **cielo vivo** (nubes a la deriva o
  estrellas con fugaces según la arena).

## Flags de prueba (consola del navegador)

- `window.__demoMs = 1500` → acelera la espera del modo demo.
- `window.__peruTest = true` → fuerza el easter egg de Perú en la próxima ruleta.
- `window.__comboTest = "directo"|"barrida"|"aereo"|"energia"` → fuerza ese combo.
- `window.__fatalityTest = 0|1` → fuerza el remate final (0 ráfaga, 1 golazo cósmico).
- `Sonido.estadoMusica()` → estado de pistas/volumen/fades.
- `window.__velocidadCombate = 10` → acelera la animación del combate (pruebas).
- `window.__torneoTurbo = true` → el AUTO del Modo Torneo no hace pausas entre rondas.
- `window.__mfListo` (true cuando `init()` terminó), `window.__estadoTorneo()` (resumen del
  torneo en curso) y `window.__mfMetricas.montecarlo` (ms de cada P(campeón)) → para pruebas.

## API de Motor2 (global `Motor2`, cargado con `import()` en `init()`)

```js
// Equipo del juego = { id, tipo: "club"|"seleccion", nombre, code, confederacion, grupo,
//                      colorPrimario, colorSecundario, elo, gfEsperados, gcEsperados }
// OJO: el objeto NO puede tener campos `ataque`/`defensa`/`a`/`d`: Motor2 los leería como
// parámetros log explícitos (por eso el juego usa gfEsperados/gcEsperados).

// Duelo real (90' → prórroga → penales), mismo formato de retorno que el motor v1:
Motor2.simularDuelo(teamA, teamB, { isNeutral: true, params, seed })
//   → { golesA, golesB, marcador, ganador, perdedor, ganadorIdx (0=A,1=B),
//       huboProrroga, huboPenales, marcadorPenales, eventos, seed }
//   eventos = [{ minuto, lado:"home"|"away" }, ...] ordenado → animar gol a gol.
Motor2.calcularCuotas(teamA, teamB, { isNeutral: true, params })   // → probA, probB, cuotas…

// Torneos paso a paso (Modo Torneo):
const inst = Motor2.torneoUCL.crear(params, calendario, { semilla, kSim: 0, desde });
//   (Mundial: Motor2.torneoMundial.crear(params, params.torneo, …))
inst.siguiente()   // → { ronda, partidos: [{ id, fase, jornada?, grupo?, pierna, local, visita,
                   //      neutral, gl, gv, prorroga, penales, eventos, real }], llaves }
inst.estado()      // → tabla | grupos + terceros, cuadro, elo, equipos (panel), historial, campeon
inst.instantanea() // → foto serializable; Motor2.torneoX.restaurar(foto) la revive
Motor2.torneoX.montecarloDesde(foto, 2000, semilla, { desde })  // → { pCampeon, equipos, … }
// Worker: new Worker("motor2/worker.js", { type: "module" }) y
//   postMessage({ tipo: "montecarlo", id, competicion: "UCL"|"MUNDIAL", instantanea, n, semilla, opciones })
```
`params` = `PARAMS.champions` (params_ucl.json) o `PARAMS.mundial` (params_mundial.json).

## El minijuego — flujo exacto

1. **START.** Pantalla 2D con un botón grande **"START"** → **selector**: competición
   (CHAMPIONS / MUNDIAL) y modo (APUESTA / TORNEO desde hoy / TORNEO desde cero). Teclado:
   flechas, ESPACIO/ENTER y ESC para volver. El resto de este flujo es el Modo Apuesta.
2. **Ruletas a la mitad.** Al iniciar aparecen **dos barras verticales** (izquierda y derecha)
   que giran como *ruletas a la mitad* (carruseles no circulares) mostrando banderas de países
   (o camisetas pixel de los clubes) al azar, con un **"VS" 2D** en el centro. Cada ruleta se
   detiene en un equipo aleatorio (36 clubes o 48 selecciones; Perú, solo en el Mundial).
3. **Predicción.** El usuario **hace clic en la bandera del país que cree que ganará**. Eso es
   su predicción (no controla la pelea).
4. **Combate 2D.** Tras elegir, dos peleadores pixelart **con los colores distintivos de cada
   país** empiezan a combatir. Arriba: **dos barras de vida** (una por país) con sus **nombres
   estilo Street Fighter**.
   - Llama a `Motor2.simularDuelo` (sede neutral). Anima la pelea siguiendo `eventos`: cada gol = **daño** a la
     barra del país que lo recibe (ataque del que anota, recoil del que recibe).
   - **El ganador mostrado SIEMPRE debe ser `resultado.ganador`** (lado `ganadorIdx`). Ajusta el
     daño para que la barra del perdedor llegue a 0 (KO) y la del ganador quede con algo de vida.
   - Si `huboProrroga`/`huboPenales`, muéstralo (overlay "PRÓRROGA" / mini-tanda con `marcadorPenales`).
5. **Resultado.** Marcador final, K.O. del perdedor, y si la **predicción acertó** o no.

## Mecánica de caramelos (escalera que dobla, 3 partidos en cadena)

- Es una **racha de 3 partidos**. Cada partido: ruletas eligen 2 países → el usuario predice →
  se simula/anima → si su predicción **acierta**, avanza; si **falla**, fin del juego.
- **Premio (el bote dobla):**
  - Gana partido 1 → **1 caramelo**.
  - Gana partido 2 → **2 caramelos**.
  - Gana partido 3 → **4 caramelos** (victoria total).
- **Perder cualquier partido → 0 caramelos** (pierde todo lo arriesgado).
- **Retirada voluntaria**: tras ganar la ronda 1 o 2, el botón "RETIRARSE CON X 🍬" asegura el
  bote (suma a los caramelos repartidos del día) y la escalera vuelve a la ronda 1.
- **Factor de riesgo creciente** (a más premio, más riesgo): ronda 1 sin riesgo; ronda 2
  **leve** (15%); ronda 3 **con peso** (35%). Si la predicción del jugador ganó la simulación,
  con esa probabilidad se **re-simula el duelo con el mismo motor** (`RIESGO_POR_RONDA` en
  `app.js`; nunca se altera la matemática de Motor2). Indicador visible en la pantalla de
  predicción y en el HUD del combate desde la ronda 2; la ronda 1 no muestra nada. El easter
  egg de Perú lo ignora (la leyenda siempre gana).
- Muestra siempre el **contador de caramelos** y la **ronda actual (1/2/3)**. Al terminar la
  escalera (victoria total, derrota o retirada) el botón **"VOLVER AL START"** (`volverAlStart`)
  regresa a la pantalla START — así el TOP DEL DÍA se ve entre partida y partida. En modo demo
  el guion contempla el START unos segundos y sigue solo.
- (Si quieres usar `calcularCuotas`, solo como pista visual de quién es favorito. El premio es
  fijo según la escalera, no depende de la cuota.)

## Modo Torneo (`torneo.js`)

- **Champions 2026-27**: 8 jornadas de la fase de liga con **tabla animada de 36** (las filas
  se deslizan a su nueva posición, ▲▼) y zonas **1–8 octavos · 9–24 playoff · 25–36 fuera**;
  luego playoff → octavos → cuartos → semis → final en el **cuadro** (canvas con la geometría
  del Modo FIFA: el playoff va en la columna exterior y alimenta a cada cabeza de serie).
- **Mundial 2026**: 3 fechas de **12 grupos**, **ranking de mejores terceros** (pasan 8 de 12),
  y dieciseisavos → final en el cuadro.
- **Desde hoy**: la instancia reproduce los resultados **reales** del calendario y simula el
  resto (Champions: las jornadas ya jugadas entran solas al abrir; Mundial: "MUNDIAL REAL"
  revela los 104 partidos reales ronda a ronda). **Desde cero**: todo simulado.
- **P(campeón) en vivo**: tras cada ronda, 2000 torneos de Montecarlo desde el estado actual
  en el **Web Worker** `motor2/worker.js` (respaldo en el hilo principal si no hay Worker),
  top 10 en el lateral y curva por equipo. En "desde hoy" se pasa `desde` = fecha de la
  próxima ronda: la probabilidad nunca usa resultados posteriores (sin fuga). El Worker se
  "calienta" (JIT) con dos corridas cortas mientras el jugador elige el modo.
- **Panel de equipo** (clic en una fila o en el top 10): Elo, λ de ataque y defensa ante un
  rival promedio, racha V/E/D, PJ/GF/GC, estado (sigue / eliminado / campeón), P(campeón) y
  su curva, y sus partidos.
- **Partidos**: lista por ronda (◀ ▶ o los chips de progreso); clic = partido **minuto a
  minuto** con los `eventos` en `#panel-partido` (compartido con el Modo FIFA) y botón
  **🥊 VER EN PELEA**, que lo lleva al combate pixel art como **exhibición** (resultado fijado
  por el torneo, admite empates, sin caramelos ni marcador del día; "VOLVER AL TORNEO").
- **Controles**: SIGUIENTE (ESPACIO), AUTO (A), VEL ×1/×2/×4, NUEVA SIMULACIÓN y SEMILLA
  (misma semilla = mismo torneo), SALIR. Cuadro: clic en un cruce = su último partido.
- **Campeón**: copa, haces de luz y confeti, el camino al título y la curva de P(campeón) del
  campeón contra los 3 favoritos del arranque; botones ver la final en pelea / cuadro /
  nueva simulación / salir.
- El modo demo no interrumpe un torneo en AUTO, calculando o con un panel abierto.

## Colores dinámicos (clave)

Cada peleador se tiñe con `colorPrimario` (cuerpo/uniforme) y `colorSecundario` (detalles) de su
país o club, vía **palette-swap en runtime**. Los clubes no tienen bandera: se dibuja una
**camiseta pixel** con sus dos colores (`getCamiseta`). **Sin escudos ni logos oficiales**
(UEFA, FIFA, clubes): solo códigos de 3 letras y colores. Un único sprite genérico recoloreable, NO 48 sprites.
Garantiza contraste si ambos comparten un color (ej. los dos con blanco): usa el secundario o un borde.
Ejemplo: Perú (rojo/blanco) vs Argentina (celeste/blanco).

## Audio

- SFX (golpe, gol, K.O., caramelo, pitido final) **generados por código con Web Audio API**.
- **Música de combate**: por decisión del dueño del proyecto se usan **covers 8-bit de temas
  de Street Fighter (© Capcom)**, con fines exclusivamente educativos y sin lucro. Él sube los
  archivos a `./musica/` y los registra en `musica/pistas.json` (ver `musica/LEEME.txt`); la
  app lee ese manifiesto al cargar y reproduce una pista al azar por pelea. Si la lista está
  vacía, suena el **loop chiptune procedural** de respaldo. Cuando hay pistas, el pie de página
  muestra el **crédito a Capcom** automáticamente (no quitarlo).
- Sprites, banderas y demás assets visuales siguen siendo 100% originales.
- Botón **mute/volumen** siempre visible (silencia SFX y pistas). El audio arranca solo tras
  una interacción del usuario.

## Propiedad intelectual

"Estilo parecido a Street Fighter" = inspiración estética, **no copia**. Peleadores, sprites,
fuentes y SFX **100% originales**. Prohibido personajes, nombres y logos de franquicias.
**Única excepción** (ver sección Audio): covers 8-bit de música de Street Fighter subidos por
el dueño, con crédito a Capcom en el pie y uso educativo sin lucro.
Banderas nacionales y colores de selección sí se pueden usar.

## Calibración y datos

- Los parámetros (fuerzas de ataque/defensa, Elo, ρ, ventaja de local, prórroga, penales) son
  de Motor2, **estimados con datos** en el repo Simulador Champions. El juego no los toca.
- **Perú no clasificó**: vive en `data.extras` de `selecciones_mundial2026.json`; solo aparece
  como easter egg del Mundial (no tiene parámetros en Motor2: su duelo es un guion de leyenda).
- Las 5 stats por selección del JSON (estimaciones modeladas ~ene–mar 2026) eran las entradas
  del motor v1; el juego ya no las usa para simular.

### (Histórico, motor v1) Por qué `motor.js` no daba los mismos números que el script GLM de la tesis

El script de la tesis (Qatar 2022, tabla λ + % de victoria vs "rival promedio") y `motor.js`
son **el mismo GLM**, pero no son comparables tal cual. Diferencias, medidas y ordenadas por
impacto — **decisión tomada: se deja el motor como está**, esto es solo para no volver a
diagnosticarlo:

1. **Empate.** El script cuenta `goles_eq > goles_riv`: el empate cuenta como no-victoria. El
   duelo del juego siempre resuelve (prórroga → penales). Se cumple
   `P_duelo ≈ P_tesis + empates/2` (Marruecos: 38.0 + 28.1/2 = 52.1 vs 51.2 medido; Brasil:
   64.6 → 78.1). El panel "la matemática del duelo" ahora muestra **ambas** lecturas: el 1·X·2
   a los 90' (lo que mide el script) y el % del duelo completo.
2. **Efecto marcador.** `play90` amplifica λ ×1.12/×1.18 por gol de diferencia en cada bloque
   de 15'; el script no lo tiene. Añade goles (Argentina: 4.19 esperados → 5.25 reales).
3. **Intercepto, ≈ −6% de λ.** Tesis: `mu + ln(xG/mu) + ln(0.15·T_CONC/mu)` → constante
   `0.2414`. Motor: `ln(mediaXg) + ln(xG/1.0) + ln(T_CONC/4.0)` → `ln(1.2) = 0.1823`.
   Desviación media −6.12% (máx. 7.81%) sobre las 32 de Qatar. Si algún día se quiere paridad
   exacta **sin tocar `motor.js`**, basta con pasarle `{ mediaXg: 1.27305 }` (= e^0.2414) desde
   `app.js`: la desviación media cae a −0.40%.
4. **Término de control.** Tesis `(POS − POS_riv)·0.5`; motor, cuota de posesión
   `POS/(POS+POS_riv) − 0.5`. Iguales en cruces parejos, hasta ~2% aparte en los extremos
   (España 0.72, Costa Rica 0.31). Es el residuo que queda tras calibrar el punto 3.
5. **Datos y RNG distintos.** Qatar 2022 (32) vs `selecciones_mundial2026.json` (48): la misma
   selección no tiene las mismas stats. Y numpy (Mersenne, `seed=2026`) vs mulberry32: mismas
   distribuciones, nunca los mismos partidos individuales.

## Estilo de código

- Nombres y comentarios en español, consistentes con Motor2 y el motor v1.
- JS moderno (const/let, async/await para el fetch), sin transpilar.
- Mantén bajo el número de archivos; no sobre-ingenierices.

## Decisiones (Fase 8: Motor2, 2 competiciones × 2 modos)

- `motor.js` ya no se carga: el juego usa solo Motor2; v1 queda enlazado en la LÍNEA DE
  TIEMPO (GEN 3) y Motor2 es la GEN 4.
- Nombres de selecciones y clubes: los de los params de Motor2; colores y banderas de las
  selecciones: `selecciones_mundial2026.json` (por código); confederación: la liga de
  params_mundial (así la arena CONMEBOL sí aparece). Clubes: arena UEFA y camiseta pixel.
- El modo demo alterna al azar Champions y Mundial.
- El duelo de la Apuesta es en sede neutral (`isNeutral: true`) en ambas competiciones.
- Las cuotas de Motor2 se muestran solo en el panel de la matemática (después de jugar):
  antes de predecir no se dan probabilidades (regla de los perfiles: datos sí,
  probabilidades no).
- Champions "desde hoy": las jornadas ya jugadas se cargan solas al abrir (con su
  P(campeón) ronda a ronda sin fuga). El Mundial 2026 está todo jugado: su "desde hoy" se
  llama **MUNDIAL REAL** y revela los 104 partidos reales ronda a ronda.
- En los partidos reales los minutos de los goles (`eventos`) son ilustrativos: Motor2 solo
  conoce el marcador; el panel lo avisa.
- Sin interruptor de "racha" (k_sim): el torneo se crea con `kSim: 0` y en los params γ = 0,
  así que el Elo no cambia durante la simulación (el panel lo dice).
- Antes del sorteo de octavos de la Champions, el cuadro muestra los cruces en un orden
  provisional ([1,7,3,5,2,8,4,6]) y lo avisa; tras el playoff se usa el orden sorteado.
- Penales en llaves de ida y vuelta: Motor2 los da como [local, visita] de la vuelta; el
  cuadro los reorienta a cada equipo.
- "Ver en pelea" es una exhibición: no cuenta en caramelos, TOP DEL DÍA ni marcador del día.
- El Montecarlo de P(campeón) se "precalienta" al elegir la competición (dos corridas cortas
  de 300 torneos en el Worker) para que la primera ronda no pague la compilación JIT.
  Medido con `pruebas/probar_mf.mjs` (2 000 torneos por ronda, en el Worker): mediana
  ~60 ms (Champions) y ~35 ms (Mundial), máximo < 150 ms con la máquina libre; con la CPU
  saturada por otros procesos hubo rondas de 300–450 ms.

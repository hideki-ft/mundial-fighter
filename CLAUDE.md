# CLAUDE.md — Mundial Fighter

Memoria de proyecto para Claude Code. Lee esto antes de escribir o modificar código.

## Qué es este proyecto

Web en **HTML + CSS + JavaScript vanilla** (sin frameworks, sin build). Se ejecuta con la
extensión **Live Server** de VS Code (servida por HTTP). Una sola app con **3 pantallas**
y una **navegación superior** para moverse entre ellas:

1. **Inicio** — presenta el proyecto y su **impacto**. Es la pantalla de aterrizaje.
2. **Línea de tiempo** — la **evolución** del proyecto (`customtkinter` + Gauss–Poisson →
   `PyQt6` + motor GLM doble → este minijuego web), en formato timeline.
3. **Minijuego "Mundial Fighter"** *(lo más importante, máximo pulido)* — el juego arcade
   original (peleadores, HUD, K.O., caramelos, extras) con **2 competiciones**: en INICIO se
   elige **MUNDIAL 2026** (48 selecciones) o **CHAMPIONS 2026-27** (36 clubes) y se pasa a la
   **SELECCIÓN** en rejilla (diseño `docs/diseno/`):
   - **APUESTA** (por defecto): se eligen los dos equipos en la rejilla → PLAY → VS → combate →
     resultado y caramelos de siempre. Las ruletas quedan para el modo demo.
   - **MODO ADMIN** (esquina superior de la SELECCIÓN): el torneo entero pantalla por pantalla
     (SORTEO → GRUPOS/LIGA → LLAVES → CAMPEÓN → ESTADÍSTICAS), ver sección Modo Admin.
   - **ACTUALIZAR DATOS** (INICIO): el jugador pega su propia API key y el navegador baja los
     resultados nuevos (ver sección Actualizar datos).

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
   `params_mundial.json` (con el bloque `torneo`: 12 grupos y los 104 partidos), `elo.json` y
   `forma.json`. `datos/ucl2026.json` y `datos/mundial2026.json` (nombre, código, colores,
   bombo/grupo, Elo, ataque, defensa, forma) se generan con `herramientas/generar_datos.mjs`;
   `datos/alias_api.json` con `herramientas/generar_alias.mjs`.
   `selecciones_mundial2026.json` sigue siendo entrada fija (solo colores/banderas y el extra
   Perú) y `motor.js` (motor v1) queda en el repo como **pieza histórica** de la LÍNEA DE
   TIEMPO: el juego ya no lo carga. No se modifican.
3. **Carga de datos por `fetch`** (el proyecto corre con Live Server, hay HTTP): `init()` lee
   los JSON de `motor2/datos/`, `datos/` y `selecciones_mundial2026.json` y arma los equipos del
   juego (`construirEquipos`). No existe `datos.js`.
4. **Sin dependencias externas ni CDNs.** Todo local/offline; Live Server solo sirve archivos.
5. **Sin `localStorage` ni `sessionStorage`.** Todo el estado (caramelos, ronda actual) en
   variables JS en memoria.
6. **La API key del jugador solo en memoria.** ACTUALIZAR DATOS es la única parte que llama a una
   API con clave desde el navegador (excepción a la regla 4 de Simulador Champions, pedida por el
   dueño): la clave la pega cada jugador, vive en el cierre de `datosapi.js` y se pierde al
   recargar. Nunca en storage, en el repo, en la consola ni en los mensajes de error.

## Estructura de archivos

```
index.html        # nav superior + pantallas (inicio, timeline, juego, fifa) + paneles y modal
estilos.css       # estética retro/pixel del juego original
escenario.css     # pantallas del diseño (INICIO, SELECCIÓN, VS/HUD, Modo Admin, modal)
app.js            # router + Modo Apuesta (ruletas del demo, combate, caramelos) + Modo FIFA + extras
sprites_datos.js  # [GENERADO] hojas del kit de insignias como matrices de paleta (herramientas/extraer_insignias.py)
sprites.js        # Sprites: escudos 48/96, banderas 48×32, camisetas 64×64, short/medias, uniforme del peleador
arcade.js         # INICIO, SELECCIÓN en rejilla con ficha, VS y HUD del diseño
sorteo.js         # sorteos del Mundial (bombos + confederaciones) y de la Champions (rivales, jornadas)
admin.js          # Modo Admin: marco, SORTEO, GRUPOS/LIGA, panel del equipo
llaves.js         # Modo Admin: LLAVES en un canvas y la final como combate
cierre.js         # Modo Admin: CAMPEÓN y ESTADÍSTICAS
datosapi.js       # ACTUALIZAR DATOS (API key del jugador, solo en memoria)
datos/            # ucl2026.json, mundial2026.json, alias_api.json (generados)
herramientas/     # generar_datos.mjs (fichas + campo visual), generar_alias.mjs, extraer_insignias.py
img/              # assets del diseño (fondo, logo, copas, marcas de la X, scanlines…)
docs/diseno/      # maquetas y guía de estilo (Claude Design): se siguen al pie de la letra
motor2/           # [COPIA FIJADA] Motor2 (ES modules + worker.js + datos/) — NO TOCAR a mano
motor.js          # [DADO] motor v1, solo pieza histórica de la línea de tiempo — NO TOCAR
selecciones_mundial2026.json  # [DADO] colores de las 48 + Perú extra — NO TOCAR
pruebas/          # probar_mf.mjs (Playwright de punta a punta), sorteo.test.mjs, hojas_sprites.cjs,
                  # capturas_sprites.mjs (capturas, rendimiento y sonido)
CLAUDE.md         # este archivo
```
Prueba: `node pruebas/probar_mf.mjs [--capturas <carpeta>]` (servidor estático propio; falla
ante errores de consola, excepciones o HTTP ≥ 400). Tests del sorteo: `node --test pruebas/sorteo.test.mjs`.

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
- `window.__peruTest = true` → fuerza la leyenda de Perú en el próximo PLAY del Mundial (o en la próxima ruleta del demo).
- `window.__comboTest = "directo"|"barrida"|"aereo"|"energia"` → fuerza ese combo.
- `window.__fatalityTest = 0|1` → fuerza el remate final (0 ráfaga, 1 golazo cósmico).
- `Sonido.estadoMusica()` → `{ chiptune, muteado, paso }` (el tema de combate suena, si está en silencio y por qué semicorchea va).
- `window.__velocidadCombate = 10` → acelera la animación del combate (pruebas).
- `window.__mfListo` (true cuando `init()` terminó) → para pruebas.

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

// Torneos paso a paso (Modo Admin), con el sorteo del administrador:
const inst = Motor2.torneoUCL.crear(params, calendario, { semilla, desde: "cero", incertidumbre: false });
//   Mundial: Motor2.torneoMundial.crear(params, { formato: 48, grupos, anfitriones, partidos: [] }, …)
//   REINICIAR de las llaves: los partidos de grupos/liga van como estado "jugado" y desde: "hoy".
inst.siguiente()   // → { ronda, partidos: [{ id, fase, jornada?, grupo?, pierna, local, visita,
                   //      neutral, gl, gv, prorroga, penales, eventos, real }], llaves }
inst.estado()      // → tabla | grupos + terceros, cuadro, elo, equipos (panel), campeon
Motor2.probPartido(idL, idV, { neutral, params, elo })  // → { pL, pE, pV, lambdas } (a 90')
```
`params` = `PARAMS.champions` (params_ucl.json) o `PARAMS.mundial` (params_mundial.json).

## El minijuego — flujo exacto

1. **INICIO.** Logo, **[MUNDIAL]** y **[CHAMPIONS]**, ACTUALIZAR DATOS y el récord del día.
   Teclado: flechas, ESPACIO/ENTER.
2. **SELECCIÓN (rejilla).** 48 banderas o 36 escudos pixel art; el jugador elige los dos
   equipos (cursores rojo y cian), PLAY lleva al VS. Al pasar el mouse, la **ficha** muestra
   solo nombre, Elo, ataque, defensa y forma (últimos 5). MODO ADMIN en la esquina superior.
   Las **ruletas a la mitad** quedan para el modo demo (y la leyenda de Perú, solo Mundial).
3. **Predicción.** El usuario **elige el equipo que cree que ganará** (y, opcional, el marcador
   exacto). Eso es su predicción (no controla la pelea).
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

## Modo Admin (`admin.js`, `llaves.js`, `cierre.js`)

Pantalla por pantalla, con botón SIGUIENTE entre fases y pestañas que se habilitan al llegar:
- **SORTEO**. Mundial: 12 grupos [AUTOMÁTICO] (bombos y restricciones de confederación del sorteo
  real, `sorteo.js`) o [MANUAL] (arrastrar banderas). Champions: 4 bombos de 9 [AUTOMÁTICO] /
  [MANUAL] y luego los 8 rivales de cada club (2 por bombo, 1 en casa y 1 fuera, sin rivales del
  mismo país; backtracking con reinicio) repartidos en 8 jornadas.
- **GRUPOS / LIGA**. [SIMULAR JORNADA] juega la jornada con Motor2 (torneo `desde: "cero"`,
  `incertidumbre: false`); tablas con animación y los desempates de Motor2; clasificados
  iluminados, eliminados apagados. REPETIR vuelve a jugar la fase con el mismo sorteo.
- **LLAVES** (un canvas, lógica del Modo FIFA): por ronda la línea dorada lleva al ganador a la
  casilla siguiente y el perdedor queda tachado con la X pixelada. Champions: playoff (etapa
  previa en la columna exterior) → octavos → … → final, ida y vuelta juntas por clic; Mundial:
  dieciseisavos → final. REINICIAR vuelve a jugar las llaves con grupos/liga fijos.
- **Final y campeón**: la final se juega como combate pixel art (`verEnPelea`, exhibición) y
  pasa por la celebración de siempre; luego la página CAMPEÓN (copa, confeti, peleador con su
  palette swap, insignia y recorrido).
- **ESTADÍSTICAS**: partidos por fase con marcador, goles esperados (λ a 90') y probabilidad
  previa (1X2 a 90', con el Elo de antes de la ronda). Sin posesión ni tiros: Motor2 no los modela.
- **Panel del equipo** (clic en una fila o casilla): Elo inicial y actual, forma y la curva del Elo
  ronda a ronda. La simulación usa K_sim = 0 (validado, MODELO §7.6): ese Elo se calcula con la K
  de `elo_params` solo para mostrar, y el panel lo dice.
- El modo demo no interrumpe el Modo Admin ni la final en pelea.

## Actualizar datos (`datosapi.js`)

Modal del diseño `Modal-Datos`: proveedor (API-FOOTBALL por defecto o FOOTBALL-DATA.ORG) y la API
key del jugador, con el aviso visible "Tu clave se usa solo en esta sesión y no se guarda".
ACTUALIZAR recarga los params y el calendario publicados por Simulador Champions (copia local si
no responden), baja resultados y calendario de las dos competiciones y aplica desde hoy:
resultados a 90' (más prórroga y penales), cruces nuevos, Elo (K de `elo_params`, solo partidos
posteriores a `fecha_corte`) y forma; la ficha se recalcula. El ajuste del modelo sigue en
GitHub Actions. Sin clave, el juego usa los últimos datos publicados. football-data.org solo
responde CORS al origen exacto `http://localhost` (puerto 80; ni Pages ni `localhost:8000`), y el modal lo avisa; el formato de API-Football está como TODO(verificar).

## Colores dinámicos (clave)

Cada equipo trae en `datos/*.json` su campo `visual` (forma del escudo, color1-3, símbolo,
patrón, cuello, ribete, short y medias), tomado de las fichas del kit de Claude Design
(`docs/diseno/sprites/`). `sprites.js` dibuja todo en canvas con `image-rendering: pixelated` y
**escalas enteras**, y guarda cada sprite una sola vez en caché:
- **Escudos 48×48 y 96×96** (36 clubes, originales: forma genérica, símbolo genérico, código de 3
  letras) y **banderas 48×32 con onda** (48 + Perú): primero la matriz de paleta de la hoja del
  diseño (`sprites_datos.js`, idéntica al píxel); si falta, el generador paramétrico.
- **Camisetas 64×64** con su patrón (lisa, rayas, franjas, banda, mitades, mangas…), cuello,
  ribetes, contorno de 1 px y sombreado de 3 tonos, más **short y medias**.
- **Peleadores**: se conservan los avatares 16×22 y en cada cuadro (idle, walk, golpe, patada,
  block, K.O.) se pinta el uniforme real sobre el torso, el short y las medias.
- **Contraste**: si los dos kits chocan (`Sprites.parKits`), el 2P viste el **suplente** (color1 y
  color2 intercambiados, Kit-Suplente); si aun así se parecen, el 2P se oscurece 45 %.
**Prohibido** copiar escudos reales o logos de UEFA/FIFA/marcas. Hojas de verificación:
`docs/figuras/sprites_escudos_ucl.png`, `sprites_camisetas_ucl.png`, `sprites_banderas.png`,
`sprites_camisetas_mundial.png` y `sprites_comparacion.png` (`node pruebas/hojas_sprites.cjs`).

## Audio

- **Todo procedural** (Web Audio API, sin archivos de audio ni samples): SFX (golpe, gol, caramelo,
  pitido final, campana…), el tema de combate y los efectos especiales.
- **Tema de combate**: chiptune épico original en re menor a 152 BPM (16 compases: bajo galopante,
  arpegio de pulso, melodía con vibrato y batería), secuenciado con el reloj de audio.
- **K.O. arcade** (`sfx.koArcade`) al ganar un equipo: golpe, cámara lenta y la voz «K.O.»
  sintetizada por formantes con eco; luego `sfx.gana` y la campana. Es un K.O. *al estilo* de las
  recreativas de lucha: ninguna voz, melodía ni efecto se copia de Street Fighter ni de otro juego.
- **Campeón del Mundial** (`sfx.campeonMundial`): redoble de timbales, platillo, fanfarria de metales,
  fuegos artificiales y tribuna; en pantalla, fuegos artificiales pixel, rayos dorados y destello
  (Modo Admin y Modo FIFA). La Champions mantiene su jingle de siempre.
- Botón **mute/volumen** siempre visible. El audio arranca solo tras una interacción del usuario.

## Propiedad intelectual

"Estilo parecido a Street Fighter" = inspiración estética, **no copia**. Peleadores, sprites,
fuentes, SFX y escudos **100% originales**. Prohibido personajes, nombres y logos de franquicias,
escudos de clubes y logos de UEFA/FIFA (registro ante INDECOPI). Banderas nacionales y colores
de selección y de club sí se pueden usar.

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

## Decisiones (rediseño arcade: 2 competiciones, rejilla, Modo Admin)

- `motor.js` ya no se carga: el juego usa solo Motor2; v1 queda enlazado en la LÍNEA DE
  TIEMPO (GEN 3) y Motor2 es la GEN 4.
- El duelo de la Apuesta es en sede neutral (`isNeutral: true`) en ambas competiciones.
- La interfaz tipo panel de la primera Fase 8 (`torneo.js`) se retiró; se conservan el selector
  de competición, la integración de Motor2 y los datos.
- Escudos: una sola silueta genérica para los 36 clubes (el pedido decía 3 o 4 variantes): el
  diseño de Claude Design usa una; la variedad va en los colores y el código.
- El sorteo manual del Mundial no aplica las restricciones de confederación (el administrador
  decide); el automático sí. Todo sorteo propio se juega `desde: "cero"`.
- Champions: el diseño de LLAVES empieza en octavos; el playoff se agregó como etapa previa en la
  columna exterior, con VER OCTAVOS para pasar al cuadro. Ida y vuelta se juegan con un clic.
- REINICIAR de las llaves exige el mismo orden de grupos/liga (un empate total se decide por
  sorteo y otra semilla podría ordenarlo distinto).
- ESTADÍSTICAS: en la Champions cada pierna es una tarjeta (la vuelta muestra el global).
- La final en pelea es una exhibición: no cuenta en caramelos, TOP DEL DÍA ni marcador del día.
- Las decisiones con su porqué están en `docs/decisiones.md` de Simulador Champions.

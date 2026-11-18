# CLAUDE.md — Mundial Fighter

Memoria de proyecto para Claude Code. Lee esto antes de escribir o modificar código.

## Qué es este proyecto

Web en **HTML + CSS + JavaScript vanilla** (sin frameworks, sin build). Se ejecuta con la
extensión **Live Server** de VS Code (servida por HTTP). Una sola app con **3 pantallas**
y una **navegación superior** para moverse entre ellas:

1. **Inicio** — presenta el proyecto y su **impacto**. Es la pantalla de aterrizaje.
2. **Línea de tiempo** — la **evolución** del proyecto (`customtkinter` + Gauss–Poisson →
   `PyQt6` + motor GLM doble → este minijuego web), en formato timeline.
3. **Minijuego "Mundial Fighter"** *(lo más importante, máximo pulido)* — juego de pelea 2D
   pixelart entre selecciones del **Mundial 2026** con mecánica de predicción y **caramelos**.

## Reglas duras (no negociables)

1. **NO reimplementar la matemática.** `motor.js` ya está programado y probado. Impórtalo
   con `<script src="motor.js"></script>` (objeto global `window.Motor`) y llámalo. Nunca
   reescribas Poisson, λ, cuotas ni penales.
2. **NO crear ni modificar `motor.js` ni `selecciones_mundial2026.json`.** Son entradas fijas.
   Si algo falla, ajusta la capa de UI, no el motor ni la data.
3. **Carga de datos por `fetch`** (el proyecto corre con Live Server, hay HTTP):
   ```js
   const data = await (await fetch('selecciones_mundial2026.json')).json();
   const selecciones = data.selecciones;   // 48 países
   const extras = data.extras;             // Perú (no clasificó) — opcional
   ```
   No existe `datos.js`. (Si lo ves, está obsoleto: bórralo.)
4. **Sin dependencias externas ni CDNs.** Todo local/offline; Live Server solo sirve archivos.
5. **Sin `localStorage` ni `sessionStorage`.** Todo el estado (caramelos, ronda actual) en
   variables JS en memoria.

## Estructura de archivos

```
index.html        # nav superior + las 3 pantallas; <script src="motor.js"> antes de la app
estilos.css       # estética retro/pixel, responsive razonable (desktop primero)
app.js            # router de pantallas + lógica del minijuego (ruletas, combate, caramelos)
motor.js          # [DADO] motor matemático — NO TOCAR
selecciones_mundial2026.json  # [DADO] 48 selecciones + Perú extra — NO TOCAR
CLAUDE.md         # este archivo
```
(Puedes separar `app.js` en `router.js` + `juego.js` si ayuda, pero mantén pocos archivos.)

## Extras de feria (implementados en app.js)

- **Modo demo / attract mode**: tras 60 s sin actividad (`DEMO_ESPERA_MS`), el juego se juega
  solo en bucle con banner "TOCA PARA JUGAR"; cualquier toque/tecla lo corta. El reloj de
  inactividad se reinicia con clics/teclas **y con cada cambio de fase** (si la partida avanza,
  alguien juega); el demo nunca interrumpe un combate en curso ni un panel abierto. Sus
  partidas NO cuentan en el marcador del día. Flag de prueba: `window.__demoMs = 1500`.
- **Marcador del día** (`Dia`): aciertos, victorias totales, caramelos repartidos y mejor racha.
  Solo en memoria (se reinicia al recargar) — regla de no-storage intacta.
- **Panel "la matemática del duelo"**: botón en el resultado; repite el duelo 400 veces con
  `Motor.simularDuelo` (Monte Carlo, solo API pública) y muestra % de victoria, prórroga/penales,
  λ̂ e histogramas de goles con el resultado real resaltado.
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
- **Perfiles de juego** (`mostrarPerfiles`): panel con las 5 stats de ambos países en barras
  enfrentadas (defensa invertida: menos tiros concedidos = barra más larga). Es la herramienta
  de scouting del jugador — datos sí, probabilidades no.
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
  Todo con `Motor.simularDuelo` y SFX ya existentes; no toca el minijuego ni los caramelos.
- **Cursor de guante** + **cortinilla pixel** entre pantallas/fases (`transicionPixel`) +
  **CRT enriquecido** (viñeta y flicker en CSS) + **cielo vivo** (nubes a la deriva o
  estrellas con fugaces según la arena).

## Flags de prueba (consola del navegador)

- `window.__demoMs = 1500` → acelera la espera del modo demo.
- `window.__peruTest = true` → fuerza el easter egg de Perú en la próxima ruleta.
- `window.__comboTest = "directo"|"barrida"|"aereo"|"energia"` → fuerza ese combo.
- `window.__fatalityTest = 0|1` → fuerza el remate final (0 ráfaga, 1 golazo cósmico).
- `Sonido.estadoMusica()` → estado de pistas/volumen/fades.

## API de `motor.js` (objeto global `window.Motor`)

```js
// Selección = { nombre, code, confederacion, grupo, colorPrimario, colorSecundario,
//               tiros_arco, conversion, tiros_concedidos, posesion, racha }

// (Opcional, solo como "pista" de probabilidad en la pantalla VS — el premio NO depende de esto)
Motor.calcularCuotas(teamA, teamB, { nSims: 2000, seed: 7 })
//   → { probA, probB, cuotaA, cuotaB, favorito }

// Duelo real (1 sola vida: 90' → prórroga → penales). Decide el ganador REAL:
Motor.simularDuelo(teamA, teamB, { seed: 12345 })
//   → { golesA, golesB, marcador, ganador, perdedor, ganadorIdx (0=A,1=B),
//       huboProrroga, huboPenales, marcadorPenales, eventos, seed }
//   eventos = [{ minuto, lado:"home"|"away" }, ...] ordenado → animar gol a gol.
```

## El minijuego — flujo exacto

1. **START.** Pantalla 2D con un botón grande **"START"**.
2. **Ruletas a la mitad.** Al iniciar aparecen **dos barras verticales** (izquierda y derecha)
   que giran como *ruletas a la mitad* (carruseles no circulares) mostrando banderas de países
   al azar, con un **"VS" 2D** en el centro. Cada ruleta se detiene en un país aleatorio
   (de las 48; extras/Perú opcional).
3. **Predicción.** El usuario **hace clic en la bandera del país que cree que ganará**. Eso es
   su predicción (no controla la pelea).
4. **Combate 2D.** Tras elegir, dos peleadores pixelart **con los colores distintivos de cada
   país** empiezan a combatir. Arriba: **dos barras de vida** (una por país) con sus **nombres
   estilo Street Fighter**.
   - Llama a `Motor.simularDuelo`. Anima la pelea siguiendo `eventos`: cada gol = **daño** a la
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
  `app.js`; nunca se altera la matemática de `motor.js`). Indicador visible en la pantalla de
  predicción y en el HUD del combate desde la ronda 2; la ronda 1 no muestra nada. El easter
  egg de Perú lo ignora (la leyenda siempre gana).
- Muestra siempre el **contador de caramelos** y la **ronda actual (1/2/3)**. Al terminar la
  escalera (victoria total, derrota o retirada) el botón **"VOLVER AL START"** (`volverAlStart`)
  regresa a la pantalla START — así el TOP DEL DÍA se ve entre partida y partida. En modo demo
  el guion contempla el START unos segundos y sigue solo.
- (Si quieres usar `calcularCuotas`, solo como pista visual de quién es favorito. El premio es
  fijo según la escalera, no depende de la cuota.)

## Colores dinámicos (clave)

Cada peleador se tiñe con `colorPrimario` (cuerpo/uniforme) y `colorSecundario` (detalles) de su
país, vía **palette-swap en runtime**. Un único sprite genérico recoloreable, NO 48 sprites.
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

- El motor usa `media_xg_liga = 1.2` (≈ Mundial real). No cambiar salvo petición explícita.
- **Perú no clasificó**: vive en `data.extras`, opcional para demos de color.
- Las 5 stats por selección son **estimaciones modeladas** (nivel/ranking/forma ~ene–mar 2026),
  no oficiales. Editables en el JSON. El motor las consume tal cual.

### Por qué la web no da los mismos números que el script GLM de la tesis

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

- Nombres y comentarios en español, consistentes con `motor.js`.
- JS moderno (const/let, async/await para el fetch), sin transpilar.
- Mantén bajo el número de archivos; no sobre-ingenierices.

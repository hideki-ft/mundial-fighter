# Diseño de la interfaz (Claude Design)

Copia literal del proyecto de Claude Design «Mundial Fighter · Interfaz» (24 tableros de
pantallas + 21 del kit de insignias: `Kit-*`, `Forma-*`, `Patron-*`).
Es la referencia que el juego sigue al pie de la letra. No se carga desde el juego.

- `*.dc.html`: una maqueta por pantalla (1280×720, salvo las guías).
- `canvas.json`: posición y título de cada tablero.
- `sprites/`: hojas del kit de insignias (escudos 48/96, banderas 48×32, camisetas 64×64,
  short y medias, peleadores 48×66, plantillas); ver `sprites/LEEME.md`.
- `assets/<id>.png|woff2`: imágenes y fuentes del proyecto. Las maquetas las piden como
  `/_blob/<id>`; para verlas en local hay que reescribir esa ruta a `assets/<id>.png`.

## Mapa de assets

| id (6) | tamaño | qué es | dónde se usa en el juego |
|---|---|---|---|
| 473a9e | 288×64 | 48 banderas 24×16 (12×4), orden de grupos A–L | convertida 1:1 a matrices de paleta en `pixelart.js` (`herramientas/generar_pixelart.py`) |
| d2a349 | 288×72 | 36 escudos 24×24 (12×3) | de aquí sale la fuente de 5 px; `pixelart.js` regenera los 36 con la plantilla y coincide píxel a píxel |
| f9ca60 | 144×24 | 6 patrones de escudo | plantilla |
| 6b98ab | 24×24 | silueta del escudo | plantilla |
| 2ffee3 | 192×88 | 48 peleadores 16×22 (Mundial) | selección |
| 38c982 | 192×66 | 36 peleadores 16×22 (Champions) | selección |
| 4e4943 | 264×88 | logo MUNDIAL FIGHTER | inicio |
| 26897f / 48eecb | 32×34 | trofeo dorado / plateado (originales, no son copas reales) | inicio, llaves, campeón |
| 45ffa3 | 72×40 | rótulo VS | VS |
| 1e4be1 | 88×49 | rótulo K.O. | combate |
| 96d5f7 | 80×16 | marcas X / tachado | llaves |
| 5d044e / b79f2a | 16×22 | peleador celebrando | campeón |
| de2b93 / ff6a90 | 16×6 | caras | HUD |
| 9a398a | 640×360 | estadio oscuro | inicio, campeón |
| 82289b / 8c28df | 640×360 | arenas de combate | combate |
| 8ec360 / b59014 | 640×360 | fondos VS en diagonal | VS |
| b357cf | 640×360 | scanlines | encima de cada pantalla |
| 80b5a2 | 24×16 | marcador de posición difuso | — |
| c011a8 | 640×360 | sin uso en las maquetas | — |

Fuentes: `06acaf` «Mundial Pixel» (Press Start 2P con tildes y Ñ a tamaño completo, licencia OFL),
`f433e8`/`d49c23` Silkscreen 400/700 (OFL), `6ef392` sin uso identificado.

Ningún asset reproduce escudos, logos ni trofeos oficiales (UEFA, FIFA o clubes).

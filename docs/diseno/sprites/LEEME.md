# Insignias, camisetas y banderas (Claude Design)

Hojas del kit de alto detalle del proyecto de Claude Design «Mundial Fighter · Interfaz»
(tableros `Kit-*`, `Forma-*` y `Patron-*` de `docs/diseno/`). Son la referencia al píxel.
El juego **no carga estos PNG**: `herramientas/extraer_insignias.py` los convierte en matrices
de paleta (`sprites_datos.js`) y `sprites.js` las dibuja en canvas.

Las maquetas piden cada hoja como `/_blob/<id>`; para verlas en local hay que reescribir esa ruta
al archivo de esta tabla (las fuentes siguen en `../assets/`).

| archivo | id (6) | tamaño | contenido |
|---|---|---|---|
| `escudos48.png` | f04a92 | 576×144 | 36 escudos 48×48 (12×3), orden de la rejilla Champions |
| `escudos96.png` | 9dcbda | 1152×288 | los mismos 36 a 96×96, dibujo propio (no es el de 48 ampliado) |
| `banderas.png` | fc2dfb | 576×160 | 48 banderas 48×32 con onda (12×5), orden de grupos A–L, + Perú (casilla 49) |
| `camisetas_ucl.png` | d36be6 | 768×192 | 36 camisetas 64×64 |
| `camisetas_mundial.png` | 9b75ba | 768×320 | 48 camisetas 64×64 + Perú |
| `kit_ucl.png` | ab3b41 | 768×84 | 36 short (36×26) + medias (24×26) en casillas 64×28 |
| `kit_mundial.png` | 7ffdea | 768×140 | 48 + Perú |
| `peleador_ucl.png` | e4078b | 576×198 | 36 peleadores 48×66 (guardia) |
| `peleador_mundial.png` | 91cddb | 576×330 | 48 + Perú |
| `peleador_cuadros.png` | bab6c0 | 624×66 | 13 cuadros del peleador (12 poses + espalda), Barcelona |
| `peleador_espalda.png` | 915456 | 576×66 | 12 espaldas con el número |
| `peleador_extra.png` | 2b4695 | 288×66 | 6 peleadores sueltos (Kit-Combate, Kit-Suplente) |
| `suplente.png` | 120096 | 192×64 | Bayern, Liverpool titular, Liverpool suplente |
| `patrones.png` | 8a4815 | 576×64 | plantilla ABC con los 9 patrones de camiseta |
| `patrones_peleador.png` | bed03b | 432×66 | los 9 patrones sobre el peleador |
| `cuellos.png` | 2548ee | 192×64 | cuellos redondo, v y polo |
| `simbolos.png` | 8b7da9 | 864×96 | los 9 símbolos genéricos en un escudo redondo ABC |

Los escudos son **originales**: forma, colores propios, símbolo genérico (estrella, corona, ola,
torre, balón, sol, rayo, montaña, rombo) y el código de 3 letras. Ninguno reproduce el escudo, el
logo ni la marca de un club, de la UEFA o de la FIFA.

Los peleadores 48×66 del diseño no se usan en el juego: el dueño pidió conservar los avatares
actuales y cambiarles solo la camiseta (ver `docs/decisiones.md` de Simulador Champions).

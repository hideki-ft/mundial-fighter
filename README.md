# Mundial Fighter ⚽🥊

Juego arcade de pelea 2D pixel art con **dos competiciones** —el **Mundial 2026** (48 selecciones)
y la **Champions 2026-27** (36 clubes)— y **dos modos**:

- **Modo Apuesta**: eliges en la rejilla al equipo que crees que gana (1P) y a su rival (2P), ves
  la pelea y subes una escalera de caramelos (1 → 2 → 4 🍬), con riesgo y retirada.
- **Modo Admin** (esquina de SELECCIÓN): el torneo pantalla por pantalla —sorteo automático o
  manual, grupos o fase de liga con SIMULAR JORNADA, llaves en un solo lienzo, la final como
  combate, el campeón y las estadísticas de cada partido.

**ACTUALIZAR DATOS** (en INICIO) descarga los resultados nuevos con *tu propia* API key; la clave
vive solo en la memoria de la pestaña: nunca en el navegador, el repo ni los registros.

Detrás de cada partido está **Motor2**, el motor del *Simulador Champions v2*: un modelo
Dixon–Coles **estimado con datos** y validado fuera de muestra, que simula 90', prórroga y
penales.

## ▶ Jugar

**https://hideki-ft.github.io/mundial-fighter/**

## Pantallas

1. **Inicio**: el proyecto y su impacto.
2. **Línea de tiempo**: la evolución, de `customtkinter` + Gauss–Poisson a `PyQt6` + GLM doble y a esta web.
3. **Minijuego**: INICIO (MUNDIAL o CHAMPIONS) → SELECCIÓN en rejilla → VS → combate → resultado
   y caramelos; o MODO ADMIN. Si nadie toca nada, arranca el modo demo con las ruletas. Al pie de
   Inicio hay un **modo secreto**.

## Ejecutar en local

Es HTML + CSS + JavaScript sin dependencias ni build, pero necesita HTTP (usa `fetch` y módulos ES):

- VS Code → extensión **Live Server** → *Open with Live Server*, o
- `python -m http.server 8000` y abrir http://localhost:8000

Para ACTUALIZAR DATOS con **football-data.org** hay que abrirlo en `http://localhost` sin número de
puerto (`python -m http.server 80`): su API solo autoriza ese origen exacto. Desde GitHub Pages,
Live Server o `localhost:8000` el navegador bloquea la respuesta.

## Estructura

| Archivo | Qué es |
|---|---|
| `index.html` | Navegación y pantallas del escenario 1280×720 |
| `estilos.css` · `escenario.css` | Estética retro / pixel y las pantallas del diseño (`docs/diseno/`) |
| `app.js` | Router, Modo Apuesta, combate, celebración, Modo FIFA y extras |
| `arcade.js` | INICIO, SELECCIÓN en rejilla y TOP DEL DÍA |
| `sprites.js` · `sprites_datos.js` | Insignias del kit (Claude Design): 36 escudos 48/96, 49 banderas 48×32 con onda, camisetas 64×64, short y medias, y el uniforme de los peleadores. `sprites_datos.js` son las hojas del diseño como matrices de paleta; `sprites.js` las dibuja en canvas (con caché) y trae un generador paramétrico de respaldo |
| `herramientas/` | `extraer_insignias.py` (hojas del diseño → `sprites_datos.js`), `generar_datos.mjs` (fichas y campo `visual` de los equipos), `generar_alias.mjs` |
| `sorteo.js` · `admin.js` · `llaves.js` · `cierre.js` | Modo Admin: sorteos, grupos/liga, llaves, campeón y estadísticas |
| `datosapi.js` | ACTUALIZAR DATOS (API-Football o football-data.org con la key del jugador) |
| `datos/` | `mundial2026.json`, `ucl2026.json` (fichas desde Motor2) y `alias_api.json` |
| `motor2/` | Copia fijada de Motor2 y sus datos (`datos/params_*.json`, calendario). **No se edita a mano**: se actualiza con `scripts/sincronizar_motor.sh` del repo Simulador Champions; `motor2/VERSION` dice de qué commit viene |
| `motor.js` | Motor v1 (Poisson + GLM). Histórico: ya no lo usa el juego |
| `selecciones_mundial2026.json` | Banderas y colores de las 48 selecciones (las fuerzas vienen de Motor2) |
| `pruebas/probar_mf.mjs` | Prueba de punta a punta con Playwright: Apuesta y Admin en las dos competiciones |
| `pruebas/sorteo.test.mjs` | Reglas de los sorteos en muchas semillas (`node --test`) |
| `pruebas/hojas_sprites.cjs` | Rearma las hojas de insignias desde `sprites.js` y las compara píxel a píxel con las del diseño (`docs/figuras/sprites_*.png`) |
| `pruebas/capturas_sprites.mjs` | Capturas de rejilla, ficha, VS y combate con kits parecidos, tiempo de carga de la rejilla, fps del combate y prueba del sonido |

## Pruebas

```bash
node pruebas/probar_mf.mjs                      # levanta su propio servidor estático
node pruebas/probar_mf.mjs --capturas <carpeta> # además guarda capturas mf_*.png
node --test pruebas/sorteo.test.mjs
node pruebas/hojas_sprites.cjs                  # hojas sprites_*.png y diferencia con el diseño
node pruebas/capturas_sprites.mjs               # capturas sprites_*.png, rendimiento y sonido
```

Falla si hay un error de consola, una excepción de página, una respuesta HTTP ≥ 400 o un pedido a
un host externo no simulado. Las capturas del último pase están en `docs/figuras/`.

## Créditos

- Sprites, banderas, escudos de club, camisetas, SFX y código: originales (kit de insignias de
  Claude Design). Sin escudos ni logos oficiales (UEFA, FIFA, clubes) ni marcas: los escudos son
  diseños propios con forma genérica, símbolo genérico, el código de 3 letras y colores propios.
- Audio 100 % procedural (Web Audio): tema de combate chiptune, K.O. arcade con voz sintetizada,
  fanfarria y fuegos del campeón del Mundial. Nada se copia de otros juegos.
- Modelo y parámetros: Motor2, del *Simulador Champions v2* (mismo equipo).

# Mundial Fighter ⚽🥊

Simulador arcade del **Mundial 2026**: un juego de pelea 2D pixel art entre selecciones donde
predices al ganador y subes una escalera de caramelos (1 → 2 → 4 🍬). Detrás de cada combate
hay un modelo estadístico (GLM + Poisson) que simula el partido real: 90', prórroga y penales.

## ▶ Jugar

**https://hideki-ft.github.io/mundial-fighter/**

## Pantallas

1. **Inicio**: el proyecto y su impacto.
2. **Línea de tiempo**: la evolución, de `customtkinter` + Gauss–Poisson a `PyQt6` + GLM doble y a esta web.
3. **Minijuego**: ruletas, predicción, combate y caramelos. Al pie de Inicio hay un **modo secreto**.

## Ejecutar en local

Es HTML + CSS + JavaScript sin dependencias ni build, pero necesita HTTP (usa `fetch`):

- VS Code → extensión **Live Server** → *Open with Live Server*, o
- `python -m http.server 8000` y abrir http://localhost:8000

## Estructura

| Archivo | Qué es |
|---|---|
| `index.html` | Navegación y las 3 pantallas |
| `estilos.css` | Estética retro / pixel |
| `app.js` | Router de pantallas y lógica del juego |
| `motor.js` | Motor matemático (Poisson, λ, prórroga, penales) |
| `selecciones_mundial2026.json` | 48 selecciones con sus 5 estadísticas (estimaciones modeladas) |
| `musica/` | Pistas de combate y su manifiesto `pistas.json` |

## Créditos

- Sprites, banderas, SFX y código: originales.
- Música de combate: covers 8-bit de temas de *Street Fighter®* — © CAPCOM Co., Ltd.
  Uso exclusivamente educativo y sin fines de lucro; los derechos de las melodías pertenecen a sus titulares.

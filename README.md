# Mundial Fighter ⚽🥊

Simulador arcade de fútbol con **dos competiciones** —la **Champions 2026-27** (36 clubes) y el
**Mundial 2026** (48 selecciones)— y **dos modos**:

- **Modo Apuesta**: un juego de pelea 2D pixel art donde predices al ganador de cada duelo y subes
  una escalera de caramelos (1 → 2 → 4 🍬).
- **Modo Torneo**: el torneo completo ronda a ronda —tabla de liga de 36 o 12 grupos, cuadro hasta
  la final— con la probabilidad de ser campeón actualizada en vivo (2 000 torneos de Montecarlo
  en un Web Worker después de cada ronda). Arranca *desde hoy* (con los resultados reales ya
  jugados) o *desde cero*.

Detrás de cada partido está **Motor2**, el motor del *Simulador Champions v2*: un modelo
Dixon–Coles **estimado con datos** y validado fuera de muestra, que simula 90', prórroga y
penales.

## ▶ Jugar

**https://hideki-ft.github.io/mundial-fighter/**

## Pantallas

1. **Inicio**: el proyecto y su impacto.
2. **Línea de tiempo**: la evolución, de `customtkinter` + Gauss–Poisson a `PyQt6` + GLM doble y a esta web.
3. **Minijuego**: elige competición y modo; ruletas, predicción, combate y caramelos, o el torneo
   completo. Al pie de Inicio hay un **modo secreto**.

## Ejecutar en local

Es HTML + CSS + JavaScript sin dependencias ni build, pero necesita HTTP (usa `fetch` y módulos ES):

- VS Code → extensión **Live Server** → *Open with Live Server*, o
- `python -m http.server 8000` y abrir http://localhost:8000

## Estructura

| Archivo | Qué es |
|---|---|
| `index.html` | Navegación y pantallas (incluida la del Modo Torneo) |
| `estilos.css` | Estética retro / pixel |
| `app.js` | Router de pantallas, Modo Apuesta, Modo FIFA y extras |
| `torneo.js` | Modo Torneo: tabla, grupos, cuadro, panel de equipo y Montecarlo en vivo |
| `motor2/` | Copia fijada de Motor2 y sus datos (`datos/params_*.json`, calendario). **No se edita a mano**: se actualiza con `scripts/sincronizar_motor.sh` del repo Simulador Champions; `motor2/VERSION` dice de qué commit viene |
| `motor.js` | Motor v1 (Poisson + GLM). Histórico: ya no lo usa el juego |
| `selecciones_mundial2026.json` | Banderas y colores de las 48 selecciones (las fuerzas vienen de Motor2) |
| `musica/` | Pistas de combate y su manifiesto `pistas.json` |
| `pruebas/probar_mf.mjs` | Prueba de punta a punta con Playwright: las 4 combinaciones hasta el final |

## Pruebas

```bash
node pruebas/probar_mf.mjs                      # levanta su propio servidor estático
node pruebas/probar_mf.mjs --capturas <carpeta> # además guarda capturas mf_*.png
```

Falla si hay un error de consola, una excepción de página o una respuesta HTTP ≥ 400.

## Créditos

- Sprites, banderas, camisetas, SFX y código: originales. Sin escudos ni logos oficiales
  (UEFA, FIFA, clubes): solo códigos de 3 letras y colores propios.
- Modelo y parámetros: Motor2, del *Simulador Champions v2* (mismo equipo).
- Música de combate: covers 8-bit de temas de *Street Fighter®* — © CAPCOM Co., Ltd.
  Uso exclusivamente educativo y sin fines de lucro; los derechos de las melodías pertenecen a sus titulares.

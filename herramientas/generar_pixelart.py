"""Genera pixelart.js a partir de la hoja de banderas y la plantilla de escudos del diseño.

Uso (desde la raíz de mundial-fighter):  python3 herramientas/generar_pixelart.py
Requiere Pillow. Las banderas se copian 1:1 de la hoja del diseño; los escudos se generan con la
plantilla (silueta + 6 patrones + fuente de 5 px) y los colores de motor2/datos/params_ucl.json.
"""
import json
from pathlib import Path
from PIL import Image
RAIZ = Path(__file__).resolve().parent.parent
A = str(RAIZ / 'docs/diseno/assets') + '/'
ORDEN_B = ("MEX RSA KOR CZE CAN BIH QAT SUI BRA MAR HAI SCO USA PAR AUS TUR GER CUW CIV ECU NED JPN SWE TUN "
           "BEL EGY IRN NZL ESP CPV KSA URU FRA SEN IRQ NOR ARG ALG AUT JOR POR COD UZB COL ENG CRO GHA PAN").split()
ORDEN_E = ("PSG BAY RMA LIV INT MCI ARS BAR ATM BVB ROM SCP AVL FCP MUN BRU BET PSV FEY LIL BOD NAP RBL VIL "
           "FEN SHA GAL SLA SLO VFB AEK LAS COM LEN VIK SAB").split()
NOMBRES_PATRON = ['mitad', 'banda', 'bastones', 'faja', 'cheuron', 'cuartos']
hx = lambda p: '#%02x%02x%02x' % p[:3]

def extraer_glifos(hoja):
    """Fuente proporcional de 5 px: segmenta el código blanco de cada escudo del diseño (filas 10–14)."""
    glifos = {}
    for n, cod in enumerate(ORDEN_E):
        r, c = divmod(n, 12)
        blanco = lambda x, y: hoja.getpixel((c*24+x, r*24+y))[:3] == (255, 255, 255)
        cols = [x for x in range(24) if any(blanco(x, y) for y in range(10, 15))]
        grupos, g = [], [cols[0]]
        for x in cols[1:]:
            if x == g[-1] + 1: g.append(x)
            else: grupos.append(g); g = [x]
        grupos.append(g)
        assert len(grupos) == len(cod), cod
        for letra, g in zip(cod, grupos):
            gl = [''.join('1' if blanco(x, y) else '0' for x in g) for y in range(10, 15)]
            assert glifos.setdefault(letra, gl) == gl, (letra, cod)
    return glifos

SIMB = '0123456789abcdef'

# ── banderas ──
hoja = Image.open(A + '473a9edf38576aa9e6fe927e0623860c.png').convert('RGBA')
banderas = {}
for n, cod in enumerate(ORDEN_B):
    r, c = divmod(n, 12)
    pal, filas = [], []
    for y in range(16):
        f = ''
        for x in range(24):
            h = hx(hoja.getpixel((c*24+x, r*16+y)))
            if h not in pal: pal.append(h)
            f += SIMB[pal.index(h)]
        filas.append(f)
    assert len(pal) <= 7, (cod, pal)
    banderas[cod] = (pal, filas)
# Perú (extra, solo en el Mundial de la ruleta/demo): bandera civil, tercios verticales 8+8+8
banderas['PER'] = (['#d91023', '#ffffff'], ['000000001111111100000000'] * 16)

# ── plantilla de escudos: 6 patrones (o = contorno, 1 = color 1, 2 = color 2) ──
tpl = Image.open(A + 'f9ca6094a839fd2f6b978189600b35de.png').convert('RGBA')
ROL = {'#e8e8f0': 'o', '#ffd400': '1', '#ffe772': '1', '#3a3a6a': '2', '#9292ad': '2'}
patrones = []
for i in range(6):
    filas = []
    for y in range(24):
        f = ''
        for x in range(24):
            p = tpl.getpixel((i*24+x, y))
            f += ROL[hx(p)] if p[3] else '.'
        filas.append(f)
    patrones.append(filas)
glifos = extraer_glifos(Image.open(A + 'd2a349318f3a865531215bc64051fb62.png').convert('RGBA'))
glifos.update({  # letras que no aparecen en los 36 códigos, dibujadas a mano con la misma rejilla
    'J': ['001', '001', '001', '101', '010'], 'Q': ['010', '101', '101', '110', '011'],
    'W': ['10001', '10001', '10101', '11011', '10001'], 'X': ['101', '101', '010', '101', '101'],
    'Z': ['111', '001', '010', '100', '111']})
p_ucl = json.load(open(RAIZ / 'motor2/datos/params_ucl.json'))['equipos']
col = {v['codigo']: v['colores'] for v in p_ucl.values()}
escudos = {}
for n, cod in enumerate(ORDEN_E):
    r, c = divmod(n, 12)
    escudos[cod] = dict(c=col[cod], p=(2*r - c) % 6)

L = []
w = L.append
w('/* ════════════════════════════════════════════════════════════════════')
w('   pixelart.js — banderas 24×16 y escudos 24×24 como DATOS (matrices de paleta)')
w('   Se dibujan en <canvas> con image-rendering: pixelated (nada de imágenes externas).')
w('   · Banderas: convertidas 1:1 de la hoja del diseño (docs/diseno/assets/473a9e…png),')
w('     cada fila es una cadena de 24 índices hex a la paleta "p" (máx. 7 colores).')
w('   · Escudos: ORIGINALES, generados con la plantilla del diseño (Guía-Plantillas):')
w('     una silueta 20×22, contorno #e8e8f0, 6 patrones asignados por posición en la')
w('     rejilla (no por el escudo real del club), los 2 colores del club, franja #0a0a14')
w('     en las filas 9–15, código de 3 letras de 5 px en blanco y brillo duro en la fila 2.')
w('     Prohibido copiar escudos reales o logos de UEFA/FIFA (registro INDECOPI).')
w('   Archivo generado por herramientas/generar_pixelart.py: no editar a mano.')
w('   ════════════════════════════════════════════════════════════════════ */')
w('"use strict";')
w('const PIXELART = (() => {')
w('  const BANDERAS = {')
for cod, (pal, filas) in banderas.items():
    w(f'    {cod}: {{ p: {json.dumps(pal)}, f: [')
    for i in range(0, 16, 4):
        w('      ' + ', '.join(json.dumps(x) for x in filas[i:i+4]) + ',')
    w('    ] },')
w('  };')
w('')
w('  /* Patrones del escudo: "." fuera, "o" contorno, "1" color 1, "2" color 2. */')
w(f'  const NOMBRES_PATRON = {json.dumps(NOMBRES_PATRON)};')
w('  const PATRONES = [')
for i, filas in enumerate(patrones):
    w(f'    [ // {NOMBRES_PATRON[i]}')
    for k in range(0, 24, 4):
        w('      ' + ', '.join(json.dumps(x) for x in filas[k:k+4]) + ',')
    w('    ],')
w('  ];')
w('')
w('  /* Fuente proporcional de 5 px de alto (extraída de los escudos del diseño). */')
w('  const GLIFOS = {')
for k in sorted(glifos):
    w(f'    {k}: {json.dumps(glifos[k])},')
w('  };')
w('')
w('  /* Los 36 clubes de la Champions 2026-27: colores del club y patrón por posición en la')
w('     rejilla de selección (fila r, columna c → (2r − c) mod 6). */')
w('  const ESCUDOS = {')
for cod, e in escudos.items():
    w(f'    {cod}: {{ c: {json.dumps(e["c"])}, p: {e["p"]} }},')
w('  };')
w('''
  const FRANJA = "#0a0a14", CONTORNO = "#e8e8f0", TEXTO = "#ffffff";
  const aRGB = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const aHex = (v) => "#" + v.map((x) => x.toString(16).padStart(2, "0")).join("");
  // brillo duro de la fila 2: c + 0,45·(255 − c), truncado (igual que el diseño)
  const aclarar = (h) => aHex(aRGB(h).map((x) => Math.floor(x + 0.45 * (255 - x))));

  /** Matriz 16×24 de colores hex (null = transparente) de la bandera `code`, o null. */
  function matrizBandera(code) {
    const b = BANDERAS[code];
    if (!b) return null;
    return b.f.map((fila) => Array.from(fila, (ch) => b.p[parseInt(ch, 16)]));
  }

  /** Matriz 24×24 del escudo original de `codigo` con colores c1, c2 y patrón 0–5. */
  function matrizEscudo(codigo, c1, c2, patron) {
    const e = ESCUDOS[codigo];
    if (c1 == null) { c1 = e ? e.c[0] : "#9a9ac0"; c2 = e ? e.c[1] : "#3a3a6a"; }
    if (patron == null) patron = e ? e.p : [...codigo].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 6;
    const P = PATRONES[patron];
    const m = P.map((fila, y) => Array.from(fila, (ch) => {
      if (ch === ".") return null;
      if (ch === "o") return CONTORNO;
      const base = ch === "1" ? c1 : c2;
      if (y === 2) return aclarar(base);
      if (y >= 9 && y <= 15) return FRANJA;
      return base;
    }));
    // código centrado: ancho = Σ anchos + 1 px entre letras; inicio = ⌈(24 − ancho)/2⌉
    const letras = [...String(codigo).toUpperCase()].map((ch) => GLIFOS[ch] || GLIFOS.X);
    const ancho = letras.reduce((s, g) => s + g[0].length, 0) + letras.length - 1;
    let x0 = Math.ceil((24 - ancho) / 2);
    for (const g of letras) {
      for (let dy = 0; dy < 5; dy++)
        for (let dx = 0; dx < g[dy].length; dx++)
          if (g[dy][dx] === "1") m[10 + dy][x0 + dx] = TEXTO;
      x0 += g[0].length + 1;
    }
    return m;
  }

  const cache = new Map();
  function aLienzo(clave, matriz) {
    if (cache.has(clave)) return cache.get(clave);
    const alto = matriz.length, ancho = matriz[0].length;
    const cv = document.createElement("canvas");
    cv.width = ancho; cv.height = alto;
    const ctx = cv.getContext("2d");
    for (let y = 0; y < alto; y++)
      for (let x = 0; x < ancho; x++)
        if (matriz[y][x]) { ctx.fillStyle = matriz[y][x]; ctx.fillRect(x, y, 1, 1); }
    cache.set(clave, cv);
    return cv;
  }
  /** Lienzo 24×16 de la bandera (o null si no existe). */
  const bandera = (code) => (BANDERAS[code] ? aLienzo("b:" + code, matrizBandera(code)) : null);
  /** Lienzo 24×24 del escudo. */
  const escudo = (codigo, c1, c2, patron) =>
    aLienzo(`e:${codigo}:${c1}:${c2}:${patron}`, matrizEscudo(codigo, c1, c2, patron));

  return { BANDERAS, ESCUDOS, PATRONES, NOMBRES_PATRON, GLIFOS, matrizBandera, matrizEscudo, bandera, escudo };
})();
if (typeof module !== "undefined") module.exports = PIXELART;''')
open(RAIZ / 'pixelart.js', 'w').write('\n'.join(L) + '\n')
print('ok', len(banderas), 'banderas', len(escudos), 'escudos')

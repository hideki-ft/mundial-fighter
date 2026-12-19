"""Convierte las hojas del kit de insignias del diseño en datos del juego.

Uso (desde la raíz de mundial-fighter):  python3 herramientas/extraer_insignias.py
Requiere Pillow. Lee docs/diseno/sprites/*.png (Claude Design) y escribe:

  sprites_datos.js                    escudos 48 y 96, banderas 48×32, camisetas 64×64 y
                                      short + medias 64×28 como matrices de paleta (al píxel)
  herramientas/insignias_params.json  parámetros visuales de cada equipo, leídos de las hojas
                                      (generar_datos.mjs los copia a datos/*.json)

Matriz de paleta: "p" = colores de la pieza, "d" = índices en filas corridas con
compresión por rachas: una letra por píxel (A = transparente, B = p[0], C = p[1]…) seguida
del largo de la racha si es mayor que 1. Ej.: "A12B3C" = 12 transparentes, 3 de p[0], 1 de p[1].

Los parámetros salen de las reglas de la hoja de estilo (Kit-Estilo):
  luz     = color + 32 % hacia blanco          sombra = color + 42 % hacia #0A0A2A
  blanco  = tres tonos fijos #FFFFFF · #E8EBF5 · #AEB6CF
y de las plantillas: cuellos.png (3 cuellos), simbolos.png (9 símbolos), Forma-*.dc.html (6 formas).
Lo que no se puede leer de las hojas se marca como null y se reporta: no se inventa.
"""
import json
import math
from collections import Counter
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
HOJAS = RAIZ / 'docs/diseno/sprites'

UCL = ("PSG BAY RMA LIV INT MCI ARS BAR ATM BVB ROM SCP AVL FCP MUN BRU BET PSV FEY LIL BOD NAP RBL VIL "
       "FEN SHA GAL SLA SLO VFB AEK LAS COM LEN VIK SAB").split()
MUN = ("MEX RSA KOR CZE CAN BIH QAT SUI BRA MAR HAI SCO USA PAR AUS TUR GER CUW CIV ECU NED JPN SWE TUN "
       "BEL EGY IRN NZL ESP CPV KSA URU FRA SEN IRQ NOR ARG ALG AUT JOR POR COD UZB COL ENG CRO GHA PAN "
       "PER").split()  # Perú: extra del modo inca (casilla 49 de cada hoja del Mundial)

# Formas de escudo según las fichas Forma-*.dc.html (ejemplo + lista "otros con esta forma").
FORMAS = {
    'banda': 'AVL MUN RBL SHA SLO LEN',
    'clasico': 'BAR LIV ROM BRU VIL SLA VIK',
    'corona': 'ATM MCI GAL VFB',
    'doble': 'FCP RMA ARS BET LIL AEK',
    'ovalado': 'SCP BAY PSV BOD LAS COM',
    'redondo': 'INT PSG BVB FEY NAP FEN SAB',
}
FORMA_DE = {c: f for f, cs in FORMAS.items() for c in cs.split()}
SIMBOLOS = 'estrella corona ola torre balon sol rayo montana rombo'.split()
CUELLOS = ['redondo', 'v', 'polo']

LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
CONTORNO = (10, 10, 20)
OSCURO = (10, 10, 42)
BLANCO = (255, 255, 255)
TONOS_BLANCO = {'luz': (255, 255, 255), 'base': (232, 235, 245), 'sombra': (174, 182, 207)}


def rd(x):
    return int(math.floor(x + 0.5))


def mezcla(c, t, f):
    return tuple(rd(a + (b - a) * f) for a, b in zip(c, t))


def hx(c):
    return '#%02x%02x%02x' % tuple(c[:3])


def tonos(c):
    """Los tonos de un color del kit (Kit-Estilo): luz, base, sombra y los derivados de la
    plantilla (profundo = sombra 25 % hacia el contorno; interior = 55 %; borde del escudito =
    base 75 % hacia el contorno)."""
    c = tuple(c)
    d = dict(TONOS_BLANCO) if c == BLANCO else {
        'luz': mezcla(c, BLANCO, 0.32), 'base': c, 'sombra': mezcla(c, OSCURO, 0.42)}
    d['prof'] = mezcla(d['sombra'], CONTORNO, 0.25)
    d['int'] = mezcla(d['sombra'], CONTORNO, 0.55)
    d['esc'] = mezcla(d['base'], CONTORNO, 0.75)
    return d


class Hoja:
    def __init__(self, nombre, w, h, cols=12):
        self.im = Image.open(HOJAS / f'{nombre}.png').convert('RGBA')
        self.w, self.h, self.cols = w, h, cols

    def pieza(self, i):
        r, c = divmod(i, self.cols)
        x0, y0 = c * self.w, r * self.h
        return [[self.im.getpixel((x0 + x, y0 + y)) for x in range(self.w)] for y in range(self.h)]


def codificar(px):
    pal, idx = [], []
    for fila in px:
        for p in fila:
            if p[3] == 0:
                idx.append(0)
                continue
            h = hx(p)
            if h not in pal:
                pal.append(h)
            idx.append(pal.index(h) + 1)
    assert len(pal) < len(LETRAS), 'demasiados colores en una pieza'
    out, i = [], 0
    while i < len(idx):
        j = i
        while j < len(idx) and idx[j] == idx[i]:
            j += 1
        out.append(LETRAS[idx[i]] + (str(j - i) if j - i > 1 else ''))
        i = j
    return {'p': pal, 'd': ''.join(out)}


def colores(px, zona=None):
    cnt = Counter()
    for y, fila in enumerate(px):
        for x, p in enumerate(fila):
            if p[3] and (zona is None or zona(x, y)):
                cnt[tuple(p[:3])] += 1
    return cnt


def familias(px):
    """Colores del kit presentes en la pieza: un color cuenta si aparecen su luz, su base y su
    sombra (el blanco, con sus tres tonos fijos). Devuelve {base: {tono: rgb}}."""
    cnt = colores(px)
    fams = {}
    for c in cnt:
        if c == CONTORNO:
            continue
        base = BLANCO if c in (TONOS_BLANCO['base'],) else c
        t = tonos(base)
        if t['luz'] in cnt and t['base'] in cnt and t['sombra'] in cnt:
            fams[base] = t
    return fams


def mapa_familias(px, fams, tonos_validos=('luz', 'base', 'sombra', 'prof')):
    """Para cada píxel, el color del kit al que pertenece (o None)."""
    inv = {}
    for base, t in fams.items():
        for k in tonos_validos:
            inv.setdefault(t[k], base)
    return [[inv.get(tuple(p[:3])) if p[3] else None for p in fila] for fila in px]


def mayoria(mapa, zona):
    cnt = Counter(f for y, fila in enumerate(mapa) for x, f in enumerate(fila) if f is not None and zona(x, y))
    return cnt.most_common()


# ── plantilla de la camiseta 64×64 (patrones.png, casilla 0: lisa ABC con cuello redondo) ──
def zonas_camiseta():
    abc = Hoja('patrones', 64, 64, 9).pieza(0)
    azul = tonos((0x0a, 0x4d, 0xa2))
    blancos = set(TONOS_BLANCO.values())
    torso, mangas, punos = set(), set(), set()
    for y in range(64):
        for x in range(64):
            c = tuple(abc[y][x][:3])
            if not abc[y][x][3] or c == CONTORNO:
                continue
            if c in (azul['luz'], azul['base'], azul['sombra'], azul['prof']):
                if x <= 12 or x >= 51:
                    mangas.add((x, y))
                elif y >= 15:
                    torso.add((x, y))
            elif c in blancos and y >= 24 and (x <= 13 or x >= 50):
                punos.add((x, y))
    return torso, mangas, punos


def contorno_cuello(px):
    return {(x, y) for y in range(4, 22) for x in range(14, 50)
            if px[y][x][3] and tuple(px[y][x][:3]) == CONTORNO}


def analizar_camiseta(px, zonas, plantillas_cuello):
    """Parámetros de una camiseta 64×64 con el esquema de las fichas Patron-*.dc.html:
    patron, color1 (tela o primera raya), color2, color3 (escudito), ancho, onda, doble,
    cuello, color_cuello, punos, mangas, costados, hombros y detalle. Convenciones de las fichas:
    rayas → color1 es la raya del centro; franjas → la franja a la altura del pecho (fila 40);
    mitades → la mitad izquierda; damero → el cuadro de arriba a la izquierda."""
    torso, mangas, punos = zonas
    fams = familias(px)
    mapa = mapa_familias(px, fams)

    def fam(x, y):
        return mapa[y][x]

    # escudito: posición fija de la plantilla (base en (42, 21), luz en (39, 21))
    b, l = tuple(px[21][42][:3]), tuple(px[21][39][:3])
    base3 = BLANCO if b == TONOS_BLANCO['base'] else b
    color3 = base3 if tonos(base3)['luz'] == l else None
    # fuera del análisis: el escudito y la tapeta del cuello polo
    fuera = lambda x, y: (37 <= x <= 45 and 16 <= y <= 26) or (28 <= x <= 36 and y <= 27)
    en_torso = Counter(fam(x, y) for (x, y) in torso if fam(x, y) is not None and not fuera(x, y))
    tela = [c for c, n in en_torso.most_common() if n > 20]
    # costados (VIL, BOD, KOR): franja lateral de 3 px a ambos lados, de otro color que el centro
    lado = Counter(fam(x, y) for y in range(30, 58) for x in (15, 16, 17, 46, 47, 48))
    c_lado, n_lado = lado.most_common(1)[0]
    costados = c_lado if (c_lado not in (None, fam(31, 44)) and n_lado >= 0.85 * sum(lado.values())
                          and all(fam(x, 44) == fam(31, 44) for x in range(18, 46))) else None
    x0, x1 = (18, 46) if costados else (16, 48)
    if costados:
        en_torso = Counter({c: n for c, n in en_torso.items() if c != costados})
        tela = [c for c, n in en_torso.most_common() if n > 20]

    def cambios(seq):
        s = [v for v in seq if v is not None]
        return sum(1 for a, c in zip(s, s[1:]) if a != c)

    def rachas(seq):
        s = [v for v in seq if v is not None]
        r, n = [], 1
        for a, c in zip(s, s[1:]):
            if a == c:
                n += 1
            else:
                r.append(n)
                n = 1
        r.append(n)
        return r

    def mediana(v):
        v = sorted(v)
        return v[len(v) // 2] if v else 0

    ch_fila = mediana([cambios([fam(x, y) for x in range(x0, x1)]) for y in range(28, 58)])
    ch_col = mediana([cambios([fam(x, y) for y in range(28, 58)]) for x in range(x0 + 1, x1 - 1)])
    filas_puras = sum(1 for y in range(28, 58) if cambios([fam(x, y) for x in range(x0, x1)]) == 0)
    p = {'patron': None, 'color1': tela[0] if tela else None, 'color2': None, 'color3': color3}
    if len(tela) <= 1 or (ch_fila == 0 and ch_col == 0):
        p['patron'] = 'lisa'
    elif ch_col == 0 and ch_fila >= 3:
        p['patron'] = 'rayas_verticales'
        r = rachas([fam(x, 44) for x in range(16, 48)])
        p['ancho'] = mediana(r[1:-1])
        p['color1'] = fam(31, 44)
    elif ch_col == 0 and ch_fila == 1:
        p['patron'] = 'mitades'
        p['color1'] = fam(20, 44)
    elif ch_col == 0 and ch_fila == 2:
        p['patron'] = 'franja_central'
        p['color1'] = fam(20, 44)
        p['color2'] = fam(31, 44)
    elif ch_fila >= 3 and ch_col >= 3:
        p['patron'] = 'damero'
        p['color1'] = fam(20, 40)
        r = rachas([fam(x, 40) for x in range(16, 48)])
        p['ancho'] = mediana(r[1:-1])
    elif ch_col >= 3:
        p['patron'] = 'franjas_horizontales'
        r = rachas([fam(32, y) for y in range(16, 59)])
        p['ancho'] = mediana(r[1:-1])
        p['onda'] = 0 if filas_puras >= 24 else 1
        p['color1'] = fam(32, 40)
    elif ch_fila == 0 and ch_col in (1, 2) or filas_puras >= 24:
        p['patron'] = 'faja_pecho'
        filas = [y for y in range(18, 59) if len({fam(x, y) for x in range(16, 48)} - {None}) == 1
                 and fam(30, y) != p['color1']]
        fajas = list(dict.fromkeys(fam(30, y) for y in filas))
        p['color2'] = fajas[0] if fajas else None
        if len(fajas) > 1:
            p['doble'] = 1
            p['color_doble'] = fajas[1]
    else:
        p['patron'] = 'banda_diagonal'
        r = rachas([fam(x, 44) for x in range(16, 48)])
        p['ancho'] = min(r[1:-1]) if len(r) > 2 else None
    otros = [c for c in tela if c != p['color1']]
    if p['color2'] is None and otros and p['patron'] != 'lisa':
        p['color2'] = otros[0]

    # mangas: solo si cada manga es de un color sólido (≥ 85 %) distinto del de la tela
    def manga(lado):
        cnt = Counter(fam(x, y) for (x, y) in mangas if lado(x) and fam(x, y) is not None)
        tot = sum(cnt.values())
        if not tot:
            return None
        c, n = cnt.most_common(1)[0]
        return c if n / tot >= 0.85 else 'patron'
    mi, md = manga(lambda x: x <= 12), manga(lambda x: x >= 51)
    if p['patron'] in ('lisa', 'faja_pecho', 'banda_diagonal') and mi == md and mi not in (None, 'patron', p['color1']):
        p['patron'] = 'mangas_contraste' if p['patron'] == 'lisa' else p['patron']
        p['mangas'] = [mi, md]
    elif 'patron' not in (mi, md) and (mi != p['color1'] or md != p['color1']):
        p['mangas'] = [mi, md]
    pi = mayoria(mapa, lambda x, y: (x, y) in punos and x <= 13)
    pd = mayoria(mapa, lambda x, y: (x, y) in punos and x >= 50)
    p['punos'] = pi[0][0] if pi else (pd[0][0] if pd else None)
    cont = contorno_cuello(px)
    parecido = [len(cont & q) / max(1, len(cont | q)) for q in plantillas_cuello]
    p['cuello'] = CUELLOS[parecido.index(max(parecido))]
    p['cuello_parecido'] = round(max(parecido), 3)
    cc = mayoria(mapa, lambda x, y: y <= 8 and 22 <= x <= 42)
    p['color_cuello'] = cc[0][0] if cc else None
    # detalles de la tela lisa: costados (VIL), hombros/canesú (MCI) y detalle central (GHA)
    if costados:
        p['costados'] = costados
    if p['patron'] in ('lisa', 'mangas_contraste') and p['color1'] is not None:
        hom = Counter(fam(x, y) for (x, y) in mangas if y <= 16 and fam(x, y) is not None)
        if hom:
            c, n = hom.most_common(1)[0]
            if c != p['color1'] and c != (p.get('mangas') or [None])[0] and n >= 0.6 * sum(hom.values()):
                p['hombros'] = c
        resto = [c for c in tela if c != p['color1'] and en_torso[c] > 40]
        if resto:
            p['detalle'] = {'color': resto[0], 'px': en_torso[resto[0]]}
    if p['color2'] is None:
        for c in (p.get('mangas') or [None])[:1] + [p['punos'], p['color_cuello'], p.get('costados'), p.get('hombros')]:
            if c not in (None, p['color1']):
                p['color2'] = c
                break
    p['colores_torso'] = tela
    return p


def analizar_kit(px):
    fams = familias(px)
    mapa = mapa_familias(px, fams)
    short = mayoria(mapa, lambda x, y: x < 38)
    medias = mayoria(mapa, lambda x, y: x >= 38)
    return {'short': short[0][0] if short else None, 'medias': medias[0][0] if medias else None}


def analizar_escudo(px48, px96, plantillas_simbolo, caja):
    y0, y1, x0, x1 = caja
    mejor = (0, None, 0)
    for dy in range(-6, 8):
        m = {(x, y - dy) for y in range(y0 + dy, y1 + dy) for x in range(x0, x1)
             if px96[y][x][3] and tuple(px96[y][x][:3]) == CONTORNO}
        for k, r in enumerate(plantillas_simbolo):
            j = len(m & r) / max(1, len(m | r))
            if j > mejor[0]:
                mejor = (j, SIMBOLOS[k], dy)
    fams = familias(px48)
    mapa = mapa_familias(px48, fams)
    filas = [y for y in range(48) if any(px48[y][x][3] for x in range(48))]
    cols = [x for x in range(48) if any(px48[y][x][3] for y in range(48))]
    # borde: 2 px pegados al contorno exterior, a media altura
    yb = (filas[0] + filas[-1]) // 2
    borde = mayoria(mapa, lambda x, y: abs(y - yb) <= 6 and (x - cols[0] in (1, 2, 3) or cols[-1] - x in (1, 2, 3)))
    campo = mayoria(mapa, lambda x, y: 8 <= y <= 19 and cols[0] + 6 <= x <= cols[-1] - 6)
    return {
        'simbolo': mejor[1] if mejor[0] >= 0.9 else None, 'simbolo_parecido': round(mejor[0], 3),
        'borde': borde[0][0] if borde else None,
        'campo': [c for c, n in campo if n >= 12][:3],
    }


def main():
    datos = {'escudos48': {}, 'escudos96': {}, 'banderas': {}, 'camisetas': {}, 'kits': {}}
    params = {}
    e48, e96 = Hoja('escudos48', 48, 48), Hoja('escudos96', 96, 96)
    band = Hoja('banderas', 48, 32)
    cam = {'ucl': Hoja('camisetas_ucl', 64, 64), 'mun': Hoja('camisetas_mundial', 64, 64)}
    kit = {'ucl': Hoja('kit_ucl', 64, 28), 'mun': Hoja('kit_mundial', 64, 28)}
    zonas = zonas_camiseta()
    p_cuello = [contorno_cuello(Hoja('cuellos', 64, 64, 3).pieza(i)) for i in range(3)]
    sim = Hoja('simbolos', 96, 96, 9)
    piezas_sim = [sim.pieza(i) for i in range(9)]
    dif = [(x, y) for y in range(96) for x in range(96) if any(piezas_sim[i][y][x] != piezas_sim[0][y][x] for i in range(1, 9))]
    caja = (min(y for _, y in dif), max(y for _, y in dif) + 1, min(x for x, _ in dif), max(x for x, _ in dif) + 1)
    p_sim = [{(x, y) for y in range(caja[0], caja[1]) for x in range(caja[2], caja[3])
              if p[y][x][3] and tuple(p[y][x][:3]) == CONTORNO} for p in piezas_sim]

    for comp, orden in (('ucl', UCL), ('mun', MUN)):
        for i, cod in enumerate(orden):
            pc, pk = cam[comp].pieza(i), kit[comp].pieza(i)
            datos['camisetas'][cod] = codificar(pc)
            datos['kits'][cod] = codificar(pk)
            v = {'camiseta': analizar_camiseta(pc, zonas, p_cuello), 'kit': analizar_kit(pk)}
            if comp == 'ucl':
                p48, p96 = e48.pieza(i), e96.pieza(i)
                datos['escudos48'][cod] = codificar(p48)
                datos['escudos96'][cod] = codificar(p96)
                v['escudo'] = analizar_escudo(p48, p96, p_sim, caja)
                v['escudo']['forma'] = FORMA_DE.get(cod)
            else:
                datos['banderas'][cod] = codificar(band.pieza(i))
            params[cod] = v

    # plantillas ABC del diseño para el generador paramétrico de respaldo (sprites.js):
    # cuellos.png (lisa con cuello redondo, en V y polo: A = tela #0A4DA2, B = cuello/puños blancos,
    # C = escudito #F2B927) y simbolos.png (escudo redondo 96 con los 9 símbolos y la placa "ABC")
    plantillas = {'cuellos': [codificar(Hoja('cuellos', 64, 64, 3).pieza(i)) for i in range(3)],
                  'simbolos': [codificar(p) for p in piezas_sim]}

    def a_hex(o):
        if isinstance(o, dict):
            return {k: a_hex(v) for k, v in o.items()}
        if isinstance(o, list):
            return [a_hex(v) for v in o]
        if isinstance(o, tuple):
            return hx(o)
        return o

    (RAIZ / 'herramientas/insignias_params.json').write_text(
        json.dumps(a_hex(params), ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    cab = ('/* sprites_datos.js — escudos 48×48 y 96×96, banderas 48×32, camisetas 64×64 y short +\n'
           '   medias 64×28 del kit de insignias de Claude Design (docs/diseno/sprites), al píxel, como\n'
           '   matrices de paleta; plantillas ABC (3 cuellos, 9 símbolos) para el generador de respaldo.\n'
           '   Generado por herramientas/extraer_insignias.py: no editar a mano.\n'
           '   Formato: p = paleta; d = filas corridas, una letra por píxel (A = transparente, B = p[0]…)\n'
           '   seguida del largo de la racha si es mayor que 1. */\n')
    cuerpo = ['"use strict";', 'const SPRITES_DATOS = {']
    tam = {'escudos48': (48, 48), 'escudos96': (96, 96), 'banderas': (48, 32), 'camisetas': (64, 64), 'kits': (64, 28)}
    for hoja, piezas in datos.items():
        w, h = tam[hoja]
        cuerpo.append(f'  {hoja}: {{ w: {w}, h: {h}, piezas: {{')
        for cod, pz in piezas.items():
            cuerpo.append(f'    {cod}: {{ p: {json.dumps(pz["p"])}, d: "{pz["d"]}" }},')
        cuerpo.append('  } },')
    cuerpo.append('  plantillas: {')
    cuerpo.append('    cuellos: [' + ', '.join(f'{{ p: {json.dumps(z["p"])}, d: "{z["d"]}" }}' for z in plantillas['cuellos']) + '],')
    cuerpo.append('    simbolos: [' + ', '.join(f'{{ p: {json.dumps(z["p"])}, d: "{z["d"]}" }}' for z in plantillas['simbolos']) + '],')
    cuerpo.append('  },')
    cuerpo.append('};')
    (RAIZ / 'sprites_datos.js').write_text(cab + '\n'.join(cuerpo) + '\n', encoding='utf-8')
    print('sprites_datos.js:', (RAIZ / 'sprites_datos.js').stat().st_size, 'bytes;',
          {k: len(v) for k, v in datos.items()})


if __name__ == '__main__':
    main()

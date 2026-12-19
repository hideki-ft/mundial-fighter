/* ════════════════════════════════════════════════════════════════════
   app.js — Mundial Fighter
   Router de pantallas + ruletas + combate 2D + caramelos + audio.
   La matemática vive en Motor2 (motor2/, copia fijada de Simulador
   Champions; se carga con import() en init) — aquí solo UI/animación.
   ════════════════════════════════════════════════════════════════════ */
"use strict";

/* ── utilidades ──────────────────────────────────────────────────── */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const azar = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* ════════════════════════════════════════════════════════════════════
   AUDIO — chiptune y SFX 100% procedurales con Web Audio API
   Sin archivos de audio ni samples: todo se sintetiza aquí (osciladores, ruido y filtros).
   · Música de combate: tema épico original en re menor, 152 BPM, secuenciado con reloj de
     audio (ctx.currentTime) para que no se desfase: bajo galopante, arpegio de pulso,
     melodía con vibrato y batería (bombo, caja, charles, platillo).
   · K.O. arcade: impacto, barrido en cámara lenta y la voz «K.O.» sintetizada por formantes
     (diente de sierra por tres filtros pasa-banda, como un tracto vocal), con eco.
   · Campeón del Mundial: redoble de timbales, platillo, fanfarria de metales y fuegos.
   Todo es composición propia: ninguna melodía, voz ni efecto viene de otro juego.
   ════════════════════════════════════════════════════════════════════ */
const Sonido = (() => {
  let ctx = null, master = null, eco = null, bufRuido = null, pulso = null, muteado = false;
  let musica = null; // { timer, sig, paso, bus }
  const VOL = 0.32;

  function asegurar() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = muteado ? 0 : VOL;
      master.connect(ctx.destination);
      // ruido blanco compartido (2 s): cada golpe de ruido lee un trozo al azar
      bufRuido = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = bufRuido.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // eco: reverberación con respuesta al impulso sintética (ruido que decae en 1,8 s)
      const n = Math.floor(ctx.sampleRate * 1.8), ir = ctx.createBuffer(2, n, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const x = ir.getChannelData(c);
        for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      }
      eco = ctx.createConvolver(); eco.buffer = ir;
      const gEco = ctx.createGain(); gEco.gain.value = 0.5;
      eco.connect(gEco); gEco.connect(master);
      // onda de pulso al 25 % (timbre de consola de 8 bits) para el arpegio y la melodía
      const N = 32, re = new Float32Array(N), im = new Float32Array(N);
      for (let k = 1; k < N; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25) * 2;
      pulso = ctx.createPeriodicWave(re, im);
    }
    if (ctx.state === "suspended") ctx.resume();
  }

  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  // Nota en un instante absoluto t0 (segundos de ctx). op: tipo, vol, fin (Hz final), ataque,
  // vibrato (cents), bus (destino), eco (0..1 enviado a la reverberación).
  function nota(t0, freq, dur, op = {}) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    if (op.tipo === "pulso") osc.setPeriodicWave(pulso); else osc.type = op.tipo || "square";
    osc.frequency.setValueAtTime(freq, t0);
    if (op.fin) osc.frequency.exponentialRampToValueAtTime(Math.max(20, op.fin), t0 + dur);
    if (op.detune) osc.detune.value = op.detune;
    const vol = op.vol ?? 0.2, at = op.ataque ?? 0.005;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + at);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g); g.connect(op.bus || master);
    if (op.eco && eco) { const s = ctx.createGain(); s.gain.value = op.eco; g.connect(s); s.connect(eco); }
    if (op.vibrato && dur > 0.25) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 6; lg.gain.setValueAtTime(0, t0); lg.gain.linearRampToValueAtTime(op.vibrato, t0 + 0.18);
      lfo.connect(lg); lg.connect(osc.detune); lfo.start(t0); lfo.stop(t0 + dur + 0.02);
    }
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }
  // Ruido filtrado en t0. op: filtro (lowpass|highpass|bandpass), f, q, vol, fin (Hz final del filtro), bus, eco.
  function ruidoEn(t0, dur, op = {}) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = bufRuido;
    f.type = op.filtro || "lowpass"; f.frequency.setValueAtTime(op.f || 1800, t0); f.Q.value = op.q ?? 0.8;
    if (op.fin) f.frequency.exponentialRampToValueAtTime(op.fin, t0 + dur);
    const vol = op.vol ?? 0.3;
    g.gain.setValueAtTime(op.ataque ? 0.0001 : vol, t0);
    if (op.ataque) g.gain.exponentialRampToValueAtTime(vol, t0 + op.ataque);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f); f.connect(g); g.connect(op.bus || master);
    if (op.eco && eco) { const s = ctx.createGain(); s.gain.value = op.eco; g.connect(s); s.connect(eco); }
    src.start(t0, Math.random() * 1.2, dur + 0.05);
  }
  // atajos relativos a "ahora" (los SFX de siempre)
  const listo = () => ctx && !muteado;
  function tono(freq, dur, tipo = "square", vol = 0.25, retraso = 0, freqFin = null) {
    if (!listo()) return;
    nota(ctx.currentTime + retraso, freq, dur, { tipo, vol, fin: freqFin });
  }
  function ruido(dur, vol = 0.3, retraso = 0, freqFiltro = 1800) {
    if (!listo()) return;
    ruidoEn(ctx.currentTime + retraso, dur, { vol, f: freqFiltro });
  }

  /* — batería sintética — */
  const bombo = (t, bus, vol = 0.5) => { nota(t, 150, 0.16, { tipo: "sine", fin: 42, vol, bus }); };
  const caja = (t, bus, vol = 0.22) => {
    ruidoEn(t, 0.14, { filtro: "highpass", f: 1400, vol, bus });
    nota(t, 196, 0.07, { tipo: "triangle", fin: 120, vol: vol * 0.8, bus });
  };
  const charles = (t, bus, vol = 0.05, dur = 0.03) => ruidoEn(t, dur, { filtro: "highpass", f: 7500, vol, bus });
  const platillo = (t, bus, vol = 0.16, dur = 1.6) => ruidoEn(t, dur, { filtro: "highpass", f: 4800, vol, bus, eco: 0.3 });

  /* — voz «K.O.» por formantes — */
  // Formantes F1–F3 (Hz) de las vocales de una voz grave: e → i (la «ei» de «kei») y o → u («ou»).
  const VOCAL = { e: [530, 1840, 2480], i: [300, 2200, 2950], o: [520, 860, 2410], u: [330, 800, 2240] };
  function silaba(t0, dur, desde, hasta, f0, f0fin, vol) {
    const fuente = ctx.createOscillator();
    fuente.type = "sawtooth";
    fuente.frequency.setValueAtTime(f0, t0);
    fuente.frequency.exponentialRampToValueAtTime(f0fin, t0 + dur);
    const sub = ctx.createOscillator(); // una octava abajo: cuerpo de locutor de estadio
    sub.type = "triangle";
    sub.frequency.setValueAtTime(f0 / 2, t0);
    sub.frequency.exponentialRampToValueAtTime(f0fin / 2, t0 + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(vol, t0 + 0.03);
    env.gain.setValueAtTime(vol, t0 + dur * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    const sat = ctx.createWaveShaper(); // saturación suave: el «grano» de un altavoz de recreativa
    const curva = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curva[i] = Math.tanh(2.2 * x); }
    sat.curve = curva;
    [0, 1, 2].forEach((k) => {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.Q.value = [7, 11, 13][k];
      bp.frequency.setValueAtTime(desde[k], t0);
      bp.frequency.linearRampToValueAtTime(hasta[k], t0 + dur * 0.8);
      const g = ctx.createGain(); g.gain.value = [1.4, 0.9, 0.45][k];
      fuente.connect(bp); bp.connect(g); g.connect(env);
    });
    const gs = ctx.createGain(); gs.gain.value = 0.25; sub.connect(gs); gs.connect(env);
    env.connect(sat); sat.connect(master);
    const s = ctx.createGain(); s.gain.value = 0.55; sat.connect(s); s.connect(eco);
    fuente.start(t0); sub.start(t0); fuente.stop(t0 + dur + 0.05); sub.stop(t0 + dur + 0.05);
  }
  function vozKO(t0) {
    // «K»: explosión de ruido brillante; «EI» corta y aguda; «OU» larga, cayendo de tono
    ruidoEn(t0, 0.06, { filtro: "bandpass", f: 2600, q: 1.2, vol: 0.5, eco: 0.4 });
    silaba(t0 + 0.05, 0.34, VOCAL.e, VOCAL.i, 150, 128, 0.5);
    silaba(t0 + 0.5, 0.95, VOCAL.o, VOCAL.u, 132, 84, 0.55);
  }

  /* — SFX — */
  const sfx = {
    tick:     () => tono(700, 0.035, "square", 0.07),
    seleccion:() => { tono(880, 0.09, "square", 0.2); tono(1175, 0.12, "square", 0.2, 0.08); },
    golpe:    () => { ruido(0.09, 0.45, 0, 900); tono(130, 0.09, "square", 0.3, 0, 55); },
    bloqueo:  () => { tono(240, 0.05, "square", 0.12); ruido(0.04, 0.15, 0, 2500); },
    gol:      () => [523, 659, 784, 1047].forEach((f, i) => tono(f, 0.1, "triangle", 0.3, i * 0.07)),
    ko:       () => { tono(660, 0.6, "sawtooth", 0.35, 0, 70); ruido(0.5, 0.4, 0.05, 600); },
    // — paquete K.O.: impacto grave + rugido del público + campana de boxeo —
    koGolpe:  () => { tono(95, 0.55, "sine", 0.55, 0, 26); tono(180, 0.2, "square", 0.25, 0, 60); ruido(0.4, 0.5, 0, 450); },
    // K.O. arcade: golpe seco, todo se frena (barrido grave) y el locutor grita «K.O.» con eco
    koArcade: () => {
      if (!listo()) return;
      const t = ctx.currentTime;
      nota(t, 110, 0.9, { tipo: "sine", fin: 28, vol: 0.7, eco: 0.3 });
      nota(t, 220, 0.25, { tipo: "square", fin: 55, vol: 0.25 });
      ruidoEn(t, 0.5, { f: 3200, fin: 160, vol: 0.55, eco: 0.35 });
      ruidoEn(t + 0.08, 0.7, { filtro: "bandpass", f: 900, fin: 120, q: 2, vol: 0.18 }); // cámara lenta
      platillo(t + 0.05, master, 0.12, 1.4);
      vozKO(t + 0.25);
      nota(t + 1.45, 55, 0.8, { tipo: "sine", fin: 40, vol: 0.45 }); // golpe de cierre bajo la «O»
    },
    // fanfarria corta de «¡GANA …!» (tras el K.O.)
    gana: () => {
      if (!listo()) return;
      const t = ctx.currentTime;
      [[74, 0, 0.1], [74, 0.1, 0.1], [74, 0.2, 0.1], [79, 0.3, 0.45], [78, 0.75, 0.12], [79, 0.87, 0.6]]
        .forEach(([m, d, du]) => {
          nota(t + d, hz(m), du + 0.05, { tipo: "pulso", vol: 0.16, eco: 0.2 });
          nota(t + d, hz(m - 12), du + 0.05, { tipo: "triangle", vol: 0.2 });
        });
      bombo(t + 0.3, master, 0.45); bombo(t + 0.87, master, 0.5); platillo(t + 0.87, master, 0.12, 1.2);
    },
    publico:  () => { for (let i = 0; i < 5; i++) ruido(0.6, 0.07 + i * 0.035, i * 0.28, 900 + i * 350); },
    campana:  () => [0, 0.4, 0.8].forEach(d => { tono(1568, 0.55, "triangle", 0.3, d); tono(2349, 0.35, "square", 0.1, d); }),
    caramelo: () => [1047, 1319, 1568, 2093].forEach((f, i) => tono(f, 0.09, "square", 0.22, i * 0.06)),
    cohete:   () => { tono(620, 0.25, "triangle", 0.12, 0, 1500); ruido(0.16, 0.2, 0.2, 1600); },
    silbato:  () => { tono(2350, 0.10, "square", 0.2); tono(2350, 0.10, "square", 0.2, 0.16); tono(2350, 0.30, "square", 0.2, 0.32); },
    prorroga: () => [392, 466, 392, 466].forEach((f, i) => tono(f, 0.14, "square", 0.22, i * 0.15)),
    jingleVictoria: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tono(f, 0.16, "square", 0.25, i * 0.13)),
    jingleDerrota:  () => [392, 330, 262, 196].forEach((f, i) => tono(f, 0.25, "sawtooth", 0.2, i * 0.22)),
    // fuego artificial: silbido que sube, estallido y chisporroteo
    fuego: (retraso = 0) => {
      if (!listo()) return;
      const t = ctx.currentTime + retraso;
      nota(t, 500 + Math.random() * 300, 0.45, { tipo: "triangle", fin: 2200, vol: 0.06 });
      ruidoEn(t + 0.45, 0.5, { f: 2400, fin: 300, vol: 0.4, eco: 0.4 });
      nota(t + 0.45, 70, 0.4, { tipo: "sine", fin: 35, vol: 0.4 });
      for (let i = 0; i < 9; i++) ruidoEn(t + 0.6 + Math.random() * 0.7, 0.03, { filtro: "highpass", f: 5000, vol: 0.1 });
    },
    // estallido suelto de un fuego artificial (los de la pantalla del campeón)
    estallido: () => {
      if (!listo()) return;
      const t = ctx.currentTime;
      ruidoEn(t, 0.4, { f: 2000 + Math.random() * 1200, fin: 260, vol: 0.18, eco: 0.35 });
      nota(t, 65, 0.3, { tipo: "sine", fin: 34, vol: 0.2 });
      for (let i = 0; i < 6; i++) ruidoEn(t + 0.12 + Math.random() * 0.5, 0.025, { filtro: "highpass", f: 5500, vol: 0.06 });
    },
    // ★ campeón del Mundial: redoble, platillo, fanfarria de metales con eco, fuegos y tribuna
    campeonMundial: () => {
      if (!listo()) return;
      const t = ctx.currentTime;
      // redoble de timbales que acelera (1,3 s) y estalla
      for (let i = 0, d = 0; d < 1.3; i++, d += Math.max(0.045, 0.16 - i * 0.008)) {
        nota(t + d, 98, 0.22, { tipo: "sine", fin: 80, vol: 0.12 + d * 0.22 });
        ruidoEn(t + d, 0.05, { f: 900, vol: 0.05 + d * 0.06 });
      }
      const T = t + 1.35;
      platillo(T, master, 0.22, 2.6); bombo(T, master, 0.7);
      // metales: cada nota es un acorde de sierra + cuadrada desafinadas (±8 cents) con eco
      const metal = (t0, midis, dur, vol = 0.07) => midis.forEach((m) => {
        nota(t0, hz(m), dur, { tipo: "sawtooth", vol, detune: -8, ataque: 0.03, eco: 0.35 });
        nota(t0, hz(m), dur, { tipo: "square", vol: vol * 0.6, detune: 8, ataque: 0.03 });
      });
      // fanfarria original en fa mayor: tresillo de anacrusa, subida y acorde final sostenido
      const F = [
        [0, [65, 69, 72], 0.12], [0.13, [65, 69, 72], 0.12], [0.26, [65, 69, 72], 0.12],
        [0.39, [69, 72, 77], 0.55], [0.98, [70, 74, 77], 0.3], [1.3, [72, 76, 79], 0.3],
        [1.62, [74, 77, 81], 0.3], [1.94, [72, 76, 79], 0.2], [2.16, [77, 81, 84], 1.6],
      ];
      F.forEach(([d, ms, du]) => metal(T + d, ms, du));
      // bajo y timbales que acompañan
      [[0.39, 41], [0.98, 46], [1.3, 48], [1.62, 50], [2.16, 41]].forEach(([d, m]) => {
        nota(T + d, hz(m), 0.5, { tipo: "triangle", vol: 0.3 }); bombo(T + d, master, 0.45);
      });
      platillo(T + 2.16, master, 0.2, 3);
      // fuegos artificiales y la tribuna
      [2.4, 2.9, 3.3, 3.9, 4.4].forEach((d) => sfx.fuego(1.35 + d));
      for (let i = 0; i < 7; i++) ruido(0.9, 0.06 + i * 0.03, 1.4 + i * 0.35, 800 + i * 300);
      [4.1, 4.5, 4.9].forEach((d) => { tono(1568, 0.55, "triangle", 0.22, d); tono(2349, 0.35, "square", 0.08, d); });
    },
  };

  /* — música de combate: tema épico original (re menor, 152 BPM, 16 compases) — */
  const SEMI = 60 / 152 / 4; // un semicorchea
  // acordes por compás: [raíz del bajo (MIDI), notas del arpegio]
  const ACORDES = {
    Dm: [38, [62, 65, 69]], Bb: [34, [58, 62, 65]], F: [41, [60, 65, 69]], C: [36, [60, 64, 67]],
    Gm: [43, [62, 67, 70]], A: [45, [61, 64, 69]], A7: [45, [61, 64, 67]],
  };
  const PROG = ["Dm", "Bb", "F", "C", "Dm", "Bb", "Gm", "A", "Bb", "C", "Dm", "Dm", "Bb", "C", "A", "A7"];
  // melodía: por compás, [nota MIDI, duración en semicorcheas] (0 = silencio); 16 semicorcheas por compás
  const MELODIA = [
    [[69, 4], [74, 2], [76, 2], [77, 4], [76, 2], [74, 2]],
    [[74, 3], [72, 1], [70, 4], [77, 4], [74, 4]],
    [[72, 4], [77, 2], [79, 2], [81, 6], [79, 2]],
    [[79, 4], [76, 4], [72, 4], [76, 2], [79, 2]],
    [[81, 6], [79, 2], [77, 4], [76, 2], [77, 2]],
    [[74, 4], [77, 4], [82, 6], [81, 2]],
    [[79, 4], [77, 2], [76, 2], [74, 4], [70, 4]],
    [[73, 4], [76, 4], [81, 8]],
    [[77, 2], [77, 2], [77, 2], [79, 2], [81, 4], [77, 4]],
    [[79, 2], [79, 2], [79, 2], [81, 2], [82, 4], [79, 4]],
    [[81, 4], [86, 4], [84, 4], [81, 4]],
    [[77, 4], [81, 4], [74, 8]],
    [[86, 6], [84, 2], [82, 4], [81, 4]],
    [[79, 6], [81, 2], [82, 4], [84, 4]],
    [[85, 4], [83, 4], [81, 8]],
    [[76, 4], [79, 4], [81, 4], [85, 4]],
  ];
  // índice: compás → (semicorchea → [nota, duración])
  const GUION = MELODIA.map((c) => { const m = {}; let s = 0; for (const [n, d] of c) { if (n) m[s] = [n, d]; s += d; } return m; });

  function tocarPaso(p, t, bus) {
    const compas = Math.floor(p / 16) % 16, s = p % 16, B = compas >= 8; // B = sección intensa
    const [raiz, arp] = ACORDES[PROG[compas]];
    // bajo galopante (corchea + dos semicorcheas) con salto de octava
    if (s % 4 !== 1) nota(t, hz(raiz + (s % 8 === 6 ? 12 : 0)), SEMI * (s % 4 === 0 ? 1.8 : 0.9), { tipo: "triangle", vol: 0.32, bus });
    if (s % 4 === 0) nota(t, hz(raiz + 12), SEMI * 0.9, { tipo: "square", vol: 0.05, bus });
    // arpegio de pulso en semicorcheas (sube y baja por el acorde)
    const orden = [0, 1, 2, 1];
    nota(t, hz(arp[orden[s % 4]] + (B && s >= 8 ? 12 : 0)), SEMI * 0.85, { tipo: "pulso", vol: B ? 0.045 : 0.035, bus });
    // melodía (con vibrato en las notas largas y un eco de octava en la sección B)
    const m = GUION[compas][s];
    if (m) {
      const dur = m[1] * SEMI * 0.95;
      nota(t, hz(m[0]), dur, { tipo: "square", vol: 0.075, vibrato: 18, bus, ataque: 0.01 });
      if (B) nota(t, hz(m[0] - 12), dur, { tipo: "pulso", vol: 0.035, bus });
    }
    // batería: bombo en 1 y 3 (+ síncopas), caja en 2 y 4, charles en corcheas; redoble al final de cada 4 compases
    if (s === 0 || s === 8 || (s === 10 && B) || (s === 6 && compas % 2)) bombo(t, bus, 0.42);
    if (s === 4 || s === 12) caja(t, bus);
    if (compas % 4 === 3 && s >= 12) caja(t, bus, 0.08 + (s - 12) * 0.04);
    if (s % 2 === 0) charles(t, bus, s % 4 === 0 ? 0.05 : 0.03);
    else if (B) charles(t, bus, 0.02);
    if (s === 0 && compas % 8 === 0) platillo(t, bus, 0.11, 1.4);
  }

  function iniciarChiptune() {
    if (!ctx || musica) return;
    const bus = ctx.createGain();
    bus.gain.value = 0.55;
    bus.connect(master);
    musica = { sig: ctx.currentTime + 0.08, paso: 0, bus, timer: null };
    const programar = () => {
      if (!musica) return;
      // programa 0,15 s por delante con el reloj de audio (sin saltos aunque el hilo se trabe)
      while (musica.sig < ctx.currentTime + 0.15) {
        if (!muteado) tocarPaso(musica.paso, musica.sig, musica.bus);
        musica.sig += SEMI; musica.paso++;
      }
    };
    programar();
    musica.timer = setInterval(programar, 30);
  }

  function iniciarMusica() { iniciarChiptune(); }

  // Detiene la música con un fundido corto (lo ya programado se apaga, no se corta en seco).
  function detenerMusica() {
    if (!musica) return;
    clearInterval(musica.timer);
    const bus = musica.bus, t = ctx.currentTime;
    bus.gain.setValueAtTime(bus.gain.value, t);
    bus.gain.linearRampToValueAtTime(0, t + 0.25);
    setTimeout(() => bus.disconnect(), 600);
    musica = null;
  }

  function toggleMute() {
    muteado = !muteado;
    if (master) master.gain.value = muteado ? 0 : VOL;
    return muteado;
  }

  // estado para depuración/pruebas
  const estadoMusica = () => ({ chiptune: !!musica, muteado, paso: musica ? musica.paso : 0 });

  return { asegurar, sfx, iniciarMusica, detenerMusica, toggleMute, estadoMusica };
})();

/* ════════════════════════════════════════════════════════════════════
   BANDERAS — pixelart procedural por país (sin imágenes externas)
   Cada spec: f = fondo (s/h/v/q), o = capas (rect/disc/star/…)
   Colores de bandera reales, independientes de los del uniforme.
   ════════════════════════════════════════════════════════════════════ */
const SPECS_BANDERA = {
  MEX: { f: ["v", ["#006847", "#FFFFFF", "#CE1126"]], o: [["disc", "#8C6239", .5, .5, .11]] },
  RSA: { f: ["h", ["#DE3831", "#FFFFFF", "#007A4D", "#FFFFFF", "#001489"], [5, 1, 4, 1, 5]], o: [["tri", "#FFB612", .42], ["tri", "#000000", .30]] },
  KOR: { f: ["s", "#FFFFFF"], o: [["disc", "#CD2E3A", .5, .5, .28], ["hdisc", "#0047A0", .5, .5, .28]] },
  CZE: { f: ["h", ["#FFFFFF", "#D7141A"]], o: [["tri", "#11457E", .48]] },
  CAN: { f: ["v", ["#FF0000", "#FFFFFF", "#FF0000"], [1, 2, 1]], o: [["star", "#FF0000", .5, .48, .20]] },
  BIH: { f: ["s", "#002395"], o: [["poly", "#FECB00", [[.30, 0], [.93, 0], [.93, .95]]], ["disc", "#FFFFFF", .28, .08, .05], ["disc", "#FFFFFF", .43, .32, .05], ["disc", "#FFFFFF", .58, .56, .05], ["disc", "#FFFFFF", .73, .80, .05]] },
  QAT: { f: ["v", ["#FFFFFF", "#8A1538"], [1, 2]] },
  SUI: { f: ["s", "#DA291C"], o: [["plus", "#FFFFFF", .5, .5, .62, .20]] },
  BRA: { f: ["s", "#009739"], o: [["diam", "#FEDD00", .44, .40], ["disc", "#012169", .5, .5, .15]] },
  MAR: { f: ["s", "#C1272D"], o: [["star", "#006233", .5, .5, .26]] },
  HAI: { f: ["h", ["#00209F", "#D21034"]], o: [["rect", "#FFFFFF", .36, .30, .28, .40], ["rect", "#006233", .44, .42, .12, .16]] },
  SCO: { f: ["s", "#0F4C9B"], o: [["salt", "#FFFFFF", .15]] },
  USA: { f: ["h", ["#B31942", "#FFFFFF", "#B31942", "#FFFFFF", "#B31942", "#FFFFFF", "#B31942"]], o: [["rect", "#0A3161", 0, 0, .45, .54], ["disc", "#FFFFFF", .09, .12, .035], ["disc", "#FFFFFF", .22, .12, .035], ["disc", "#FFFFFF", .35, .12, .035], ["disc", "#FFFFFF", .155, .27, .035], ["disc", "#FFFFFF", .285, .27, .035], ["disc", "#FFFFFF", .09, .42, .035], ["disc", "#FFFFFF", .22, .42, .035], ["disc", "#FFFFFF", .35, .42, .035]] },
  PAR: { f: ["h", ["#D52B1E", "#FFFFFF", "#0038A8"]], o: [["star", "#B8860B", .5, .5, .11]] },
  AUS: { f: ["s", "#012169"], o: [["rect", "#FFFFFF", 0, .20, .5, .10], ["rect", "#FFFFFF", .20, 0, .10, .5], ["rect", "#C8102E", 0, .225, .5, .05], ["rect", "#C8102E", .225, 0, .05, .5], ["star", "#FFFFFF", .25, .76, .10], ["star", "#FFFFFF", .75, .18, .06], ["star", "#FFFFFF", .63, .45, .06], ["star", "#FFFFFF", .86, .52, .06], ["star", "#FFFFFF", .72, .80, .06]] },
  TUR: { f: ["s", "#E30A17"], o: [["disc", "#FFFFFF", .40, .5, .22], ["disc", "#E30A17", .46, .5, .175], ["star", "#FFFFFF", .62, .5, .10]] },
  GER: { f: ["h", ["#000000", "#DD0000", "#FFCC00"]] },
  CUW: { f: ["s", "#002B7F"], o: [["rect", "#F9E814", 0, .625, 1, .125], ["star", "#FFFFFF", .14, .18, .08], ["star", "#FFFFFF", .27, .37, .055]] },
  CIV: { f: ["v", ["#FF8200", "#FFFFFF", "#009E60"]] },
  ECU: { f: ["h", ["#FFD100", "#0072CE", "#EF3340"], [2, 1, 1]], o: [["disc", "#8C6239", .5, .42, .12]] },
  NED: { f: ["h", ["#AE1C28", "#FFFFFF", "#21468B"]] },
  JPN: { f: ["s", "#FFFFFF"], o: [["disc", "#BC002D", .5, .5, .20]] },
  SWE: { f: ["s", "#006AA7"], o: [["ncross", "#FECC02", .15]] },
  TUN: { f: ["s", "#E70013"], o: [["disc", "#FFFFFF", .5, .5, .22], ["cres", "#E70013", "#FFFFFF", .5, .5, .14], ["star", "#E70013", .57, .5, .075]] },
  BEL: { f: ["v", ["#000000", "#FDDA24", "#EF3340"]] },
  EGY: { f: ["h", ["#CE1126", "#FFFFFF", "#000000"]], o: [["star", "#C09300", .5, .5, .10]] },
  IRN: { f: ["h", ["#239F40", "#FFFFFF", "#DA0000"]], o: [["star", "#DA0000", .5, .5, .10]] },
  NZL: { f: ["s", "#012169"], o: [["rect", "#FFFFFF", 0, .20, .5, .10], ["rect", "#FFFFFF", .20, 0, .10, .5], ["rect", "#C8102E", 0, .225, .5, .05], ["rect", "#C8102E", .225, 0, .05, .5], ["star", "#C8102E", .72, .22, .07], ["star", "#C8102E", .62, .48, .07], ["star", "#C8102E", .84, .52, .07], ["star", "#C8102E", .72, .78, .07]] },
  ESP: { f: ["h", ["#AA151B", "#F1BF00", "#AA151B"], [1, 2, 1]], o: [["rect", "#AA151B", .17, .38, .11, .24], ["rect", "#F1BF00", .195, .43, .06, .14]] },
  CPV: { f: ["s", "#003893"], o: [["rect", "#FFFFFF", 0, .50, 1, .083], ["rect", "#CF2027", 0, .583, 1, .083], ["rect", "#FFFFFF", 0, .667, 1, .083], ["disc", "#F7D116", .38, .56, .045], ["disc", "#F7D116", .29, .63, .04], ["disc", "#F7D116", .47, .63, .04]] },
  KSA: { f: ["s", "#006C35"], o: [["rect", "#FFFFFF", .22, .30, .56, .15], ["rect", "#FFFFFF", .26, .58, .48, .08]] },
  URU: { f: ["h", ["#FFFFFF", "#0038A8", "#FFFFFF", "#0038A8", "#FFFFFF", "#0038A8", "#FFFFFF", "#0038A8", "#FFFFFF"]], o: [["rect", "#FFFFFF", 0, 0, .40, .445], ["disc", "#FCD116", .20, .22, .13]] },
  FRA: { f: ["v", ["#002395", "#FFFFFF", "#ED2939"]] },
  SEN: { f: ["v", ["#00853F", "#FDEF42", "#E31B23"]], o: [["star", "#00853F", .5, .5, .13]] },
  IRQ: { f: ["h", ["#CE1126", "#FFFFFF", "#000000"]], o: [["rect", "#007A3D", .28, .42, .10, .16], ["rect", "#007A3D", .45, .42, .10, .16], ["rect", "#007A3D", .62, .42, .10, .16]] },
  NOR: { f: ["s", "#BA0C2F"], o: [["ncross", "#FFFFFF", .22], ["ncross", "#00205B", .10]] },
  ARG: { f: ["h", ["#75AADB", "#FFFFFF", "#75AADB"]], o: [["disc", "#F6B40E", .5, .5, .11]] },
  ALG: { f: ["v", ["#006233", "#FFFFFF"]], o: [["cres", "#D21034", "#FFFFFF", .54, .5, .15], ["star", "#D21034", .63, .5, .07]] },
  AUT: { f: ["h", ["#ED2939", "#FFFFFF", "#ED2939"]] },
  JOR: { f: ["h", ["#000000", "#FFFFFF", "#007A3D"]], o: [["tri", "#CE1126", .45], ["star", "#FFFFFF", .15, .5, .07]] },
  POR: { f: ["v", ["#046A38", "#DA291C"], [2, 3]], o: [["disc", "#FFE900", .40, .5, .15], ["disc", "#DA291C", .40, .5, .08]] },
  COD: { f: ["s", "#007FFF"], o: [["diag", "#F7D618", .28], ["diag", "#CE1021", .16], ["star", "#F7D618", .16, .18, .11]] },
  UZB: { f: ["h", ["#0099B5", "#CE1126", "#FFFFFF", "#CE1126", "#1EB53A"], [9, 1, 4, 1, 9]], o: [["cres", "#FFFFFF", "#0099B5", .13, .15, .09]] },
  COL: { f: ["h", ["#FCD116", "#003893", "#CE1126"], [2, 1, 1]] },
  ENG: { f: ["s", "#FFFFFF"], o: [["fcross", "#CE1124", .16]] },
  CRO: { f: ["h", ["#FF0000", "#FFFFFF", "#171796"]], o: [["check", "#FF0000", "#FFFFFF", .5, .30, 4, .06]] },
  GHA: { f: ["h", ["#CE1126", "#FCD116", "#006B3F"]], o: [["star", "#000000", .5, .5, .13]] },
  PAN: { f: ["q", ["#FFFFFF", "#DA121A", "#072357", "#FFFFFF"]], o: [["star", "#072357", .25, .25, .11], ["star", "#DA121A", .75, .75, .11]] },
  PER: { f: ["v", ["#D91023", "#FFFFFF", "#D91023"]] },
};

const _cacheBanderas = new Map();

// Insignia del kit de Claude Design (sprites.js): bandera 48×32 de una selección o escudo
// 48×48 de un club. Acepta el código o el equipo. Un código sin matriz cae en la bandera
// generada de 36×24 de siempre (SPECS_BANDERA).
function getBandera(code) {
  if (code && typeof code === "object") {
    const ins = Sprites.insignia(code, 48);
    if (ins) return ins;
    code = code.code;
  }
  const px = Sprites.bandera(code);
  if (px) return px;
  if (_cacheBanderas.has(code)) return _cacheBanderas.get(code);
  const W = 36, H = 24;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  const spec = SPECS_BANDERA[code] || { f: ["s", "#666688"] };

  // fondo
  const [tipo, datos, pesos] = spec.f;
  if (tipo === "s") { ctx.fillStyle = datos; ctx.fillRect(0, 0, W, H); }
  else if (tipo === "h" || tipo === "v") {
    const ws = pesos || datos.map(() => 1);
    const total = ws.reduce((a, b) => a + b, 0);
    let acc = 0;
    datos.forEach((c, i) => {
      const tam = ws[i] / total;
      ctx.fillStyle = c;
      if (tipo === "h") ctx.fillRect(0, Math.round(acc * H), W, Math.ceil(tam * H) + 1);
      else ctx.fillRect(Math.round(acc * W), 0, Math.ceil(tam * W) + 1, H);
      acc += tam;
    });
  } else if (tipo === "q") {
    const [tl, tr, bl, br] = datos;
    ctx.fillStyle = tl; ctx.fillRect(0, 0, W / 2, H / 2);
    ctx.fillStyle = tr; ctx.fillRect(W / 2, 0, W / 2, H / 2);
    ctx.fillStyle = bl; ctx.fillRect(0, H / 2, W / 2, H / 2);
    ctx.fillStyle = br; ctx.fillRect(W / 2, H / 2, W / 2, H / 2);
  }

  // capas
  for (const op of spec.o || []) {
    const t = op[0];
    ctx.fillStyle = op[1];
    if (t === "rect") {
      ctx.fillRect(Math.round(op[2] * W), Math.round(op[3] * H), Math.ceil(op[4] * W), Math.ceil(op[5] * H));
    } else if (t === "disc") {
      ctx.beginPath(); ctx.arc(op[2] * W, op[3] * H, op[4] * H * 2, 0, Math.PI * 2); ctx.fill();
    } else if (t === "hdisc") { // media luna inferior (Corea)
      ctx.beginPath(); ctx.arc(op[2] * W, op[3] * H, op[4] * H * 2, 0, Math.PI); ctx.fill();
    } else if (t === "star") {
      dibujarEstrella(ctx, op[2] * W, op[3] * H, op[4] * H * 2, op[1]);
    } else if (t === "plus") { // cruz suiza
      const cx = op[2] * W, cy = op[3] * H, tam = op[4] * H, th = op[5] * H;
      ctx.fillRect(cx - tam / 2, cy - th / 2, tam, th);
      ctx.fillRect(cx - th / 2, cy - tam / 2, th, tam);
    } else if (t === "ncross") { // cruz nórdica (desplazada al asta)
      const th = op[2] * H;
      ctx.fillRect(0, H / 2 - th / 2, W, th);
      ctx.fillRect(W * 0.36 - th / 2, 0, th, H);
    } else if (t === "fcross") { // cruz centrada (Inglaterra)
      const th = op[2] * H;
      ctx.fillRect(0, H / 2 - th / 2, W, th);
      ctx.fillRect(W / 2 - th / 2, 0, th, H);
    } else if (t === "salt") { // aspa (Escocia)
      ctx.strokeStyle = op[1]; ctx.lineWidth = op[2] * H * 1.6;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, H);
      ctx.moveTo(W, 0); ctx.lineTo(0, H); ctx.stroke();
    } else if (t === "tri") { // triángulo desde el asta
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(op[2] * W, H / 2); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    } else if (t === "poly") {
      ctx.beginPath();
      op[2].forEach(([px, py], i) => i ? ctx.lineTo(px * W, py * H) : ctx.moveTo(px * W, py * H));
      ctx.closePath(); ctx.fill();
    } else if (t === "diam") { // rombo (Brasil)
      const rx = op[2] * W, ry = op[3] * H;
      ctx.beginPath();
      ctx.moveTo(W / 2 - rx, H / 2); ctx.lineTo(W / 2, H / 2 - ry);
      ctx.lineTo(W / 2 + rx, H / 2); ctx.lineTo(W / 2, H / 2 + ry);
      ctx.closePath(); ctx.fill();
    } else if (t === "diag") { // banda diagonal abajo-izq → arriba-der
      ctx.strokeStyle = op[1]; ctx.lineWidth = op[2] * H * 1.6;
      ctx.beginPath(); ctx.moveTo(-2, H + 2); ctx.lineTo(W + 2, -2); ctx.stroke();
    } else if (t === "check") { // damero (Croacia)
      const [, c1, c2, cx, cy, n, celda] = op;
      const cs = celda * H * 1.6, x0 = cx * W - (n * cs) / 2, y0 = cy * H - (n * cs) / 2;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        ctx.fillStyle = (i + j) % 2 ? c2 : c1;
        ctx.fillRect(x0 + j * cs, y0 + i * cs, cs + 0.5, cs + 0.5);
      }
    } else if (t === "cres") { // creciente: disco + recorte desplazado
      const [, cFrente, cFondo, cx, cy, r] = op;
      ctx.fillStyle = cFrente;
      ctx.beginPath(); ctx.arc(cx * W, cy * H, r * H * 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = cFondo;
      ctx.beginPath(); ctx.arc(cx * W + r * H * 0.9, cy * H, r * H * 1.7, 0, Math.PI * 2); ctx.fill();
    }
  }
  _cacheBanderas.set(code, cv);
  return cv;
}

function dibujarEstrella(ctx, cx, cy, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.fill();
}

// Pinta la insignia a tamaño nativo (bandera 48×32 o escudo 48×48, clase "escudo") en un
// <canvas> destino; el CSS de cada caja la muestra a escala entera.
function pintarBanderaEn(canvasEl, code) {
  const src = getBandera(code);
  canvasEl.width = src.width; canvasEl.height = src.height;
  canvasEl.classList.toggle("escudo", src.width === src.height);
  const ctx = canvasEl.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0);
}

// Insignia para una caja de alto h: escudo 96 si entra (más detalle), si no 48; bandera 48×32.
function insigniaPara(eq, h = 48) {
  return (eq && typeof eq === "object" && Sprites.insignia(eq, h >= 96 ? 96 : 48)) || getBandera(eq);
}

// Dibuja la insignia a la mayor escala entera que entra en la caja w×h, centrada (mínimo ×1).
// Devuelve el rectángulo dibujado.
function dibujarInsigniaCaja(ctx, eq, x, y, w, h, alinear = "centro") {
  const src = insigniaPara(eq, h);
  const e = Math.max(1, Math.floor(Math.min(w / src.width, h / src.height)));
  const dw = src.width * e, dh = src.height * e;
  const dx = Math.round(x + (w - dw) / 2), dy = Math.round(alinear === "arriba" ? y : y + (h - dh) / 2);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, dx, dy, dw, dh);
  return { x: dx, y: dy, w: dw, h: dh };
}

// Insignia en la caja de una bandera 24×16 ×esc (la caja de siempre), a escala entera.
// marco = grosor del marco negro de la bandera (los escudos ya traen su contorno).
function dibujarInsignia(ctx, eq, x, y, esc, marco = 0) {
  const r = dibujarInsigniaCaja(ctx, eq, x, y, 24 * esc, 16 * esc);
  if (marco && r.w !== r.h) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#000"; ctx.fillRect(r.x - marco, r.y - marco, r.w + 2 * marco, r.h + 2 * marco);
    ctx.restore();
  }
}

/* ════════════════════════════════════════════════════════════════════
   SPRITES — un peleador genérico recoloreable (palette-swap runtime)
   . transparente · D contorno · S piel · W ojo · 1 primario · 2 secundario
   ════════════════════════════════════════════════════════════════════ */
const SPRITES = {
  idle: [
    "................",
    ".....DDDDDD.....",
    "....D222222D....",
    "....DSSSSSSD....",
    "....DSWSSWSD....",
    "....DSSSSSSD....",
    ".....DSSSSD.....",
    "....DD1111DD....",
    "...D21111112D...",
    "..DS11111111SD..",
    "..DS11111111SD..",
    "...D11111111D...",
    "...D12222221D...",
    "....D111111D....",
    "....D11DD11D....",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "..DDDDD..DDDDD..",
    "..D222D..D222D..",
    "..DDDDD..DDDDD..",
  ],
  punch: [
    "................",
    "....DDDDDD......",
    "...D222222D.....",
    "...DSSSSSSD.....",
    "...DSWSSWSD.....",
    "...DSSSSSSD.....",
    "....DSSSSD......",
    "...DD1111DD.....",
    "..D2111111DDDD..",
    ".DS111111111SSD.",
    "..D1111111DDDD..",
    "..D1111111D.....",
    "..D1222221D.....",
    "...D11111D......",
    "...D11DD1D......",
    "..D11D..D1D.....",
    "..D11D..D11D....",
    ".D11D....D11D...",
    ".D11D....D11D...",
    "DDDDD....DDDDD..",
    "D222D....D222D..",
    "DDDDD....DDDDD..",
  ],
  kick: [
    "................",
    "....DDDDDD......",
    "...D222222D.....",
    "...DSSSSSSD.....",
    "...DSWSSWSD.....",
    "...DSSSSSSD.....",
    "....DSSSSD......",
    "...DD1111DD.....",
    "..D21111112D....",
    ".DS11111111SD...",
    ".DS11111111SD...",
    "..D11111111D....",
    "..D12222221D....",
    "...D111111D.....",
    "...D11D111DDDD..",
    "..D11D.D11111DD.",
    "..D11D..DDDDDD..",
    ".D11D...........",
    ".D11D...........",
    "DDDDD...........",
    "D222D...........",
    "DDDDD...........",
  ],
  hit: [
    "................",
    "..DDDDDD........",
    ".D222222D.......",
    ".DSSSSSSD.......",
    ".DSWSSWSD.......",
    ".DSSSSSSD.......",
    "..DSSSSD........",
    "...D1111DD......",
    "...D111111DSD...",
    "...D111111DSD...",
    "....D111111D....",
    "....D111111D....",
    "....D122221D....",
    ".....D1111D.....",
    ".....D1DD1D.....",
    "....D1D..D1D....",
    "....D1D..D1D....",
    "...D1D....D1D...",
    "...D1D....D1D...",
    "..DDDD....DDDD..",
    "..D22D....D22D..",
    "..DDDD....DDDD..",
  ],
  win: [
    ".DSD........DSD.",
    ".D1D........D1D.",
    ".D1D.DDDDDD.D1D.",
    ".D1DD222222DD1D.",
    ".D1DDSSSSSSDD1D.",
    ".D1DDSWSSWSDD1D.",
    ".D11DSSSSSSD11D.",
    "..D11DSSSSD11D..",
    "..D111D11D111D..",
    "...D11111111D...",
    "...D11111111D...",
    "...D11111111D...",
    "...D12222221D...",
    "....D111111D....",
    "....D11DD11D....",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "..DDDDD..DDDDD..",
    "..D222D..D222D..",
    "..DDDDD..DDDDD..",
  ],
  // uppercut: puño al cielo
  upper: [
    "........DSD.....",
    "........D1D.....",
    "..DDDDDDD1D.....",
    ".D222222D1D.....",
    ".DSSSSSSD1D.....",
    ".DSWSSWSD1D.....",
    ".DSSSSSSD1D.....",
    "..DSSSSD111D....",
    "..DD11111111D...",
    ".DS111111111D...",
    ".DS111111111D...",
    "..D111111111D...",
    "..D122222221D...",
    "...D111111D.....",
    "...D11DD11D.....",
    "..D11D..D11D....",
    "..D11D..D11D....",
    ".D11D....D11D...",
    ".D11D....D11D...",
    "DDDDD....DDDDD..",
    "D222D....D222D..",
    "DDDDD....DDDDD..",
  ],
  // barrida: agachado con pierna extendida
  sweep: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "....DDDDDD......",
    "...D222222D.....",
    "...DSSSSSSD.....",
    "...DSWSSWSD.....",
    "...DSSSSSSD.....",
    "....DSSSSD......",
    "...DD1111DD.....",
    "..D21111112D....",
    ".DS11111111SD...",
    "..D12222221D....",
    "..D111111D......",
    "..D11D111DDDDD..",
    ".D11D.D111111DD.",
    ".D11D..DDDDDDD..",
    "DDDDD...........",
    "D222D...........",
    "DDDDD...........",
  ],
  // patada voladora: cuerpo horizontal, pierna por delante
  fly: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "...DDDDDD.......",
    "..D222222D......",
    "..DSSSSSSD......",
    "..DSWSSWSD......",
    "..DSSSSSSD......",
    "...DSSSSDDD.....",
    "..DD11111111DDD.",
    ".DS11111111111DD",
    "..DD12222211DDD.",
    "...DDD11DD......",
    ".....D11D.......",
    ".....DDDD.......",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  // carga de energía: manos juntas reuniendo poder
  charge: [
    "................",
    "....DDDDDD......",
    "...D222222D.....",
    "...DSSSSSSD.....",
    "...DSWSSWSD.....",
    "...DSSSSSSD.....",
    "....DSSSSD......",
    "...DD1111DD.....",
    "..D21111112D....",
    "..D11111111DD...",
    "..D111111111SD..",
    "..D111111111SD..",
    "..D12222221DD...",
    "...D111111D.....",
    "...D11DD11D.....",
    "..D11D..D11D....",
    "..D11D..D11D....",
    ".D11D....D11D...",
    ".D11D....D11D...",
    "DDDDD....DDDDD..",
    "D222D....D222D..",
    "DDDDD....DDDDD..",
  ],
  // paso de caminata: piernas abiertas en zancada
  walk: [
    "................",
    ".....DDDDDD.....",
    "....D222222D....",
    "....DSSSSSSD....",
    "....DSWSSWSD....",
    "....DSSSSSSD....",
    ".....DSSSSD.....",
    "....DD1111DD....",
    "...D21111112D...",
    "..DS11111111SD..",
    "..DS11111111SD..",
    "...D11111111D...",
    "...D12222221D...",
    "....D111111D....",
    "....D11DD11D....",
    "..D11D...D11D...",
    ".D11D.....D11D..",
    ".D11D.....D11D..",
    ".D11D.....D11D..",
    "DDDDD....DDDDD..",
    "D222D....D222D..",
    "DDDDD....DDDDD..",
  ],
  // guardia: antebrazos al frente cubriendo el rostro
  block: [
    "................",
    ".....DDDDDD.....",
    "....D222222D....",
    "....DSSSSSSD....",
    "....DSWSSWSD....",
    "....DSSSSSSD....",
    ".....DSSSSD.....",
    "....DD1111DDD...",
    "...D211111SSD...",
    "...D111111SSD...",
    "...D111111SSD...",
    "...D11111111D...",
    "...D12222221D...",
    "....D111111D....",
    "....D11DD11D....",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "...D11D..D11D...",
    "..DDDDD..DDDDD..",
    "..D222D..D222D..",
    "..DDDDD..DDDDD..",
  ],
  // lanzamiento: ambos brazos extendidos al frente
  hadou: [
    "................",
    "....DDDDDD......",
    "...D222222D.....",
    "...DSSSSSSD.....",
    "...DSWSSWSD.....",
    "...DSSSSSSD.....",
    "....DSSSSD......",
    "...DD1111DD.....",
    "..D2111111DDDDD.",
    ".DS1111111111SSD",
    ".DS1111111111SSD",
    "..D1111111DDDDD.",
    "..D1222221D.....",
    "...D11111D......",
    "...D11DD1D......",
    "..D11D..D1D.....",
    "..D11D..D11D....",
    ".D11D....D11D...",
    ".D11D....D11D...",
    "DDDDD....DDDDD..",
    "D222D....D222D..",
    "DDDDD....DDDDD..",
  ],
};
const SPRITE_W = 16, SPRITE_H = 22;

const _cacheSprites = new Map();

// Canvas 16×22 del frame con la paleta del país aplicada (cacheado).
function getSprite(frame, c1, c2) {
  const clave = `${frame}|${c1}|${c2}`;
  if (_cacheSprites.has(clave)) return _cacheSprites.get(clave);
  const cv = document.createElement("canvas");
  cv.width = SPRITE_W; cv.height = SPRITE_H;
  const ctx = cv.getContext("2d");
  const paleta = { D: "#101018", S: "#E8B482", W: "#FFFFFF", 1: c1, 2: c2 };
  const sombra = { 1: oscurecer(c1, 0.62), 2: oscurecer(c2, 0.62), S: "#C98F5C" };
  const filas = SPRITES[frame];
  for (let y = 0; y < SPRITE_H; y++) {
    const fila = filas[y] || "";
    for (let x = 0; x < SPRITE_W; x++) {
      const ch = fila[x];
      if (!ch || ch === ".") continue;
      // sombreado automático: el borde derecho de cada zona se oscurece
      const esBorde = fila[x + 1] === "D" && sombra[ch];
      ctx.fillStyle = esBorde ? sombra[ch] : (paleta[ch] || "#FF00FF");
      ctx.fillRect(x, y, 1, 1);
    }
  }
  _cacheSprites.set(clave, cv);
  return cv;
}

// Peleador con el uniforme real del equipo (sprites.js: camiseta con su patrón, cuello, escudito,
// short y medias) a escala entera: lienzo de 16·escala × 22·escala. pal.sup / pal.osc = suplente u
// oscurecido (paletasConContraste). Sin parámetros visuales, el palette swap plano de siempre.
function spritePeleador(frame, eq, pal, escala = LIENZO.ESCALA) {
  if (eq && eq.visual && typeof Sprites !== "undefined") {
    return Sprites.peleador(frame, SPRITES[frame], eq, {
      escala: Math.max(1, Math.round(escala)), suplente: !!(pal && pal.sup), oscuro: !!(pal && pal.osc),
    });
  }
  return getSprite(frame, pal ? pal.c1 : eq.colorPrimario, pal ? pal.c2 : eq.colorSecundario);
}

// Silueta blanca del frame (parpadeo al recibir daño, estilo arcade).
function getSpriteBlanco(frame) {
  const clave = `blanco|${frame}`;
  if (_cacheSprites.has(clave)) return _cacheSprites.get(clave);
  const cv = document.createElement("canvas");
  cv.width = SPRITE_W; cv.height = SPRITE_H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  const filas = SPRITES[frame];
  for (let y = 0; y < SPRITE_H; y++) {
    const fila = filas[y] || "";
    for (let x = 0; x < SPRITE_W; x++) {
      if (fila[x] && fila[x] !== ".") ctx.fillRect(x, y, 1, 1);
    }
  }
  _cacheSprites.set(clave, cv);
  return cv;
}

/* — contraste entre peleadores: si comparten color, el 2º intercambia — */
function hexARgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function distColor(a, b) {
  const [r1, g1, b1] = hexARgb(a), [r2, g2, b2] = hexARgb(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}
function oscurecer(hex, f) {
  const [r, g, b] = hexARgb(hex).map(v => Math.round(clamp(v * f, 0, 255)));
  return `#${[r, g, b].map(v => v.toString(16).padStart(2, "0")).join("")}`;
}
// Paletas de los dos peleadores. Con parámetros visuales (sprites.js): colores del kit real y la
// regla de Kit-Suplente (sup = el 2P viste el suplente; osc = ni así se separan y se oscurece).
// Sin ellos, el intercambio de siempre.
function paletasConContraste(eqA, eqB) {
  if (eqA.visual && eqB.visual && typeof Sprites !== "undefined") {
    const vA = eqA.visual, vB = eqB.visual, k = Sprites.parKits(eqA, eqB);
    const pA = { c1: vA.color1, c2: vA.color2 || vA.color1, sup: false, osc: false };
    const pB = k.suplente ? { c1: vB.color2 || vB.color1, c2: vB.color1, sup: true, osc: false }
      : k.oscuro ? { c1: oscurecer(vB.color1, 0.55), c2: vB.color2 || vB.color1, sup: false, osc: true }
      : { c1: vB.color1, c2: vB.color2 || vB.color1, sup: false, osc: false };
    return [pA, pB];
  }
  const pA = { c1: eqA.colorPrimario, c2: eqA.colorSecundario };
  let pB = { c1: eqB.colorPrimario, c2: eqB.colorSecundario };
  if (distColor(pA.c1, pB.c1) < 90) {
    pB = { c1: eqB.colorSecundario, c2: eqB.colorPrimario }; // intercambia
    if (distColor(pA.c1, pB.c1) < 90) pB = { c1: oscurecer(eqB.colorPrimario, 0.55), c2: eqB.colorSecundario };
  }
  return [pA, pB];
}

/* ════════════════════════════════════════════════════════════════════
   FUEGOS — fuegos artificiales pixel para el campeón del Mundial: cohetes que suben con
   estela y estallan en chispas cuadradas (anillo + chispas sueltas) que caen con gravedad.
   F = crearFuegos(W, H, colores, px); pasoFuegos(F, dt); dibujarFuegos(ctx, F).
   ════════════════════════════════════════════════════════════════════ */
function crearFuegos(W, H, colores, px = 2, sonar = 0) {
  return { W, H, colores, px, cohetes: [], chispas: [], t: 0, prox: 0, sonar };
}
function pasoFuegos(F, dt) {
  if (!F) return;
  dt = Math.min(dt, 50);
  F.t += dt;
  if (F.t >= F.prox) {
    F.prox = F.t + 360 + Math.random() * 520;
    F.cohetes.push({
      x: F.W * (0.08 + Math.random() * 0.84), y: F.H + 4, vy: -F.H * (0.0012 + Math.random() * 0.0004),
      alto: F.H * (0.1 + Math.random() * 0.32), c: azar(F.colores),
    });
  }
  for (const k of F.cohetes) {
    k.y += k.vy * dt;
    if (Math.random() < 0.6) F.chispas.push({ x: k.x, y: k.y + 4, vx: 0, vy: 0.02, vida: 260, max: 260, c: "#ffe9a0" });
    if (k.y <= k.alto) {
      k.fin = true;
      const n = 26 + Math.floor(Math.random() * 14), rapidez = 0.07 + Math.random() * 0.05;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, v = rapidez * (0.85 + Math.random() * 0.3);
        F.chispas.push({ x: k.x, y: k.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: 1100, max: 1100, c: k.c });
      }
      for (let i = 0; i < 10; i++) {
        F.chispas.push({ x: k.x, y: k.y, vx: (Math.random() - 0.5) * 0.08, vy: (Math.random() - 0.5) * 0.08, vida: 800, max: 800, c: "#ffffff" });
      }
      if (F.sonar > 0 && F.t < F.sonar) Sonido.sfx.estallido();
    }
  }
  F.cohetes = F.cohetes.filter((k) => !k.fin);
  for (const c of F.chispas) {
    c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 0.00012 * dt; c.vx *= 0.995; c.vida -= dt;
  }
  F.chispas = F.chispas.filter((c) => c.vida > 0);
}
function dibujarFuegos(ctx, F) {
  if (!F) return;
  const p = F.px;
  ctx.save();
  for (const k of F.cohetes) { ctx.fillStyle = "#ffffff"; ctx.fillRect(Math.round(k.x), Math.round(k.y), p, p * 2); }
  for (const c of F.chispas) {
    const v = c.vida / c.max;
    if (v < 0.25 && Math.floor(c.vida / 60) % 2) continue; // parpadeo al apagarse
    ctx.fillStyle = c.c;
    ctx.fillRect(Math.round(c.x / p) * p, Math.round(c.y / p) * p, p, p);
  }
  ctx.restore();
}
// Rayos dorados que giran a saltos detrás de la copa (cx, cy), estilo marquesina arcade.
function dibujarRayos(ctx, cx, cy, r, ahora, n = 14, fuerza = 1) {
  const giro = Math.floor(ahora / 120) * 0.035;
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < n; i++) {
    const a = giro + (i / n) * Math.PI * 2, b = a + Math.PI / n;
    ctx.fillStyle = i % 2 ? `rgba(255, 212, 0, ${0.22 * fuerza})` : `rgba(255, 243, 166, ${0.12 * fuerza})`;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

/* ════════════════════════════════════════════════════════════════════
   DETALLES ARCADE — cursor de guante y cortinilla pixel
   ════════════════════════════════════════════════════════════════════ */
const GUANTE = [
  "...DDDDD....",
  "..D11111D...",
  ".D1111111D..",
  ".D1111111DD.",
  ".D11111111D.",
  ".D11111111D.",
  "..D111111D..",
  "..DWWWWWD...",
  "..DWWWWWD...",
  "...DDDDD....",
];

// Cursor pixelart de guante de boxeo, generado en runtime (sin imágenes externas)
function instalarCursorGuante() {
  const cv = document.createElement("canvas");
  cv.width = 24; cv.height = 20;
  const ctx = cv.getContext("2d");
  const colores = { D: "#101018", 1: "#e23b3b", W: "#f4f4f4" };
  GUANTE.forEach((fila, y) => [...fila].forEach((ch, x) => {
    if (ch === ".") return;
    ctx.fillStyle = colores[ch];
    ctx.fillRect(x * 2, y * 2, 2, 2);
  }));
  const estilo = document.createElement("style");
  estilo.textContent = `* { cursor: url(${cv.toDataURL()}) 7 5, auto !important; }`;
  document.head.appendChild(estilo);
}

// Cortinilla de transición: la pantalla se disuelve en bloques pixel,
// la acción ocurre cubierta y los bloques se retiran (estilo SNES).
let cortinillaActiva = false;
function transicionPixel(accion) {
  if (cortinillaActiva) { accion(); return; }
  cortinillaActiva = true;
  let cv = document.getElementById("cortinilla");
  if (!cv) { cv = document.createElement("canvas"); cv.id = "cortinilla"; document.body.appendChild(cv); }
  const cols = 30, filas = 18;
  cv.width = cols; cv.height = filas;
  cv.style.display = "block";
  const ctx = cv.getContext("2d");
  ctx.clearRect(0, 0, cols, filas);
  const orden = [...Array(cols * filas).keys()];
  for (let i = orden.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [orden[i], orden[j]] = [orden[j], orden[i]];
  }
  const ENTRA = 230, PAUSA = 70, SALE = 300;
  const t0 = performance.now();
  let pintados = 0, hecho = false;
  ctx.fillStyle = "#0a0a14";
  function paso(ahora) {
    const t = ahora - t0;
    if (t < ENTRA) {
      const objetivo = Math.floor((t / ENTRA) * orden.length);
      while (pintados < objetivo) { const k = orden[pintados++]; ctx.fillRect(k % cols, Math.floor(k / cols), 1, 1); }
    } else if (!hecho) {
      while (pintados < orden.length) { const k = orden[pintados++]; ctx.fillRect(k % cols, Math.floor(k / cols), 1, 1); }
      hecho = true;
      accion();
    } else if (t < ENTRA + PAUSA + SALE) {
      const objetivo = Math.floor(Math.max(0, (t - ENTRA - PAUSA)) / SALE * orden.length);
      while (pintados > orden.length - objetivo) { const k = orden[--pintados]; ctx.clearRect(k % cols, Math.floor(k / cols), 1, 1); }
    } else {
      cv.style.display = "none";
      cortinillaActiva = false;
      return;
    }
    requestAnimationFrame(paso);
  }
  requestAnimationFrame(paso);
}

/* ════════════════════════════════════════════════════════════════════
   ROUTER de pantallas
   ════════════════════════════════════════════════════════════════════ */
function irAPantalla(nombre) {
  $$(".pantalla").forEach(p => p.classList.toggle("activa", p.id === `pantalla-${nombre}`));
  $$(".nav-btn").forEach(b => b.classList.toggle("activo", b.dataset.pantalla === nombre));
  window.scrollTo(0, 0);
  // si las ruletas giraron (o frenaron) mientras la pantalla estaba oculta,
  // el embudo no se pudo pintar (medidas en 0): re-aplicarlo ya visible
  if (nombre === "juego" && (Juego.fase === "ruletas" || Juego.fase === "prediccion")) {
    requestAnimationFrame(() => {
      aplicarEscalera($("#ruleta-a"), 0, Ruletas.y[0]);
      aplicarEscalera($("#ruleta-b"), 1, Ruletas.y[1]);
    });
  }
  // el cuadro del modo FIFA solo se anima mientras su pantalla está a la vista
  if (nombre === "fifa") arrancarBucleFifa(); else detenerBucleFifa();
}

/* ════════════════════════════════════════════════════════════════════
   ESTADO DEL JUEGO (todo en memoria, sin storage)
   ════════════════════════════════════════════════════════════════════ */
const PREMIOS = [1, 2, 4]; // caramelos al ganar la ronda 1, 2 y 3
// Factor de riesgo de la escalera: a más premio, el destino se inclina contra
// tu elección. Si tu equipo ganó la simulación, con esta probabilidad se
// vuelve a tirar el dado (re-simulación con el MISMO motor, sin tocar su matemática).
const RIESGO_POR_RONDA = [0, 0.15, 0.35]; // ronda 1: nada · ronda 2: leve · ronda 3: con peso
const ETIQUETA_RIESGO = [null, "RIESGO LEVE", "RIESGO ALTO"];
const Juego = {
  ronda: 1,
  caramelos: 0,
  fase: "start",          // start | ruletas | prediccion | combate | resultado
  competicion: "mundial", // "champions" (36 clubes) | "mundial" (48 selecciones)
  equipoA: null,
  equipoB: null,
  prediccion: null,       // 0 | 1
  resultado: null,        // salida de Motor2.simularDuelo (mismo formato que v1)
  exhibicion: null,       // "ver en pelea" desde el Modo Torneo: { volver, titulo }
};

// SELECCIONES = equipos de la competición elegida (lo usan ruletas y demo).
let SELECCIONES = [], EXTRAS = [];

// Motor2 (ES module, copia fijada en motor2/) se carga en init con import().
// Datos: motor2/datos/params_ucl.json (+ calendario) y params_mundial.json.
let Motor2 = null;
const PARAMS = { champions: null, mundial: null };
const EQUIPOS = { champions: [], mundial: [] };   // objetos del juego (id, nombre, code, colores…)
let CALENDARIO_UCL = null;
const COMPETICIONES = {
  champions: { nombre: "CHAMPIONS 2026-27", corto: "CHAMPIONS", equipos: "36 CLUBES", campeon: "CAMPEÓN DE EUROPA" },
  mundial:   { nombre: "MUNDIAL 2026",      corto: "MUNDIAL",   equipos: "48 SELECCIONES", campeon: "CAMPEÓN DEL MUNDO" },
};

function elegirCompeticion(c) {
  Juego.competicion = c;
  SELECCIONES = EQUIPOS[c];
}
const paramsDe = (eq) => (eq.tipo === "club" ? PARAMS.champions : PARAMS.mundial);

// Duelo a partido único en sede neutral (90' → prórroga → penales) con Motor2.
// Devuelve lo mismo que v1: golesA/B, ganador, ganadorIdx, eventos, marcador…
function dueloMotor2(a, b, seed) {
  return Motor2.simularDuelo(a, b, { isNeutral: true, params: paramsDe(a), seed });
}

/* — marcador acumulado del día (solo en memoria, ideal para la feria) — */
const Dia = { predicciones: 0, aciertos: 0, victoriasTotales: 0, caramelos: 0, mejorRacha: 0, campeones: [] };

/* — toast arcade: aviso breve flotante — */
let _toastTimer = null;
function avisoToast(texto, ms = 2600) {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
  el.textContent = texto;
  el.classList.add("visible");
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove("visible"), ms);
}

/* — tabla de campeones del día (marquesina HIGH SCORE, top 5 arcade) —
   Siempre visible en el START: con el ranking vacío muestra los 5 slots
   libres y un CTA parpadeante. El líder vigente también se anuncia en la
   pantalla Inicio (chip de récord) y en el banner del modo demo. */
const RANGOS_CAMPEON = ["🥇", "🥈", "🥉", "4.", "5."];
function actualizarTablaCampeones(nuevoIdx = -1) {
  const lista = $("#lista-campeones");
  lista.innerHTML = "";
  for (let i = 0; i < 5; i++) {
    const c = Dia.campeones[i];
    const li = document.createElement("li");
    li.className = c ? `puesto-${i + 1}` : "vacio";
    if (i === nuevoIdx) li.classList.add("recien");
    li.innerHTML =
      `<span class="campeon-rango">${RANGOS_CAMPEON[i]}</span>` +
      (c
        ? `<span class="campeon-nombre">${c.iniciales}${i === 0 ? " 👑" : ""}</span>` +
          `<span class="campeon-datos">🍬 ${c.caramelos} · racha ${c.racha}/3</span>`
        : `<span class="campeon-nombre">– – –</span><span class="campeon-datos">🍬 –</span>`);
    lista.appendChild(li);
  }
  $("#campeones-cta").textContent = Dia.campeones.length
    ? "¿PUEDES SUPERARLOS? 🍬"
    : "¡SÉ EL PRIMERO! GANA Y PON TUS INICIALES";

  // el récord vigente sale del START: chip en Inicio + banner del modo demo
  const lider = Dia.campeones[0];
  const chip = $("#record-inicio");
  chip.classList.toggle("oculto", !lider);
  if (lider) chip.textContent = `👑 RÉCORD DEL DÍA: ${lider.iniciales} — ${lider.caramelos} 🍬`;
  actualizarRecordInicio();
  $("#banner-demo").textContent = lider
    ? `🕹 MODO DEMO — 👑 RÉCORD: ${lider.iniciales} ${lider.caramelos} 🍬 — ¡TOCA Y SUPÉRALO!`
    : "🕹 MODO DEMO — ¡TOCA LA PANTALLA PARA JUGAR!";
}

/* — entrada de iniciales arcade (3 letras con ▲▼ o teclado) — */
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const Iniciales = { letras: [0, 0, 0], slot: 0, premio: 0, racha: 0 };

function renderIniciales() {
  const cont = $("#iniciales-slots");
  cont.innerHTML = "";
  Iniciales.letras.forEach((idx, i) => {
    const slot = document.createElement("div");
    slot.className = "inicial-slot" + (i === Iniciales.slot ? " activo" : "");
    slot.innerHTML = `
      <button class="inicial-flecha" data-slot="${i}" data-d="-1">▲</button>
      <div class="inicial-letra">${ABC[idx]}</div>
      <button class="inicial-flecha" data-slot="${i}" data-d="1">▼</button>`;
    slot.querySelector(".inicial-letra").addEventListener("click", () => { Iniciales.slot = i; renderIniciales(); });
    cont.appendChild(slot);
  });
}

function pedirIniciales(premio, racha) {
  if (Juego.demo) return;
  Iniciales.letras = [0, 0, 0];
  Iniciales.slot = 0;
  Iniciales.premio = premio;
  Iniciales.racha = racha;
  renderIniciales();
  $("#panel-iniciales").classList.add("activa");
  Sonido.sfx.seleccion();
}

function confirmarIniciales() {
  const nombre = Iniciales.letras.map(i => ABC[i]).join("");
  const nuevo = { iniciales: nombre, caramelos: Iniciales.premio, racha: Iniciales.racha };
  Dia.campeones.push(nuevo);
  Dia.campeones.sort((a, b) => b.caramelos - a.caramelos || b.racha - a.racha);
  Dia.campeones = Dia.campeones.slice(0, 5);
  actualizarTablaCampeones(Dia.campeones.indexOf(nuevo)); // la entrada nueva parpadea
  $("#panel-iniciales").classList.remove("activa");
  Sonido.sfx.caramelo();
  avisoToast(`🏆 ${nombre} ENTRÓ AL TOP DEL DÍA`);
}

function manejarTeclaIniciales(e) {
  if (e.code === "ArrowLeft") Iniciales.slot = (Iniciales.slot + 2) % 3;
  else if (e.code === "ArrowRight") Iniciales.slot = (Iniciales.slot + 1) % 3;
  else if (e.code === "ArrowUp") Iniciales.letras[Iniciales.slot] = (Iniciales.letras[Iniciales.slot] + 25) % 26;
  else if (e.code === "ArrowDown") Iniciales.letras[Iniciales.slot] = (Iniciales.letras[Iniciales.slot] + 1) % 26;
  else if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); confirmarIniciales(); return; }
  else if (/^Key[A-Z]$/.test(e.code)) { // escribir directo con letras
    Iniciales.letras[Iniciales.slot] = ABC.indexOf(e.code[3]);
    Iniciales.slot = Math.min(2, Iniciales.slot + 1);
  } else return;
  e.preventDefault();
  Sonido.sfx.tick();
  renderIniciales();
}

// RÉCORD DEL DÍA en la pantalla de inicio del juego (diseño 1 · Inicio)
function actualizarRecordInicio() {
  const lider = Dia.campeones[0];
  $("#record-iniciales").textContent = lider ? lider.iniciales : "---";
  $("#record-racha").textContent = `RACHA ${lider ? lider.racha : Dia.mejorRacha}/3`;
}

function actualizarMarcadorDia() {
  actualizarRecordInicio();
  $("#marcador-dia").textContent =
    `HOY: 🎯 ${Dia.aciertos}/${Dia.predicciones} aciertos · 🏆 ${Dia.victoriasTotales} ` +
    `victoria${Dia.victoriasTotales === 1 ? "" : "s"} totales · 🍬 ${Dia.caramelos} caramelos repartidos · ` +
    `🔥 mejor racha ${Dia.mejorRacha}/3`;
}

/* — modo demo (attract mode): si nadie interactúa, el juego se juega solo — */
const Demo = { activo: false, timer: null, tareas: [] };
const DEMO_ESPERA_MS = 60000;

// El reloj de inactividad se reinicia con clics/teclas Y con cada cambio de
// fase del juego: si la partida avanza (combate, resultado…), alguien juega.
function programarDemo() {
  clearTimeout(Demo.timer);
  if (Demo.activo) return;
  Demo.timer = setTimeout(iniciarDemo, window.__demoMs || DEMO_ESPERA_MS);
}

// agenda una acción del guion demo (se cancela sola si el demo termina)
function tareaDemo(fn, ms) {
  Demo.tareas.push(setTimeout(() => { if (Demo.activo) fn(); }, ms));
}

function iniciarDemo() {
  if (Demo.activo || !SELECCIONES.length) return;
  // jamás interrumpir acción en curso (ruletas girando, combate) ni un panel
  // abierto: re-armar el reloj y esperar. Solo se entra desde pantallas
  // "quietas": inicio, timeline, start, predicción abandonada o resultado.
  const panelAbierto = ["#panel-matematica", "#panel-cromo", "#panel-perfiles", "#panel-iniciales", "#panel-top", "#modal-datos"]
    .some(s => { const el = $(s); return el && el.classList.contains("activa"); });
  const accionEnCurso = !Juego.demo &&
    ((Juego.fase === "combate" && Combate.activo) || (Juego.fase === "ruletas" && Ruletas.girando));
  // tampoco se corta el modo FIFA mientras una ronda se anima o hay un partido abierto
  const fifaOcupado = Fifa.activo && (Fifa.anim || Fifa.panel);
  // ni una pelea de exhibición (final del Modo Admin)
  const exhibicionEnCurso = Juego.exhibicion && Juego.fase === "combate" && Combate.activo;
  // ni el Modo Admin: es del operador y su torneo sigue a medias
  const enAdmin = Juego.fase === "admin" || !!Juego.exhibicion;
  if (accionEnCurso || panelAbierto || fifaOcupado || exhibicionEnCurso || enAdmin) {
    programarDemo();
    return;
  }
  Demo.activo = true;
  Juego.demo = true;
  Combate.activo = false;        // corta cualquier pelea a medias
  Sonido.detenerMusica(false);
  $("#banner-demo").classList.remove("oculto");
  $("#panel-matematica").classList.remove("activa");
  irAPantalla("juego");
  reiniciarJuego();
  elegirCompeticion(azar(["champions", "mundial"])); // el demo alterna las dos competiciones
  iniciarRuletas();
}

function salirDemo() {
  if (!Demo.activo) return;
  Demo.activo = false;
  Juego.demo = false;
  Demo.tareas.forEach(clearTimeout);
  Demo.tareas = [];
  Combate.activo = false;
  Sonido.detenerMusica(false);
  $("#banner-demo").classList.add("oculto");
  reiniciarJuego();
  setFase("start");
}

function setFase(nombre) {
  Juego.fase = nombre;
  $("#escenario").dataset.fase = nombre;
  ["start", "seleccion", "admin", "ruletas", "combate", "resultado"].forEach(f => {
    const el = $(`#fase-${f}`);
    if (el) el.classList.toggle("activa", f === nombre || (nombre === "prediccion" && f === "ruletas") ||
      (nombre === "resultado" && f === "combate")); // el combate queda de fondo bajo el resultado
  });
  $("#fase-resultado").classList.toggle("activa", nombre === "resultado");
  programarDemo(); // el juego avanzó de fase = hay alguien jugando: reinicia el reloj del demo
}

function actualizarHUD() {
  $("#hud-ronda-num").textContent = Juego.ronda;
  $("#hud-caramelos-num").textContent = Juego.caramelos;
  $$(".peldano").forEach(p => {
    const n = +p.dataset.p;
    p.classList.toggle("ganado", n < Juego.ronda || (n <= 3 && Juego.caramelos === 4));
    p.classList.toggle("actual", n === Juego.ronda && Juego.caramelos !== 4);
  });
}

/* ════════════════════════════════════════════════════════════════════
   RULETAS — carruseles verticales que frenan en un país aleatorio
   ════════════════════════════════════════════════════════════════════ */
const Ruletas = {
  girando: false,
  detenidas: [false, false],
  anims: [],
  y: [0, 0], // último desplazamiento aplicado por lado (para re-pintar el embudo)
  giro: 0,   // número de giro vigente: uno viejo (demo cortado) ya no toca la fase
};

// Anula el giro en curso: sus callbacks pendientes ya no muestran la predicción.
function cancelarRuletas() {
  Ruletas.giro++;
  Ruletas.girando = false;
}

function construirTira(ventanaEl, equipoObjetivo) {
  const tira = ventanaEl.querySelector(".ruleta-tira");
  tira.innerHTML = "";
  tira.style.transform = "translateY(0px)";
  const CANT = 26;
  // sin equipos repetidos dentro de la misma ruleta: baraja los de la competición,
  // toma CANT-1 distintas del objetivo y coloca el objetivo en su posición fija
  // (entre ruletas sí pueden coincidir; el duelo igual lo fijan equipoA/equipoB)
  const bolsa = [...SELECCIONES].filter(eq => eq !== equipoObjetivo).sort(() => Math.random() - 0.5);
  const lista = bolsa.slice(0, CANT - 1);
  const idxObjetivo = CANT - 3; // deja 2 cajas visibles debajo del seleccionado
  lista.splice(idxObjetivo, 0, equipoObjetivo);
  for (const eq of lista) {
    const celda = document.createElement("div");
    celda.className = "celda-bandera";
    const caja = document.createElement("div");
    caja.className = "celda-caja";
    const cv = document.createElement("canvas");
    cv.className = "pixelado";
    pintarBanderaEn(cv, eq);
    const nom = document.createElement("div");
    nom.className = "celda-nombre";
    nom.textContent = eq.nombre;
    caja.appendChild(cv); caja.appendChild(nom);
    celda.appendChild(caja);
    tira.appendChild(celda);
  }
  return idxObjetivo;
}

// Forma de escalera/embudo: las cajas se desplazan hacia el "VS" cuanto más
// cerca están del centro de la ventana (la seleccionada queda al medio).
function aplicarEscalera(ventanaEl, lado, yScroll) {
  const tira = ventanaEl.querySelector(".ruleta-tira");
  if (!tira.firstChild) return;
  const celdaH = tira.firstChild.offsetHeight;
  // con la pantalla del juego oculta (display:none) las medidas dan 0 y el
  // cálculo degenera en NaN (celdas con opacity 0): no pintar y conservar
  // el último estado; al volver a la pantalla se re-aplica (irAPantalla)
  if (!celdaH || !ventanaEl.clientHeight) return;
  const centroVentana = ventanaEl.clientHeight / 2;
  const maxOff = ventanaEl.clientWidth * 0.22;
  let i = 0;
  for (const celda of tira.children) {
    const centroCelda = i * celdaH + celdaH / 2 - yScroll;
    const d = Math.abs(centroCelda - centroVentana) / celdaH;
    const off = maxOff * Math.max(0, 1 - d / 2.4);
    celda.style.transform = `translateX(${lado === 0 ? off : -off}px)`;
    celda.style.opacity = clamp(1.15 - d * 0.42, 0, 1); // tambor: se desvanece hacia los bordes
    i++;
  }
}

function girarRuleta(ventanaEl, lado, idxObjetivo, duracion, alTerminar) {
  const tira = ventanaEl.querySelector(".ruleta-tira");
  const giro = Ruletas.giro;
  let celdaH = 0, destinoY = 0, t0 = null;
  let ultimaCelda = -1;
  function paso(ahora) {
    if (giro !== Ruletas.giro) return; // giro anulado
    if (t0 === null) {
      // medir recién en el primer frame con la pantalla visible: si el round
      // arrancó con el juego oculto (nav en otra pestaña), las medidas dan 0
      // y el destino saldría mal; esperar a que se pueda medir
      celdaH = tira.firstChild.offsetHeight;
      const ventanaH = ventanaEl.clientHeight;
      if (!celdaH || !ventanaH) { requestAnimationFrame(paso); return; }
      destinoY = idxObjetivo * celdaH - (ventanaH - celdaH) / 2;
      t0 = ahora;
    }
    const t = clamp((ahora - t0) / duracion, 0, 1);
    const y = destinoY * easeOutCubic(t);
    tira.style.transform = `translateY(${-y}px)`;
    Ruletas.y[lado] = y; // aunque la pantalla esté oculta: el embudo se re-pinta al volver
    aplicarEscalera(ventanaEl, lado, y);
    const celdaActual = Math.floor(y / celdaH);
    if (celdaActual !== ultimaCelda) { ultimaCelda = celdaActual; Sonido.sfx.tick(); }
    if (t < 1) requestAnimationFrame(paso);
    else { tira.children[idxObjetivo].classList.add("celda-elegida"); alTerminar(); }
  }
  requestAnimationFrame(paso);
}

function iniciarRuletas() {
  Juego.exhibicion = null; // una pelea de exhibición del Modo Torneo nunca sigue en la escalera
  $("#fase-resultado").classList.remove("exhibicion");
  $("#fase-ruletas").classList.remove("leyenda");
  setFase("ruletas");
  actualizarHUD();
  window.scrollTo({ top: 0, behavior: "smooth" });
  $("#panel-matematica").classList.remove("activa");
  $("#panel-cromo").classList.remove("activa");
  $("#aviso-prediccion").classList.add("oculto");
  $("#panel-prediccion").classList.add("oculto");
  $("#vs-centro").classList.remove("golpe");

  // elige 2 equipos distintos de la competición (36 clubes o 48 selecciones)
  let a = azar(SELECCIONES);
  let b = azar(SELECCIONES);
  while (b === a) b = azar(SELECCIONES);

  // 🛕 Easter egg: 1% de probabilidad de que aparezca Perú (extras), solo en el Mundial.
  // Su destino se decide fuera del motor: la leyenda dice que nunca pierde.
  const peru = Juego.competicion === "mundial" ? EXTRAS.find(e => e.code === "PER") : null;
  Juego.esLeyenda = false;
  if (peru && (Math.random() < 0.01 || window.__peruTest)) {
    Juego.esLeyenda = true;
    Juego.ladoLeyenda = Math.random() < 0.5 ? 0 : 1;
    if (Juego.ladoLeyenda === 0) a = peru; else b = peru;
  }

  Juego.equipoA = a; Juego.equipoB = b;
  Juego.prediccion = null; Juego.resultado = null;
  Juego.apuestaExacta = [null, null];
  actualizarApuestaExacta();
  $("#zona-extra-prediccion").classList.add("oculto");

  cancelarRuletas();
  Ruletas.girando = true;
  Ruletas.detenidas = [false, false];

  const idxA = construirTira($("#ruleta-a"), a);
  const idxB = construirTira($("#ruleta-b"), b);
  Ruletas.y = [0, 0];
  aplicarEscalera($("#ruleta-a"), 0, 0);
  aplicarEscalera($("#ruleta-b"), 1, 0);

  const giro = Ruletas.giro;
  requestAnimationFrame(() => {
    if (giro !== Ruletas.giro) return; // anulado antes del primer cuadro
    girarRuleta($("#ruleta-a"), 0, idxA, 2400, () => ruletaDetenida(0));
    girarRuleta($("#ruleta-b"), 1, idxB, 3200, () => ruletaDetenida(1));
  });
}

function ruletaDetenida(lado) {
  Ruletas.detenidas[lado] = true;
  Sonido.sfx.seleccion();
  if (Ruletas.detenidas[0] && Ruletas.detenidas[1]) {
    Ruletas.girando = false;
    $("#vs-centro").classList.add("golpe");
    const giro = Ruletas.giro;
    setTimeout(() => { if (giro === Ruletas.giro) mostrarPrediccion(); }, 420);
  }
}

function mostrarPrediccion() {
  Juego.fase = "prediccion";
  const { equipoA: a, equipoB: b } = Juego;

  // Sin probabilidades: la predicción es pura intuición del jugador,
  // que conoce el rendimiento real de los países.
  const llenar = (cartaSel, eq) => {
    const carta = $(cartaSel);
    carta.innerHTML = "";
    const cv = document.createElement("canvas");
    cv.className = "pixelado";
    pintarBanderaEn(cv, eq);
    const nom = document.createElement("div");
    nom.className = "carta-nombre"; nom.textContent = eq.nombre;
    const lema = document.createElement("div");
    lema.className = "carta-lema"; lema.textContent = "¿GANARÁ?";
    carta.appendChild(cv); carta.appendChild(nom); carta.appendChild(lema);
  };
  llenar("#carta-a", a);
  llenar("#carta-b", b);

  const aviso = $("#aviso-prediccion");
  if (Juego.esLeyenda) {
    aviso.textContent = "🛕 ¡PERÚ HA DESPERTADO! LA LEYENDA DICE QUE EN LOS ANDES NUNCA PIERDE… ELIGE CON SABIDURÍA";
    aviso.classList.add("aviso-inca");
  } else {
    aviso.textContent = Juego.competicion === "champions"
      ? "👆 ¡HAZ CLIC EN EL CLUB QUE CREES QUE GANARÁ!"
      : "👆 ¡HAZ CLIC EN LA BANDERA DEL PAÍS QUE CREES QUE GANARÁ!";
    aviso.classList.remove("aviso-inca");
  }
  aviso.classList.remove("oculto");

  // indicador del factor de riesgo: nada en ronda 1, leve en la 2, con peso en la 3
  const indicador = $("#indicador-riesgo");
  indicador.className = "indicador-riesgo";
  if (Juego.ronda === 2) {
    indicador.classList.add("riesgo-leve");
    indicador.textContent = "⚠ FACTOR DE RIESGO: LEVE — arriesgas tu caramelo por 2: el destino se inclina un poco contra tu elección";
  } else if (Juego.ronda === 3) {
    indicador.classList.add("riesgo-alto");
    indicador.textContent = "🔥 FACTOR DE RIESGO: ALTO — arriesgas 2 caramelos por 4: el destino pesa fuerte contra tu elección";
  } else {
    indicador.classList.add("oculto");
  }

  $("#panel-prediccion").classList.remove("oculto");
  $("#zona-extra-prediccion").classList.remove("oculto");

  // en modo demo, el "fantasma" elige solo tras una pausa dramática
  if (Juego.demo) tareaDemo(() => elegirPrediccion(Math.random() < 0.5 ? 0 : 1), 2300);
}

/* — apuesta opcional de marcador exacto (+1 caramelo si la clava) — */
function actualizarApuestaExacta() {
  const [ga, gb] = Juego.apuestaExacta || [null, null];
  $("#goles-apuesta-a").textContent = ga == null ? "-" : ga;
  $("#goles-apuesta-b").textContent = gb == null ? "-" : gb;
}

function ajustarApuesta(eq, d) {
  if (!Juego.apuestaExacta) Juego.apuestaExacta = [null, null];
  const v = Juego.apuestaExacta[eq];
  Juego.apuestaExacta[eq] = v == null ? 0 : clamp(v + d, 0, 6);
  actualizarApuestaExacta();
  Sonido.sfx.tick();
}

function elegirPrediccion(lado) {
  if (Juego.fase !== "prediccion") return;
  Juego.prediccion = lado;
  Sonido.sfx.seleccion();
  transicionPixel(iniciarCombate);
}

/* ════════════════════════════════════════════════════════════════════
   COMBATE 2D — canvas, coreografía dirigida por resultado.eventos
   ════════════════════════════════════════════════════════════════════ */
const LIENZO = { W: 640, H: 360, SUELO: 312, ESCALA: 5 };
const MS_POR_MINUTO = 105;
const RESERVA_KO = 18;   // vida que el perdedor conserva hasta el golpe final

const Combate = {
  activo: false,
  pasos: [], idx: 0, t: 0, tPrevio: 0,
  minuto: 0,
  peleadores: [],   // [{eq, paleta, baseX, x, frame, flip, dy, rot, flash}]
  hp: [100, 100], hpVis: [100, 100],
  goles: [0, 0],
  textos: [],       // daños flotantes
  particulas: [],
  proyectiles: [],  // bolas de energía {x,y,vx,c,lado,r,alImpactar}
  popup: null,      // {texto, sub, t, dur, color}
  shake: 0, flash: 0,
  proximoJab: 0,
  publico: null,
  modoInca: false,  // easter egg de Perú: arena Machu Picchu
};

/* — arenas por confederación: cielo, horizonte y silueta propios — */
const ARENAS = {
  UEFA:     { cielo: ["#10102e", "#1c1c4a"], tribuna: "#252550", silueta: "ciudad",      luces: "#ffd96a", vida: "estrellas" },
  CONMEBOL: { cielo: ["#2a1038", "#7a2a3a"], tribuna: "#3a1d3d", silueta: "montanas",    luces: null,      vida: "nubes" },
  Concacaf: { cielo: ["#16284a", "#2a4a7a"], tribuna: "#243a5e", silueta: "rascacielos", luces: "#aaddff", vida: "nubes" },
  CAF:      { cielo: ["#341608", "#8a4a1a"], tribuna: "#46260e", silueta: "sabana",      luces: null,      vida: "nubes" },
  AFC:      { cielo: ["#160a30", "#361a60"], tribuna: "#241446", silueta: "neon",        luces: "#ff2e63", vida: "estrellas" },
  OFC:      { cielo: ["#0e2a3e", "#1a4a6a"], tribuna: "#163a52", silueta: "mar",         luces: null,      vida: "nubes" },
};

// Cielo vivo: nubes pixel a la deriva o estrellas titilantes con fugaces
function dibujarVidaCielo(ctx, arena, ahora) {
  const W = LIENZO.W;
  if (arena.vida === "nubes") {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    for (let i = 0; i < 3; i++) {
      const cx = ((ahora * (0.006 + i * 0.0025)) + i * 270) % (W + 170) - 85;
      const cy = 20 + i * 17;
      ctx.fillRect(cx, cy, 62, 10);
      ctx.fillRect(cx + 12, cy - 6, 38, 8);
      ctx.fillRect(cx + 20, cy + 8, 30, 6);
    }
  } else if (arena.vida === "estrellas") {
    for (let i = 0; i < 26; i++) {
      const sx = (i * 97) % W, sy = 6 + (i * 41) % 64;
      if (Math.sin(ahora * 0.002 + i * 1.7) > -0.35) {
        ctx.fillStyle = "rgba(255,255,255,0.5)";
        ctx.fillRect(sx, sy, 2, 2);
      }
    }
    // estrella fugaz ocasional
    const ciclo = 6500, fase = ahora % ciclo;
    if (fase < 520) {
      const sem = Math.floor(ahora / ciclo);
      const x0 = 60 + (sem * 137) % 420, y0 = 10 + (sem * 71) % 34;
      const p = fase / 520;
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - p)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0 + p * 130, y0 + p * 42);
      ctx.lineTo(x0 + p * 130 - 18, y0 + p * 42 - 7);
      ctx.stroke();
    }
  }
}

/* — combos de ataque: cada gol se anima con uno distinto al azar — */
const COMBOS = [
  { nombre: "directo", melee: true,  golpes: [{ t: 380, frame: "punch" }, { t: 570, frame: "kick" }],  final: { t: 800, frame: "upper" } },
  { nombre: "barrida", melee: true,  golpes: [{ t: 380, frame: "sweep" }, { t: 580, frame: "sweep" }], final: { t: 820, frame: "kick" } },
  { nombre: "aereo",   melee: true,  golpes: [{ t: 360, frame: "punch" }, { t: 540, frame: "punch" }], final: { t: 780, frame: "fly", vuela: true } },
  { nombre: "energia", melee: false, golpes: [], carga: { t: 250 }, lanza: 700, final: { t: 1120, frame: "hadou" } },
];

// Aplica el golpe que representa un gol: daño, marcador, shake, popup y sfx.
function impactoGol(paso, ladoAtk) {
  const atk = Combate.peleadores[ladoAtk];
  const def = Combate.peleadores[1 - ladoAtk];
  const dir = ladoAtk === 0 ? 1 : -1;
  const dmg = paso.dmg;
  Combate.hp[1 - ladoAtk] = Math.max(4, Combate.hp[1 - ladoAtk] - dmg);
  Combate.goles[ladoAtk]++;
  def.flash = 320; def.herido = 420;
  def.x = def.baseX + dir * 26;
  Combate.shake = 330;
  Sonido.sfx.golpe(); Sonido.sfx.gol();
  chispas(def.x - dir * 14, 235, "#ffd400", 14);
  Combate.textos.push({ x: def.x, y: 205, texto: `-${Math.max(1, Math.round(dmg))}`, vida: 900, color: "#ff5577" });
  Combate.popup = { texto: `¡GOL DE ${atk.eq.nombre.toUpperCase()}!`, sub: `minuto ${paso.minuto}'`, t: 0, dur: 1100, color: "#ffd400" };
}

function construirGuion(res) {
  const pasos = [
    { t: "vs", dur: 2700 },                                  // pantalla VS ceremonial
    { t: "intro", dur: Juego.esLeyenda ? 2400 : 1500 },      // entrada + ¡PELEA!
  ];
  const ganadorLado = res.ganadorIdx; // null = empate (solo en "ver en pelea" del Modo Torneo)
  const empate = ganadorLado == null;
  const evReg = res.eventos.filter(e => e.minuto <= 90);
  const evPro = res.eventos.filter(e => e.minuto > 90);

  // daño por golpe para que el perdedor llegue justo a RESERVA_KO
  const golesGanador = empate ? 0 : res.eventos.filter(e => (e.lado === "home" ? 0 : 1) === ganadorLado).length;
  const golesPerdedor = res.eventos.length - golesGanador;
  const dif = Math.max(0, golesGanador - golesPerdedor);
  const hpFinalGanador = clamp(30 + dif * 12, 30, 78);
  // en un empate los dos terminan de pie, con la misma vida (40)
  const dmgEmpate = 60 / Math.max(1, Math.max(res.golesA, res.golesB));
  const dmgAlPerdedor = empate ? dmgEmpate : (100 - RESERVA_KO) / Math.max(1, golesGanador);
  const dmgAlGanador = empate ? dmgEmpate : (100 - hpFinalGanador) / Math.max(1, golesPerdedor);

  let cursor = 0;
  const meterEventos = (evs, tope) => {
    for (const ev of evs) {
      const m = Math.min(ev.minuto, tope);
      if (m > cursor) pasos.push({ t: "reloj", desde: cursor, hasta: m, dur: (m - cursor) * MS_POR_MINUTO });
      const lado = ev.lado === "home" ? 0 : 1;
      pasos.push({ t: "ataque", lado, minuto: m, dur: 1650, dmg: lado === ganadorLado ? dmgAlPerdedor : dmgAlGanador });
      cursor = Math.max(cursor, m);
    }
    if (cursor < tope) { pasos.push({ t: "reloj", desde: cursor, hasta: tope, dur: (tope - cursor) * MS_POR_MINUTO }); cursor = tope; }
  };

  meterEventos(evReg, 90);
  if (res.huboProrroga) {
    pasos.push({ t: "overlay", texto: "¡PRÓRROGA!", sub: "30 minutos extra", dur: 1800 });
    meterEventos(evPro, 120);
  }
  if (res.huboPenales) {
    const [p1, p2] = res.marcadorPenales;
    const n = Math.max(p1, p2);
    pasos.push({ t: "penales", p1, p2, n, dur: n * 2 * 430 + 1700 });
  }
  if (empate) {
    pasos.push({ t: "empate", dur: 2600 });
    pasos.push({ t: "fin", dur: 600 });
    return pasos;
  }
  pasos.push({ t: "finisher", lado: ganadorLado, dur: 2700 });
  pasos.push({ t: "ko", lado: 1 - ganadorLado, dur: 2600 });
  pasos.push({ t: "fin", dur: 600 });
  return pasos;
}

// Resultado guionizado del easter egg: Perú gana SIEMPRE, fuera del motor
// (sus stats son extras sin calibrar; así evitamos conflictos por falta de datos).
function resultadoLeyenda(a, b, ladoPeru) {
  const golesPeru = 3;
  const golesRival = Math.random() < 0.5 ? 0 : 1;
  const ladoPeruEv = ladoPeru === 0 ? "home" : "away";
  const ladoRivalEv = ladoPeru === 0 ? "away" : "home";
  const eventos = [];
  for (const base of [16, 44, 77]) eventos.push({ minuto: base + Math.floor(Math.random() * 9) - 4, lado: ladoPeruEv });
  if (golesRival) eventos.push({ minuto: 30 + Math.floor(Math.random() * 30), lado: ladoRivalEv });
  eventos.sort((x, y) => x.minuto - y.minuto);
  const golesA = ladoPeru === 0 ? golesPeru : golesRival;
  const golesB = ladoPeru === 0 ? golesRival : golesPeru;
  return {
    seed: null, teamA: a, teamB: b, golesA, golesB,
    ganador: ladoPeru === 0 ? a : b, perdedor: ladoPeru === 0 ? b : a, ganadorIdx: ladoPeru,
    huboProrroga: false, huboPenales: false, marcadorPenales: null,
    eventos, marcador: `${golesA} - ${golesB}`,
  };
}

function iniciarCombate() {
  setFase("combate");
  // alinea el lienzo justo bajo la nav fija para que el HUD de vida quede visible
  const altoNav = $("#nav-principal").offsetHeight;
  const yLienzo = $("#lienzo-combate").getBoundingClientRect().top + window.scrollY - altoNav - 8;
  window.scrollTo({ top: Math.max(0, yLienzo), behavior: "smooth" });
  const { equipoA: a, equipoB: b } = Juego;
  Combate.modoInca = Juego.esLeyenda;
  if (Juego.exhibicion) {
    // "ver en pelea": el resultado ya lo decidió el Modo Torneo (Juego.resultado)
  } else if (Juego.esLeyenda) {
    Juego.resultado = resultadoLeyenda(a, b, Juego.ladoLeyenda); // guion del easter egg
  } else {
    Juego.resultado = dueloMotor2(a, b); // Motor2 decide al ganador REAL
    // factor de riesgo: si tu elección ganó, el destino puede re-tirar el dado
    const riesgo = RIESGO_POR_RONDA[Juego.ronda - 1];
    if (riesgo > 0 && Juego.resultado.ganadorIdx === Juego.prediccion && Math.random() < riesgo) {
      Juego.resultado = dueloMotor2(a, b);
    }
  }

  const [palA, palB] = paletasConContraste(a, b);
  Combate.peleadores = [
    { eq: a, pal: palA, baseX: 185, x: -80, frame: "idle", flip: false, dy: 0, rot: 0, flash: 0, herido: 0, fase: Math.random() * 6 },
    { eq: b, pal: palB, baseX: 455, x: LIENZO.W + 80, frame: "idle", flip: true, dy: 0, rot: 0, flash: 0, herido: 0, fase: Math.random() * 6 },
  ];
  Combate.hp = [100, 100]; Combate.hpVis = [100, 100];
  Combate.goles = [0, 0];
  Combate.textos = []; Combate.particulas = []; Combate.proyectiles = [];
  Combate.popup = null; Combate.shake = 0; Combate.flash = 0;
  // estadio anfitrión: la confederación de uno de los dos países, al azar
  Combate.arena = ARENAS[azar([a.confederacion, b.confederacion])] || ARENAS.UEFA;
  Combate.lluvia = Math.random() < 0.22; // a veces llueve, puro ambiente
  Combate.gotas = [];
  Combate.minuto = 0;
  Combate.pasos = construirGuion(Juego.resultado);
  Combate.idx = 0; Combate.t = 0;
  Combate.celebrado = false;
  Combate.proximoJab = 1500 + Math.random() * 1200;
  Combate.activo = true;
  Combate.tPrevio = performance.now();

  if (!Combate.publico) generarPublico();

  Sonido.iniciarMusica();
  requestAnimationFrame(cicloCombate);
}

function generarPublico() {
  // puntos pseudo-aleatorios fijos para la tribuna (semilla fija → estable)
  const rng = Motor2.crearRNG(2026);
  Combate.publico = [];
  for (let i = 0; i < 240; i++) {
    Combate.publico.push({
      x: rng() * LIENZO.W,
      y: 113 + rng() * 41,
      c: ["#5a5a8a", "#7a5a6a", "#5a7a6a", "#8a8a5a", "#6a6aa0"][Math.floor(rng() * 5)],
      f: rng() * 6,
    });
  }
}

// Silueta del horizonte según la arena (dibujada sobre el cielo, base y=112)
function dibujarSilueta(ctx, arena, ahora) {
  const W = LIENZO.W, base = 112;
  ctx.fillStyle = "#0c0c20";
  if (arena.silueta === "ciudad" || arena.silueta === "rascacielos" || arena.silueta === "neon") {
    const alto = arena.silueta === "rascacielos" ? 64 : 44;
    for (let x = -10, i = 0; x < W + 20; i++) {
      const w = 26 + ((i * 37) % 22);
      const h = 14 + ((i * 53) % alto);
      ctx.fillStyle = "#0c0c20";
      ctx.fillRect(x, base - h, w, h);
      if (arena.silueta === "rascacielos" && i % 3 === 0) ctx.fillRect(x + w / 2 - 1, base - h - 9, 2, 9); // antena
      if (arena.luces) { // ventanas encendidas que titilan
        for (let vx = x + 4; vx < x + w - 4; vx += 8) for (let vy = base - h + 5; vy < base - 6; vy += 9) {
          if (Math.sin(vx * 7.3 + vy * 3.1) > 0.15 && Math.sin(ahora * 0.001 + vx * vy) > -0.85) {
            ctx.fillStyle = arena.silueta === "neon" && (vx + vy) % 16 < 8 ? "#21e6c1" : arena.luces;
            ctx.fillRect(vx, vy, 2, 3);
          }
        }
      }
      x += w + 5;
    }
  } else if (arena.silueta === "montanas") {
    [[40, 70], [230, 96], [430, 78], [590, 88]].forEach(([cx, h]) => {
      ctx.fillStyle = "#0c0c20";
      ctx.beginPath();
      ctx.moveTo(cx - h * 1.4, base); ctx.lineTo(cx, base - h); ctx.lineTo(cx + h * 1.4, base);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#d8d8ec"; // nieve en la cumbre
      ctx.beginPath();
      ctx.moveTo(cx - h * 0.22, base - h * 0.84); ctx.lineTo(cx, base - h); ctx.lineTo(cx + h * 0.22, base - h * 0.84);
      ctx.closePath(); ctx.fill();
    });
  } else if (arena.silueta === "sabana") {
    ctx.fillStyle = "#f5c542"; // sol enorme en el horizonte
    ctx.beginPath(); ctx.arc(500, base - 8, 30, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#0c0c20";
    ctx.fillRect(-14, base - 4, W + 28, 4);
    [[110, 30], [330, 24], [560, 34]].forEach(([tx, h]) => { // acacias de copa plana
      ctx.fillRect(tx - 1, base - h, 3, h);
      ctx.fillRect(tx - h * 0.6, base - h - 6, h * 1.2, 7);
    });
  } else if (arena.silueta === "mar") {
    for (let i = 0; i < 3; i++) { // bandas de oleaje
      ctx.fillStyle = i % 2 ? "#2a6a92" : "#1f5a80";
      const onda = Math.sin(ahora * 0.0012 + i) * 4;
      ctx.fillRect(-14, base - 26 + i * 9 + onda * 0.2, W + 28, 8);
    }
    ctx.fillStyle = "#0c0c20"; // velero lejano
    ctx.fillRect(150 + Math.sin(ahora * 0.0004) * 30, base - 32, 14, 4);
    ctx.beginPath(); ctx.moveTo(157 + Math.sin(ahora * 0.0004) * 30, base - 32);
    ctx.lineTo(157 + Math.sin(ahora * 0.0004) * 30, base - 44); ctx.lineTo(150 + Math.sin(ahora * 0.0004) * 30, base - 33);
    ctx.closePath(); ctx.fill();
  }
}

function cicloCombate(ahora) {
  if (!Combate.activo) return;
  // flag de prueba: window.__velocidadCombate = 8 acelera la pelea (solo el reloj de animación)
  const dt = Math.min(50, ahora - Combate.tPrevio) * (window.__velocidadCombate || 1);
  Combate.tPrevio = ahora;
  actualizarCombate(dt, ahora);
  dibujarCombate(ahora);
  requestAnimationFrame(cicloCombate);
}

function pasoActual() { return Combate.pasos[Combate.idx]; }

function actualizarCombate(dt, ahora) {
  const paso = pasoActual();
  if (!paso) return;
  Combate.t += dt;
  const t = Combate.t, p = paso.dur ? clamp(t / paso.dur, 0, 1) : 1;
  const [A, B] = Combate.peleadores;

  // vida visible persigue a la vida objetivo
  for (let i = 0; i < 2; i++) {
    if (Combate.hpVis[i] > Combate.hp[i]) Combate.hpVis[i] = Math.max(Combate.hp[i], Combate.hpVis[i] - dt * 0.08);
  }
  // decaimientos globales
  Combate.shake = Math.max(0, Combate.shake - dt);
  Combate.flash = Math.max(0, Combate.flash - dt);
  for (const f of Combate.peleadores) f.flash = Math.max(0, f.flash - dt);
  Combate.textos = Combate.textos.filter(x => (x.vida -= dt) > 0 && (x.y -= dt * 0.045, true));
  Combate.particulas = Combate.particulas.filter(q => {
    q.vida -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += dt * 0.0012;
    return q.vida > 0;
  });
  if (Combate.popup && (Combate.popup.t += dt) > Combate.popup.dur) Combate.popup = null;

  // proyectiles de energía: viajan, dejan estela y golpean al llegar
  Combate.proyectiles = Combate.proyectiles.filter(pr => {
    pr.x += pr.vx * dt;
    if (Math.random() < 0.5) Combate.particulas.push({ x: pr.x, y: pr.y + (Math.random() - 0.5) * 8, vx: -pr.vx * 0.2, vy: (Math.random() - 0.5) * 0.05, vida: 250, tam: 2, c: pr.c });
    const def = Combate.peleadores[1 - pr.lado];
    if (Math.abs(pr.x - def.x) < 18) { if (pr.alImpactar) pr.alImpactar(); return false; }
    return pr.x > -40 && pr.x < LIENZO.W + 40;
  });

  // lluvia ambiental
  if (Combate.lluvia) {
    for (let i = 0; i < 3; i++) Combate.gotas.push({ x: Math.random() * (LIENZO.W + 60) - 30, y: -8, v: 0.5 + Math.random() * 0.25 });
    Combate.gotas = Combate.gotas.filter(g => (g.y += g.v * dt, g.x -= dt * 0.06, g.y < LIENZO.SUELO + 6));
    if (Combate.gotas.length > 220) Combate.gotas.splice(0, Combate.gotas.length - 220);
  }

  switch (paso.t) {
    case "vs": {
      // ceremonia previa: los peleadores aún no entran a la cancha
      A.x = -80; B.x = LIENZO.W + 80;
      A.frame = "idle"; B.frame = "idle";
      if (!paso._slam && t > 650) {
        paso._slam = true;
        Combate.shake = 260;
        Sonido.sfx.golpe(); Sonido.sfx.seleccion();
      }
      break;
    }
    case "intro": {
      A.x = lerp(-80, A.baseX, easeOutCubic(clamp(t / 700, 0, 1)));
      B.x = lerp(LIENZO.W + 80, B.baseX, easeOutCubic(clamp(t / 700, 0, 1)));
      A.frame = "idle"; B.frame = "idle";
      if (!paso._silbato && t > 1350) { paso._silbato = true; Sonido.sfx.silbato(); }
      break;
    }
    case "reloj": {
      Combate.minuto = lerp(paso.desde, paso.hasta, p);
      // baile de tanteo + amagues cosméticos (no quitan vida)
      for (const f of [A, B]) {
        f.dy = 0;
        if (!f._jab) f.x = f.baseX + Math.sin(ahora * 0.0023 + f.fase) * 14;
        if (f._jab && f._jab > 0) { f._jab -= dt; f.frame = "punch"; }
        else {
          // pasitos: alterna idle/walk según la fase del vaivén
          const pisando = Math.abs(Math.cos(ahora * 0.0023 + f.fase)) > 0.45;
          f.frame = pisando && Math.sin(ahora * 0.012 + f.fase) > 0 ? "walk" : "idle";
        }
        if (f._jab <= 0) f._jab = null;
        if (f._block > 0) { f._block -= dt; f.frame = "block"; } // cubre el amague rival
      }
      Combate.proximoJab -= dt;
      if (Combate.proximoJab <= 0) {
        Combate.proximoJab = 1400 + Math.random() * 1600;
        const f = Math.random() < 0.5 ? A : B;
        f._jab = 240;
        (f === A ? B : A)._block = 400; // el rival levanta la guardia
        Sonido.sfx.bloqueo();
        chispas((A.x + B.x) / 2, 240, "#9999bb", 4);
      }
      break;
    }
    case "ataque": {
      Combate.minuto = paso.minuto;
      if (!paso._combo) {
        // flag de prueba: window.__comboTest = "directo"|"barrida"|"aereo"|"energia"
        paso._combo = COMBOS.find(c => c.nombre === window.__comboTest) || azar(COMBOS);
        paso._x0 = Combate.peleadores[paso.lado].x; // arranca desde donde esté (sin teletransporte)
      }
      const combo = paso._combo;
      const atk = Combate.peleadores[paso.lado];
      const def = Combate.peleadores[1 - paso.lado];
      const dir = paso.lado === 0 ? 1 : -1;
      const xObjetivo = def.baseX - dir * 78;
      const fin = combo.final;

      if (combo.melee) {
        if (t < 350) {                         // se lanza al ataque (zancadas + polvo)
          atk.x = lerp(paso._x0, xObjetivo, easeOutCubic(t / 350));
          atk.frame = Math.floor(t / 90) % 2 ? "walk" : "idle";
          if (!paso._polvo) {
            paso._polvo = true;
            for (let i = 0; i < 5; i++) Combate.particulas.push({
              x: atk.x - dir * 10, y: LIENZO.SUELO - 3,
              vx: -dir * (0.03 + Math.random() * 0.06), vy: -0.02 - Math.random() * 0.04,
              vida: 320 + Math.random() * 200, tam: 2, c: "#8a8a72",
            });
          }
        } else if (t < fin.t) {                // golpes de preparación del combo
          atk.frame = "idle";                  // pose neutral entre golpe y golpe
          for (let i = 0; i < combo.golpes.length; i++) {
            const g = combo.golpes[i];
            if (t >= g.t && !paso["_g" + i]) {
              paso["_g" + i] = true;
              Sonido.sfx.golpe();
              chispas(def.x - dir * 18, 240, "#ffee88", 5);
            }
            if (t >= g.t && t < g.t + 180) atk.frame = g.frame;
          }
        } else if (t < fin.t + 330) {          // GOLPE DE GOL
          atk.frame = fin.frame;
          if (fin.vuela) atk.dy = -20;
          if (!paso._gol) { paso._gol = true; impactoGol(paso, paso.lado); }
        } else {                               // vuelve a su sitio
          atk.dy = 0;
          atk.x = lerp(xObjetivo, atk.baseX, easeOutCubic((t - fin.t - 330) / 380));
          atk.frame = "idle";
        }
      } else {
        // combo de energía: carga y dispara una esfera con los colores del país
        atk.x = atk.baseX;
        if (t >= combo.carga.t && t < combo.lanza) {
          atk.frame = "charge";
          if (Math.random() < 0.35) chispas(atk.x + dir * 28, 250, atk.pal.c1, 1);
        } else if (t >= combo.lanza) {
          if (!paso._lanzado) {
            paso._lanzado = true;
            Sonido.sfx.seleccion();
            Combate.proyectiles.push({
              x: atk.x + dir * 34, y: LIENZO.SUELO - 58, vx: dir * 0.5, c: atk.pal.c1, lado: paso.lado, r: 8,
              alImpactar: () => { if (!paso._gol) { paso._gol = true; impactoGol(paso, paso.lado); } },
            });
          }
          atk.frame = t < combo.lanza + 380 ? "hadou" : "idle";
          // respaldo por si el proyectil no llegó a colisionar
          if (!paso._gol && t >= fin.t + 420) { paso._gol = true; impactoGol(paso, paso.lado); }
        } else {
          atk.frame = "idle";
        }
      }
      break;
    }
    case "overlay": {
      A.frame = "idle"; B.frame = "idle"; A.x = A.baseX; B.x = B.baseX;
      if (!paso._sfx) { paso._sfx = true; Sonido.sfx.prorroga(); }
      break;
    }
    case "penales": {
      A.frame = "idle"; B.frame = "idle";
      const pateados = Math.floor(t / 430);
      if (paso._pateados == null) paso._pateados = 0;
      while (paso._pateados < Math.min(pateados, paso.n * 2)) {
        const i = paso._pateados;
        const lado = i % 2, ronda = Math.floor(i / 2);
        const goles = lado === 0 ? paso.p1 : paso.p2;
        if (ronda < goles) Sonido.sfx.gol(); else Sonido.sfx.bloqueo();
        paso._pateados++;
      }
      break;
    }
    case "finisher": {
      const atk = Combate.peleadores[paso.lado];
      const def = Combate.peleadores[1 - paso.lado];
      const dir = paso.lado === 0 ? 1 : -1;
      if (paso._fat == null) {
        // elige uno de los 2 remates finales (fatalities arcade originales)
        // flag de prueba: window.__fatalityTest = 0 (ráfaga) | 1 (golazo cósmico)
        paso._fat = (window.__fatalityTest === 0 || window.__fatalityTest === 1)
          ? window.__fatalityTest : (Math.random() < 0.5 ? 0 : 1);
        paso._hpIni = Combate.hp[1 - paso.lado];
        Combate.flash = 220;
        Combate.popup = {
          texto: "¡REMÁTALO!",
          sub: paso._fat === 0 ? "RÁFAGA INFINITA" : "GOLAZO CÓSMICO",
          t: 0, dur: 1000, color: "#ff2e63",
        };
      }
      if (paso._fat === 0) {
        // ── FATALITY 1: RÁFAGA INFINITA — 6 golpes relámpago + uppercut final ──
        if (t < 600) atk.frame = "idle";
        else if (t < 850) { atk.x = lerp(atk.baseX, def.baseX - dir * 64, easeOutCubic((t - 600) / 250)); }
        else {
          const momentos = [900, 1040, 1180, 1320, 1460, 1680];
          if (paso._hits == null) paso._hits = 0;
          while (paso._hits < 6 && t >= momentos[paso._hits]) {
            paso._hits++;
            Combate.hp[1 - paso.lado] = paso._hits === 6 ? 0 : Math.max(0, paso._hpIni * (1 - paso._hits / 6));
            def.flash = 260; def.herido = 300;
            def.x = def.baseX + dir * (6 + paso._hits * 4);
            if (paso._hits === 6) { def.dy = -28; Combate.flash = 200; }
            Combate.shake = 300;
            Sonido.sfx.golpe();
            chispas(def.x - dir * 12, 228, "#ff5050", 10);
            Combate.textos.push({ x: def.x, y: 198, texto: `-${Math.max(1, Math.round(paso._hpIni / 6))}`, vida: 700, color: "#ff5050" });
          }
          if (paso._hits > 0 && paso._hits < 6) atk.frame = paso._hits % 2 ? "punch" : "sweep";
          if (paso._hits === 6) {
            atk.frame = "upper";
            def.dy = Math.min(0, def.dy + dt * 0.06); // el rival cae del uppercut
          }
        }
      } else {
        // ── FATALITY 2: GOLAZO CÓSMICO — carga una esfera gigante y la dispara ──
        if (t < 600) atk.frame = "idle";
        else if (t < 1350) {
          atk.frame = "charge";
          if (Math.random() < 0.45) chispas(atk.x + dir * 28, 246, Math.random() < 0.5 ? atk.pal.c1 : atk.pal.c2, 2);
        } else {
          if (!paso._lanzado) {
            paso._lanzado = true;
            Sonido.sfx.gol();
            Combate.proyectiles.push({
              x: atk.x + dir * 36, y: LIENZO.SUELO - 60, vx: dir * 0.42, c: atk.pal.c1, lado: paso.lado, r: 15,
              alImpactar: () => {
                Combate.hp[1 - paso.lado] = 0;
                def.flash = 400; def.herido = 600;
                def.x = def.baseX + dir * 58;
                Combate.flash = 320; Combate.shake = 520;
                Sonido.sfx.golpe();
                chispas(def.x, 230, "#ffffff", 24);
                Combate.textos.push({ x: def.x, y: 190, texto: `-${Math.max(1, Math.round(paso._hpIni))}`, vida: 900, color: "#ff5050" });
              },
            });
          }
          atk.frame = t < 1750 ? "hadou" : "idle";
        }
      }
      break;
    }
    case "ko": {
      const caido = Combate.peleadores[paso.lado];
      const ganador = Combate.peleadores[1 - paso.lado];
      if (!paso._ko) {
        paso._ko = true;
        Combate.hp[paso.lado] = 0; // garantía: el perdedor siempre termina en 0
        caido.dy = 0; caido.herido = 0;
        Combate.proyectiles = [];
        // K.O. arcade (procedural): golpe, cámara lenta y el locutor «K.O.» con eco
        Sonido.detenerMusica();
        Sonido.sfx.koArcade();
      }
      caido.rot = lerp(0, (paso.lado === 0 ? -1 : 1) * Math.PI / 2, easeOutCubic(clamp(t / 380, 0, 1)));
      caido.frame = "hit";
      if (t > 900) {
        ganador.frame = "win";
        ganador.dy = -Math.abs(Math.sin(t * 0.006)) * 10; // saltitos de festejo
        if (!paso._festejo) {
          paso._festejo = true;
          Sonido.sfx.publico();   // rugido de la tribuna (la campana espera a que el locutor termine)
        }
        if (t > 1750 && !paso._gana) {
          paso._gana = true;
          Sonido.sfx.gana();      // fanfarria corta del «¡GANA …!»
          Sonido.sfx.campana();   // campana de fin de pelea
        }
        if (!paso._confeti) {
          paso._confeti = true;
          for (let i = 0; i < 36; i++) {
            Combate.particulas.push({
              x: ganador.x + (Math.random() - 0.5) * 90, y: 180 + Math.random() * 40,
              vx: (Math.random() - 0.5) * 0.18, vy: -0.1 - Math.random() * 0.16,
              vida: 1400 + Math.random() * 800, tam: 3,
              c: Math.random() < 0.5 ? ganador.pal.c1 : ganador.pal.c2,
            });
          }
        }
      }
      break;
    }
    case "empate": {
      A.frame = "idle"; B.frame = "idle"; A.x = A.baseX; B.x = B.baseX;
      if (!paso._sfx) { paso._sfx = true; Sonido.detenerMusica(); Sonido.sfx.campana(); Sonido.sfx.publico(); }
      break;
    }
    case "fin": {
      if (!paso._fin) { paso._fin = true; setTimeout(finalDelCombate, 500); }
      break;
    }
  }

  // pose de "herido": quien recibe un golpe se encoge y luego vuelve a su sitio
  for (const f of Combate.peleadores) {
    if (f.herido > 0) {
      f.herido -= dt;
      f.frame = "hit";
      if (f.herido <= 0 && paso.t !== "finisher" && paso.t !== "ko" && paso.t !== "fin") f.x = f.baseX;
    }
  }

  if (paso.dur && t >= paso.dur && paso.t !== "fin") {
    // garantía: ningún gol se queda sin aplicar (p. ej. proyectil rezagado)
    if (paso.t === "ataque" && !paso._gol) { paso._gol = true; impactoGol(paso, paso.lado); }
    Combate.idx++; Combate.t = 0;
  }
}

function chispas(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 0.05 + Math.random() * 0.16;
    Combate.particulas.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.05, vida: 350 + Math.random() * 250, tam: 2, c: color });
  }
}

/* — dibujo — */
function dibujarCombate(ahora) {
  const cv = $("#lienzo-combate");
  const ctx = cv.getContext("2d");
  const { W, H, SUELO, ESCALA } = LIENZO;
  ctx.imageSmoothingEnabled = false;
  ctx.save();

  if (Combate.shake > 0) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);

  // barrido total: ningún frame anterior deja residuo (cuerpos, confeti, etc.)
  ctx.fillStyle = "#0a0a14";
  ctx.fillRect(-14, -14, W + 28, H + 28);

  // pantalla VS ceremonial: dibujo propio y nada más
  const pasoVS = pasoActual();
  if (pasoVS && pasoVS.t === "vs") {
    dibujarPantallaVS(ctx, Combate.t);
    ctx.restore();
    return;
  }

  if (Combate.modoInca) {
    // ── 🛕 MODO INCA: atardecer sobre Machu Picchu ──
    ctx.fillStyle = "#241038"; ctx.fillRect(-14, -14, W + 28, 74);
    ctx.fillStyle = "#4a1d4d"; ctx.fillRect(-14, 60, W + 28, 50);
    ctx.fillStyle = "#8a3a2a"; ctx.fillRect(-14, 110, W + 28, 48);
    // sol dorado con halo
    ctx.fillStyle = "rgba(255,200,60,0.25)";
    ctx.beginPath(); ctx.arc(520, 78, 36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd24a";
    ctx.beginPath(); ctx.arc(520, 78, 22, 0, Math.PI * 2); ctx.fill();
    // montañas lejanas
    ctx.fillStyle = "#1d2e4a";
    ctx.beginPath(); ctx.moveTo(-14, 158); ctx.lineTo(90, 70); ctx.lineTo(210, 158); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(150, 158); ctx.lineTo(300, 52); ctx.lineTo(470, 158); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(420, 158); ctx.lineTo(560, 84); ctx.lineTo(680, 158); ctx.closePath(); ctx.fill();
    // ciudadela en terrazas (silueta pixel)
    ctx.fillStyle = "#13402a";
    for (let nivel = 0; nivel < 5; nivel++) {
      const wT = 240 - nivel * 42, yT = 154 - nivel * 12;
      ctx.fillRect(W / 2 - wT / 2, yT, wT, 13);
    }
    ctx.fillStyle = "#0e3322";
    ctx.fillRect(W / 2 - 16, 96, 32, 12); // templo en la cima
    // banda de piedra con letrero
    ctx.fillStyle = "#3a2d1a"; ctx.fillRect(-14, 158, W + 28, 22);
    ctx.fillStyle = "#ffd24a"; ctx.font = "900 11px Consolas, monospace"; ctx.textAlign = "center";
    const letreroInca = "★ MACHU PICCHU ★ CUSCO ★ EL RUGIDO DE LOS ANDES ★ LA LEYENDA NUNCA PIERDE ★";
    const desplInca = (ahora * 0.03) % 700;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 158, W, 22); ctx.clip();
    ctx.fillText(letreroInca + " " + letreroInca, W - desplInca, 173);
    ctx.restore();
  } else {
    // ── fondo normal: cielo y silueta según la arena anfitriona ──
    const arena = Combate.arena || ARENAS.UEFA;
    ctx.fillStyle = arena.cielo[0]; ctx.fillRect(-14, -14, W + 28, 74);
    ctx.fillStyle = arena.cielo[1]; ctx.fillRect(-14, 60, W + 28, 52);
    dibujarVidaCielo(ctx, arena, ahora);
    dibujarSilueta(ctx, arena, ahora);
    // tribuna con público parpadeante
    ctx.fillStyle = arena.tribuna; ctx.fillRect(-14, 110, W + 28, 48);
    for (const pers of Combate.publico || []) {
      ctx.fillStyle = pers.c;
      const salto = Math.sin(ahora * 0.004 + pers.f) > 0.85 ? -2 : 0;
      ctx.fillRect(pers.x, pers.y + salto, 3, 3);
    }
    // valla publicitaria (guiño didáctico)
    ctx.fillStyle = "#0d0d22"; ctx.fillRect(-14, 158, W + 28, 22);
    ctx.fillStyle = "#3affd0"; ctx.font = "900 11px Consolas, monospace"; ctx.textAlign = "center";
    const anuncios = "POISSON ★ DIXON–COLES 1997 ★ λ = goles esperados ★ ELO ★ MAHER 1982 ★ MONTECARLO ★ MOTOR2 ★";
    const despl = (ahora * 0.03) % 700;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 158, W, 22); ctx.clip();
    ctx.fillText(anuncios + " " + anuncios, W - despl, 173);
    ctx.restore();
  }
  // césped con franjas (cubre hasta el borde inferior del lienzo)
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "#1c5c2a" : "#175223";
    ctx.fillRect(-14, 180 + i * 24, W + 28, 24);
  }
  // línea central de la cancha
  ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(W / 2, 185); ctx.lineTo(W / 2, H); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, SUELO, 46, Math.PI, 0); ctx.stroke();

  // ── peleadores ──
  const orden = Combate.hp[0] <= Combate.hp[1] ? [1, 0] : [0, 1]; // el más dañado delante
  for (const i of orden) dibujarPeleador(ctx, Combate.peleadores[i], ahora);

  // ── proyectiles de energía (halo blanco para resaltar sobre el césped) ──
  for (const pr of Combate.proyectiles) {
    const r = pr.r || 8;
    const pulso = 1 + Math.sin(ahora * 0.02) * 0.15;
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(pr.x - r * 1.45 * pulso, pr.y - r * 1.45 * pulso, r * 2.9 * pulso, r * 2.9 * pulso);
    ctx.fillStyle = pr.c;
    ctx.fillRect(pr.x - r * pulso, pr.y - r * pulso, r * 2 * pulso, r * 2 * pulso);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(pr.x - r * 0.45, pr.y - r * 0.45, r * 0.9, r * 0.9);
  }

  // ── orbe de carga del GOLAZO CÓSMICO ──
  const pasoDib = pasoActual();
  if (pasoDib && pasoDib.t === "finisher" && pasoDib._fat === 1 && Combate.t >= 600 && !pasoDib._lanzado) {
    const atk = Combate.peleadores[pasoDib.lado];
    const dir = pasoDib.lado === 0 ? 1 : -1;
    const carga = clamp((Combate.t - 600) / 750, 0, 1);
    const rOrbe = 4 + carga * 14;
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(atk.x + dir * 32 - rOrbe * 1.45, LIENZO.SUELO - 60 - rOrbe * 1.45, rOrbe * 2.9, rOrbe * 2.9);
    ctx.fillStyle = atk.pal.c1;
    ctx.fillRect(atk.x + dir * 32 - rOrbe, LIENZO.SUELO - 60 - rOrbe, rOrbe * 2, rOrbe * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(atk.x + dir * 32 - rOrbe * 0.4, LIENZO.SUELO - 60 - rOrbe * 0.4, rOrbe * 0.8, rOrbe * 0.8);
  }

  // ── partículas ──
  for (const q of Combate.particulas) {
    ctx.fillStyle = q.c;
    ctx.fillRect(q.x, q.y, q.tam, q.tam);
  }

  // ── lluvia ──
  if (Combate.lluvia && Combate.gotas.length) {
    ctx.strokeStyle = "rgba(165,195,255,0.38)"; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const g of Combate.gotas) { ctx.moveTo(g.x, g.y); ctx.lineTo(g.x - 2, g.y + 7); }
    ctx.stroke();
  }

  // ── HUD estilo Street Fighter ──
  dibujarHUD(ctx, ahora);

  // ── daños flotantes ──
  ctx.textAlign = "center"; ctx.font = "900 17px Consolas, monospace";
  for (const x of Combate.textos) {
    ctx.fillStyle = "#000"; ctx.fillText(x.texto, x.x + 2, x.y + 2);
    ctx.fillStyle = x.color; ctx.fillText(x.texto, x.x, x.y);
  }

  // ── popup de gol ──
  if (Combate.popup) {
    const pp = Combate.popup, prog = pp.t / pp.dur;
    const esc = prog < 0.15 ? prog / 0.15 : 1;
    ctx.save();
    ctx.translate(W / 2, 130); ctx.scale(esc, esc);
    ctx.textAlign = "center";
    ctx.font = "900 26px Consolas, monospace";
    ctx.fillStyle = "#000"; ctx.fillText(pp.texto, 3, 3);
    ctx.fillStyle = pp.color; ctx.fillText(pp.texto, 0, 0);
    if (pp.sub) { ctx.font = "900 14px Consolas, monospace"; ctx.fillStyle = "#fff"; ctx.fillText(pp.sub, 0, 22); }
    ctx.restore();
  }

  // ── overlays de paso ──
  const paso = pasoActual();
  if (paso) {
    if (paso.t === "intro") dibujarIntro(ctx, Combate.t);
    if (paso.t === "overlay") dibujarTextoGigante(ctx, paso.texto, paso.sub, "#ffd400");
    if (paso.t === "penales") dibujarPenales(ctx, paso);
    const hayEmpate = Juego.resultado && Juego.resultado.ganadorIdx == null;
    if (paso.t === "empate" || (paso.t === "fin" && hayEmpate)) dibujarTextoGigante(ctx, "¡EMPATE!", `${Juego.resultado.marcador} · nadie cae`, "#21e6c1");
    else if (paso.t === "ko" || paso.t === "fin") dibujarKO(ctx, paso);
  }

  // flash blanco
  if (Combate.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Combate.flash / 300})`;
    ctx.fillRect(-10, -10, W + 20, H + 20);
  }
  ctx.restore();
}

function dibujarPeleador(ctx, f, ahora) {
  const { SUELO } = LIENZO;
  // código Konami: peleadores gigantes (puro espectáculo, el motor no cambia)
  const escala = LIENZO.ESCALA * (Juego.modoGigante ? 1.45 : 1);
  const w = SPRITE_W * escala, h = SPRITE_H * escala;
  const bob = f.frame === "idle" ? Math.round(Math.sin(ahora * 0.006 + f.fase) * 2) * 2 : 0;
  // destello al recibir daño: parpadea con la silueta blanca (sin rectángulos fantasma)
  const parpadeo = f.flash > 0 && Math.floor(f.flash / 60) % 2 === 0;
  const sprite = parpadeo ? getSpriteBlanco(f.frame) : spritePeleador(f.frame, f.eq, f.pal, escala);
  // sombra elíptica en el césped (acompaña al cuerpo, incluso tendido)
  const caido = Math.abs(f.rot) > 0.01;
  const sombraX = caido ? f.x + Math.sign(f.rot) * (h / 2 - 8) : f.x;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.beginPath();
  ctx.ellipse(sombraX, SUELO + 3, caido ? w * 0.78 : w * 0.36, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  if (Math.abs(f.rot) > 0.01) {
    // K.O.: gira sobre los pies y queda tendido
    ctx.translate(f.x, SUELO);
    ctx.rotate(f.rot);
    ctx.translate(0, -h);
    ctx.drawImage(sprite, -w / 2, 0, w, h);
  } else {
    ctx.translate(f.x, SUELO - h + bob + f.dy);
    if (f.flip) ctx.scale(-1, 1);
    ctx.drawImage(sprite, -w / 2, 0, w, h);
  }
  ctx.restore();
}

function dibujarHUD(ctx, ahora) {
  const { W } = LIENZO;
  const [A, B] = Combate.peleadores;
  const anchoBarra = 200, alto = 16, y = 18;

  // retratos pixel junto a las barras (la cabeza del sprite, recoloreada)
  const retrato = (f, x, esB) => {
    const hpCero = Combate.hp[esB ? 1 : 0] <= 0;
    ctx.fillStyle = "#000"; ctx.fillRect(x - 2, 6, 32, 28);
    ctx.save();
    if (hpCero) { // mareado: retrato ladeado
      ctx.translate(x + 14, 20); ctx.rotate(esB ? -0.4 : 0.4); ctx.translate(-(x + 14), -20);
    }
    if (esB) { ctx.translate(x * 2 + 28, 0); ctx.scale(-1, 1); } // mira hacia adentro
    // Kit-Combate: el peleador ×3 (48×66) recortado a la cabeza y los hombros, con su camiseta
    ctx.beginPath(); ctx.rect(x, 8, 28, 24); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(spritePeleador("idle", f.eq, f.pal, 3), x - 10, 6);
    ctx.restore();
    ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 2; ctx.strokeRect(x - 2, 6, 32, 28);
    if (hpCero) dibujarEstrella(ctx, x + 26, 8, 5, "#ffd400");
  };

  const barra = (x, hpVis, hp, anclaDer) => {
    ctx.fillStyle = "#000"; ctx.fillRect(x - 3, y - 3, anchoBarra + 6, alto + 6);
    ctx.fillStyle = "#5a0d0d"; ctx.fillRect(x, y, anchoBarra, alto);
    // estela roja del daño reciente
    const wTrail = anchoBarra * clamp(hpVis, 0, 100) / 100;
    const wHp = anchoBarra * clamp(hp, 0, 100) / 100;
    ctx.fillStyle = "#ff4444";
    ctx.fillRect(anclaDer ? x + anchoBarra - wTrail : x, y, wTrail, alto);
    const grad = ctx.createLinearGradient(0, y, 0, y + alto);
    grad.addColorStop(0, "#ffe66a"); grad.addColorStop(1, "#f5b400");
    ctx.fillStyle = grad;
    ctx.fillRect(anclaDer ? x + anchoBarra - wHp : x, y, wHp, alto);
    // brillito superior
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(anclaDer ? x + anchoBarra - wHp : x, y, wHp, 3);
  };
  retrato(A, 20, false);
  retrato(B, W - 50, true);
  barra(58, Combate.hpVis[0], Combate.hp[0], false);
  barra(W - 58 - anchoBarra, Combate.hpVis[1], Combate.hp[1], true);

  // nombres + insignias + goles (Kit-Combate: escudo 48×48 o bandera 48×32 ×1 bajo el retrato)
  // (diseño 1280×720 a la mitad: insignia en (20, 42), nombre 8 px a su derecha, centrado en su alto)
  ctx.font = "900 13px Consolas, monospace";
  ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  const rA = dibujarInsigniaCaja(ctx, A.eq, 20, 42, 48, 48, "arriba");
  ctx.fillText(`${A.eq.nombre.toUpperCase()}  ⚽${Combate.goles[0]}`, 76, rA.y + rA.h / 2);
  ctx.textAlign = "right";
  const rB = dibujarInsigniaCaja(ctx, B.eq, W - 68, 42, 48, 48, "arriba");
  ctx.fillText(`⚽${Combate.goles[1]}  ${B.eq.nombre.toUpperCase()}`, W - 76, rB.y + rB.h / 2);
  ctx.textBaseline = "alphabetic";

  // reloj central
  ctx.fillStyle = "#000"; ctx.fillRect(W / 2 - 30, 8, 60, 34);
  ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 2; ctx.strokeRect(W / 2 - 30, 8, 60, 34);
  ctx.fillStyle = "#ffd400"; ctx.textAlign = "center"; ctx.font = "900 19px Consolas, monospace";
  ctx.fillText(`${Math.floor(Combate.minuto)}'`, W / 2, 32);

  // marcador bajo el reloj
  ctx.font = "900 13px Consolas, monospace"; ctx.fillStyle = "#fff";
  ctx.fillText(`${Combate.goles[0]} - ${Combate.goles[1]}`, W / 2, 56);

  // indicador de la predicción del jugador (+ riesgo de la ronda si lo hay)
  const pred = Combate.peleadores[Juego.prediccion];
  if (pred) {
    const riesgoTxt = ETIQUETA_RIESGO[Juego.ronda - 1];
    ctx.font = "900 10px Consolas, monospace";
    ctx.textAlign = Juego.prediccion === 0 ? "left" : "right";
    const xTxt = Juego.prediccion === 0 ? 22 : W - 22;
    // bajo la bandera (32 px, termina en y = 74) o el escudo (48 px, termina en y = 90)
    const yAp = pred.eq.tipo === "club" ? 102 : 86;
    ctx.fillStyle = "#3affd0";
    ctx.fillText("▲ TU APUESTA", xTxt, yAp);
    if (riesgoTxt && !Juego.esLeyenda) {
      ctx.fillStyle = Juego.ronda === 3 ? "#ff5a5a" : "#ffc24a";
      ctx.fillText("⚠ " + riesgoTxt, xTxt, yAp + 12);
    }
  }
}

function dibujarIntro(ctx, t) {
  // la presentación ya la hizo la pantalla VS; aquí solo el grito de guerra
  if (Combate.modoInca) {
    if (t < 1300) dibujarTextoGigante(ctx, "¡LA LEYENDA INCA!", "Perú nunca pierde en los Andes", "#ffd24a");
    else if (t < 2300) dibujarTextoGigante(ctx, "¡PELEA!", null, "#ff2e63");
    return;
  }
  if (t > 150 && t < 1350) dibujarTextoGigante(ctx, "¡PELEA!", null, "#ff2e63");
}

// rótulo VS del diseño (docs/diseno, asset 45ffa3: 72×40)
const IMG_VS = new Image();
IMG_VS.src = "img/vs.png";

// Pantalla VS ceremonial: banderas y peleadores entran, el VS estalla al centro
function dibujarPantallaVS(ctx, t) {
  const { W, H } = LIENZO;
  const [A, B] = Combate.peleadores;

  // fondo partido en diagonal con los colores de ambos países
  ctx.fillStyle = oscurecer(A.pal.c1, 0.35);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W / 2 + 60, 0); ctx.lineTo(W / 2 - 60, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = oscurecer(B.pal.c1, 0.35);
  ctx.beginPath(); ctx.moveTo(W / 2 + 60, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(W / 2 - 60, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(W / 2 + 60, 0); ctx.lineTo(W / 2 - 60, H); ctx.stroke();

  const p1 = easeOutCubic(clamp(t / 450, 0, 1));        // banderas
  const p2 = easeOutCubic(clamp((t - 220) / 500, 0, 1)); // peleadores

  // Kit-VS (diseño 1280×720 a la mitad): escudo 96 ×1 o bandera 48×32 ×2 centrados en x 136 / 504,
  // nombre debajo, camiseta 64 ×2 junto al peleador (16×22 ×6, pies en y 300) — todo a escala entera
  const cxA = Math.round(lerp(-120, 136, p1)), cxB = Math.round(lerp(W + 120, 504, p1));
  const insigniaVS = (eq, cx) => {
    if (eq.tipo === "club") dibujarInsigniaCaja(ctx, eq, cx - 48, 28, 96, 96);
    else {
      const r = dibujarInsigniaCaja(ctx, eq, cx - 48, 42, 96, 64);
      ctx.save(); ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#000"; ctx.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
      ctx.restore();
    }
  };
  insigniaVS(A.eq, cxA);
  insigniaVS(B.eq, cxB);

  ctx.save();
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  const textoSombra = (txt, x, y, px, color, sombra) => {
    ctx.font = `${px}px 'Mundial Pixel', 'Press Start 2P', monospace`;
    ctx.fillStyle = "#000"; ctx.fillText(txt, x + sombra, y + sombra);
    ctx.fillStyle = color; ctx.fillText(txt, x, y);
  };
  // nombres bajo cada insignia (16 px, sombra de 2 px)
  const nombreVS = (eq) => (eq.corto || eq.nombre).toUpperCase();
  const yNom = A.eq.tipo === "club" ? 132 : 126;
  textoSombra(nombreVS(A.eq), cxA, yNom, 16, "#fff", 2);
  textoSombra(nombreVS(B.eq), cxB, yNom, 16, "#fff", 2);
  ctx.restore();

  // camisetas 64×64 ×2 (con el suplente del 2P si hace falta) y peleadores encarándose
  ctx.imageSmoothingEnabled = false;
  const xcA = Math.round(lerp(-140, 116, p2)), xcB = Math.round(lerp(W + 12, 396, p2));
  // (si el 2P se oscurece por contraste, su camiseta también, para que coincida con el peleador)
  const camVS = (f) => { const c = Sprites.camiseta(f.eq, { suplente: f.pal.sup }); return f.pal.osc ? Sprites.oscurecido(c) : c; };
  const cA = camVS(A), cB = camVS(B);
  if (cA) ctx.drawImage(cA, xcA, 172, 128, 128);
  if (cB) ctx.drawImage(cB, xcB, 172, 128, 128);
  const esc = 6, pw = SPRITE_W * esc, ph = SPRITE_H * esc;
  const pxA = Math.round(lerp(-pw, 60, p2)), pxB = Math.round(lerp(W + pw, W - 60, p2));
  ctx.drawImage(spritePeleador("idle", A.eq, A.pal, esc), pxA - pw / 2, 300 - ph, pw, ph);
  ctx.save();
  ctx.translate(pxB, 0); ctx.scale(-1, 1);
  ctx.drawImage(spritePeleador("idle", B.eq, B.pal, esc), -pw / 2, 300 - ph, pw, ph);
  ctx.restore();

  ctx.save();
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  // cabecera de ronda (cian, 8 px)
  textoSombra(Combate.modoInca ? "DUELO DE LEYENDA" : `PELEA ${Juego.ronda} DE 3`, W / 2, 16, 8, "#29d3ff", 1);
  ctx.restore();

  // rótulo VS (img/vs.png ×2 = 144×80 centrado en (320, 226), Kit-VS) estallando al centro
  if (t > 650 && IMG_VS.complete && IMG_VS.naturalWidth) {
    const pv = clamp((t - 650) / 250, 0, 1);
    const escVS = 3.2 - 2.2 * easeOutCubic(pv); // termina en 1 (×2 entero)
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(W / 2, 226);
    ctx.scale(escVS, escVS);
    ctx.globalAlpha = Math.min(1, pv * 2.5);
    ctx.drawImage(IMG_VS, -72, -40, 144, 80);
    ctx.restore();
  }
  // flash del estallido
  if (t > 650 && t < 880) {
    ctx.fillStyle = `rgba(255,255,255,${0.65 * (1 - (t - 650) / 230)})`;
    ctx.fillRect(-14, -14, W + 28, H + 28);
  }
  // invitación parpadeante (parpadeo del diseño: 800 ms, opacidad 0,35 la mitad del ciclo)
  if (t > 1500) {
    ctx.save();
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.globalAlpha = Math.floor((t - 1500) / 400) % 2 === 0 ? 1 : 0.35;
    textoSombra("¡QUE COMIENCE EL DUELO!", W / 2, 340, 8, "#fff", 1);
    ctx.restore();
  }
}

function dibujarTextoGigante(ctx, texto, sub, color) {
  const { W, H } = LIENZO;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "900 44px Consolas, monospace";
  ctx.fillStyle = "#000"; ctx.fillText(texto, W / 2 + 4, H / 2 + 4);
  ctx.fillStyle = color; ctx.fillText(texto, W / 2, H / 2);
  if (sub) {
    ctx.font = "900 16px Consolas, monospace";
    ctx.fillStyle = "#fff"; ctx.fillText(sub.toUpperCase(), W / 2, H / 2 + 30);
  }
  ctx.restore();
}

function dibujarPenales(ctx, paso) {
  const { W, H } = LIENZO;
  const [A, B] = Combate.peleadores;
  ctx.save();
  ctx.fillStyle = "rgba(5,5,20,0.78)"; ctx.fillRect(0, 70, W, 210);
  ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 3; ctx.strokeRect(60, 80, W - 120, 190);
  ctx.textAlign = "center";
  ctx.font = "900 24px Consolas, monospace";
  ctx.fillStyle = "#ffd400"; ctx.fillText("TANDA DE PENALES", W / 2, 115);

  const pateados = Math.min(paso._pateados || 0, paso.n * 2);
  const fila = (lado, yF) => {
    const eq = lado === 0 ? A.eq : B.eq;
    const goles = lado === 0 ? paso.p1 : paso.p2;
    ctx.font = "900 14px Consolas, monospace"; ctx.textAlign = "left";
    ctx.fillStyle = "#fff";
    dibujarInsigniaCaja(ctx, eq, 76, yF - 30, 48, eq.tipo === "club" ? 48 : 32);
    ctx.fillText(eq.nombre.toUpperCase().slice(0, 14), 132, yF);
    ctx.textAlign = "right"; ctx.font = "900 20px Consolas, monospace";
    for (let r = 0; r < paso.n; r++) {
      const yaPateado = r * 2 + lado < pateados;
      const esGol = r < goles;
      ctx.fillStyle = !yaPateado ? "#444466" : esGol ? "#3affd0" : "#ff2e63";
      ctx.fillText(!yaPateado ? "○" : esGol ? "●" : "✕", W - 240 + r * 26, yF + 3);
    }
  };
  fila(0, 158); fila(1, 212);

  if (pateados >= paso.n * 2) {
    const gana = paso.p1 > paso.p2 ? A.eq : B.eq;
    ctx.textAlign = "center"; ctx.font = "900 18px Consolas, monospace";
    ctx.fillStyle = "#ffd400";
    ctx.fillText(`GANA ${gana.nombre.toUpperCase()} ${Math.max(paso.p1, paso.p2)}-${Math.min(paso.p1, paso.p2)}`, W / 2, 248);
  }
  ctx.restore();
}

function dibujarKO(ctx, paso) {
  const { W, H } = LIENZO;
  const t = paso.t === "fin" ? 9999 : Combate.t;
  // estrellitas mareadas orbitando sobre el caído
  const ladoCaido = 1 - Juego.resultado.ganadorIdx;
  const caido = Combate.peleadores[ladoCaido];
  if (caido && Math.abs(caido.rot) > 0.5) {
    const h = SPRITE_H * LIENZO.ESCALA;
    const cx = caido.x + Math.sign(caido.rot) * (h / 2 - 8);
    for (let i = 0; i < 3; i++) {
      const ang = performance.now() * 0.004 + (i * Math.PI * 2) / 3;
      dibujarEstrella(ctx, cx + Math.cos(ang) * 22, LIENZO.SUELO - 30 + Math.sin(ang) * 7, 5, "#ffd400");
    }
  }
  if (t < 250) return;
  const esc = clamp((t - 250) / 350, 0, 1);
  ctx.save();
  ctx.translate(W / 2, H / 2 - 30);
  ctx.scale(0.4 + esc * 0.6 * (1 + Math.sin(Math.min(t, 1200) * 0.01) * 0.04), 0.4 + esc * 0.6);
  ctx.textAlign = "center";
  ctx.font = "900 88px Consolas, monospace";
  ctx.fillStyle = "#000"; ctx.fillText("KO", 6, 6);
  ctx.fillStyle = "#ff2e63"; ctx.fillText("KO", 0, 0);
  ctx.restore();
  if (t > 1100) {
    const ganador = Juego.resultado.ganador.nombre.toUpperCase();
    ctx.textAlign = "center"; ctx.font = "900 20px Consolas, monospace";
    ctx.fillStyle = "#000"; ctx.fillText(`GANA ${ganador}`, W / 2 + 2, H / 2 + 42);
    ctx.fillStyle = "#ffd400"; ctx.fillText(`GANA ${ganador}`, W / 2, H / 2 + 40);
  }
}

/* ════════════════════════════════════════════════════════════════════
   CELEBRACIÓN DE VICTORIA TOTAL — podio, copa, fuegos y lluvia dulce
   ════════════════════════════════════════════════════════════════════ */
// textos = { titulo, sub } para la final del Modo Admin; sin textos, la escalera de caramelos.
function iniciarCelebracion(alTerminar, textos = null) {
  const cv = $("#lienzo-combate");
  const ctx = cv.getContext("2d");
  const { W, H, SUELO } = LIENZO;
  const ganador = Combate.peleadores[Juego.resultado.ganadorIdx];
  const chispitas = [], dulces = [], cohetes = [];
  let proximoCohete = 250;
  const t0 = performance.now();
  let tPrev = t0;
  Sonido.sfx.jingleVictoria();
  setTimeout(() => Sonido.sfx.publico(), 350);
  setTimeout(() => Sonido.sfx.caramelo(), 1000);
  setTimeout(() => Sonido.sfx.campana(), 1800);

  function ciclo(ahora) {
    const t = ahora - t0;
    const dt = Math.min(50, ahora - tPrev);
    tPrev = ahora;
    ctx.imageSmoothingEnabled = false;

    // noche de gala con estrellas
    ctx.fillStyle = "#0a0a1e"; ctx.fillRect(-2, -2, W + 4, H + 4);
    for (let i = 0; i < 30; i++) {
      if (Math.sin(ahora * 0.003 + i * 2.1) > -0.3) {
        ctx.fillStyle = "rgba(255,255,255,0.5)";
        ctx.fillRect((i * 89) % W, 4 + (i * 53) % 120, 2, 2);
      }
    }
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? "#1c5c2a" : "#175223";
      ctx.fillRect(-2, 180 + i * 24, W + 4, 24);
    }

    // cohetes y explosiones
    proximoCohete -= dt;
    if (proximoCohete <= 0 && t < 3600) {
      proximoCohete = 360 + Math.random() * 260;
      cohetes.push({ x: 50 + Math.random() * (W - 100), y: SUELO, objetivo: 36 + Math.random() * 90 });
      Sonido.sfx.cohete();
    }
    for (let i = cohetes.length - 1; i >= 0; i--) {
      const c = cohetes[i];
      c.y -= dt * 0.32;
      chispitas.push({ x: c.x, y: c.y, vx: 0, vy: 0.04, vida: 200, c: "#ffd996" });
      if (c.y <= c.objetivo) {
        for (let j = 0; j < 26; j++) {
          const ang = (j / 26) * Math.PI * 2, v = 0.07 + Math.random() * 0.1;
          chispitas.push({
            x: c.x, y: c.y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v,
            vida: 600 + Math.random() * 350,
            c: azar([ganador.pal.c1, ganador.pal.c2, "#ffd400", "#ffffff"]),
          });
        }
        cohetes.splice(i, 1);
      }
    }
    for (let i = chispitas.length - 1; i >= 0; i--) {
      const q = chispitas[i];
      q.vida -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += dt * 0.00045;
      if (q.vida <= 0) { chispitas.splice(i, 1); continue; }
      ctx.fillStyle = q.c;
      ctx.fillRect(q.x, q.y, 2, 2);
    }

    // lluvia de caramelos
    if (Math.random() < 0.18) dulces.push({ x: Math.random() * W, y: -8, v: 0.1 + Math.random() * 0.09 });
    for (let i = dulces.length - 1; i >= 0; i--) {
      const d = dulces[i];
      d.y += d.v * dt;
      if (d.y > H + 8) { dulces.splice(i, 1); continue; }
      ctx.fillStyle = "#ff5a8a"; ctx.fillRect(d.x, d.y, 8, 5);
      ctx.fillStyle = "#ffffff"; ctx.fillRect(d.x - 2, d.y + 1, 2, 3); ctx.fillRect(d.x + 8, d.y + 1, 2, 3);
    }

    // podio
    const px = W / 2;
    ctx.fillStyle = "#2c2c52"; ctx.fillRect(px - 105, SUELO - 34, 60, 34);
    ctx.fillStyle = "#222246"; ctx.fillRect(px + 45, SUELO - 24, 60, 24);
    ctx.fillStyle = "#3c3c6e"; ctx.fillRect(px - 45, SUELO - 60, 90, 60);
    ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
    ctx.strokeRect(px - 105, SUELO - 34, 60, 34);
    ctx.strokeRect(px + 45, SUELO - 24, 60, 24);
    ctx.strokeRect(px - 45, SUELO - 60, 90, 60);
    ctx.font = "900 18px Consolas, monospace"; ctx.textAlign = "center"; ctx.fillStyle = "#ffd400";
    ctx.fillText("1", px, SUELO - 34);
    ctx.fillStyle = "#9a9ac0";
    ctx.fillText("2", px - 75, SUELO - 12);
    ctx.fillText("3", px + 75, SUELO - 4);

    // campeón saltando con su copa
    const esc = 6, pw = SPRITE_W * esc, ph = SPRITE_H * esc;
    const salto = -Math.abs(Math.sin(t * 0.005)) * 14;
    const yPies = SUELO - 60 + salto;
    ctx.drawImage(spritePeleador("win", ganador.eq, ganador.pal, esc), px - pw / 2, yPies - ph, pw, ph);
    // copa dorada entre los puños
    const cy = yPies - ph - 26;
    ctx.fillStyle = "#ffd400";
    ctx.fillRect(px - 14, cy, 28, 12);
    ctx.fillRect(px - 20, cy + 2, 5, 5); ctx.fillRect(px + 15, cy + 2, 5, 5);
    ctx.fillRect(px - 4, cy + 12, 8, 8);
    ctx.fillRect(px - 12, cy + 20, 24, 5);
    ctx.fillStyle = "#fff8d0"; ctx.fillRect(px - 9, cy + 2, 4, 7);

    // títulos
    const tit = textos ? textos.titulo : "¡CAMPEÓN DE LA ESCALERA!";
    const sub = textos ? textos.sub : `${ganador.eq.nombre.toUpperCase()} · 🍬 × 4`;
    ctx.font = "900 30px Consolas, monospace";
    ctx.fillStyle = "#000"; ctx.fillText(tit, W / 2 + 3, 53);
    ctx.fillStyle = "#ffd400"; ctx.fillText(tit, W / 2, 50);
    ctx.font = "900 16px Consolas, monospace";
    ctx.fillStyle = "#fff";
    ctx.fillText(sub, W / 2, 78);

    if (t < 4600) requestAnimationFrame(ciclo);
    else alTerminar();
  }
  requestAnimationFrame(ciclo);
}

/* ════════════════════════════════════════════════════════════════════
   RESULTADO + escalera de caramelos (1 → 2 → 4, perder = 0)
   ════════════════════════════════════════════════════════════════════ */
function finalDelCombate() {
  if (Juego.exhibicion) { finalExhibicion(); return; }
  Combate.activo = false;
  const res = Juego.resultado;
  const acerto = Juego.prediccion === res.ganadorIdx;
  // bono de marcador exacto: solo cuenta si además acertó al ganador
  const huboApuesta = Juego.apuestaExacta && Juego.apuestaExacta[0] != null && Juego.apuestaExacta[1] != null;
  const exactoAcertado = acerto && huboApuesta &&
    Juego.apuestaExacta[0] === res.golesA && Juego.apuestaExacta[1] === res.golesB;
  const premioRonda = acerto ? PREMIOS[Juego.ronda - 1] + (exactoAcertado ? 1 : 0) : 0;

  // victoria total: primero la fiesta, después el panel
  if (acerto && Juego.ronda === 3 && !Combate.celebrado) {
    Combate.celebrado = true;
    iniciarCelebracion(finalDelCombate);
    return;
  }

  // marcador del día (las partidas del modo demo no cuentan)
  if (!Juego.demo) {
    Dia.predicciones++;
    if (acerto) Dia.aciertos++;
    const racha = acerto ? Juego.ronda : Juego.ronda - 1;
    Dia.mejorRacha = Math.max(Dia.mejorRacha, racha);
    if (acerto && Juego.ronda === 3) { Dia.victoriasTotales++; Dia.caramelos += premioRonda; }
    actualizarMarcadorDia();
  }

  const titulo = $("#res-titulo"), marcador = $("#res-marcador"),
    detalle = $("#res-detalle"), prediccion = $("#res-prediccion"),
    caramelos = $("#res-caramelos"), boton = $("#btn-continuar");

  marcador.textContent = `${res.teamA.code} ${res.golesA} - ${res.golesB} ${res.teamB.code}` +
    (res.huboPenales ? ` (${res.marcadorPenales[0]}-${res.marcadorPenales[1]} pen.)` : "");
  const notas = [];
  if (res.huboProrroga) notas.push("hubo prórroga");
  if (res.huboPenales) notas.push("se definió por penales");
  if (Juego.esLeyenda) notas.push("🛕 la leyenda inca se cumplió");
  detalle.textContent = `Ganó ${res.ganador.nombre}` + (notas.length ? ` · ${notas.join(" y ")}` : "");

  const elegido = Juego.prediccion === 0 ? res.teamA : res.teamB;
  prediccion.textContent = `Tu predicción: ${elegido.nombre} ${acerto ? "✔ ¡ACERTASTE!" : "✘ fallaste"}`;
  prediccion.className = "res-prediccion " + (acerto ? "acierto" : "fallo");

  const btnRetiro = $("#btn-retirarse");
  btnRetiro.classList.add("oculto");

  if (acerto) {
    Juego.caramelos = premioRonda;
    Sonido.sfx.caramelo();
    Sonido.sfx.jingleVictoria();
    const notaExacta = exactoAcertado
      ? " · 🎯 ¡MARCADOR EXACTO! +1 extra"
      : (huboApuesta ? ` · 🎯 apostaste ${Juego.apuestaExacta[0]}-${Juego.apuestaExacta[1]}, sin bono` : "");
    if (Juego.ronda === 3) {
      titulo.textContent = "🏆 ¡VICTORIA TOTAL!";
      titulo.className = "res-titulo gana";
      caramelos.textContent = `🍬 × ${Juego.caramelos} — ¡TE LLEVAS TODO EL BOTE!${notaExacta}`;
      boton.textContent = "VOLVER AL START 🏆";
      boton.onclick = volverAlStart;
      pedirIniciales(Juego.caramelos, 3); // entrada arcade al top del día
    } else {
      titulo.textContent = "¡ACERTASTE!";
      titulo.className = "res-titulo gana";
      caramelos.textContent = `🍬 Bote actual: ${Juego.caramelos} caramelo${Juego.caramelos > 1 ? "s" : ""} — si sigues, doblas… o pierdes todo${notaExacta}`;
      boton.textContent = `SIGUIENTE PELEA ▶ (RONDA ${Juego.ronda + 1}/3)`;
      // la siguiente pelea se elige en la rejilla; el demo sigue con las ruletas
      boton.onclick = () => transicionPixel(() => { Juego.ronda++; actualizarHUD(); Juego.demo ? iniciarRuletas() : mostrarSeleccion(); });
      // opción de asegurar el bote y empezar de cero
      btnRetiro.innerHTML = `💰<br>RETIRARSE<br>CON ${Juego.caramelos} 🍬`;
      btnRetiro.classList.remove("oculto");
    }
  } else {
    Juego.caramelos = 0;
    Sonido.sfx.jingleDerrota();
    titulo.textContent = "GAME OVER";
    titulo.className = "res-titulo pierde";
    caramelos.textContent = "🍬 × 0 — perdiste todo lo arriesgado";
    boton.textContent = "VOLVER AL START ▶";
    boton.onclick = volverAlStart;
  }
  actualizarHUD();
  setFase("resultado");

  // en modo demo, el resultado se lee solo unos segundos y sigue la función
  if (Juego.demo) tareaDemo(() => $("#btn-continuar").click(), 4500);
}

/* ════════════════════════════════════════════════════════════════════
   VER EN PELEA — un partido del Modo Torneo como combate pixel art
   (sin predicción ni caramelos; no cuenta en el marcador del día)
   ════════════════════════════════════════════════════════════════════ */
// Partido del torneo (formato de instancia.siguiente()) → formato de simularDuelo (v1).
function resultadoDePartido(p, A, B) {
  const golesA = p.gl + (p.prorroga ? p.prorroga[0] : 0), golesB = p.gv + (p.prorroga ? p.prorroga[1] : 0);
  let ganadorIdx = null; // empate: posible en liga, grupos o en una ida
  if (p.penales) ganadorIdx = p.penales[0] > p.penales[1] ? 0 : 1;
  else if (golesA !== golesB) ganadorIdx = golesA > golesB ? 0 : 1;
  return {
    seed: null, teamA: A, teamB: B, golesA, golesB,
    ganador: ganadorIdx === null ? null : ganadorIdx === 0 ? A : B,
    perdedor: ganadorIdx === null ? null : ganadorIdx === 0 ? B : A, ganadorIdx,
    huboProrroga: !!p.prorroga, huboPenales: !!p.penales, marcadorPenales: p.penales || null,
    eventos: p.eventos || [], marcador: `${golesA} - ${golesB}`,
  };
}

// info = { titulo: texto bajo el marcador, volver: función que regresa al torneo }
function verEnPelea(res, info) {
  Juego.exhibicion = info;
  Juego.equipoA = res.teamA; Juego.equipoB = res.teamB;
  Juego.prediccion = null; Juego.esLeyenda = false; Juego.apuestaExacta = [null, null];
  Juego.resultado = res;
  $("#fase-resultado").classList.add("exhibicion");
  irAPantalla("juego");
  iniciarCombate();
}

function finalExhibicion() {
  Combate.activo = false;
  const res = Juego.resultado, ex = Juego.exhibicion;
  // la final del Modo Admin pasa primero por la celebración de siempre (copa, cohetes, confeti dulce)
  if (ex.celebrar && res.ganadorIdx != null && !Combate.celebrado) {
    Combate.celebrado = true;
    iniciarCelebracion(finalExhibicion, ex.celebrar);
    return;
  }
  const titulo = $("#res-titulo");
  titulo.textContent = res.ganadorIdx == null ? "¡EMPATE!" : `¡GANA ${res.ganador.nombre.toUpperCase()}!`;
  titulo.className = "res-titulo gana";
  $("#res-marcador").textContent = `${res.teamA.code} ${res.golesA} - ${res.golesB} ${res.teamB.code}` +
    (res.huboPenales ? ` (${res.marcadorPenales[0]}-${res.marcadorPenales[1]} pen.)` : "");
  $("#res-detalle").textContent = ex.titulo || "";
  $("#res-prediccion").textContent = "🥊 Pelea de exhibición: el resultado ya lo había decidido el torneo";
  $("#res-prediccion").className = "res-prediccion";
  $("#res-caramelos").textContent = "";
  $("#btn-retirarse").classList.add("oculto");
  const boton = $("#btn-continuar");
  boton.textContent = "↩ VOLVER AL TORNEO";
  boton.onclick = () => transicionPixel(() => {
    Juego.exhibicion = null;
    $("#fase-resultado").classList.remove("exhibicion");
    setFase("start");
    ex.volver();
  });
  Sonido.sfx.jingleVictoria();
  setFase("resultado");
}

function reiniciarJuego() {
  cancelarRuletas(); // p. ej. el demo cortado a mitad de giro
  Juego.ronda = 1;
  Juego.caramelos = 0;
  actualizarHUD();
}

// Fin de la escalera (victoria total, game over o retirada): volver a la
// pantalla START, donde luce el TOP DEL DÍA, en vez de relanzar las ruletas.
// En modo demo el guion no se detiene: contempla el START unos segundos y sigue.
function volverAlStart() {
  transicionPixel(() => { reiniciarJuego(); setFase("start"); });
  if (Juego.demo) tareaDemo(() => transicionPixel(iniciarRuletas), 4200);
}

// Retirada voluntaria: asegura el bote actual y la escalera vuelve a empezar.
function retirarse() {
  const bote = Juego.caramelos;
  if (bote <= 0) return;
  Sonido.sfx.caramelo();
  if (!Juego.demo) { Dia.caramelos += bote; actualizarMarcadorDia(); }
  Juego.caramelos = 0;
  actualizarHUD();
  $("#res-titulo").textContent = "💰 ¡BUENA RETIRADA!";
  $("#res-titulo").className = "res-titulo gana";
  $("#res-prediccion").textContent = `Aseguraste tu premio: nadie te quita lo ganado`;
  $("#res-prediccion").className = "res-prediccion acierto";
  $("#res-caramelos").textContent = `🍬 × ${bote} en el bolsillo — la próxima escalera empieza desde la ronda 1`;
  $("#btn-retirarse").classList.add("oculto");
  const boton = $("#btn-continuar");
  boton.textContent = "VOLVER AL START 💰";
  boton.onclick = volverAlStart;
  pedirIniciales(bote, Juego.ronda); // una buena retirada también entra al top del día
}

/* ════════════════════════════════════════════════════════════════════
   PANEL DIDÁCTICO — "la matemática del duelo"
   Repite el partido N veces con el MISMO motor (Monte Carlo) y muestra
   probabilidades, goles esperados e histogramas. Solo usa la API pública.
   ════════════════════════════════════════════════════════════════════ */
function analizarDuelo(a, b, n = 400) {
  const TOPE = 6; // los goles de 6+ se agrupan en el último cajón
  const histA = Array(TOPE + 1).fill(0), histB = Array(TOPE + 1).fill(0);
  let ganaA = 0, prorrogas = 0, penales = 0, sumaA = 0, sumaB = 0;
  // reparto a los 90' (1X2 clásico, sin resolver el empate): hay prórroga
  // exactamente cuando el partido acabó igualado, así que el empate se lee
  // de huboProrroga y los goles del tiempo reglamentario, de los eventos.
  let ganaA90 = 0, empates90 = 0, suma90A = 0, suma90B = 0;
  for (let i = 0; i < n; i++) {
    const r = dueloMotor2(a, b);
    histA[Math.min(r.golesA, TOPE)]++;
    histB[Math.min(r.golesB, TOPE)]++;
    sumaA += r.golesA; sumaB += r.golesB;
    if (r.ganadorIdx === 0) ganaA++;
    if (r.huboProrroga) prorrogas++;
    if (r.huboPenales) penales++;

    if (r.huboProrroga) empates90++;
    else if (r.ganadorIdx === 0) ganaA90++;
    for (const ev of r.eventos) {
      if (ev.minuto > 90) continue;
      if (ev.lado === "home") suma90A++; else suma90B++;
    }
  }
  return {
    n, histA, histB, ganaA, prorrogas, penales,
    mediaA: sumaA / n, mediaB: sumaB / n,
    ganaA90, empates90, ganaB90: n - ganaA90 - empates90,
    media90A: suma90A / n, media90B: suma90B / n,
  };
}

function htmlHistograma(equipo, hist, n, golesReales, color) {
  const TOPE = hist.length - 1;
  const maxFrec = Math.max(...hist, 1);
  let filas = "";
  for (let g = 0; g <= TOPE; g++) {
    const pct = (hist[g] / n) * 100;
    const ancho = Math.max(2, (hist[g] / maxFrec) * 100);
    const esReal = Math.min(golesReales, TOPE) === g;
    filas += `<div class="fila-hist${esReal ? " real" : ""}">
      <span class="etq">${g === TOPE ? TOPE + "+" : g}</span>
      <div class="barra" style="width:${ancho * 0.62}%; background:${color || equipo.colorPrimario}"></div>
      <span class="pct">${pct.toFixed(0)}%${esReal ? " ← hoy" : ""}</span>
    </div>`;
  }
  return `<div class="mate-hist"><h4>${equipo.nombre.toUpperCase()}</h4>${filas}</div>`;
}

function mostrarMatematica() {
  const { equipoA: a, equipoB: b } = Juego;
  const res = Juego.resultado;
  if (!a || !b || !res) return;
  if (Juego.esLeyenda) { // Perú no clasificó: Motor2 no tiene sus parámetros y no puede repetir el duelo
    $("#mate-contenido").innerHTML = `<div class="mate-sub">🛕 Este duelo fue la <strong>leyenda inca</strong>.
      Perú no clasificó al Mundial 2026, así que Motor2 no tiene sus parámetros y no puede repetir el partido
      400 veces: su destino estaba escrito fuera del motor. En los Andes, la leyenda nunca pierde.</div>`;
    $("#panel-matematica").classList.add("activa");
    return;
  }
  const d = analizarDuelo(a, b);
  // probabilidad EXACTA del modelo (matriz + prórroga + penales) y cuotas con margen de casa
  const cuota = Motor2.calcularCuotas(a, b, { isNeutral: true, params: paramsDe(a) });
  const pctA = (d.ganaA / d.n) * 100;
  const p90A = (d.ganaA90 / d.n) * 100, p90X = (d.empates90 / d.n) * 100, p90B = (d.ganaB90 / d.n) * 100;
  // mismos colores con garantía de contraste que usan los peleadores
  // (evita que dos equipos "amarillos" se fundan en una sola barra)
  const [palA, palB] = paletasConContraste(a, b);

  $("#mate-contenido").innerHTML = `
    <div class="mate-sub">Motor2 (Dixon–Coles) decidió este duelo con UNA simulación. Aquí lo repetimos
      <strong>${d.n} veces</strong> (método <strong>Monte Carlo</strong>) para ver el panorama completo.</div>

    <div class="mate-seccion">¿QUIÉN GANA MÁS VECES? (con prórroga y penales)</div>
    <div class="mate-vs">
      <div style="width:${pctA}%; background:${palA.c1}; border-right:3px solid #000">${a.code} ${pctA.toFixed(0)}%</div>
      <div style="width:${100 - pctA}%; background:${palB.c1}">${b.code} ${(100 - pctA).toFixed(0)}%</div>
    </div>
    <div class="mate-stats">
      <span>⏱ con prórroga: <strong>${((d.prorrogas / d.n) * 100).toFixed(0)}%</strong></span>
      <span>🥅 definidos por penales: <strong>${((d.penales / d.n) * 100).toFixed(0)}%</strong></span>
    </div>

    ${cuota ? `<div class="mate-seccion">PROBABILIDAD EXACTA DEL MODELO Y CUOTAS (casa con margen del 6%)</div>
    <div class="mate-stats">
      <span>${a.code}: <strong>${(cuota.probA * 100).toFixed(1)}%</strong> · cuota <strong>${cuota.cuotaA.toFixed(2)}</strong></span>
      <span>${b.code}: <strong>${(cuota.probB * 100).toFixed(1)}%</strong> · cuota <strong>${cuota.cuotaB.toFixed(2)}</strong></span>
      <span>👉 las ${d.n} simulaciones de arriba se acercan a este número exacto (ley de los grandes números)</span>
    </div>` : ""}

    <div class="mate-seccion">EL MISMO DUELO A LOS 90' (1 · X · 2, como en la tabla del modelo)</div>
    <div class="mate-vs">
      <div style="width:${p90A}%; background:${palA.c1}; border-right:3px solid #000">${a.code} ${p90A.toFixed(0)}%</div>
      <div style="width:${p90X}%; background:#3a3a5e; border-right:3px solid #000">X ${p90X.toFixed(0)}%</div>
      <div style="width:${p90B}%; background:${palB.c1}">${b.code} ${p90B.toFixed(0)}%</div>
    </div>
    <div class="mate-stats">
      <span>goles en los 90': <strong>${d.media90A.toFixed(2)}</strong> – <strong>${d.media90B.toFixed(2)}</strong></span>
      <span>👉 el <strong>X</strong> (empate) se reparte en prórroga y penales: por eso la barra de arriba paga más</span>
    </div>

    <div class="mate-seccion">GOLES ESPERADOS EN TODO EL DUELO (λ̂ en ${d.n} partidos, prórroga incluida)</div>
    <div class="mate-stats">
      <span>${a.nombre}: <strong>${d.mediaA.toFixed(2)}</strong> goles/partido</span>
      <span>${b.nombre}: <strong>${d.mediaB.toFixed(2)}</strong> goles/partido</span>
    </div>

    <div class="mate-seccion">DISTRIBUCIÓN DE GOLES — el resultado de hoy (${res.marcador}) fue uno entre muchos</div>
    <div class="mate-hists">
      ${htmlHistograma(a, d.histA, d.n, res.golesA, palA.c1)}
      ${htmlHistograma(b, d.histB, d.n, res.golesB, palB.c1)}
    </div>

    <div class="mate-pie">📚 Cada equipo anota según una <strong>distribución de Poisson</strong> de media
      λ = e<sup>c + ataque propio + defensa rival</sup> (sede neutral); la corrección ρ de <strong>Dixon–Coles</strong>
      ajusta los marcadores bajos (0-0, 1-0, 0-1, 1-1; aquí ρ = ${(paramsDe(a).rho ?? 0).toFixed(3)}). Ataque, defensa y Elo los estimó Motor2 con resultados
      reales (${Juego.competicion === "champions" ? "Champions 2026-27" : "partidos internacionales"}). Modelos de
      referencia: Maher (1982) y Dixon–Coles (1997).
      ${Juego.ronda > 1 && !Juego.esLeyenda ? "⚠ En esta ronda además actuó el <strong>factor de riesgo</strong> de la escalera, que puede re-tirar el dado contra tu elección." : ""}
      ${Juego.esLeyenda ? "🛕 Este duelo fue la <strong>leyenda inca</strong>: su destino estaba escrito fuera del motor." : ""}</div>
  `;
  $("#panel-matematica").classList.add("activa");
}

/* ════════════════════════════════════════════════════════════════════
   PERFILES DE JUEGO — ataque, defensa y Elo de Motor2, frente a frente
   (la herramienta de scouting del jugador: datos, no probabilidades)
   ════════════════════════════════════════════════════════════════════ */
// Datos de Motor2 (no probabilidades): λ contra un rival promedio de la competición y Elo.
// min/max se toman de los equipos de la competición elegida.
const PERFIL_STATS = [
  { campo: "gfEsperados", etq: "ATAQUE",  inv: false, fmt: v => v.toFixed(2) + " goles" },
  { campo: "gcEsperados", etq: "DEFENSA", inv: true,  fmt: v => v.toFixed(2) + " recibe" },
  { campo: "elo",     etq: "ELO",     inv: false, fmt: v => String(Math.round(v)) },
];

function mostrarPerfiles() {
  const { equipoA: a, equipoB: b } = Juego;
  if (!a || !b) return;
  const [palA, palB] = paletasConContraste(a, b);
  let html = `<div class="perfiles-equipos">
    <div class="eq"><canvas class="pixelado" id="perfil-bandera-a"></canvas>${a.nombre.toUpperCase()}</div>
    <div class="eq">${b.nombre.toUpperCase()}<canvas class="pixelado" id="perfil-bandera-b"></canvas></div>
  </div>`;
  for (const s of PERFIL_STATS) {
    const vals = SELECCIONES.map(e => e[s.campo]);
    const min = Math.min(...vals), max = Math.max(...vals);
    const norm = v => clamp((v - min) / (max - min || 1), 0.04, 1);
    const barra = eq => eq.extra ? 1 : (s.inv ? 1 - norm(eq[s.campo]) + 0.04 : norm(eq[s.campo]));
    const va = barra(a), vb = barra(b);
    html += `<div class="perfil-fila">
      <div>
        <div class="perfil-pista izq"><div style="width:${(va * 100).toFixed(0)}%; background:${palA.c1}"></div></div>
        <div class="perfil-valor">${a.extra ? "LEYENDA" : s.fmt(a[s.campo])}</div>
      </div>
      <div class="perfil-etq">${s.etq}</div>
      <div>
        <div class="perfil-pista der"><div style="width:${(vb * 100).toFixed(0)}%; background:${palB.c1}"></div></div>
        <div class="perfil-valor">${b.extra ? "LEYENDA" : s.fmt(b[s.campo])}</div>
      </div>
    </div>`;
  }
  html += `<div class="perfiles-nota">ATAQUE = goles que marcaría contra un rival promedio de la competición;
    DEFENSA = goles que recibiría (invertida: menos goles = barra más larga); ELO = rating de fuerza. Salen del modelo
    Dixon–Coles de Motor2. Barra más larga = mejor. La decisión sigue siendo tuya.</div>`;
  $("#perfiles-contenido").innerHTML = html;
  pintarBanderaEn($("#perfil-bandera-a"), a);
  pintarBanderaEn($("#perfil-bandera-b"), b);
  $("#panel-perfiles").classList.add("activa");
}

/* ════════════════════════════════════════════════════════════════════
   CROMO COLECCIONABLE — tarjeta-recuerdo descargable del duelo
   ════════════════════════════════════════════════════════════════════ */
function generarCromo() {
  const { equipoA: a, equipoB: b } = Juego;
  const res = Juego.resultado;
  if (!a || !b || !res) return null;
  const cw = 480, ch = 660;
  const cv = document.createElement("canvas");
  cv.width = cw; cv.height = ch;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.textAlign = "center";

  // fondo y marcos dobles
  ctx.fillStyle = "#0a0a14"; ctx.fillRect(0, 0, cw, ch);
  ctx.fillStyle = "#14142b"; ctx.fillRect(10, 10, cw - 20, ch - 20);
  ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 6; ctx.strokeRect(13, 13, cw - 26, ch - 26);
  ctx.strokeStyle = "#ff2e63"; ctx.lineWidth = 2; ctx.strokeRect(24, 24, cw - 48, ch - 48);

  // cabecera
  ctx.font = "900 36px Consolas, monospace";
  ctx.fillStyle = "#000"; ctx.fillText("MUNDIAL FIGHTER", cw / 2 + 3, 75);
  ctx.fillStyle = "#ffd400"; ctx.fillText("MUNDIAL FIGHTER", cw / 2, 72);
  ctx.font = "900 13px Consolas, monospace";
  ctx.fillStyle = "#21e6c1";
  ctx.fillText(`★ CROMO DE COMBATE · ${COMPETICIONES[Juego.competicion].nombre} ★`, cw / 2, 98);

  // banderas y nombres
  const fw = 144, fh = 96, fy = 122;
  dibujarInsignia(ctx, a, 50, fy, 6, 4);
  dibujarInsignia(ctx, b, cw - 50 - fw, fy, 6, 4);
  ctx.font = "900 36px Consolas, monospace";
  ctx.fillStyle = "#000"; ctx.fillText("VS", cw / 2 + 2, fy + 64);
  ctx.fillStyle = "#ff2e63"; ctx.fillText("VS", cw / 2, fy + 62);
  ctx.font = `900 ${Math.max(10, 15 - Math.max(a.nombre.length, b.nombre.length) / 3)}px Consolas, monospace`;
  ctx.fillStyle = "#fff";
  ctx.fillText(a.nombre.toUpperCase(), 50 + fw / 2, fy + fh + 22);
  ctx.fillText(b.nombre.toUpperCase(), cw - 50 - fw / 2, fy + fh + 22);

  // marcador
  ctx.font = "900 52px Consolas, monospace";
  ctx.fillStyle = "#000"; ctx.fillText(`${res.golesA} - ${res.golesB}`, cw / 2 + 3, 326);
  ctx.fillStyle = "#fff"; ctx.fillText(`${res.golesA} - ${res.golesB}`, cw / 2, 323);
  ctx.font = "900 14px Consolas, monospace";
  ctx.fillStyle = "#9a9ac0";
  const notas = [];
  if (res.huboProrroga) notas.push("PRÓRROGA");
  if (res.huboPenales) notas.push(`PENALES ${res.marcadorPenales[0]}-${res.marcadorPenales[1]}`);
  if (notas.length) ctx.fillText(notas.join(" · "), cw / 2, 348);

  // veredicto
  const acerto = Juego.prediccion === res.ganadorIdx;
  ctx.font = "900 17px Consolas, monospace";
  ctx.fillStyle = "#ffd400";
  ctx.fillText(`GANÓ ${res.ganador.nombre.toUpperCase()}`, cw / 2, 384);
  ctx.fillStyle = acerto ? "#21e6c1" : "#ff2e63";
  const elegido = Juego.prediccion === 0 ? a : b;
  ctx.fillText(`PREDICCIÓN: ${elegido.nombre.toUpperCase()} ${acerto ? "✔ ACERTÓ" : "✘ FALLÓ"}`, cw / 2, 410);

  // peleadores flanqueando los datos de la partida
  const esc = 5, pw = SPRITE_W * esc, ph = SPRITE_H * esc;
  const [palA, palB] = paletasConContraste(a, b);
  ctx.drawImage(spritePeleador(res.ganadorIdx === 0 ? "win" : "hit", a, palA, esc), 60, 450, pw, ph);
  ctx.save();
  ctx.translate(cw - 60, 0); ctx.scale(-1, 1);
  ctx.drawImage(spritePeleador(res.ganadorIdx === 1 ? "win" : "hit", b, palB, esc), 0, 450, pw, ph);
  ctx.restore();
  ctx.font = "900 15px Consolas, monospace";
  ctx.fillStyle = "#fff";
  ctx.fillText(`RONDA ${Juego.ronda}/3`, cw / 2, 490);
  ctx.fillStyle = "#ffd400";
  ctx.fillText(`BOTE 🍬 × ${acerto ? PREMIOS[Juego.ronda - 1] : 0}`, cw / 2, 516);
  ctx.fillStyle = "#9a9ac0";
  ctx.font = "900 12px Consolas, monospace";
  ctx.fillText(new Date().toLocaleDateString("es-PE", { day: "2-digit", month: "long", year: "numeric" }), cw / 2, 542);

  // pie
  ctx.font = "900 11px Consolas, monospace";
  ctx.fillStyle = "#66668a";
  ctx.fillText("MOTOR2 DIXON–COLES + POISSON · PROYECTO EDUCATIVO", cw / 2, ch - 44);
  return cv;
}

let _urlCromo = null;  // object URL vivo del último cromo (se libera al generar otro)
let _blobCromo = null; // bytes PNG del último cromo (para copiar al portapapeles)

// Descarga por ancla clásica (respaldo cuando no hay diálogo nativo)
function descargarPorAncla(blob, nombre) {
  if (_urlCromo) URL.revokeObjectURL(_urlCromo);
  _urlCromo = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.download = nombre;
  enlace.href = _urlCromo;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  const dl = $("#cromo-descargar");
  dl.href = _urlCromo;
  dl.download = nombre;
}

async function descargarCromo() {
  const cv = generarCromo();
  if (!cv) return;
  Sonido.sfx.seleccion();
  const nombre = `mundial_fighter_${Juego.equipoA.code}_vs_${Juego.equipoB.code}.png`;

  // vista previa inmediata (también sirve de plan B: clic derecho → guardar)
  $("#cromo-img").src = cv.toDataURL("image/png");
  $("#panel-cromo").classList.add("activa");

  // 1) diálogo "Guardar como…" nativo (Chrome/Edge): nombre y extensión
  //    garantizados, sin pasar por el gestor de descargas.
  //    DEBE invocarse dentro del gesto del usuario, por eso va primero.
  let dialogo = null;
  if (window.showSaveFilePicker) {
    try {
      dialogo = window.showSaveFilePicker({
        suggestedName: nombre,
        types: [{ description: "Imagen PNG", accept: { "image/png": [".png"] } }],
      });
      dialogo.catch(() => {}); // evita el log de "rechazo no manejado" mientras llega el await
    } catch { dialogo = null; }
  }

  const blob = await new Promise(r => cv.toBlob(r, "image/png"));
  if (!blob) return;
  _blobCromo = blob; // disponible para "copiar imagen"

  if (dialogo) {
    try {
      const destino = await dialogo;
      const flujo = await destino.createWritable();
      await flujo.write(blob);
      await flujo.close();
      // deja listo también el enlace del panel por si quiere otra copia
      const dl = $("#cromo-descargar");
      if (_urlCromo) URL.revokeObjectURL(_urlCromo);
      _urlCromo = URL.createObjectURL(blob);
      dl.href = _urlCromo;
      dl.download = nombre;
      return;
    } catch (e) {
      // cancelación voluntaria del usuario → respetar y no insistir;
      // cualquier otro fallo (diálogo bloqueado/interceptado) → respaldo
      const cancelado = e && e.name === "AbortError" && !/intercept|block|denied|not allowed/i.test(String(e.message || ""));
      if (cancelado) return;
    }
  }

  // 2) respaldo: ancla con download
  descargarPorAncla(blob, nombre);

  // 3) red de seguridad: si el servidor de la feria está activo, guarda también
  //    una copia en la carpeta cromos/ del proyecto (los visores embebidos
  //    bloquean descargas, pero no pueden bloquear esto)
  if (SERVIDOR_GUARDA) {
    try {
      const r = await fetch("guardar-cromo?nombre=" + encodeURIComponent(nombre), { method: "POST", body: blob });
      if (r.ok) {
        const info = await r.json();
        const ayuda = $(".cromo-ayuda");
        if (info.ok && ayuda) ayuda.innerHTML = `💾 Copia guardada en la carpeta del proyecto: <strong>${info.ruta}</strong> — y si la descarga normal no funcionó, clic derecho sobre la imagen → "Guardar imagen como…".`;
      }
    } catch { /* sin red de seguridad: quedan la descarga y el clic derecho */ }
  }
}

/* ════════════════════════════════════════════════════════════════════
   MODO FIFA — el cuadro completo del torneo (16avos → final)
   Se entra por el botón escondido al pie de INICIO. Aquí no hay caramelos
   ni predicción: es el motor jugando el campeonato ronda por ronda sobre un
   cuadro de llaves dibujado en canvas. Cada cruce se puede abrir y verlo en
   vivo, o se deja que la ronda entera se simule sola con "SIGUIENTE".
   La matemática es 100% de Motor2 (simularDuelo en sede neutral, params_mundial).
   ════════════════════════════════════════════════════════════════════ */
const FIFA = {
  W: 1180, H: 620,
  MARGEN: 10, BOX_W: 104, BOX_H: 26, COL: 116, RH: 32, Y0: 62, FIN_W: 152,
};

// coreografía (ms) de cada cruce dentro de la animación de una ronda
const FIFA_T = { REVELA: 420, CAIDA: 520, LINEA_INI: 560, LINEA_DUR: 620, TOTAL: 1280 };

const RONDAS_FIFA = [
  { nombre: "DIECISEISAVOS DE FINAL", etiqueta: "16avos", porLado: 8 },
  { nombre: "OCTAVOS DE FINAL",       etiqueta: "8vos",   porLado: 4 },
  { nombre: "CUARTOS DE FINAL",       etiqueta: "4tos",   porLado: 2 },
  { nombre: "SEMIFINALES",            etiqueta: "SEMIS",  porLado: 1 },
  { nombre: "LA FINAL",               etiqueta: "FINAL",  porLado: 0 },
];

const Fifa = {
  activo: false, raf: null, tPrevio: 0,
  rondas: [],     // rondas[r] = partidos de esa ronda (izquierda y derecha)
  ronda: 0,       // ronda que toca jugar (5 = torneo terminado)
  anim: null,     // { fin } mientras se anima una ronda
  campeon: null,
  hover: null,    // partido bajo el mouse
  confeti: [],
  panel: null,    // partido abierto en el panel
  reloj: null,    // interval del partido en vivo
};

/* — geometría del cuadro (posición de cada caja) — */
function centroPartidoFifa(r, m) {
  return (centroCajaFifa(r, m, 0) + centroCajaFifa(r, m, 1)) / 2;
}
function centroCajaFifa(r, m, k) {
  if (r === 0) return FIFA.Y0 + (2 * m + k) * FIFA.RH + FIFA.BOX_H / 2;
  return centroPartidoFifa(r - 1, 2 * m + k);
}
function posCajaFifa(r, lado, m, k) {
  if (r === 4) { // la final vive en la columna central, con sus dos cajas juntas
    const cy = centroPartidoFifa(3, 0);
    return { x: FIFA.W / 2 - FIFA.FIN_W / 2, y: cy - FIFA.BOX_H / 2 + (k ? 24 : -24), w: FIFA.FIN_W };
  }
  const x = lado === 0
    ? FIFA.MARGEN + r * FIFA.COL
    : FIFA.W - FIFA.MARGEN - FIFA.BOX_W - r * FIFA.COL;
  return { x, y: centroCajaFifa(r, m, k) - FIFA.BOX_H / 2, w: FIFA.BOX_W };
}

// a dónde pasa el ganador de este cruce: { partido, k } (k = caja de destino)
function destinoFifa(p) {
  if (p.r === 4) return null;
  if (p.r === 3) return { partido: Fifa.rondas[4][0], k: p.lado };
  const sig = Fifa.rondas[p.r + 1].find(q => q.lado === p.lado && q.m === (p.m >> 1));
  return { partido: sig, k: p.m % 2 };
}

// x del "codo" del bracket entre este cruce y la ronda siguiente
function codoFifa(p) {
  const d = destinoFifa(p);
  const c = p.cajas[0], cd = d.partido.cajas[d.k];
  return p.lado === 0 ? (c.x + c.w + cd.x) / 2 : (c.x + cd.x + cd.w) / 2;
}

function crearPartidoFifa(r, lado, m) {
  return {
    r, lado, m,
    equipos: [null, null],
    cajas: [posCajaFifa(r, lado, m, 0), posCajaFifa(r, lado, m, 1)],
    res: null, t0: null, visto: false, avanzado: false, sono: false, tPop: [0, 0],
  };
}

/* — sorteo: 32 de las 48 selecciones al cuadro final — */
function nuevoTorneoFifa() {
  if (!EQUIPOS.mundial.length) return;
  // sorteo puro (sin rankings inventados): se barajan las 48 y pasan 32.
  // Se evita, cuando se puede, que dos del mismo grupo se crucen de entrada.
  const bolsa = [...EQUIPOS.mundial].sort(() => Math.random() - 0.5).slice(0, 32);
  for (let i = 0; i < 32; i += 2) {
    if (bolsa[i].grupo !== bolsa[i + 1].grupo) continue;
    const j = bolsa.findIndex((eq, k) => k > i + 1 && eq.grupo !== bolsa[i].grupo);
    if (j > 0) [bolsa[i + 1], bolsa[j]] = [bolsa[j], bolsa[i + 1]];
  }

  Fifa.rondas = RONDAS_FIFA.map((R, r) => {
    if (r === 4) return [crearPartidoFifa(4, 0, 0)];
    const fila = [];
    for (const lado of [0, 1]) for (let m = 0; m < R.porLado; m++) fila.push(crearPartidoFifa(r, lado, m));
    return fila;
  });

  const ahora = performance.now();
  Fifa.rondas[0].forEach((p, i) => {
    p.equipos = [bolsa[i * 2], bolsa[i * 2 + 1]];
    p.tPop = [ahora + i * 26, ahora + i * 26 + 60]; // las banderas caen en cascada
  });

  Fifa.ronda = 0; Fifa.anim = null; Fifa.campeon = null;
  Fifa.confeti = []; Fifa.hover = null; Fifa.fuegos = null; Fifa.destello = 0;
  actualizarBarraFifa();
}

/* — el motor decide el cruce (misma API que el minijuego) — */
function resolverPartidoFifa(p) {
  if (p.res) return p.res;
  p.res = dueloMotor2(p.equipos[0], p.equipos[1]);
  return p.res;
}

/* ── entrar / salir y bucle de dibujo ─────────────────────────────── */
function entrarModoFifa() {
  irAPantalla("fifa");
  if (!Fifa.rondas.length) nuevoTorneoFifa();
  actualizarBarraFifa();
}

function arrancarBucleFifa() {
  if (Fifa.activo) return;
  Fifa.activo = true;
  Fifa.tPrevio = performance.now();
  Fifa.raf = requestAnimationFrame(bucleFifa);
}

function detenerBucleFifa() {
  if (!Fifa.activo) return;
  Fifa.activo = false;
  if (Fifa.raf) cancelAnimationFrame(Fifa.raf);
  Fifa.raf = null;
  cerrarPanelPartido();
  Sonido.detenerMusica(false);
}

function bucleFifa(ahora) {
  if (!Fifa.activo) return;
  const dt = Math.min(50, ahora - Fifa.tPrevio);
  Fifa.tPrevio = ahora;
  actualizarFifa(dt, ahora);
  dibujarFifa(ahora);
  Fifa.raf = requestAnimationFrame(bucleFifa);
}

/* ── barra superior: estado de la ronda y botones ─────────────────── */
function actualizarBarraFifa() {
  const estado = $("#fifa-estado"), btn = $("#fifa-siguiente"), sorteo = $("#fifa-sorteo");
  if (!estado || !Fifa.rondas.length) return;
  const enMarcha = !!Fifa.anim;
  btn.disabled = enMarcha;
  sorteo.disabled = enMarcha;

  if (Fifa.campeon) {
    estado.innerHTML = `🏆 CAMPEÓN DEL MUNDO: <strong>${Fifa.campeon.nombre.toUpperCase()}</strong> — 31 partidos simulados`;
    btn.textContent = "🎲 NUEVO TORNEO";
  } else if (enMarcha) {
    estado.textContent = `SIMULANDO ${RONDAS_FIFA[Fifa.ronda].nombre}…`;
    btn.textContent = "⏳ JUGANDO…";
  } else {
    const R = RONDAS_FIFA[Fifa.ronda], fila = Fifa.rondas[Fifa.ronda];
    const vistos = fila.filter(p => p.res).length;
    estado.textContent = `${R.nombre} · ${fila.length} partido${fila.length > 1 ? "s" : ""}` +
      (vistos ? ` · ${vistos} ya visto${vistos > 1 ? "s" : ""} en vivo` : "");
    btn.textContent = Fifa.ronda === 4 ? "▶ JUGAR LA FINAL" : `▶ SIMULAR ${R.etiqueta.toUpperCase()}`;
  }
}

/* ── simulación animada de una ronda completa ─────────────────────── */
function simularRondaFifa() {
  if (Fifa.anim || Fifa.campeon || Fifa.ronda > 4) return;
  const fila = Fifa.rondas[Fifa.ronda];
  if (fila.some(p => !p.equipos[0] || !p.equipos[1])) return;

  const ahora = performance.now();
  const paso = Fifa.ronda === 0 ? 210 : Fifa.ronda === 4 ? 0 : 340;
  const arranque = Fifa.ronda === 4 ? 700 : 300; // la final se hace esperar
  fila.forEach((p, i) => {
    resolverPartidoFifa(p);
    p.t0 = ahora + arranque + i * paso;
    p.avanzado = false; p.sono = false;
  });
  Fifa.anim = { fin: ahora + arranque + (fila.length - 1) * paso + FIFA_T.TOTAL + 260 };

  Sonido.asegurar();
  Sonido.sfx.silbato();
  Sonido.iniciarMusica();
  actualizarBarraFifa();
}

function actualizarFifa(dt, ahora) {
  pasoFuegos(Fifa.fuegos, dt); // fuegos artificiales del campeón
  // confeti del campeón
  for (const c of Fifa.confeti) {
    c.y += c.vy * dt / 1000;
    c.x += c.vx * dt / 1000;
    c.r += dt * 0.006;
    if (c.y > FIFA.H + 12) { c.y = -12; c.x = Math.random() * FIFA.W; }
  }

  if (!Fifa.anim) return;
  const fila = Fifa.rondas[Fifa.ronda];
  for (const p of fila) {
    const t = ahora - p.t0;
    if (t < 0) continue;
    // sonido del choque en el momento de revelar el marcador
    if (!p.sono && t >= FIFA_T.REVELA) {
      p.sono = true;
      if (!p.visto) (Fifa.ronda === 0 ? Sonido.sfx.bloqueo : Sonido.sfx.golpe)();
    }
    // el ganador llega a la ronda siguiente: la casilla se puebla con un pop
    if (!p.avanzado && t >= FIFA_T.LINEA_INI + FIFA_T.LINEA_DUR) {
      p.avanzado = true;
      const d = destinoFifa(p);
      if (d) {
        d.partido.equipos[d.k] = p.res.ganador;
        d.partido.tPop[d.k] = ahora;
        Sonido.sfx.tick();
      }
    }
  }

  if (ahora < Fifa.anim.fin) return;

  // ronda terminada
  Fifa.anim = null;
  if (Fifa.ronda === 4) {
    coronarCampeonFifa(fila[0]);
  } else {
    Fifa.ronda++;
    Sonido.sfx.campana();
    Sonido.sfx.publico();
  }
  actualizarBarraFifa();
}

function coronarCampeonFifa(partidoFinal) {
  Fifa.campeon = partidoFinal.res.ganador;
  Fifa.ronda = 5;
  Fifa.confeti = [];
  for (let i = 0; i < 150; i++) {
    Fifa.confeti.push({
      x: Math.random() * FIFA.W, y: -Math.random() * FIFA.H,
      vy: 45 + Math.random() * 110, vx: (Math.random() - 0.5) * 34,
      r: Math.random() * 6, tam: 3 + Math.random() * 4,
      c: azar(["#ffd400", "#ff2e63", "#21e6c1", "#ffffff", "#ff9a3c"]),
    });
  }
  // ★ campeón del Mundial: fanfarria con timbales, platillo, metales y fuegos artificiales pixel
  const v = Fifa.campeon.visual || {};
  Fifa.fuegos = crearFuegos(FIFA.W, FIFA.H * 0.6, [v.color1 || "#ffd400", v.color2 || "#ffffff", "#ffd400", "#ff2e63", "#29d3ff"], 3, 7000);
  Fifa.fuegos.prox = 1400; // los primeros estallan con el platillo de la fanfarria
  Fifa.destello = performance.now();
  Sonido.detenerMusica(true);
  Sonido.sfx.campeonMundial();
  avisoToast(`🏆 ¡${Fifa.campeon.nombre.toUpperCase()} CAMPEÓN DEL MUNDO!`, 4600);
}

/* ── dibujo del cuadro ────────────────────────────────────────────── */
function estadoCruceFifa(p, ahora) {
  const t = p.t0 == null ? null : ahora - p.t0;
  const jugadoYa = !!p.res && (p.visto || p.r < Fifa.ronda || Fifa.campeon != null);
  const revelado = jugadoYa || (t != null && t >= FIFA_T.REVELA);
  return {
    revelado,
    choque: t != null && t >= 0 && t < FIFA_T.REVELA ? 1 - t / FIFA_T.REVELA : 0,
    caida: jugadoYa && t == null ? 1 : (t == null ? 0 : clamp((t - FIFA_T.REVELA) / FIFA_T.CAIDA, 0, 1)),
    avance: jugadoYa && t == null ? 1 : (t == null ? 0 : clamp((t - FIFA_T.LINEA_INI) / FIFA_T.LINEA_DUR, 0, 1)),
  };
}

function dibujarFifa(ahora) {
  const cv = $("#lienzo-fifa");
  if (!cv) return;
  const ctx = cv.getContext("2d");
  const { W, H } = FIFA;

  ctx.imageSmoothingEnabled = false;
  const cielo = ctx.createLinearGradient(0, 0, 0, H);
  cielo.addColorStop(0, "#131333"); cielo.addColorStop(1, "#07070f");
  ctx.fillStyle = cielo; ctx.fillRect(0, 0, W, H);
  // resplandor del césped al centro (degradado, para que no se note el borde)
  const foco = ctx.createRadialGradient(W / 2, 300, 40, W / 2, 300, 330);
  foco.addColorStop(0, "rgba(255,212,0,0.07)");
  foco.addColorStop(1, "rgba(255,212,0,0)");
  ctx.fillStyle = foco; ctx.fillRect(0, 0, W, H);
  if (!Fifa.rondas.length) return;
  // campeón del Mundial: rayos dorados y fuegos artificiales detrás del cuadro
  if (Fifa.campeon) { dibujarRayos(ctx, W / 2, 435, 300, ahora, 16, 0.5); dibujarFuegos(ctx, Fifa.fuegos); }

  // etiquetas de cada columna (la ronda en juego, encendida)
  ctx.textAlign = "center"; ctx.font = "900 12px Consolas, monospace";
  for (let r = 0; r < 4; r++) {
    const act = r === Fifa.ronda;
    ctx.fillStyle = act ? "#ffd400" : "#4a4a75";
    for (const lado of [0, 1]) {
      const x = (lado === 0 ? FIFA.MARGEN + r * FIFA.COL
                            : W - FIFA.MARGEN - FIFA.BOX_W - r * FIFA.COL) + FIFA.BOX_W / 2;
      ctx.fillText(RONDAS_FIFA[r].etiqueta.toUpperCase(), x, 42);
      if (act) ctx.fillRect(x - 28, 48, 56, 2);
    }
  }
  ctx.fillStyle = Fifa.ronda === 4 ? "#ffd400" : "#4a4a75";
  ctx.fillText("FINAL", W / 2, 42);
  if (Fifa.ronda === 4) ctx.fillRect(W / 2 - 28, 48, 56, 2);

  // esqueleto del bracket
  ctx.strokeStyle = "#22224a"; ctx.lineWidth = 2;
  for (let r = 0; r < 4; r++) for (const p of Fifa.rondas[r]) {
    const mx = codoFifa(p);
    const d = destinoFifa(p), cd = d.partido.cajas[d.k];
    const y0 = p.cajas[0].y + FIFA.BOX_H / 2, y1 = p.cajas[1].y + FIFA.BOX_H / 2;
    const bordeSal = (c) => p.lado === 0 ? c.x + c.w : c.x;
    const yd = cd.y + FIFA.BOX_H / 2, xd = p.lado === 0 ? cd.x : cd.x + cd.w;
    ctx.beginPath();
    ctx.moveTo(bordeSal(p.cajas[0]), y0); ctx.lineTo(mx, y0);
    ctx.moveTo(bordeSal(p.cajas[1]), y1); ctx.lineTo(mx, y1);
    ctx.moveTo(mx, y0); ctx.lineTo(mx, y1);
    ctx.moveTo(mx, (y0 + y1) / 2); ctx.lineTo(mx, yd); ctx.lineTo(xd, yd);
    ctx.stroke();
  }

  // copa decorativa al centro (dorada de verdad cuando ya hay campeón)
  dibujarCopaFifa(ctx, W / 2, 168, 1.9, Fifa.campeon ? 1 : 0.28, ahora);

  // caminos dorados de los que van pasando + cajas
  for (let r = 0; r < 5; r++) {
    for (const p of Fifa.rondas[r]) {
      const est = estadoCruceFifa(p, ahora);
      if (est.revelado && r < 4 && est.avance > 0) {
        dibujarRutaFifa(ctx, rutaGanadorFifa(p), est.avance, "#ffd400", 3);
      }
      dibujarCruceFifa(ctx, p, est, ahora);
    }
  }

  // destello blanco con el platillo de la fanfarria del campeón (a los 1,35 s)
  if (Fifa.campeon) {
    const td = ahora - (Fifa.destello || 0);
    const a = td < 1350 || td > 1700 ? 0 : 0.7 * (1 - (td - 1350) / 350);
    if (a > 0) { ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(0, 0, FIFA.W, FIFA.H); }
  }
  // marquesina del campeón
  if (Fifa.campeon) dibujarCampeonFifa(ctx, ahora);

  // confeti por encima de todo
  for (const c of Fifa.confeti) {
    ctx.save();
    ctx.translate(c.x, c.y); ctx.rotate(c.r);
    ctx.fillStyle = c.c; ctx.fillRect(-c.tam / 2, -c.tam / 2, c.tam, c.tam * 1.6);
    ctx.restore();
  }

  // ficha del cruce bajo el mouse
  if (Fifa.hover) dibujarFichaFifa(ctx, Fifa.hover, ahora);
}

function rutaGanadorFifa(p) {
  const d = destinoFifa(p);
  if (!d || !p.res) return null;
  const c = p.cajas[p.res.ganadorIdx], cd = d.partido.cajas[d.k];
  const y0 = c.y + FIFA.BOX_H / 2, yd = cd.y + FIFA.BOX_H / 2;
  const mx = codoFifa(p);
  return [
    { x: p.lado === 0 ? c.x + c.w : c.x, y: y0 },
    { x: mx, y: y0 },
    { x: mx, y: yd },
    { x: p.lado === 0 ? cd.x : cd.x + cd.w, y: yd },
  ];
}

// dibuja una polilínea hasta la fracción `prog` de su longitud
function dibujarRutaFifa(ctx, pts, prog, color, ancho) {
  if (!pts) return;
  const largos = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
    largos.push(l); total += l;
  }
  let restante = total * clamp(prog, 0, 1);
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = ancho;
  ctx.shadowColor = color; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length && restante > 0; i++) {
    const l = largos[i - 1] || 0.001;
    const f = Math.min(1, restante / l);
    ctx.lineTo(lerp(pts[i - 1].x, pts[i].x, f), lerp(pts[i - 1].y, pts[i].y, f));
    restante -= l;
  }
  ctx.stroke();
  ctx.restore();
}

function dibujarCruceFifa(ctx, p, est, ahora) {
  const esHover = Fifa.hover === p;
  const res = p.res;
  for (const k of [0, 1]) {
    const eq = p.equipos[k];
    const gana = est.revelado && res && res.ganadorIdx === k;
    const pierde = est.revelado && res && res.ganadorIdx !== k;
    const pop = clamp((ahora - (p.tPop[k] || 0)) / 260, 0, 1);
    const o = {
      fondo: gana ? "#2b2400" : pierde ? "#2a0f18" : "#14142b",
      borde: gana ? "#ffd400" : pierde ? "#5e2030"
            : esHover ? "#21e6c1" : (p.r === Fifa.ronda && eq ? "#ff2e63" : "#33335c"),
      texto: gana ? "#ffd400" : pierde ? "#8a6a76" : "#e8e8f0",
      glow: gana || esHover,
      alpha: (pierde ? 1 - 0.55 * est.caida : 1) * (p.tPop[k] ? pop : 1),
      // el eliminado se hunde apenas 5 px: más lo haría chocar con la caja vecina
      dy: pierde ? easeOutCubic(est.caida) * 5 : 0,
      rot: pierde ? easeOutCubic(est.caida) * (k ? 0.09 : -0.09) : 0,
      pop: p.tPop[k] ? pop : 1,
      temblor: est.choque > 0 ? est.choque * 4 : 0,
      tachado: pierde && est.caida > 0.4,
      nombreLargo: p.r === 4,
    };
    if (est.revelado && res) {
      o.goles = k === 0 ? res.golesA : res.golesB;
      if (res.huboPenales) o.pen = res.marcadorPenales[k];
    }
    dibujarCajaFifa(ctx, p.cajas[k], eq, o);
  }
  // chispazo del choque justo antes de revelar
  if (est.choque > 0.02 && p.equipos[0] && p.equipos[1]) {
    const cx = p.cajas[0].x + p.cajas[0].w / 2;
    const cy = (p.cajas[0].y + p.cajas[1].y) / 2 + FIFA.BOX_H / 2;
    ctx.save();
    ctx.globalAlpha = est.choque;
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
    const r = 10 + (1 - est.choque) * 22;
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + ahora * 0.004;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r * 0.4, cy + Math.sin(ang) * r * 0.4);
      ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function dibujarCajaFifa(ctx, caja, eq, o) {
  const h = FIFA.BOX_H, w = caja.w;
  let x = caja.x, y = caja.y + (o.dy || 0);
  ctx.save();
  ctx.globalAlpha = clamp(o.alpha == null ? 1 : o.alpha, 0, 1);
  if (o.temblor) x += (Math.random() - 0.5) * o.temblor;
  if (o.rot || (o.pop != null && o.pop < 1)) {
    const s = o.pop != null && o.pop < 1 ? 1 + 0.4 * (1 - o.pop) : 1;
    ctx.translate(x + w / 2, y + h / 2);
    if (o.rot) ctx.rotate(o.rot);
    ctx.scale(s, s);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }

  ctx.fillStyle = "#000"; ctx.fillRect(x + 3, y + 3, w, h);
  ctx.fillStyle = o.fondo || "#14142b"; ctx.fillRect(x, y, w, h);
  if (o.glow) { ctx.shadowColor = o.borde; ctx.shadowBlur = 12; }
  ctx.strokeStyle = o.borde || "#33335c"; ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.shadowBlur = 0;

  if (!eq) {
    ctx.fillStyle = "#2f2f55"; ctx.font = "900 11px Consolas, monospace"; ctx.textAlign = "center";
    ctx.fillText("· · ·", x + w / 2, y + h / 2 + 4);
    ctx.restore();
    return;
  }

  // caja de 26 px de alto: la bandera 48×32 del diseño a media resolución (1 de cada 2 píxeles)
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(Sprites.mitad(getBandera(eq)), x + 5, y + 5, 24, eq.tipo === "club" ? 24 : 16);
  ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.strokeRect(x + 4.5, y + 4.5, 25, 17);

  ctx.fillStyle = o.texto || "#e8e8f0"; ctx.textAlign = "left";
  ctx.font = "900 13px Consolas, monospace";
  const etiqueta = o.nombreLargo ? eq.nombre.toUpperCase().slice(0, 11) : eq.code;
  ctx.fillText(etiqueta, x + 32, y + 18);

  if (o.goles != null) {
    ctx.textAlign = "right";
    ctx.font = "900 13px Consolas, monospace";
    ctx.fillText(String(o.goles), x + w - 8, y + 18);
    if (o.pen != null) {
      ctx.font = "900 9px Consolas, monospace";
      ctx.fillText(`(${o.pen})`, x + w - 22, y + 18);
    }
  }
  if (o.tachado) {
    ctx.strokeStyle = "#ff5a6a"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x + 31, y + h / 2 + 2); ctx.lineTo(x + w - 30, y + h / 2 + 2); ctx.stroke();
  }
  ctx.restore();
}

// copa pixel dibujada por código (nada de imágenes externas)
function dibujarCopaFifa(ctx, cx, cy, esc, alfa, ahora) {
  ctx.save();
  ctx.globalAlpha = alfa;
  ctx.translate(cx, cy + (alfa > 0.5 ? Math.sin(ahora * 0.003) * 3 : 0));
  ctx.scale(esc, esc);
  ctx.fillStyle = "#ffd400"; ctx.strokeStyle = "#ffd400";
  if (alfa > 0.5) { ctx.shadowColor = "#ffd400"; ctx.shadowBlur = 18; }
  ctx.beginPath();
  ctx.moveTo(-11, -15); ctx.lineTo(11, -15); ctx.lineTo(6, 3); ctx.lineTo(-6, 3);
  ctx.closePath(); ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(-13, -10, 5.5, Math.PI * 0.5, Math.PI * 1.5, true); ctx.stroke();
  ctx.beginPath(); ctx.arc(13, -10, 5.5, Math.PI * 1.5, Math.PI * 0.5, true); ctx.stroke();
  ctx.fillRect(-2.5, 3, 5, 6);
  ctx.fillRect(-9, 9, 18, 4);
  ctx.restore();
}

function dibujarCampeonFifa(ctx, ahora) {
  const eq = Fifa.campeon;
  // ancho ajustado para no rozar las cajas de semifinales (x 358..462 y 718..822)
  const x = FIFA.W / 2 - 124, y = 392, w = 248, h = 86;
  ctx.save();
  ctx.fillStyle = "#000"; ctx.fillRect(x + 4, y + 4, w, h);
  ctx.fillStyle = "#2b2400"; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#ffd400"; ctx.lineWidth = 3;
  ctx.shadowColor = "#ffd400"; ctx.shadowBlur = 16 + Math.sin(ahora * 0.004) * 8;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  ctx.shadowBlur = 0;
  ctx.textAlign = "center"; ctx.fillStyle = "#ffd400";
  ctx.font = "900 13px Consolas, monospace";
  ctx.fillText("★ CAMPEÓN DEL MUNDO ★", x + w / 2, y + 22);
  const r = dibujarInsigniaCaja(ctx, eq, x + w / 2 - 24, y + 30, 48, 32);
  ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = "#fff"; ctx.font = "900 16px Consolas, monospace";
  ctx.fillText(eq.nombre.toUpperCase(), x + w / 2, y + 78);
  ctx.restore();
}

// ficha flotante del cruce bajo el mouse (nombres completos + qué pasó)
function dibujarFichaFifa(ctx, p, ahora) {
  const [a, b] = p.equipos;
  if (!a || !b) return;
  const est = estadoCruceFifa(p, ahora);
  const lineas = [`${a.nombre.toUpperCase()}  vs  ${b.nombre.toUpperCase()}`];
  if (est.revelado && p.res) {
    const r = p.res;
    lineas.push(`${r.marcador}${r.huboPenales ? ` · penales ${r.marcadorPenales[0]}-${r.marcadorPenales[1]}` : ""}` +
      `${r.huboProrroga ? " · prórroga" : ""} → ${r.ganador.nombre}`);
    lineas.push("CLIC: VER EL RESUMEN DEL PARTIDO");
  } else if (p.r === Fifa.ronda && !Fifa.anim) {
    lineas.push(RONDAS_FIFA[p.r].nombre);
    lineas.push("CLIC: JUGAR ESTE PARTIDO EN VIVO");
  } else {
    lineas.push(RONDAS_FIFA[p.r].nombre + " — aún por jugarse");
  }

  ctx.save();
  ctx.font = "900 11px Consolas, monospace";
  const ancho = Math.max(...lineas.map(l => ctx.measureText(l).width)) + 22;
  const alto = 16 * lineas.length + 14;
  let x = clamp(p.cajas[0].x + p.cajas[0].w / 2 - ancho / 2, 6, FIFA.W - ancho - 6);
  let y = p.cajas[0].y - alto - 10;
  if (y < 56) y = p.cajas[1].y + FIFA.BOX_H + 12;
  ctx.fillStyle = "#000"; ctx.fillRect(x + 3, y + 3, ancho, alto);
  ctx.fillStyle = "#14142b"; ctx.fillRect(x, y, ancho, alto);
  ctx.strokeStyle = "#21e6c1"; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, ancho - 2, alto - 2);
  ctx.textAlign = "center";
  lineas.forEach((l, i) => {
    ctx.fillStyle = i === 0 ? "#fff" : i === lineas.length - 1 ? "#21e6c1" : "#ffd400";
    ctx.font = i === 0 ? "900 12px Consolas, monospace" : "900 10px Consolas, monospace";
    ctx.fillText(l, x + ancho / 2, y + 20 + i * 16);
  });
  ctx.restore();
}

/* ── mouse: hover y clic sobre un cruce ───────────────────────────── */
function cruceEnPunto(mx, my) {
  for (let r = 0; r < Fifa.rondas.length; r++) {
    for (const p of Fifa.rondas[r]) {
      for (const c of p.cajas) {
        if (mx >= c.x - 2 && mx <= c.x + c.w + 2 && my >= c.y - 2 && my <= c.y + FIFA.BOX_H + 2) return p;
      }
    }
  }
  return null;
}

function coordsFifa(e) {
  const cv = $("#lienzo-fifa"), r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (FIFA.W / r.width), y: (e.clientY - r.top) * (FIFA.H / r.height) };
}

/* ── panel de un partido: en vivo o resumen ───────────────────────── */
function abrirPartidoFifa(p) {
  if (!p) return;
  if (!p.equipos[0] || !p.equipos[1]) { avisoToast("⏳ ESE CRUCE TODAVÍA NO TIENE RIVALES"); return; }
  if (Fifa.anim) return;
  Sonido.asegurar();

  const yaJugado = !!p.res && (p.visto || p.r < Fifa.ronda || !!Fifa.campeon);
  resolverPartidoFifa(p); // si aún no se jugó, el motor lo decide ahora y el cuadro lo respeta
  Fifa.panel = p;

  const [a, b] = p.equipos;
  $("#partido-ronda").textContent = `${RONDAS_FIFA[p.r].nombre} · ` +
    (p.r === 4 ? "EL PARTIDO POR EL TÍTULO" : `CRUCE ${p.m + 1} — ${p.lado === 0 ? "LLAVE IZQUIERDA" : "LLAVE DERECHA"}`);

  const cont = $("#partido-marcador");
  cont.innerHTML =
    `<div class="pt-eq"><canvas class="pixelado" data-code="${a.code}"></canvas><span>${a.nombre}</span></div>` +
    `<div class="pt-goles"><span id="pt-ga">0</span><em>-</em><span id="pt-gb">0</span></div>` +
    `<div class="pt-eq"><canvas class="pixelado" data-code="${b.code}"></canvas><span>${b.nombre}</span></div>`;
  const porCode = { [a.code]: a, [b.code]: b };
  cont.querySelectorAll("canvas").forEach(cv => pintarBanderaEn(cv, porCode[cv.dataset.code]));

  $("#partido-eventos").innerHTML = "";
  $("#partido-pie").innerHTML = "";
  $("#partido-reloj").textContent = "0'";
  $("#partido-cerrar").textContent = "VOLVER AL CUADRO";
  $("#panel-partido").classList.add("activa");

  if (yaJugado) mostrarResumenPartido(p, false);
  else correrPartidoEnVivo(p);
}

function correrPartidoEnVivo(p) {
  const res = p.res, fin = res.huboProrroga ? 120 : 90;
  const goles = [0, 0];
  let min = 0, i = 0, avisoProrroga = false;
  $("#partido-saltar").style.display = "";
  clearInterval(Fifa.reloj);
  Sonido.sfx.silbato();

  Fifa.reloj = setInterval(() => {
    min = Math.min(fin, min + 1.7);
    $("#partido-reloj").textContent = `${Math.floor(min)}'`;
    while (i < res.eventos.length && res.eventos[i].minuto <= min) {
      const ev = res.eventos[i++], lado = ev.lado === "home" ? 0 : 1;
      goles[lado]++;
      $(lado === 0 ? "#pt-ga" : "#pt-gb").textContent = goles[lado];
      anotarEventoPartido(`⚽ ${ev.minuto}'  ${p.equipos[lado].nombre.toUpperCase()}`, lado === 1 ? "der" : "");
      Sonido.sfx.gol();
    }
    if (!avisoProrroga && res.huboProrroga && min >= 90) {
      avisoProrroga = true;
      anotarEventoPartido("⏱ PRÓRROGA", "pt-aviso");
      Sonido.sfx.prorroga();
    }
    if (min >= fin) { clearInterval(Fifa.reloj); Fifa.reloj = null; mostrarResumenPartido(p, true); }
  }, 34);
}

function anotarEventoPartido(texto, clase) {
  const cont = $("#partido-eventos");
  const li = document.createElement("div");
  li.className = "pt-evento" + (clase ? " " + clase : "");
  li.textContent = texto;
  cont.appendChild(li);
  cont.scrollTop = cont.scrollHeight;
}

function mostrarResumenPartido(p, conSonido) {
  const res = p.res;
  p.visto = true;
  clearInterval(Fifa.reloj); Fifa.reloj = null;

  $("#pt-ga").textContent = res.golesA;
  $("#pt-gb").textContent = res.golesB;
  $("#partido-reloj").textContent = res.huboProrroga ? "120'" : "90'";
  $("#partido-saltar").style.display = "none";

  const cont = $("#partido-eventos");
  cont.innerHTML = res.eventos.length
    ? res.eventos.map(ev => {
        const lado = ev.lado === "home" ? 0 : 1;
        return `<div class="pt-evento${lado ? " der" : ""}">⚽ ${ev.minuto}'  ${p.equipos[lado].nombre.toUpperCase()}</div>`;
      }).join("")
    : `<div class="pt-evento pt-vacio">— 0-0 en el campo —</div>`;
  cont.scrollTop = cont.scrollHeight;

  const notas = [];
  if (res.huboProrroga) notas.push("se fue a prórroga");
  if (res.huboPenales) notas.push(`penales ${res.marcadorPenales[0]}-${res.marcadorPenales[1]}`);
  // el Modo Torneo trae su propia nota (p.notaPasa) y admite empates (liga, grupos, ida)
  const pasa = p.notaPasa !== undefined ? p.notaPasa
    : `✔ ${p.r === 4 ? "¡SE CORONA CAMPEÓN DEL MUNDO!" : "AVANZA A " + RONDAS_FIFA[p.r + 1].nombre}`;
  $("#partido-pie").innerHTML =
    (res.ganadorIdx == null ? `<strong>EMPATE</strong> ${res.marcador}`
      : `<strong>${res.ganador.nombre.toUpperCase()}</strong> gana ${res.marcador}`) +
    (notas.length ? ` · ${notas.join(" · ")}` : "") +
    (pasa ? `<br><span class="pt-pasa">${pasa}</span>` : "");

  if (conSonido) { Sonido.sfx.silbato(); Sonido.sfx.caramelo(); }
  if (!p.torneo) actualizarBarraFifa();
}

function cerrarPanelPartido() {
  clearInterval(Fifa.reloj); Fifa.reloj = null;
  Fifa.panel = null;
  const panel = $("#panel-partido");
  if (panel) panel.classList.remove("activa");
}

/* ════════════════════════════════════════════════════════════════════
   ARRANQUE — fetch del JSON + enlaces de eventos
   ════════════════════════════════════════════════════════════════════ */
let SERVIDOR_GUARDA = false; // el servidor de la feria puede guardar cromos en disco

async function leerArchivo(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo leer ${url} (HTTP ${r.status})`);
  return r;
}

// Confederación (datos/mundial2026.json) → clave de ARENAS
const CONF_ARENA = { UEFA: "UEFA", CONMEBOL: "CONMEBOL", CONCACAF: "Concacaf", CAF: "CAF", AFC: "AFC", OFC: "OFC" };

// Equipos del juego desde datos/ucl2026.json (36 clubes) o datos/mundial2026.json (48 selecciones),
// generados con herramientas/generar_datos.mjs desde los params de Motor2.
// gfEsperados/gcEsperados = λ de goles a favor/en contra contra un rival promedio (campos "ataque" y
// "defensa" del JSON; aquí no se llaman así porque Motor2 leería un objeto con esos campos como
// parámetros explícitos). forma = últimos 5 resultados a 90' (V/E/D).
function construirEquipos(d, tipo) {
  return d.equipos.map((e) => ({
    id: e.id, tipo, nombre: e.nombre, corto: e.corto, code: e.codigo, pais: e.pais ?? null,
    confederacion: tipo === "club" ? "UEFA" : (CONF_ARENA[e.confederacion] ?? "UEFA"),
    grupo: e.grupo ?? null, bombo: e.bombo ?? null, anfitrion: !!e.anfitrion,
    colorPrimario: e.colores[0], colorSecundario: e.colores[1],
    elo: e.elo, gfEsperados: e.ataque, gcEsperados: e.defensa, forma: e.forma ?? "",
    visual: e.visual ?? null, // parámetros del kit (escudo, camiseta, short, medias): sprites.js
  }));
}
let DATOS = { champions: null, mundial: null };

async function init() {
  // Motor2 (ES module) desde la copia fijada motor2/ (import dinámico: app.js sigue siendo un script clásico)
  Motor2 = await import("./motor2/index.js");
  const respuesta = await leerArchivo("selecciones_mundial2026.json");
  SERVIDOR_GUARDA = respuesta.headers.has("x-servidor-feria");
  const data = await respuesta.json();
  const [pUcl, calUcl, pMundial, dUcl, dMundial] = await Promise.all(
    ["motor2/datos/params_ucl.json", "motor2/datos/calendario_ucl.json", "motor2/datos/params_mundial.json",
     "datos/ucl2026.json", "datos/mundial2026.json"]
      .map(u => leerArchivo(u).then(r => r.json())));
  PARAMS.champions = pUcl; PARAMS.mundial = pMundial; CALENDARIO_UCL = calUcl;
  DATOS = { champions: dUcl, mundial: dMundial };
  EQUIPOS.champions = construirEquipos(dUcl, "club");
  EQUIPOS.mundial = construirEquipos(dMundial, "seleccion");
  const visExtra = dMundial.visual_extras || {};
  EXTRAS = (data.extras || []).map(e => ({ ...e, tipo: "seleccion", visual: visExtra[e.code] ?? null }));
  elegirCompeticion("mundial");

  // banderas y escudos decorativos del hero: a la izquierda 7 banderas del Mundial y a la
  // derecha 7 escudos de la Champions, cada grupo junto (sin intercalar)
  const cont = $("#hero-banderitas");
  const barajar = (arr, n) => [...arr].sort(() => Math.random() - 0.5).slice(0, n);
  for (const lista of [barajar(EQUIPOS.mundial, 7), barajar(EQUIPOS.champions, 7)]) {
    const grupo = document.createElement("div");
    grupo.className = "hero-grupo";
    for (const eq of lista) {
      const cv = document.createElement("canvas");
      cv.className = "pixelado";
      cv.title = eq.nombre;
      pintarBanderaEn(cv, eq);
      grupo.appendChild(cv);
    }
    cont.appendChild(grupo);
  }

  // cursor arcade de guante de boxeo
  instalarCursorGuante();

  // router (con cortinilla pixel entre pantallas)
  $$(".nav-btn").forEach(b => b.addEventListener("click", () => { Sonido.asegurar(); transicionPixel(() => irAPantalla(b.dataset.pantalla)); }));
  $("#btn-hero-jugar").addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); transicionPixel(() => irAPantalla("juego")); });
  $$("[data-ir-juego]").forEach(b => b.addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); transicionPixel(() => irAPantalla("juego")); }));

  // mute
  $("#btn-mute").addEventListener("click", (e) => {
    Sonido.asegurar();
    const m = Sonido.toggleMute();
    e.currentTarget.textContent = m ? "🔇" : "🔊";
    e.currentTarget.classList.toggle("muteado", m);
  });

  // pantalla completa (ideal para el stand de la feria)
  $("#btn-fullscreen").addEventListener("click", () => {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    const raiz = document.documentElement;
    const intento = raiz.requestFullscreen ? raiz.requestFullscreen() : Promise.reject(new Error("sin API"));
    Promise.resolve(intento).catch(() =>
      avisoToast("⛶ ESTE VISOR BLOQUEA LA PANTALLA COMPLETA — ABRE EL JUEGO EN CHROME (AHÍ TAMBIÉN SIRVE F11)", 4200));
  });
  document.addEventListener("fullscreenchange", () => {
    $("#btn-fullscreen").classList.toggle("activo", !!document.fullscreenElement);
  });

  // controles de teclado: ESPACIO/ENTER avanza, ←/→ predicen
  document.addEventListener("keydown", (e) => {
    if ($("#panel-iniciales").classList.contains("activa")) { manejarTeclaIniciales(e); return; }
    // modo FIFA: ESPACIO/ENTER simula la ronda, ESC cierra el partido abierto
    if ($("#pantalla-fifa").classList.contains("activa")) {
      const panelPartido = $("#panel-partido").classList.contains("activa");
      if (e.code === "Escape" && panelPartido) { e.preventDefault(); cerrarPanelPartido(); }
      else if ((e.code === "Space" || e.code === "Enter") && !panelPartido) { e.preventDefault(); $("#fifa-siguiente").click(); }
      return;
    }
    const enJuego = $("#pantalla-juego").classList.contains("activa");
    if (!enJuego) return;
    if (e.code === "Space" || e.code === "Enter") {
      if ($("#fase-resultado").classList.contains("activa")) { e.preventDefault(); $("#btn-continuar").click(); }
    } else if (e.code === "ArrowLeft" && Juego.fase === "prediccion") {
      e.preventDefault(); Sonido.asegurar(); elegirPrediccion(0);
    } else if (e.code === "ArrowRight" && Juego.fase === "prediccion") {
      e.preventDefault(); Sonido.asegurar(); elegirPrediccion(1);
    }
  });

  // código Konami (↑↑↓↓←→←→BA): modo gigante
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "KeyB", "KeyA"];
  let konamiPos = 0;
  document.addEventListener("keydown", (e) => {
    konamiPos = e.code === KONAMI[konamiPos] ? konamiPos + 1 : (e.code === KONAMI[0] ? 1 : 0);
    if (konamiPos === KONAMI.length) {
      konamiPos = 0;
      Juego.modoGigante = !Juego.modoGigante;
      Sonido.asegurar(); Sonido.sfx.caramelo();
      avisoToast(Juego.modoGigante ? "🕹 ¡MODO GIGANTE ACTIVADO!" : "🕹 modo gigante desactivado");
    }
  });

  $("#carta-a").addEventListener("click", () => elegirPrediccion(0));
  $("#carta-b").addEventListener("click", () => elegirPrediccion(1));
  $("#ruleta-a").addEventListener("click", () => elegirPrediccion(0));
  $("#ruleta-b").addEventListener("click", () => elegirPrediccion(1));

  // retirada voluntaria (asegurar el bote)
  $("#btn-retirarse").addEventListener("click", () => { Sonido.asegurar(); retirarse(); });

  // panel didáctico
  $("#btn-matematica").addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); mostrarMatematica(); });
  $("#btn-mate-cerrar").addEventListener("click", () => $("#panel-matematica").classList.remove("activa"));

  // perfiles de juego
  $("#btn-perfiles").addEventListener("click", () => { Sonido.asegurar(); Sonido.sfx.seleccion(); mostrarPerfiles(); });
  $("#perfiles-cerrar").addEventListener("click", () => $("#panel-perfiles").classList.remove("activa"));

  // apuesta de marcador exacto
  $$(".paso-gol").forEach(b => b.addEventListener("click", () => { Sonido.asegurar(); ajustarApuesta(+b.dataset.eq, +b.dataset.d); }));
  $("#apuesta-borrar").addEventListener("click", () => { Juego.apuestaExacta = [null, null]; actualizarApuestaExacta(); Sonido.sfx.bloqueo(); });

  // iniciales del top del día (las flechas se crean dinámicamente)
  $("#iniciales-slots").addEventListener("click", (e) => {
    const btn = e.target.closest(".inicial-flecha");
    if (!btn) return;
    Iniciales.slot = +btn.dataset.slot;
    Iniciales.letras[Iniciales.slot] = (Iniciales.letras[Iniciales.slot] + (+btn.dataset.d === 1 ? 1 : 25)) % 26;
    Sonido.sfx.tick();
    renderIniciales();
  });
  $("#iniciales-ok").addEventListener("click", () => { Sonido.asegurar(); confirmarIniciales(); });
  actualizarTablaCampeones();

  // cromo coleccionable
  $("#btn-cromo").addEventListener("click", () => { Sonido.asegurar(); descargarCromo(); });
  $("#cromo-cerrar").addEventListener("click", () => $("#panel-cromo").classList.remove("activa"));
  // copiar al portapapeles: funciona incluso donde las descargas están bloqueadas
  $("#cromo-copiar").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!_blobCromo) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": _blobCromo })]);
      Sonido.sfx.caramelo();
      btn.textContent = "✔ ¡COPIADA! PÉGALA DONDE QUIERAS";
    } catch {
      btn.textContent = "✖ ESTE NAVEGADOR NO LO PERMITE";
    }
    setTimeout(() => { btn.textContent = "📋 COPIAR IMAGEN"; }, 2800);
  });

  // ── modo FIFA: puerta secreta al pie de INICIO + cuadro del torneo ──
  $("#btn-modo-fifa").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    transicionPixel(entrarModoFifa);
  });
  $("#fifa-salir").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.bloqueo();
    transicionPixel(() => irAPantalla("inicio"));
  });
  $("#fifa-siguiente").addEventListener("click", () => {
    Sonido.asegurar();
    if (Fifa.campeon) { Sonido.sfx.seleccion(); nuevoTorneoFifa(); avisoToast("🎲 NUEVO SORTEO — 32 SELECCIONES AL CUADRO"); }
    else simularRondaFifa();
  });
  $("#fifa-sorteo").addEventListener("click", () => {
    Sonido.asegurar(); Sonido.sfx.seleccion();
    nuevoTorneoFifa();
    avisoToast("🎲 CUADRO SORTEADO DE NUEVO");
  });

  // hover y clic sobre los cruces del cuadro
  const lienzoFifa = $("#lienzo-fifa");
  lienzoFifa.addEventListener("mousemove", (e) => {
    const { x, y } = coordsFifa(e);
    const antes = Fifa.hover;
    Fifa.hover = cruceEnPunto(x, y);
    if (Fifa.hover && Fifa.hover !== antes) Sonido.sfx.tick();
  });
  lienzoFifa.addEventListener("mouseleave", () => { Fifa.hover = null; });
  lienzoFifa.addEventListener("click", (e) => {
    const { x, y } = coordsFifa(e);
    abrirPartidoFifa(cruceEnPunto(x, y));
  });

  // panel del partido individual
  $("#partido-saltar").addEventListener("click", () => {
    if (Fifa.panel) mostrarResumenPartido(Fifa.panel, true);
  });
  $("#partido-cerrar").addEventListener("click", () => { Sonido.sfx.bloqueo(); cerrarPanelPartido(); });

  // modo demo (attract mode): cualquier interacción lo corta y reinicia el reloj de inactividad
  document.addEventListener("pointerdown", (e) => {
    if (Demo.activo) { e.stopPropagation(); e.preventDefault(); salirDemo(); }
    programarDemo();
  }, true);
  document.addEventListener("keydown", () => { if (Demo.activo) salirDemo(); programarDemo(); }, true);
  programarDemo();

  actualizarMarcadorDia();
  actualizarHUD();
  iniciarArcade(); // arcade.js: escenario, INICIO, selección
  window.__mfListo = true; // señal para las pruebas automáticas (pruebas/probar_mf.mjs)
}

init().catch((e) => {
  console.error(e);
  avisoToast(`⚠ NO SE PUDO CARGAR MOTOR2: ${e.message}. ¿ABRISTE EL JUEGO CON UN SERVIDOR HTTP?`, 9000);
});

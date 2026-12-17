/* ════════════════════════════════════════════════════════════════════
   torneo.js — Mundial Fighter · MODO TORNEO (en construcción)
   ════════════════════════════════════════════════════════════════════ */
"use strict";

function abrirTorneo(comp, desde) {
  avisoToast(`🏗 MODO TORNEO (${COMPETICIONES[comp].corto}, ${desde.toUpperCase()}): EN CONSTRUCCIÓN`);
  setFase("start");
}

function torneoOcupadoParaDemo() { return false; }

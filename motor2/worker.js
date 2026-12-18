// worker.js — Web Worker del motor (docs/esquemas.md §5). En el navegador se crea como módulo:
//     const w = new Worker('motor/worker.js', { type: 'module' });
// En Node funciona como worker_threads (tests) y procesarMensaje() se puede llamar directo.
//
// Mensajes (el `id` del pedido vuelve en la respuesta; la web puede lanzar varios a la vez):
//   { tipo: 'simular', id, competicion: 'UCL' | 'Mundial', params, calendario, opciones: { n, semilla,
//     s, m, kSim, desde } }  → Montecarlo completo (torneoUCL/torneoMundial.simular; en el Mundial
//     calendario = torneo, por defecto params.torneo)
//   { tipo: 'montecarlo', id, competicion, instantanea, n = 2000, semilla, opciones }  → desde una
//     instancia paso a paso (montecarloDesde: P(campeón) en vivo y panel de equipo)
// Respuesta: { tipo: 'resultado', id, ...resultado (equipos, partidos, chequeos, avisos, pCampeon, …),
//   ms } con equipos en el formato de probabilidades_ucl.json (§4) o su análogo del Mundial.
// Error: { tipo: 'error', id, mensaje }.

import * as torneoUCL from './torneoUCL.js';
import * as torneoMundial from './torneoMundial.js';

const ahora = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

function modulo(competicion) {
  const c = String(competicion ?? 'UCL').toUpperCase();
  if (c === 'UCL') return torneoUCL;
  if (c === 'MUNDIAL') return torneoMundial;
  throw new Error(`Motor2: competición '${competicion}' desconocida (UCL o Mundial)`);
}

/** Atiende un mensaje y devuelve la respuesta (sin postMessage). Nunca lanza: los errores vuelven como mensaje. */
export function procesarMensaje(msg) {
  const id = msg?.id ?? null;
  const t0 = ahora();
  try {
    let r;
    if (msg?.tipo === 'simular') {
      r = modulo(msg.competicion).simular(msg.params, msg.calendario ?? null, msg.opciones ?? {});
    } else if (msg?.tipo === 'montecarlo') {
      const inst = msg.instantanea;
      if (!inst || !inst.estado) throw new Error('Motor2: falta la instantánea (instancia.instantanea())');
      r = modulo(msg.competicion ?? inst.tipo).montecarloDesde(inst, msg.n ?? 2000, msg.semilla, msg.opciones ?? {});
    } else {
      throw new Error(`Motor2: tipo de mensaje '${msg?.tipo}' desconocido (simular o montecarlo)`);
    }
    return { tipo: 'resultado', id, ...r, ms: ahora() - t0 };
  } catch (e) {
    return { tipo: 'error', id, mensaje: e?.message ?? String(e) };
  }
}

// Navegador: Web Worker de módulo.
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  globalThis.onmessage = (ev) => globalThis.postMessage(procesarMensaje(ev.data));
} else if (typeof process !== 'undefined' && process.versions?.node) {
  // Node: worker_threads (mismo protocolo; lo usan los tests).
  import('node:worker_threads').then(({ isMainThread, parentPort }) => {
    if (!isMainThread && parentPort) parentPort.on('message', (m) => parentPort.postMessage(procesarMensaje(m)));
  });
}

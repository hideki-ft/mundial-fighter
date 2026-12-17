// rng.js — Generador pseudoaleatorio con semilla (mulberry32), idéntico al del motor v1
// (legacy/motor_v1.js, crearRNG). Misma semilla → misma secuencia en navegador y en Node.
//
// Estado: un entero de 32 bits `a`. Cada llamada:
//     a ← a + 0x6D2B79F5 (mod 2^32)
//     t ← mezcla de bits de a (xorshift + multiplicaciones de 32 bits)
//     u = t / 2^32  ∈ [0, 1)
// Agregados de v2 (no cambian la secuencia): estado() para serializar y restaurarRNG(estado)
// para seguir la misma secuencia en otro lugar (p. ej. dentro de un Web Worker).

function _desdeEstado(estadoInicial) {
  let a = estadoInicial | 0;
  const rng = function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.randint = (min, max) => min + Math.floor(rng() * (max - min + 1)); // inclusivo, como v1
  rng.uniform = (min, max) => min + rng() * (max - min);
  rng.estado = () => a | 0;
  return rng;
}

/** RNG mulberry32 con semilla (igual que crearRNG de v1: la semilla 0 se trata como 1). */
export function crearRNG(semilla) {
  return _desdeEstado((semilla >>> 0) || 1);
}

/** Continúa la secuencia de un RNG a partir de rng.estado(). */
export function restaurarRNG(estado) {
  return _desdeEstado(estado);
}

/** Semilla "aleatoria" cuando el usuario no fija una (igual que v1). */
export function semillaAleatoria() {
  return (Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
}

/**
 * Semilla derivada k-ésima de una semilla base: (base + k · 2654435761) mod 2^32.
 * Es la misma regla que usa v1 en calcularCuotas para separar las corridas.
 */
export function derivarSemilla(base, k) {
  return ((base >>> 0) + Math.imul(k, 2654435761 | 0)) >>> 0;
}

/**
 * Normal estándar por Box-Muller con dos uniformes del RNG:
 *     z = sqrt(−2 ln u1) · cos(2π u2),  u1 ∈ (0, 1]
 * Se usa para los sorteos de parámetros θ^(s) (MODELO §7.5).
 */
export function normal(rng) {
  const u1 = 1 - rng(); // (0, 1]
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// Clima de cada zona da fase. Usado por luz.js, liquido.js, mundo.js e jogo.js. Cores em sRGB.
import * as THREE from 'three';
export const SOL_DIR = new THREE.Vector3(0.5, 0.62, -0.6).normalize(); // direção ATÉ o sol: à frente e à direita (contraluz)
const Z = [
  // s, neblina, densidade, céu alto, céu baixo, cor do sol, força do sol, luz de cima, luz de baixo, força ambiente
  { s: 0, neb: '#bfe6e4', den: 0.0105, alto: '#2f8fe0', baixo: '#ffe6b8', sol: '#ffe0a6', fs: 3.9, cima: '#c4e2ff', chao: '#8a9a4a', fa: 1.7 },
  { s: 84, neb: '#ffd6a4', den: 0.0115, alto: '#3a86cf', baixo: '#ffc988', sol: '#ffcf8a', fs: 3.4, cima: '#ffdcb4', chao: '#8a4e2a', fa: 1.1 },
  { s: 146, neb: '#f3bfae', den: 0.012, alto: '#4a6fc4', baixo: '#ffb48c', sol: '#ffc08a', fs: 3.0, cima: '#d8c4ff', chao: '#6a4a5a', fa: 1.1 },
  { s: 180, neb: '#7f8fd8', den: 0.017, alto: '#2b2f86', baixo: '#c98fe0', sol: '#ffb9d2', fs: 2.5, cima: '#a9bcff', chao: '#3a7f78', fa: 1.6 },
  { s: 208, neb: '#8e8fd0', den: 0.016, alto: '#34358c', baixo: '#e39ac4', sol: '#ffb7b0', fs: 2.3, cima: '#a9b4ff', chao: '#3a6a58', fa: 1.3 },
  { s: 236, neb: '#ffbe84', den: 0.0135, alto: '#3c6cb8', baixo: '#ffae66', sol: '#ffb868', fs: 3.6, cima: '#ffd9b0', chao: '#7c6a2c', fa: 1.05 },
  { s: 325, neb: '#ffb27a', den: 0.0135, alto: '#3f5fae', baixo: '#ff9d5c', sol: '#ffae62', fs: 3.6, cima: '#ffd0a8', chao: '#7a5a2c', fa: 1.05 },
  { s: 352, neb: '#ffe0a8', den: 0.009, alto: '#3d8fdc', baixo: '#ffe3a0', sol: '#ffdc98', fs: 3.7, cima: '#bfe0ff', chao: '#8a8a3c', fa: 1.2 },
];
const CORES = ['neb', 'alto', 'baixo', 'sol', 'cima', 'chao'], NUMS = ['den', 'fs', 'fa'];
for (const z of Z) for (const c of CORES) z[c] = new THREE.Color(z[c]);
export const clima = {}; // sempre o mesmo objeto, sem alocar no laço
for (const c of CORES) clima[c] = Z[0][c].clone();
for (const n of NUMS) clima[n] = Z[0][n];
export function atualizarClima(s) {
  let i = 0; while (i < Z.length - 2 && s > Z[i + 1].s) i++;
  const a = Z[i], b = Z[i + 1]; let t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))); t = t * t * (3 - 2 * t);
  for (const c of CORES) clima[c].lerpColors(a[c], b[c], t);
  for (const n of NUMS) clima[n] = a[n] + (b[n] - a[n]) * t;
  return clima;
}

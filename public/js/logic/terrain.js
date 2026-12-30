// Relevo do mapa: funcao pura terrainHeight(x, z) (altura do chao em metros). Sem Three.js, entao da para testar no Node.
// - morros: elevacoes suaves; barrancos: valas/ravinas; a ravina grande separa a area antiga da regiao nova (pontes).
// - Tudo que e construido (casas, estruturas, ruas, pista, galpoes) fica em area PLANA (mascara): altura 0.
import { FLAT_ZONES } from './regiao.js';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** perfil suave: 1 no centro, 0 na borda */
const bell = (d, r) => (d >= r ? 0 : 0.5 * (1 + Math.cos(Math.PI * d / r)));

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + t * dx, cz = az + t * dz;
  return Math.hypot(px - cx, pz - cz);
}

// morros (x, z, raio, altura)
export const HILLS = [
  [40, -48, 6, 2.8], [-18, -60, 6, 2.6], [18, -62, 5.5, 2.4], [-62, -64, 5.5, 2.8], [62, -30, 5.5, 2.2], [-38, -52, 5.5, 2.4],
  [-45, -190, 8, 3.0], [42, -178, 7, 2.5], [-42, -283, 9, 3.5], [44, -292, 8, 3.0],
];
// cristas / barrancos altos (segmento x0,z0,x1,z1, largura (raio), altura)
export const RIDGES = [
  [-63, -180, -63, -206, 8, 4.5],
  [65, -186, 65, -292, 9, 5.5],
  [-60, -300, 60, -300, 8, 4.0],
];
// valas (barrancos para baixo): x0,z0,x1,z1, raio, profundidade
export const TRENCHES = [
  [-40, -103.5, -12, -103.5, 3.2, 2.0],       // vala entre as fileiras de casas
];
// ravina grande (atravessa todo o mapa): pontes ligam os dois lados
export const RAVINE = { z0: -121, z1: -141, depth: 6 };

// ---------------------------------------------------------------- ruido procedural (determinista: igual em todos os aparelhos)
function hash2(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;           // 0..1
}
function vnoise(x, z) {                                     // ruido de valor suave, -1..1
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
function fbm(x, z, oct) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + i * 17.3, z * f - i * 9.1); n += a; a *= 0.5; f *= 2; }
  return s / n;
}
export const NOISE = { amp: 2.6, amp2: 0.55 };
/** morros (positivo) e vales (negativo) suaves: ondulacao grande (~55 m) + detalhe pequeno (~14 m) */
function noiseHeight(x, z) {
  return NOISE.amp * fbm(x * 0.018 + 31.7, z * 0.018 - 12.4, 3) + NOISE.amp2 * fbm(x * 0.07 - 5.2, z * 0.07 + 40.1, 2);
}
/** O ruido so vale longe de tudo que foi construido: a mascara (distancia aos colisores) e informada pelo cenario. */
let OCC = null;
export function setNoiseMask(fn) { OCC = fn; }
/** distancia (m) a cada caixa/circulo do cenario -> funcao (x,z) -> peso 0..1 (0 perto das construcoes, 1 em campo aberto) */
export function buildNoiseMask(colliders, x0 = -86, x1 = 86, z0 = -312, z1 = -17, cell = 1.5, near = 3.5, ramp = 9) {
  const nx = Math.ceil((x1 - x0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1;
  const D = new Float32Array(nx * nz).fill(1e4);
  for (const c of colliders) {
    if ((c.maxX - c.minX) > 60 || (c.maxZ - c.minZ) > 60) continue;        // muros do perimetro nao contam
    const i0 = Math.max(0, Math.floor((c.minX - x0) / cell)), i1 = Math.min(nx - 1, Math.ceil((c.maxX - x0) / cell));
    const j0 = Math.max(0, Math.floor((c.minZ - z0) / cell)), j1 = Math.min(nz - 1, Math.ceil((c.maxZ - z0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) D[j * nx + i] = 0;
  }
  const S2 = Math.SQRT2;                                                    // distancia aproximada em duas passadas
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; let d = D[k];
    if (i > 0) d = Math.min(d, D[k - 1] + 1);
    if (j > 0) { d = Math.min(d, D[k - nx] + 1); if (i > 0) d = Math.min(d, D[k - nx - 1] + S2); if (i < nx - 1) d = Math.min(d, D[k - nx + 1] + S2); }
    D[k] = d;
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    const k = j * nx + i; let d = D[k];
    if (i < nx - 1) d = Math.min(d, D[k + 1] + 1);
    if (j < nz - 1) { d = Math.min(d, D[k + nx] + 1); if (i < nx - 1) d = Math.min(d, D[k + nx + 1] + S2); if (i > 0) d = Math.min(d, D[k + nx - 1] + S2); }
    D[k] = d;
  }
  const at = (x, z) => { const i = Math.min(nx - 1, Math.max(0, Math.round((x - x0) / cell))), j = Math.min(nz - 1, Math.max(0, Math.round((z - z0) / cell))); return D[j * nx + i] * cell; };
  const fn = (x, z) => smooth((at(x, z) - near) / ramp);
  fn.dist = at;   // distancia (m) ate o colisor mais proximo (usada para escurecer cantinhos do chao)
  return fn;
}

function flatMask(x, z) {
  let m = 1;
  for (const f of FLAT_ZONES) {
    const dx = Math.max(f[0] - x, 0, x - f[2]);
    const dz = Math.max(f[1] - z, 0, z - f[3]);
    const d = Math.hypot(dx, dz);
    if (d < f[4]) m *= smooth(d / f[4]);
    if (m <= 0) return 0;
  }
  return m;
}

// ---------------------------------------------------------------- mundo aberto: fora da arena o terreno continua (colinas -> serras), mesma funcao para tudo
export const WORLD = { x0: -950, x1: 950, z0: -1115, z1: 785, cell: 10 };
const rectDist = (x, z, a, b, c, d) => Math.hypot(Math.max(a - x, 0, x - b), Math.max(c - z, 0, z - d));
function outerHeight(x, z) {
  const d = Math.min(rectDist(x, z, -86, 86, -312, -17), rectDist(x, z, -11, 11, -20, 17));     // distancia da arena / da sala de tiro
  const k = smooth(d / 50) * (1 - smooth((d - 300) / 200));                                      // 0 colado na arena, cheio ao longe, some nas bordas do mundo
  let h = 0;
  if (k > 0) h += Math.max(-2, fbm(x * 0.012 + 21.7, z * 0.012 - 4.2, 4) * 16 + 3) * k + noiseHeight(x, z) * k;
  h += mountainHeight(x, z);
  const rz = (z - RAVINE.z0) / (RAVINE.z1 - RAVINE.z0);                                          // a ravina continua para fora e vai secando
  if (rz > 0 && rz < 1 && Math.abs(x) < 260) h -= RAVINE.depth * 0.5 * (1 - Math.cos(2 * Math.PI * rz)) * (1 - smooth((Math.abs(x) - 100) / 140));
  return h;
}
export function terrainHeight(x, z) {
  if (x < -86 || x > 86 || z > -17 || z < -312) return outerHeight(x, z);
  let h = 0;
  for (const [cx, cz, r, hh] of HILLS) {
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) h += hh * bell(Math.hypot(dx, dz), r);
  }
  for (const [x0, z0, x1, z1, r, hh] of RIDGES) h += hh * bell(segDist(x, z, x0, z0, x1, z1), r);
  for (const [x0, z0, x1, z1, r, d] of TRENCHES) if (r > 0) h -= d * bell(segDist(x, z, x0, z0, x1, z1), r);
  if (OCC) {                                                  // ruido procedural so em campo aberto e some suavemente nas bordas do mapa
    const e = Math.min(x + 86, 86 - x, z + 312, -17 - z);
    h += noiseHeight(x, z) * OCC(x, z) * smooth(e / 16);
  }
  h *= flatMask(x, z);
  // ravina: sem mascara (as ruas terminam exatamente nas bordas e as pontes passam por cima)
  const rz = (z - RAVINE.z0) / (RAVINE.z1 - RAVINE.z0);
  if (rz > 0 && rz < 1) h -= RAVINE.depth * 0.5 * (1 - Math.cos(2 * Math.PI * rz));
  return h;
}

/** Malha do chao: posicoes, indices e cores "assadas" (luz fixa). Devolve typed arrays; sem Three.js. */
export function buildTerrainGrid(x0, x1, z0, z1, cell) {
  const nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const uv = new Float32Array((nx + 1) * (nz + 1) * 2);
  const col = new Float32Array((nx + 1) * (nz + 1) * 3);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz;
    H[j * (nx + 1) + i] = terrainHeight(x, z);
  }
  const L = [-0.35, 0.72, -0.6]; { const n = Math.hypot(...L); L[0] /= n; L[1] /= n; L[2] /= n; }
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i;
    const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz;
    const hL = H[j * (nx + 1) + Math.max(0, i - 1)], hR = H[j * (nx + 1) + Math.min(nx, i + 1)];
    const hD = H[Math.max(0, j - 1) * (nx + 1) + i], hU = H[Math.min(nz, j + 1) * (nx + 1) + i];
    const sx = (hR - hL) / (((Math.min(nx, i + 1) - Math.max(0, i - 1)) * (x1 - x0)) / nx);
    const sz = (hU - hD) / (((Math.min(nz, j + 1) - Math.max(0, j - 1)) * (z1 - z0)) / nz);
    const nl = Math.hypot(sx, 1, sz);
    const nxn = -sx / nl, nyn = 1 / nl, nzn = -sz / nl;
    const lam = Math.max(0, nxn * L[0] + nyn * L[1] + nzn * L[2]);
    const flat = L[1];                        // brilho do chao plano
    const shade = 1 + (lam - flat) * 1.5;     // encostas viradas ao sol clareiam, as de sombra escurecem
    const h = H[k];
    const tint = h < -0.4 ? 0.78 : 1 + Math.min(0.25, h * 0.04);   // fundo da ravina mais escuro, topos mais claros
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    uv[k * 2] = x / 10.5; uv[k * 2 + 1] = z / 10.5;
    const s = Math.max(0.45, shade * tint);
    col[k * 3] = s; col[k * 3 + 1] = s * 0.97; col[k * 3 + 2] = s * 0.94;
  }
  const idx = new Uint32Array(nx * nz * 6);
  let q = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + (nx + 1), d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  return { pos, uv, col, idx };
}

/**
 * Altura EXATA da malha desenhada (interpola os mesmos triangulos de buildTerrainGrid). O jogador, bots, itens e tiros
 * usam esta funcao, entao o chao nunca fica "afundado" ou "flutuando" em relacao ao que se ve.
 */
export function makeTerrainSurface(x0, x1, z0, z1, cell) {
  const nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) H[j * (nx + 1) + i] = terrainHeight(x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz);
  return (x, z) => {
    if (x <= x0 || x >= x1 || z <= z0 || z >= z1) return terrainHeight(x, z);
    const fx = (x - x0) / (x1 - x0) * nx, fz = (z - z0) / (z1 - z0) * nz;
    let i = Math.floor(fx), j = Math.floor(fz);
    if (i >= nx) i = nx - 1; if (j >= nz) j = nz - 1;
    const u = fx - i, v = fz - j;
    const a = H[j * (nx + 1) + i], b = H[j * (nx + 1) + i + 1], c = H[(j + 1) * (nx + 1) + i], d = H[(j + 1) * (nx + 1) + i + 1];
    return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
  };
}


// ---------------------------------------------------------------- montanhas ao fundo (so visual, fora da area jogavel)
export const MOUNTAIN = { cx: 0, cz: -165, r0: 195, r1: 900 };
/** altura da cordilheira em (x, z): cristas "ridged" com envelope: baixa perto do mapa, alta no meio do anel, desce na borda do chao */
export function mountainHeight(x, z) {
  const r = Math.hypot(x - MOUNTAIN.cx, z - MOUNTAIN.cz);
  const env = smooth((r - MOUNTAIN.r0) / 90) * (1 - smooth((r - 840) / 60));
  if (env <= 0) return 0;
  const big = 1 - Math.abs(fbm(x * 0.0065 + 3.3, z * 0.0065 - 8.1, 4));       // cristas
  const ang = Math.atan2(z - MOUNTAIN.cz, x - MOUNTAIN.cx);
  const gap = 0.55 + 0.45 * Math.sin(ang * 3 + 1.7) * Math.sin(ang * 5 - 0.6);   // algumas partes mais baixas (vales entre as serras)
  const base = Math.pow(big, 1.6) * 150 * (0.5 + 0.5 * gap) + 16 * fbm(x * 0.03, z * 0.03, 3);
  return Math.max(0, base) * env;
}


// ---------------------------------------------------------------- campos de densidade (0..1) para espalhar vegetacao: mesma funcao em todo aparelho
/** manchas de grama (sempre sobra um pouco de terra nua) */
export function grassField(x, z) { return 0.1 + 0.9 * smooth((fbm(x * 0.034 + 11.3, z * 0.034 - 7.7, 3) + 0.22) / 0.5); }
/** manchas onde nascem flores */
export function flowerField(x, z) { return smooth((fbm(x * 0.05 + 60.1, z * 0.05 - 20.4, 2) - 0.12) / 0.3); }
/** bosques: onde as arvores ficam mais juntas */
export function forestField(x, z) { return smooth((fbm(x * 0.021 - 40.2, z * 0.021 + 9.9, 3) + 0.05) / 0.5); }

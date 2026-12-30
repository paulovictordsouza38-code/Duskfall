// Acha as bacias do terreno (crateras, valas, vales fechados) onde a agua se acumula. Modulo puro (sem Three.js).
// "Priority flood": a agua sobe a partir das bordas do mapa; o que ficar abaixo do nivel de escoamento vira lago.
export function findBasins(height, o = {}) {
  const x0 = o.x0 ?? -84, x1 = o.x1 ?? 84, z0 = o.z0 ?? -312, z1 = o.z1 ?? -17, cell = o.cell ?? 1.5;
  const minDepth = o.minDepth ?? 0.5, minCells = o.minCells ?? 8, fillFrac = o.fillFrac ?? 0.6, maxBasins = o.maxBasins ?? 14;
  const skip = o.skip || (() => false);                       // (x,z) => true: ignora (ravina, ruas...)
  const nx = Math.round((x1 - x0) / cell) + 1, nz = Math.round((z1 - z0) / cell) + 1, N = nx * nz;
  const H = new Float32Array(N), F = new Float32Array(N).fill(Infinity), done = new Uint8Array(N);
  const X = (i) => x0 + i * cell, Z = (j) => z0 + j * cell;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = height(X(i), Z(j));
  // heap binaria por altura
  const heap = [];
  const push = (k) => { heap.push(k); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (F[heap[p]] <= F[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { const l = 2 * p + 1, r = l + 1; let m = p; if (l < heap.length && F[heap[l]] < F[heap[m]]) m = l; if (r < heap.length && F[heap[r]] < F[heap[m]]) m = r; if (m === p) break; [heap[p], heap[m]] = [heap[m], heap[p]]; p = m; } } return top; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) { const k = j * nx + i; F[k] = H[k]; done[k] = 1; push(k); }
  const dI = [1, -1, 0, 0], dJ = [0, 0, 1, -1];
  while (heap.length) {
    const k = pop(), i = k % nx, j = (k / nx) | 0;
    for (let d = 0; d < 4; d++) {
      const a = i + dI[d], b = j + dJ[d];
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const n = b * nx + a;
      if (done[n]) continue;
      done[n] = 1; F[n] = Math.max(H[n], F[k]); push(n);
    }
  }
  // componentes: celulas com agua acima do chao
  const seen = new Uint8Array(N), out = [];
  for (let s = 0; s < N; s++) {
    if (seen[s] || F[s] - H[s] < 0.08 || skip(X(s % nx), Z((s / nx) | 0))) continue;
    const comp = [], st = [s]; seen[s] = 1;
    let bottom = Infinity, fill = Infinity, bad = false;
    while (st.length) {
      const k = st.pop(), i = k % nx, j = (k / nx) | 0; comp.push(k);
      if (H[k] < bottom) bottom = H[k]; if (F[k] < fill) fill = F[k];
      if (skip(X(i), Z(j))) bad = true;
      for (let d = 0; d < 4; d++) {
        const a = i + dI[d], b = j + dJ[d];
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        const n = b * nx + a;
        if (!seen[n] && F[n] - H[n] >= 0.08) { seen[n] = 1; st.push(n); }
      }
    }
    if (bad || comp.length < minCells || fill - bottom < minDepth) continue;
    const level = bottom + (fill - bottom) * fillFrac;
    const cells = comp.filter((k) => H[k] < level).map((k) => [X(k % nx), Z((k / nx) | 0)]);
    if (cells.length >= 4) out.push({ level, bottom, fill, cells, cell });
  }
  out.sort((p, q) => q.cells.length - p.cells.length);
  return out.slice(0, maxBasins);
}

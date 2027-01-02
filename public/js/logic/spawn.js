// Lugares de entrada na partida: a mesma lista em todos os aparelhos, cada ponto o mais longe possivel dos anteriores.
export function spawnSpots(waypoints, n = 40) {
  const pts = waypoints.map((w) => ({ x: w.x, z: w.z }));
  if (!pts.length) return [];
  const out = [pts.shift()];
  while (pts.length && out.length < n) {
    let best = 0, bd = -1;
    pts.forEach((p, i) => {
      let d = Infinity;
      for (const q of out) d = Math.min(d, Math.hypot(p.x - q.x, p.z - q.z));
      if (d > bd) { bd = d; best = i; }
    });
    out.push(pts.splice(best, 1)[0]);
  }
  return out;
}
/** spot = numero do time na partida; slot = posicao dentro do time (companheiros caem lado a lado) */
export function spawnFor(spots, spot, slot = 0) {
  const p = spots[((spot % spots.length) + spots.length) % spots.length];
  return { x: p.x + (slot % 3) * 1.4, z: p.z + Math.floor(slot / 3) * 1.4 };
}

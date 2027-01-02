// SAFE ZONE: regras puras (sem Three.js). O mesmo codigo roda no servidor e no aparelho:
// com a mesma semente e o mesmo tempo de partida, todos calculam exatamente o mesmo circulo.
export const ZONE_AREA = { cx: 0, cz: -164, r0: 200, x0: -84, x1: 84, z0: -312, z1: -17 };
export const ZONE_ANNOUNCE = 20;   // s ate o primeiro circulo aparecer no mapa
export const ZONE_PHASES = [       // wait = tempo para correr; shrink = fechamento; r = raio final; dps = dano por segundo fora
  { wait: 90, shrink: 60, r: 110, dps: 2 },
  { wait: 75, shrink: 50, r: 65, dps: 4 },
  { wait: 60, shrink: 40, r: 35, dps: 7 },
  { wait: 45, shrink: 35, r: 16, dps: 10 },
  { wait: 40, shrink: 30, r: 6, dps: 15 },
];

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const noRio = (z) => z < -117 && z > -145;     // o circulo nunca termina centrado dentro do rio

/** Circulos de todas as fases. Cada um fica inteiro dentro do anterior e com o centro dentro do mapa. */
export function planZone(seed, area = ZONE_AREA, phases = ZONE_PHASES) {
  const rand = rng(seed);
  const circles = [{ x: area.cx, z: area.cz, r: area.r0 }];
  for (const p of phases) {
    const c = circles[circles.length - 1];
    const room = Math.max(0, c.r - p.r);
    const m = Math.min(p.r, 40);                // folga em relacao a borda do mapa
    let next = { x: c.x, z: c.z, r: p.r };
    for (let k = 0; k < 40; k++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * room;
      // prender no retangulo nunca afasta do centro atual (que ja esta dentro dele)
      const x = clamp(c.x + Math.cos(a) * d, area.x0 + m, area.x1 - m);
      const z = clamp(c.z + Math.sin(a) * d, area.z0 + m, area.z1 - m);
      if (!noRio(z)) { next = { x, z, r: p.r }; break; }
    }
    circles.push(next);
  }
  return { circles, phases };
}

/** Estado da zona t segundos depois do inicio da batalha. */
export function zoneAt(plan, t) {
  const { circles, phases } = plan;
  let start = 0;
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i], a = circles[i], b = circles[i + 1];
    const closeAt = start + p.wait, end = closeAt + p.shrink;
    if (t < closeAt) {
      const shown = i > 0 || t >= ZONE_ANNOUNCE;
      return { x: a.x, z: a.z, r: a.r, next: shown ? b : null, phase: i + 1, state: 'wait', left: closeAt - t, progress: 0, dps: phases[Math.max(0, i - 1)].dps };
    }
    if (t < end) {
      const k = (t - closeAt) / p.shrink;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, r: a.r + (b.r - a.r) * k, next: b, phase: i + 1, state: 'shrink', left: end - t, progress: k, dps: p.dps };
    }
    start = end;
  }
  const f = circles[circles.length - 1];
  return { x: f.x, z: f.z, r: f.r, next: null, phase: phases.length, state: 'end', left: 0, progress: 1, dps: phases[phases.length - 1].dps };
}

/** metros para fora da area segura (0 = dentro) */
export function outsideBy(zone, x, z) { return Math.max(0, Math.hypot(x - zone.x, z - zone.z) - zone.r); }

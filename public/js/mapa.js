// Mapa grande (botao do mapa no topo, ou tecla M): o circulo atual e o proximo so aparecem aqui e no radar.
import { FLAT_ZONES, RAVINA, BRIDGES } from './logic/regiao.js';
import { ZONE_AREA } from './logic/zone.js';

const A = ZONE_AREA, PAD = 6, K = 2.4;                // K = pixels do canvas por metro
const W = (A.x1 - A.x0 + PAD * 2) * K, H = (A.z1 - A.z0 + PAD * 2) * K;

export function createMapa(canvas, box) {
  canvas.width = Math.round(W); canvas.height = Math.round(H);
  const g = canvas.getContext('2d');
  const X = (x) => (x - A.x0 + PAD) * K, Y = (z) => (z - A.z0 + PAD) * K;   // norte (pista) em cima
  const rect = (x0, z0, x1, z1, cor) => { g.fillStyle = cor; g.fillRect(X(x0), Y(z0), (x1 - x0) * K, (z1 - z0) * K); };
  // o terreno e desenhado uma vez so
  const base = document.createElement('canvas'); base.width = canvas.width; base.height = canvas.height;
  {
    const b = base.getContext('2d');
    const r = (x0, z0, x1, z1, cor) => { b.fillStyle = cor; b.fillRect(X(x0), Y(z0), (x1 - x0) * K, (z1 - z0) * K); };
    b.fillStyle = '#26301f'; b.fillRect(0, 0, base.width, base.height);
    r(A.x0, A.z0, A.x1, A.z1, '#3d4a2c');
    for (const [x0, z0, x1, z1] of FLAT_ZONES) r(x0, z0, x1, z1, '#6d6a62');
    r(A.x0, Math.min(RAVINA.z0, RAVINA.z1), A.x1, Math.max(RAVINA.z0, RAVINA.z1), '#2a6d86');
    for (const p of BRIDGES) r(p.cx - p.w / 2, Math.min(RAVINA.z0, RAVINA.z1), p.cx + p.w / 2, Math.max(RAVINA.z0, RAVINA.z1), '#a59a82');
  }
  let t = 0, open = false;
  const circle = (c) => { g.beginPath(); g.arc(X(c.x), Y(c.z), c.r * K, 0, Math.PI * 2); };
  const api = {
    get open() { return open; },
    show(v) { open = v; t = 0; box.classList.toggle('on', v); },
    /** zone = resultado de zoneAt (ou null); me = {x,z,yaw}; amigos = [{x,z}] */
    update(dt, zone, me, amigos) {
      if (!open) return;
      t -= dt;
      if (t > 0) return;
      t = 0.1;
      g.drawImage(base, 0, 0);
      if (zone) {
        // fora da zona fica escurecido em violeta
        g.save();
        g.beginPath(); g.rect(0, 0, canvas.width, canvas.height); g.arc(X(zone.x), Y(zone.z), zone.r * K, 0, Math.PI * 2, true);
        g.fillStyle = 'rgba(70,30,140,0.35)'; g.fill('evenodd');
        g.restore();
        g.lineWidth = 5; g.strokeStyle = '#4db8ff'; circle(zone); g.stroke();
        if (zone.next) {
          g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.setLineDash([12, 8]); circle(zone.next); g.stroke(); g.setLineDash([]);
          const dx = me.x - zone.next.x, dz = me.z - zone.next.z, d = Math.hypot(dx, dz);
          if (d > zone.next.r) {                       // caminho mais curto ate o proximo circulo
            const k = zone.next.r / d;
            g.lineWidth = 2; g.strokeStyle = 'rgba(255,220,80,0.9)';
            g.beginPath(); g.moveTo(X(me.x), Y(me.z)); g.lineTo(X(zone.next.x + dx * k), Y(zone.next.z + dz * k)); g.stroke();
          }
        }
      }
      g.fillStyle = '#5cff8a';
      for (const a of amigos) { g.beginPath(); g.arc(X(a.x), Y(a.z), 6, 0, Math.PI * 2); g.fill(); }
      // voce (dentro da sala de treino o triangulo fica na borda de baixo)
      const px = X(Math.max(A.x0, Math.min(A.x1, me.x))), py = Y(Math.max(A.z0, Math.min(A.z1, me.z)));
      g.save(); g.translate(px, py); g.rotate(-me.yaw);
      g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.stroke(); g.fill();
      g.restore();
    },
  };
  return api;
}

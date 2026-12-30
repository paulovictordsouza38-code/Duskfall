// Particulas de ambiente feitas em codigo: poeira da corrida, folhas caindo das arvores, vaga-lumes e passaros.
// Tudo com poucas chamadas de desenho (1 Points por sistema + 1 InstancedMesh para folhas e outro para passaros).
import * as THREE from 'three';
import { terrainAt } from './logic/collision.js';

const rnd = (a, b) => a + Math.random() * (b - a);

const PT_VERT = `
  attribute float aSize;
  attribute vec4 aCol;
  uniform float uScale;
  varying vec4 vCol;
  void main() {
    vCol = aCol;
    vec4 mv = modelViewMatrix * vec4( position, 1.0 );
    gl_PointSize = clamp( aSize * uScale / max( -mv.z, 0.1 ), 0.0, 160.0 );
    gl_Position = projectionMatrix * mv;
  }`;
const PT_FRAG = `
  varying vec4 vCol;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot( d, d ) * 4.0;
    float a = smoothstep( 1.0, 0.0, r );
    gl_FragColor = vec4( vCol.rgb, vCol.a * a );
  }`;

function pointsSystem(n, additive) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  const u = { uScale: { value: 600 } };
  const m = new THREE.ShaderMaterial({ vertexShader: PT_VERT, fragmentShader: PT_FRAG, uniforms: u, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false; p.userData.noMerge = true; p.userData.noAuto = true; p.userData.dynamic = true; p.renderOrder = 6;
  return { points: p, pos: g.attributes.position, size: g.attributes.aSize, col: g.attributes.aCol, u };
}

export class Ambient {
  constructor(scene) {
    this.t = 0; this.level = 2;     // 0 = quase nada (modo leve), 1 = medio, 2 = completo
    this.root = new THREE.Group(); this.root.userData.noMerge = true; this.root.userData.noAuto = true; this.root.userData.dynamic = true;
    scene.add(this.root);

    // ---- poeira da corrida
    this.dust = pointsSystem(70, false);
    this.dp = Array.from({ length: 70 }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0.3 }));
    this.dustAcc = 0; this.dustI = 0;
    this.root.add(this.dust.points);

    // ---- vaga-lumes
    this.ffN = 40;
    this.ff = pointsSystem(this.ffN, true);
    this.fp = Array.from({ length: this.ffN }, () => ({ x: 0, z: 0, h: 1, a: Math.random() * 6.28, sp: rnd(0.3, 0.9), ph: rnd(0, 6.28), fr: rnd(0.6, 1.6), init: false }));
    this.root.add(this.ff.points);

    // ---- folhas caindo (CPU: poucas folhas, sorteadas nas arvores perto do jogador)
    this.lfN = 56;
    const lg = new THREE.PlaneGeometry(0.14, 0.1);
    this.leaves = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false }), this.lfN);
    this.leaves.frustumCulled = false; this.leaves.userData.noMerge = true; this.leaves.userData.noAuto = true; this.leaves.userData.dynamic = true;
    const pal = [0x6f9b2e, 0x8fb235, 0xc9b53a, 0xd98a2b, 0xb4561f, 0x5a8a2a];
    this.lp = Array.from({ length: this.lfN }, (_, i) => { this.leaves.setColorAt(i, new THREE.Color(pal[i % pal.length]).multiplyScalar(0.85)); return { st: 0, x: 0, y: -99, z: 0, ph: rnd(0, 6.28), sp: rnd(0.4, 0.8), rx: 0, ry: 0, rz: 0, wait: rnd(0, 6), ground: 0 }; });
    this.root.add(this.leaves);
    this._d = new THREE.Object3D();
    this._nearTrees = []; this._nearT = 0;

    // ---- passaros (silhuetas escuras batendo asa, em bandos que circulam no ceu)
    this.bN = 14;
    const P = [], I = [];
    const tri = (a, b, c) => { const k = P.length / 3; P.push(...a, ...b, ...c); I.push(k, k + 1, k + 2); };
    tri([0, 0, 0.5], [-0.07, 0, -0.35], [0.07, 0, -0.35]);                 // corpo
    tri([-0.06, 0, 0.18], [-0.06, 0, -0.22], [-0.95, 0.05, -0.12]);        // asa esquerda
    tri([0.06, 0, 0.18], [0.06, 0, -0.22], [0.95, 0.05, -0.12]);           // asa direita
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); bg.setIndex(I);
    const bm = new THREE.MeshBasicMaterial({ color: 0x15100f, side: THREE.DoubleSide, fog: false, toneMapped: false });
    this.birdT = { value: 0 };
    bm.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.birdT;
      sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;\n transformed.y += abs(position.x) * sin(uT * 9.0 + ph) * 0.55;');
    };
    this.birds = new THREE.InstancedMesh(bg, bm, this.bN);
    this.birds.frustumCulled = false; this.birds.userData.noMerge = true; this.birds.userData.noAuto = true; this.birds.userData.dynamic = true;
    this.flocks = [0, 1, 2].map((i) => ({ cx: rnd(-60, 60), cz: rnd(-250, -60), r: rnd(35, 70), w: (i % 2 ? 1 : -1) * rnd(0.10, 0.18), a: rnd(0, 6.28), h: rnd(38, 64), n: 0 }));
    this.bird = Array.from({ length: this.bN }, (_, i) => ({ f: i % 3, dx: rnd(-5, 5), dz: rnd(-5, 5), dh: rnd(-3, 3), ph: rnd(0, 6.28) }));
    this.root.add(this.birds);

    // ---- raios de sol (luz volumetrica falsa): feixes aditivos suaves na direcao do sol, nas copas das arvores proximas.
    // Cada feixe e uma fita que gira em torno do eixo da luz para sempre olhar para a camera; fica mais forte quando se olha para o sol.
    this.shN = 60;
    const sg = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1); q.translate(0, 0.5, 0);
    sg.index = q.index; sg.setAttribute('position', q.attributes.position);
    this.shBase = new THREE.InstancedBufferAttribute(new Float32Array(this.shN * 3), 3);
    this.shSz = new THREE.InstancedBufferAttribute(new Float32Array(this.shN * 3), 3);
    sg.setAttribute('aBase', this.shBase); sg.setAttribute('aSz', this.shSz);
    sg.instanceCount = 0;
    this.sunL = new THREE.Vector3(-40, 70, -30).normalize();       // direcao PARA o sol (a mesma da luz do jogo)
    this.shU = { uAxis: { value: this.sunL.clone().negate() }, uTime: { value: 0 }, uInt: { value: 0 }, uCol: { value: new THREE.Color(1.0, 0.86, 0.52) } };
    const sm = new THREE.ShaderMaterial({
      uniforms: this.shU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 aBase; attribute vec3 aSz;
        uniform vec3 uAxis; uniform float uTime;
        varying vec2 vUv; varying vec3 vW; varying float vPh;
        void main() {
          vec3 toCam = normalize( cameraPosition - aBase );
          vec3 side = normalize( cross( uAxis, toCam ) );
          float sway = sin( uTime * 0.6 + aSz.z ) * 0.5;
          vec3 p = aBase + uAxis * ( position.y * aSz.y ) + side * ( position.x * aSz.x * ( 0.6 + 0.9 * position.y ) + sway * position.y );
          vUv = vec2( position.x + 0.5, position.y ); vW = p; vPh = aSz.z;
          gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
        }`,
      fragmentShader: `
        uniform vec3 uAxis; uniform float uTime; uniform float uInt; uniform vec3 uCol;
        varying vec2 vUv; varying vec3 vW; varying float vPh;
        void main() {
          float across = 1.0 - abs( vUv.x - 0.5 ) * 2.0; across = across * across * ( 3.0 - 2.0 * across );
          float along = smoothstep( 0.0, 0.12, vUv.y ) * ( 1.0 - smoothstep( 0.5, 1.0, vUv.y ) );
          float shimmer = 0.72 + 0.28 * sin( uTime * 1.2 + vPh + vUv.y * 7.0 );
          vec3 V = normalize( vW - cameraPosition );
          float sc = pow( max( dot( V, -uAxis ), 0.0 ), 2.0 );
          float near = smoothstep( 2.5, 8.0, length( vW - cameraPosition ) );
          float a = across * across * along * shimmer * uInt * ( 0.18 + 0.82 * sc ) * near;
          gl_FragColor = vec4( uCol, a );
        }`,
    });
    this.shafts = new THREE.Mesh(sg, sm);
    this.shafts.frustumCulled = false; this.shafts.renderOrder = 7; this.shafts.visible = false;
    this.shafts.userData.noMerge = true; this.shafts.userData.noAuto = true; this.shafts.userData.dynamic = true;
    this.root.add(this.shafts);
    this._shTree = '';
  }

  _fillShafts(near) {
    const trees = near.slice().sort((p, q) => (p.x * p.x + p.z * p.z) - (q.x * q.x + q.z * q.z)).slice(0, 0);
    const B = this.shBase.array, S = this.shSz.array;
    let n = 0;
    for (const tr of near) {
      if (n + 3 > this.shN) break;
      let h = Math.imul((tr.x * 131) | 0, 374761393) ^ Math.imul((tr.z * 313) | 0, 668265263);
      const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
      const k = 2 + ((r() * 2) | 0);                                       // 2 ou 3 feixes por arvore
      for (let i = 0; i < k && n < this.shN; i++, n++) {
        const top = tr.y + 7.5 + r() * 4;                                 // comeca acima da copa e atravessa as folhas
        B[n * 3] = tr.x + this.sunL.x * 4 + (r() - 0.5) * 3.2; B[n * 3 + 1] = top; B[n * 3 + 2] = tr.z + this.sunL.z * 4 + (r() - 0.5) * 3.2;
        S[n * 3] = 0.7 + r() * 1.5; S[n * 3 + 1] = 12 + r() * 10; S[n * 3 + 2] = r() * 6.28;
      }
    }
    this.shBase.needsUpdate = this.shSz.needsUpdate = true;
    this.shafts.geometry.instanceCount = n;
  }

  setLevel(l) { this.level = l; }

  _spawnDust(px, py, pz, vx, vz) {
    const p = this.dp[this.dustI++ % this.dp.length];
    p.life = p.max = rnd(0.55, 0.95); p.s0 = rnd(0.25, 0.4);
    p.x = px + rnd(-0.15, 0.15); p.y = py + 0.06; p.z = pz + rnd(-0.15, 0.15);
    p.vx = -vx * 0.18 + rnd(-0.5, 0.5); p.vz = -vz * 0.18 + rnd(-0.5, 0.5); p.vy = rnd(0.3, 0.8);
  }

  /** ctx: {px,py,pz, speed, vx, vz, grounded, od, started, scalePx, trees:[{x,y,z}]} */
  update(dt, ctx) {
    this.t += dt; const t = this.t, od = ctx.od, lv = this.level;
    for (const s of [this.dust, this.ff]) s.u.uScale.value = ctx.scalePx;
    this.birdT.value = t;

    // ---- poeira: sobe do chao nos pes quando corre
    this.dustAcc += dt;
    if (ctx.started && ctx.grounded && ctx.speed > 3.6 && this.dustAcc > 0.065 && lv > 0) {
      this.dustAcc = 0; this._spawnDust(ctx.px, ctx.py, ctx.pz, ctx.vx, ctx.vz); if (lv > 1) this._spawnDust(ctx.px, ctx.py, ctx.pz, ctx.vx, ctx.vz);
    }
    const D = this.dust;
    this.dp.forEach((p, i) => {
      if (p.life > 0) { p.life -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt; p.vy *= 0.94; p.vx *= 0.96; p.vz *= 0.96; }
      const k = Math.max(0, p.life / p.max), a = p.life > 0 ? 0.62 * k * Math.min(1, (1 - k) * 8 + 0.2) : 0;
      D.pos.setXYZ(i, p.x, p.y, p.z); D.size.setX(i, p.life > 0 ? p.s0 * (1.2 + (1 - k) * 2.2) : 0);
      D.col.setXYZW(i, 0.66, 0.58, 0.46, a);
    });
    D.pos.needsUpdate = D.size.needsUpdate = D.col.needsUpdate = true;

    // ---- arvores proximas (para as folhas)
    this._nearT -= dt;
    if (this._nearT <= 0 && ctx.trees) { this._nearT = 1.5; this._nearTrees = ctx.trees.filter((q) => (q.x - ctx.px) ** 2 + (q.z - ctx.pz) ** 2 < 38 * 38); }

    // ---- raios de sol atravessando as arvores
    const showS = od > 0.3 && lv > 1;
    this.shafts.visible = showS && this.shafts.geometry.instanceCount > 0;
    this.shU.uTime.value = t; this.shU.uInt.value = 0.75 * Math.min(1, (od - 0.3) / 0.5);
    if (showS) { const key = this._nearTrees.length + ':' + (this._nearTrees[0] ? this._nearTrees[0].x : 0); if (key !== this._shTree) { this._shTree = key; this._fillShafts(this._nearTrees); } }

    // ---- folhas caindo
    const showL = od > 0.3 && lv > 1;
    const nl = this._nearTrees.length;
    this.lp.forEach((l, i) => {
      if (l.st === 0) {                                              // esperando para nascer numa arvore proxima
        l.wait -= dt;
        if (l.wait <= 0 && showL && nl) { const tr = this._nearTrees[(Math.random() * nl) | 0]; l.x = tr.x + rnd(-1.6, 1.6); l.z = tr.z + rnd(-1.6, 1.6); l.y = tr.y + rnd(3.2, 6.0); l.st = 1; l.ph = rnd(0, 6.28); l.sp = rnd(0.45, 0.85); }
        else this._d.scale.setScalar(0);
      } else if (l.st === 1) {                                       // caindo: balanca de um lado para o outro
        l.y -= l.sp * dt; l.x += Math.sin(t * 1.7 + l.ph) * 0.55 * dt + 0.25 * dt; l.z += Math.cos(t * 1.3 + l.ph) * 0.45 * dt;
        l.rx += dt * 2.2; l.ry += dt * 1.1; l.rz = Math.sin(t * 2.4 + l.ph) * 0.9;
        const g = terrainAt(l.x, l.z) + 0.03;
        if (l.y <= g) { l.y = g; l.st = 2; l.ground = rnd(3, 7); }
        this._d.scale.setScalar(1);
      } else {                                                       // no chao: some
        l.ground -= dt; if (l.ground <= 0) { l.st = 0; l.wait = rnd(0.5, 5); }
        this._d.scale.setScalar(Math.min(1, l.ground));
      }
      this._d.position.set(l.x, l.y, l.z);
      this._d.rotation.set(l.st === 2 ? -Math.PI / 2 : l.rx, l.st === 2 ? l.ry : l.ry, l.st === 2 ? 0 : l.rz);
      this._d.updateMatrix(); this.leaves.setMatrixAt(i, this._d.matrix);
    });
    this.leaves.instanceMatrix.needsUpdate = true;
    this.leaves.visible = showL;

    // ---- vaga-lumes: vagam devagar perto do jogador, piscando
    const showF = od > 0.3 && lv > 1;
    this.ff.points.visible = showF;
    if (showF) {
      const F = this.ff;
      this.fp.forEach((f, i) => {
        const far = (f.x - ctx.px) ** 2 + (f.z - ctx.pz) ** 2 > 26 * 26;
        if (!f.init || far) { const a = rnd(0, 6.28), r = rnd(3, 22); f.x = ctx.px + Math.cos(a) * r; f.z = ctx.pz + Math.sin(a) * r; f.h = rnd(0.5, 2.6); f.init = true; }
        f.a += Math.sin(t * 0.7 + f.ph) * dt * 2.0;
        f.x += Math.cos(f.a) * f.sp * dt; f.z += Math.sin(f.a) * f.sp * dt; f.h += Math.sin(t * 1.3 + f.ph) * 0.25 * dt;
        f.h = Math.min(3.2, Math.max(0.4, f.h));
        const blink = Math.pow(Math.max(0, Math.sin(t * f.fr * 2.4 + f.ph)), 3);
        F.pos.setXYZ(i, f.x, terrainAt(f.x, f.z) + f.h, f.z); F.size.setX(i, 0.12 + 0.06 * blink);
        F.col.setXYZW(i, 0.62, 1.0, 0.28, 0.15 + 0.85 * blink);
      });
      F.pos.needsUpdate = F.size.needsUpdate = F.col.needsUpdate = true;
    }

    // ---- passaros: bandos circulando no ceu
    const showB = od > 0.2 && lv > 1;
    this.birds.visible = showB;
    if (showB) {
      for (const f of this.flocks) f.a += f.w * dt;
      this.bird.forEach((b, i) => {
        const f = this.flocks[b.f], a = f.a + b.dz * 0.012, r = f.r + b.dx;
        const x = f.cx + Math.cos(a) * r, z = f.cz + Math.sin(a) * r, y = f.h + b.dh + Math.sin(t * 0.4 + b.ph) * 1.5;
        const sg = Math.sign(f.w);
        this._d.position.set(x, y, z); this._d.rotation.set(0, Math.atan2(-sg * Math.sin(a), sg * Math.cos(a)), Math.sin(t * 0.5 + b.ph) * 0.25 * sg);
        this._d.scale.setScalar(2.2); this._d.updateMatrix(); this.birds.setMatrixAt(i, this._d.matrix);
      });
      this.birds.instanceMatrix.needsUpdate = true;
    }
  }
}

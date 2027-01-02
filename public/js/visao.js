// So desenha o que esta a vista (modo leve): divide o cenario em blocos (frustum), LOD por distancia
// e oclusao de personagens atras de paredes e morros.
import * as THREE from 'three';
import { rayShot } from './logic/collision.js';

const CELL = 64;
const LOD_DIST = 35;     // alem disso os blocos usam o modelo simples
const TINY_DIST = 75;    // alem disso os detalhes miudos somem

/** Quebra um InstancedMesh espalhado pelo mapa em um por bloco, para a camera descartar os que estao fora da tela. */
function splitInstanced(im, out) {
  const cells = new Map(), m = new THREE.Matrix4(), c = new THREE.Color(), s = new THREE.Vector3();
  let maior = 0;
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m);
    s.setFromMatrixScale(m); maior = Math.max(maior, s.x, s.y, s.z);
    const k = Math.floor(m.elements[12] / CELL) + ',' + Math.floor(m.elements[14] / CELL);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  }
  let low = null;
  const t = im.geometry.type;
  if (t === 'SphereGeometry') low = new THREE.SphereGeometry(im.geometry.parameters.radius, 5, 3);
  else if (t === 'IcosahedronGeometry' && im.geometry.parameters.detail > 0) low = new THREE.IcosahedronGeometry(im.geometry.parameters.radius, 0);
  for (const ids of cells.values()) {
    const n = new THREE.InstancedMesh(im.geometry, im.material, ids.length);
    ids.forEach((id, j) => {
      im.getMatrixAt(id, m); n.setMatrixAt(j, m);
      if (im.instanceColor) { im.getColorAt(id, c); n.setColorAt(j, c); }
    });
    n.position.copy(im.position); n.quaternion.copy(im.quaternion); n.scale.copy(im.scale);
    n.matrixAutoUpdate = im.matrixAutoUpdate; n.matrix.copy(im.matrix);
    n.castShadow = im.castShadow; n.receiveShadow = im.receiveShadow; n.renderOrder = im.renderOrder;
    Object.assign(n.userData, im.userData);
    im.parent.add(n);
    n.updateMatrixWorld(true);
    n.computeBoundingSphere();
    out.push({ o: n, full: im.geometry, low, tiny: maior < 0.45 });
  }
  im.parent.remove(im);
}

/** O chao do mundo aberto era uma malha unica: vira blocos (os vertices sao compartilhados, so o indice e dividido). */
function splitGround(mesh, size = 240) {
  const g = mesh.geometry, P = g.attributes.position, I = g.index.array, cells = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const k = Math.floor(P.getX(I[t]) / size) + ',' + Math.floor(P.getZ(I[t]) / size);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(I[t], I[t + 1], I[t + 2]);
  }
  const v = new THREE.Vector3();
  for (const idx of cells.values()) {
    const geo = new THREE.BufferGeometry();
    for (const name of Object.keys(g.attributes)) geo.setAttribute(name, g.attributes[name]);
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    const box = new THREE.Box3();
    for (const i of idx) box.expandByPoint(v.fromBufferAttribute(P, i));
    geo.boundingBox = box;
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const n = new THREE.Mesh(geo, mesh.material);
    n.name = mesh.name; Object.assign(n.userData, mesh.userData);
    n.receiveShadow = mesh.receiveShadow; n.matrixAutoUpdate = false;
    n.position.copy(mesh.position); n.updateMatrix();
    mesh.parent.add(n);
  }
  mesh.parent.remove(mesh);
}

export function createVisao(root, manter = []) {
  const blocos = [], ims = [];
  let mundo = null;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.name === 'mundo' && o.isMesh) mundo = o;
    if (!o.isInstancedMesh || manter.includes(o) || o.userData.ground || o.count < 24) return;
    if (o.userData.noMerge && o.frustumCulled) return;                     // floresta distante: ja vem em blocos
    for (let p = o.parent; p && p !== root; p = p.parent) if (p.userData.dynamic) return;
    ims.push(o);
  });
  for (const im of ims) splitInstanced(im, blocos);
  if (mundo) splitGround(mundo);

  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sph = new THREE.Sphere();
  const escondidos = [];
  let t = 0;

  // linha de visao ate a cabeca, o peito e os dois lados do corpo
  const aVista = (cam, a, colliders) => {
    const dx = a.x - cam.x, dz = a.z - cam.z, d = Math.hypot(dx, dz) || 1, lx = -dz / d * 0.45, lz = dx / d * 0.45;
    for (const [ox, h, oz] of [[0, 1.75, 0], [0, 1.2, 0], [lx, 1.3, lz], [-lx, 1.3, -lz]]) {
      const vx = a.x + ox - cam.x, vy = a.y + h - cam.y, vz = a.z + oz - cam.z, L = Math.hypot(vx, vy, vz);
      const hit = rayShot(cam.x, cam.y, cam.z, vx / L, vy / L, vz / L, L, colliders);
      if (!hit || hit.t > L - 0.4) return true;
    }
    return false;
  };

  return {
    /** chamar no comeco do quadro: devolve o que foi escondido no quadro anterior */
    restaurar() { for (const a of escondidos) a.root.visible = true; escondidos.length = 0; },
    /** chamar logo antes de desenhar */
    update(dt, camera, leve, atores, colliders) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      t += dt;
      const ocl = t > 0.15;                                                  // oclusao: ~6 vezes por segundo
      if (ocl) t = 0;
      for (const a of atores) {
        if (!a.root.visible) continue;
        sph.center.set(a.x, a.y + 1.2, a.z); sph.radius = 2;
        const perto = Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 6;
        if (ocl || a._ve === undefined) a._ve = perto || a.role !== 'enemy' || aVista(camera.position, a, colliders);
        if (!frustum.intersectsSphere(sph) || (!a._ve && !perto)) { a.root.visible = false; escondidos.push(a); }
      }
      if (!ocl) return;
      for (const b of blocos) {
        const s = b.o.boundingSphere;
        const d = leve ? camera.position.distanceTo(s.center) - s.radius : 0;
        const geo = b.low && d > LOD_DIST ? b.low : b.full;
        if (b.o.geometry !== geo) b.o.geometry = geo;
        b.o.visible = !(b.tiny && d > TINY_DIST);
      }
    },
  };
}

// Modo leve (P3): detalhe completo so de perto; longe fica "so o desenho" (cor + textura, sem relevo/reflexo).
import * as THREE from 'three';

const PERTO = 22;   // metros
const _v = new THREE.Vector3();

export function createPerto(root) {
  const cache = new Map();
  const list = [];
  const simples = (m, chao) => {
    let s = cache.get(m);
    if (!s) {
      s = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, vertexColors: m.vertexColors, side: m.side, fog: m.fog, alphaTest: m.alphaTest });
      // sem a luz do ambiente o Lambert escurece: devolve um pouco como luz propria (o chao usa a mesma conta do original)
      s.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', chao
          ? 'totalEmissiveRadiance = diffuseColor.rgb * 0.92; diffuseColor.rgb *= 0.3;'
          : 'totalEmissiveRadiance += diffuseColor.rgb * 0.22;');
      };
      s.customProgramCacheKey = () => (chao ? 'perto-chao' : 'perto-obj');
      cache.set(m, s);
    }
    return s;
  };
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    const m = o.material;
    if (!m || Array.isArray(m) || !m.isMeshStandardMaterial || m.transparent) return;
    const chao = !!o.userData.ground;
    if (!chao && Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) return;   // materiais especiais ficam como estao
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    list.push({ o, chao, full: m, lite: simples(m, chao) });
  });
  let on = false, t = 0;
  return {
    /** compila os materiais simples na carga, para nao travar no meio da partida */
    aquecer(renderer, scene, camera) {
      for (const e of list) e.o.material = e.lite;
      try { renderer.compile(scene, camera); } catch (err) { /* sem pre-compilacao */ }
      for (const e of list) e.o.material = e.full;
    },
    update(dt, pos, leve) {
      t -= dt;
      if (leve === on && (!on || t > 0)) return;
      on = leve; t = 0.4;
      for (const e of list) {
        let longe = leve;
        if (leve && !e.chao) {   // o chao fica sempre simples no modo leve (e o que mais pesa na tela)
          const bs = e.o.geometry.boundingSphere;
          _v.copy(bs.center).applyMatrix4(e.o.matrixWorld);
          longe = _v.distanceTo(pos) - bs.radius * e.o.matrixWorld.getMaxScaleOnAxis() > PERTO;
        }
        const want = longe ? e.lite : e.full;
        if (e.o.material !== want) e.o.material = want;
      }
    },
  };
}

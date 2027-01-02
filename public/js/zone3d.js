// Visual da safe zone: cupula de energia, anel no chao (acompanha o terreno), proximo circulo e particulas.
import * as THREE from 'three';
import { terrainHeight } from './logic/terrain.js';

const VERT = `
  varying vec3 vW; varying vec3 vN; varying vec3 vL;
  void main() {
    vL = position;
    vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz;
    vN = normalize( vec3( position.x / length( modelMatrix[0].xyz ), position.y / length( modelMatrix[1].xyz ), position.z / length( modelMatrix[2].xyz ) ) );
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FRAG = `
  uniform float uTime; uniform float uR; uniform float uH; uniform float uClose;
  varying vec3 vW; varying vec3 vN; varying vec3 vL;
  void main() {
    vec3 V = normalize( cameraPosition - vW );
    float rim = pow( 1.0 - abs( dot( vN, V ) ), 3.0 );                 // borda brilhante, como uma bolha
    float s = atan( vL.z, vL.x ) * uR;                                  // metros ao longo da parede
    float h = max( vL.y, 0.0 ) * uH;                                    // metros de altura
    float w1 = sin( s * 0.32 + sin( h * 0.21 - uTime * 0.9 ) * 2.4 + uTime * 0.7 );
    float w2 = sin( s * 0.11 - h * 0.35 + uTime * 1.6 + w1 );
    float veio = pow( 1.0 - abs( w2 ), 10.0 );                          // filamentos de energia
    float base = exp( -h * 0.55 );                                      // faixa forte junto ao chao
    float onda = pow( max( 0.0, sin( h * 1.3 - uTime * 3.0 ) ), 8.0 ) * exp( -h * 0.18 );
    float a = 0.035 + rim * 0.45 + base * 0.7 + veio * ( 0.28 * exp( -h * 0.04 ) ) + onda * 0.22;
    vec3 col = mix( vec3( 0.08, 0.38, 1.0 ), vec3( 0.55, 0.92, 1.0 ), clamp( base + veio * 0.6 + rim * 0.5, 0.0, 1.0 ) );
    col = mix( col, vec3( 0.75, 0.45, 1.0 ), uClose * 0.45 );           // fechando: puxa para o violeta
    gl_FragColor = vec4( col, clamp( a, 0.0, 0.85 ) );
  }`;
const PVERT = `
  uniform float uTime; uniform float uR; uniform float uH; uniform float uPx;
  attribute vec2 seed; varying float vA;
  void main() {
    float f = fract( seed.y + uTime * ( 0.05 + seed.y * 0.05 ) );
    float a = seed.x * 6.2831853 + sin( uTime * 0.4 + seed.y * 20.0 ) * 0.4 / max( uR, 1.0 );
    float y = f * uH * 0.55;
    float r = uR * sqrt( max( 0.0, 1.0 - ( y / uH ) * ( y / uH ) ) );
    vec4 mv = viewMatrix * modelMatrix * vec4( cos( a ) * r, y, sin( a ) * r, 1.0 );
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp( uPx * 0.22 / -mv.z, 1.0, 9.0 );
    vA = ( 1.0 - f ) * smoothstep( 0.0, 0.1, f );
  }`;
const PFRAG = `
  varying float vA;
  void main() {
    float d = length( gl_PointCoord - 0.5 );
    if ( d > 0.5 ) discard;
    gl_FragColor = vec4( 0.6, 0.85, 1.0, vA * ( 1.0 - d * 2.0 ) );
  }`;

const SEG = 180;
function ribbon(color, opacity, width) {
  const pos = new Float32Array((SEG + 1) * 6), idx = [];
  for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  let cx = 1e9, cz = 1e9, cr = 1e9;
  mesh.place = (x, z, r) => {
    if (Math.abs(x - cx) < 0.25 && Math.abs(z - cz) < 0.25 && Math.abs(r - cr) < 0.25) return;
    cx = x; cz = z; cr = r;
    for (let i = 0; i <= SEG; i++) {
      const a = i / SEG * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (let k = 0; k < 2; k++) {
        const rr = r + (k ? width : -width) / 2, px = x + c * rr, pz = z + s * rr;
        pos.set([px, Math.max(-4.8, terrainHeight(px, pz)) + 0.12, pz], (i * 2 + k) * 3);
      }
    }
    g.attributes.position.needsUpdate = true;
  };
  return mesh;
}

export function createZone3D(scene) {
  const group = new THREE.Group(); group.name = 'zona'; group.visible = false; scene.add(group);
  const U = { uTime: { value: 0 }, uR: { value: 1 }, uH: { value: 1 }, uClose: { value: 0 }, uPx: { value: 700 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 20, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  dome.frustumCulled = false; dome.renderOrder = 6;
  const pg = new THREE.BufferGeometry(), N = 220, seed = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { seed[i * 2] = (i * 0.618034) % 1; seed[i * 2 + 1] = (i * 0.754877) % 1; }
  pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  pg.setAttribute('seed', new THREE.BufferAttribute(seed, 2));
  const parts = new THREE.Points(pg, new THREE.ShaderMaterial({ vertexShader: PVERT, fragmentShader: PFRAG, uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  parts.frustumCulled = false; parts.renderOrder = 7;
  const body = new THREE.Group(); body.add(dome, parts);
  const edge = ribbon(0x66ccff, 0.85, 0.7), next = ribbon(0xffffff, 0.7, 0.45);
  group.add(body, edge, next);
  return {
    /** z = resultado de zoneAt, ou null para esconder */
    update(dt, z, px) {
      group.visible = !!z;
      if (!z) return;
      U.uTime.value += dt; U.uPx.value = px;
      const h = Math.max(12, Math.min(55, z.r * 0.7));
      U.uR.value = z.r; U.uH.value = h; U.uClose.value = z.state === 'shrink' ? 1 : 0;
      dome.scale.set(z.r, h, z.r);
      body.position.set(z.x, 0, z.z);
      dome.position.y = -0.5;
      edge.place(z.x, z.z, z.r);
      next.visible = !!z.next;
      if (z.next) next.place(z.next.x, z.next.z, z.next.r);
    },
  };
}

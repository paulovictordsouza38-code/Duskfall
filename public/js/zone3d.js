// Visual da safe zone: cupula de energia, raios e particulas. Nenhuma linha no chao.
import * as THREE from 'three';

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
    float onda = pow( max( 0.0, sin( h * 1.3 - uTime * 3.0 ) ), 8.0 ) * exp( -h * 0.08 );
    // raios: um arco quebrado que pula de lugar algumas vezes por segundo
    float passo = floor( uTime * 7.0 );
    float col1 = floor( s / 26.0 );
    float sorte = fract( sin( col1 * 91.7 + passo * 47.3 ) * 43758.5 );
    float zig = sin( h * 0.9 + col1 * 5.0 + passo ) * 1.6 + sin( h * 2.7 + passo * 3.0 ) * 0.7;
    float raio = step( 0.86, sorte ) * smoothstep( 0.55, 0.0, abs( mod( s, 26.0 ) - 13.0 - zig ) ) * ( 1.0 - smoothstep( uH * 0.4, uH * 0.75, h ) );
    float a = 0.05 + rim * 0.45 + veio * ( 0.34 * exp( -h * 0.04 ) ) + onda * 0.2 + raio * 0.7;
    vec3 col = mix( vec3( 0.08, 0.38, 1.0 ), vec3( 0.55, 0.92, 1.0 ), clamp( veio * 0.6 + rim * 0.5, 0.0, 1.0 ) );
    col = mix( col, vec3( 0.75, 0.45, 1.0 ), uClose * 0.45 );           // fechando: puxa para o violeta
    col = mix( col, vec3( 0.92, 0.97, 1.0 ), raio );
    a *= smoothstep( 0.0, 3.5, vW.y );                                  // some perto do chao: sem linha no terreno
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
    vA = ( 1.0 - f ) * smoothstep( 1.5, 4.0, y );
  }`;
const PFRAG = `
  varying float vA;
  void main() {
    float d = length( gl_PointCoord - 0.5 );
    if ( d > 0.5 ) discard;
    gl_FragColor = vec4( 0.6, 0.85, 1.0, vA * ( 1.0 - d * 2.0 ) );
  }`;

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
  group.add(body);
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
    },
  };
}

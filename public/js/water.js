// Agua: um RIO/lago com reflexo planar de verdade (espelho) e poças/lagos nas crateras com reflexo do ceu.
// Reflexo planar: a cena e desenhada de novo por uma camera "espelhada" no nivel da agua (so quando a agua esta a vista).
import * as THREE from 'three';

const VERT = `
  uniform mat4 textureMatrix;
  varying vec4 vProj;
  varying vec3 vWorld;
  varying vec4 vScr;
  void main() {
    vec4 w = modelMatrix * vec4( position, 1.0 );
    vWorld = w.xyz;
    vProj = textureMatrix * w;
    gl_Position = projectionMatrix * viewMatrix * w;
    vScr = gl_Position;
  }`;
const FRAG = `
  #include <common>
  uniform sampler2D tReflect;
  uniform sampler2D tRefract;
  uniform float uLevel;
  uniform vec3 uBed;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform vec3 uDeep;
  uniform float uMirror;
  varying vec4 vProj;
  varying vec3 vWorld;
  varying vec4 vScr;
  vec2 ripple( vec2 p, float t ) {
    vec2 a = vec2( sin( p.x * 0.9 + t * 1.7 + sin( p.y * 0.7 ) * 1.3 ), cos( p.y * 1.1 - t * 1.1 + p.x * 0.3 ) ) * 0.5;
    vec2 b = vec2( sin( p.x * 2.3 - t * 2.1 + p.y * 0.8 ), cos( p.y * 2.7 + t * 1.8 - p.x * 0.5 ) ) * 0.25;
    vec2 c = vec2( sin( p.x * 5.1 + t * 3.0 ), cos( p.y * 4.6 - t * 2.6 ) ) * 0.1;
    return a + b + c;
  }
  void main() {
    vec2 r = ripple( vWorld.xz, uTime );
    if ( uMirror < 0.01 ) {                       // modo leve: sem reflexo real; agua azul-esverdeada com ondas e brilho
      vec3 Vl = normalize( cameraPosition - vWorld );
      vec3 nl = normalize( vec3( r.x * 0.12, 1.0, r.y * 0.12 ) );
      float f = pow( 1.0 - clamp( Vl.y, 0.0, 1.0 ), 3.0 );
      vec3 cl = mix( vec3( 0.03, 0.17, 0.21 ), vec3( 0.42, 0.40, 0.46 ), f ) + vec3( 0.02, 0.05, 0.06 ) * ( r.x + r.y );
      cl += uSunCol * pow( max( dot( nl, normalize( Vl + uSunDir ) ), 0.0 ), 120.0 ) * 1.5;
      gl_FragColor = vec4( cl, 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    vec3 V = normalize( cameraPosition - vWorld );
    float k = 1.0 / max( vProj.w, 0.001 );
    vec2 uv = vProj.xy * k + r * 0.011;
    vec3 refl = texture2D( tReflect, uv ).rgb;
    // profundidade pelo perfil da ravina (uBed = z0, z1, profundidade): raso nas margens, fundo no meio
    float rz = ( vWorld.z - uBed.x ) / ( uBed.y - uBed.x );
    float bed = ( rz > 0.0 && rz < 1.0 ) ? -uBed.z * 0.5 * ( 1.0 - cos( 6.2831853 * rz ) ) : 0.0;
    float depth = clamp( uLevel - bed, 0.0, 8.0 );
    // refracao: o fundo e as pedras aparecem deslocados pela onda; o desvio some nas margens (raso) para nao puxar o que esta fora da agua
    vec2 suv = vScr.xy / vScr.w * 0.5 + 0.5;
    vec2 off = r * 0.035 * smoothstep( 0.0, 0.7, depth );
    vec3 refr = texture2D( tRefract, clamp( suv + off, 0.002, 0.998 ) ).rgb;
    vec3 absorb = exp( -depth * vec3( 0.50, 0.20, 0.15 ) );             // vermelho some primeiro: agua verde-azulada
    vec3 under = refr * absorb + uDeep * ( 1.0 - absorb );
    float fres = pow( 1.0 - clamp( V.y, 0.0, 1.0 ), 4.0 );
    float m = mix( uMirror, 1.0, fres ) * smoothstep( 0.0, 0.4, depth );
    vec3 col = mix( under, refl, m );
    vec3 n = normalize( vec3( r.x * 0.12, 1.0, r.y * 0.12 ) );
    vec3 Hh = normalize( V + uSunDir );
    col += uSunCol * pow( max( dot( n, Hh ), 0.0 ), 260.0 ) * 2.5;
    gl_FragColor = vec4( col, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class PlanarWater {
  /** box = {x0,x1,z0,z1}; level = altura (y) da superficie */
  constructor({ x0, x1, z0, z1, level, sunDir, mirror = 0.5, bed = [0, 1, 0], hide = [] }) {
    this.hide = hide;
    this.level = level;
    this.box = new THREE.Box3(new THREE.Vector3(x0, level - 1, z0), new THREE.Vector3(x1, level + 14, z1));
    this.rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, samples: 0 });
    this.rtR = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, samples: 0 });
    this.rtR.texture.generateMipmaps = false; this.rtR.texture.minFilter = THREE.LinearFilter;
    this.planeBelow = new THREE.Plane(new THREE.Vector3(0, -1, 0), level);
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.minFilter = THREE.LinearFilter;
    this.textureMatrix = new THREE.Matrix4();
    this.vcam = new THREE.PerspectiveCamera();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -level);
    this.frustum = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._tick = 0;
    this.uniforms = {
      tReflect: { value: this.rt.texture }, tRefract: { value: this.rtR.texture }, uLevel: { value: level }, uBed: { value: new THREE.Vector3(bed[0], bed[1], bed[2]) }, textureMatrix: { value: this.textureMatrix }, uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() }, uSunCol: { value: new THREE.Color(1.0, 0.72, 0.4) },
      uDeep: { value: new THREE.Color(0.012, 0.05, 0.06) }, uMirror: { value: mirror },
    };
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1); g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms }));
    this.mesh.position.set((x0 + x1) / 2, level, (z0 + z1) / 2);
    this.mesh.userData.noMerge = true; this.mesh.userData.noAuto = true; this.mesh.userData.dynamic = true;
    this.mesh.frustumCulled = true; this.mesh.renderOrder = 4;
  }

  tick(dt) { this.uniforms.uTime.value += dt; }

  /** desenha o reflexo (se a agua estiver a vista). Devolve true se desenhou. */
  render(renderer, scene, camera, everyN = 2) {
    camera.updateMatrixWorld();
    this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this._m);
    this.mesh.visible = this.frustum.intersectsBox(this.box) && camera.position.distanceTo(this.mesh.position) < 220;
    if (!this.mesh.visible) return false;
    if ((this._tick++ % everyN) !== 0) return false;
    // resolucao do reflexo: metade da tela, no maximo 640 de largura
    const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(128, Math.min(640, Math.round(sz.x * 0.5))), h = Math.max(96, Math.round(w * sz.y / sz.x));
    if (this.rt.width !== w || this.rt.height !== h) { this.rt.setSize(w, h); this.rtR.setSize(w, h); }
    // camera espelhada: posicao e direcao refletidas no plano y = level
    const c = camera, v = this.vcam, L = this.level;
    const dir = new THREE.Vector3(); c.getWorldDirection(dir);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion()));
    v.position.set(c.position.x, 2 * L - c.position.y, c.position.z);
    v.up.set(up.x, -up.y, up.z);
    v.lookAt(v.position.x + dir.x, v.position.y - dir.y, v.position.z + dir.z);
    v.near = c.near; v.far = Math.min(c.far, 450); v.fov = c.fov; v.aspect = c.aspect;
    v.updateProjectionMatrix(); v.updateMatrixWorld();
    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // desenha sem a propria agua e cortando o que esta abaixo do nivel
    const prevRT = renderer.getRenderTarget(), prevClip = renderer.clippingPlanes, prevAuto = renderer.shadowMap.autoUpdate;
    this.mesh.visible = false;
    renderer.clippingPlanes = [this.plane];
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, v);
    renderer.setRenderTarget(prevRT);
    renderer.clippingPlanes = prevClip;
    renderer.shadowMap.autoUpdate = prevAuto;
    // refracao: o que esta ABAIXO da superficie, visto pela camera de verdade (sem ceu, fundo escuro)
    const prevBg = scene.background, vis = this.hide.map((o) => o.visible);
    this.hide.forEach((o) => { o.visible = false; });
    scene.background = this._bg || (this._bg = new THREE.Color(0x04161a));
    renderer.clippingPlanes = [this.planeBelow];
    renderer.setRenderTarget(this.rtR);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(prevRT);
    renderer.clippingPlanes = prevClip;
    scene.background = prevBg;
    this.hide.forEach((o, i) => { o.visible = vis[i]; });
    renderer.shadowMap.autoUpdate = prevAuto;
    this.mesh.visible = true;
    return true;
  }
}

/** lago/poca em cratera: superficie escura e polida, reflete o ceu (ambiente) e o brilho do sol; sem desenho extra da cena */
export function makePondMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x06141a, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.9, fog: false, envMapIntensity: 0.75 });
  m.emissive = new THREE.Color(0x0b2a30); m.emissiveIntensity = 0.55;
  m.depthWrite = false;
  return m;
}

/** malha de quadradinhos (celulas de um lago) em y = level */
export function pondGeometry(basin) {
  const P = [], I = [], h = basin.cell * 0.75;
  basin.cells.forEach(([x, z], i) => {
    P.push(x - h, 0, z - h, x + h, 0, z - h, x + h, 0, z + h, x - h, 0, z + h);
    const b = i * 4; I.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const N = new Float32Array(P.length); for (let i = 1; i < N.length; i += 3) N[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}

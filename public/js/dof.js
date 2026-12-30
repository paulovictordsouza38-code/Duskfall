// Profundidade de campo: a cena vai para um alvo com profundidade; um passe final desfoca o que esta longe do personagem
// (foco = distancia camera -> personagem) e aplica tone mapping + cor de saida. Tudo em codigo.
import * as THREE from 'three';

export class DepthOfField {
  constructor(renderer, { samples = 0 } = {}) {
    this.renderer = renderer;
    this.samples = samples;
    this.enabled = true;
    this.strength = 0;            // 0..1, suavizado
    this.focus = 4;
    const half = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    this.depth = new THREE.DepthTexture(4, 4);
    this.depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples, depthTexture: this.depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.depth }, uNear: { value: 0.1 }, uFar: { value: 1000 }, uFocus: { value: 4 }, uStr: { value: 0 }, uAspect: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) }, uPrevVP: { value: new THREE.Matrix4() }, uInvVP: { value: new THREE.Matrix4() }, uMB: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        #include <common>
        #include <packing>
        uniform sampler2D tColor; uniform sampler2D tDepth;
        uniform float uNear, uFar, uFocus, uStr, uAspect, uMB; uniform vec2 uRes; uniform mat4 uPrevVP, uInvVP;
        varying vec2 vUv;
        float lin(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
        float coc(float d){
          float far = smoothstep(uFocus + 9.0, uFocus + 85.0, d);                 // fundo: desfoque cresce com a distancia
          float nr = 1.0 - smoothstep(uFocus * 0.15, uFocus * 0.6, d);            // bem perto da lente: leve
          return clamp(max(far, nr * 0.35) * uStr, 0.0, 1.0);
        }
        void main(){
          float d0 = lin(vUv);
          float c0 = coc(d0);
          vec3 col = texture2D(tColor, vUv).rgb;
          if (c0 > 0.01) {
            float r = c0 * 0.012;                                                   // raio em fracao da altura da tela
            vec3 acc = col; float wsum = 1.0;
            for (int i = 1; i < 16; i++) {
              float fi = float(i);
              float a = fi * 2.39996;                                               // angulo de ouro
              float rr = sqrt(fi / 16.0) * r;
              vec2 o = vec2(cos(a) * rr / uAspect, sin(a) * rr);
              vec2 uv = vUv + o;
              float di = lin(uv);
              float w = (coc(di) > 0.02 || di > d0) ? 1.0 : 0.0;                    // nitido e mais perto nao vaza sobre o fundo
              acc += texture2D(tColor, uv).rgb * w; wsum += w;
            }
            col = acc / wsum;
          }
          if (uMB > 0.01) {                                                         // desfoque de movimento: reprojeta o pixel com a camera do quadro anterior
            float rawD = texture2D(tDepth, vUv).x;
            vec4 wp = uInvVP * vec4(vUv * 2.0 - 1.0, rawD * 2.0 - 1.0, 1.0); wp /= wp.w;
            vec4 pp = uPrevVP * wp; vec2 puv = pp.xy / pp.w * 0.5 + 0.5;
            vec2 vel = (vUv - puv) * uMB * smoothstep(1.2, 4.5, abs(d0 - uFocus));  // perto do personagem (que anda junto com a camera) fica nitido
            float vl = length(vel); if (vl > 0.035) vel *= 0.035 / vl;
            if (vl > 0.0007) {
              vec3 m = vec3(0.0);
              for (int i = 0; i < 9; i++) { float t = float(i) / 8.0 - 0.5; m += texture2D(tColor, vUv + vel * t).rgb; }
              m /= 9.0;
              col = c0 > 0.01 ? mix(col, m, 0.5) : m;
            }
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mb = 0; this.vp = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); this.hasPrev = false;
  }
  resize() {
    const v = new THREE.Vector2(); this.renderer.getDrawingBufferSize(v);
    const w = Math.max(2, v.x | 0), h = Math.max(2, v.y | 0);
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.mat.uniforms.uAspect.value = w / h; this.mat.uniforms.uRes.value.set(w, h);
  }
  // want: desejado (0/1); focus: distancia ate o personagem
  render(scene, camera, want, focus, dt, mbWant = 0) {
    const k = Math.min(1, 6 * dt);
    this.strength += ((want ? 1 : 0) - this.strength) * k;
    this.focus += (focus - this.focus) * Math.min(1, 8 * dt);
    this.mb += (mbWant - this.mb) * Math.min(1, 7 * dt);
    camera.updateMatrixWorld();
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.strength < 0.015 && !want && this.mb < 0.02) { this.prevVP.copy(this.vp); this.hasPrev = true; this.renderer.setRenderTarget(null); this.renderer.render(scene, camera); return false; }
    this.resize();
    const u = this.mat.uniforms;
    u.uMB.value = this.hasPrev ? this.mb : 0; u.uPrevVP.value.copy(this.prevVP); u.uInvVP.value.copy(this.vp).invert();
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uFocus.value = this.focus; u.uStr.value = this.strength;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.cam);
    this.prevVP.copy(this.vp); this.hasPrev = true;
    return true;
  }
}

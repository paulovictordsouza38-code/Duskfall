// Profundidade de campo: a cena vai para um alvo com profundidade; um passe final desfoca o que esta longe do personagem
// (foco = distancia camera -> personagem) e aplica tone mapping + cor de saida. Tudo em codigo.
import * as THREE from 'three';

export class DepthOfField {
  constructor(renderer, { samples = 0, taps = 16 } = {}) {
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
      defines: { TAPS: taps },
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.depth }, uNear: { value: 0.1 }, uFar: { value: 1000 }, uFocus: { value: 4 }, uStr: { value: 0 }, uAspect: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) }, uPrevVP: { value: new THREE.Matrix4() }, uInvVP: { value: new THREE.Matrix4() }, uMB: { value: 0 }, tBloom1: { value: null }, tBloom2: { value: null }, uBloom: { value: 0.0 }, uTime: { value: 0 }, uGrade: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        #include <common>
        #include <packing>
        uniform sampler2D tColor; uniform sampler2D tDepth;
        uniform sampler2D tBloom1; uniform sampler2D tBloom2; uniform float uBloom, uTime, uGrade;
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
            for (int i = 1; i < TAPS; i++) {
              float fi = float(i);
              float a = fi * 2.39996;                                               // angulo de ouro
              float rr = sqrt(fi / float(TAPS)) * r;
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
          col += (texture2D(tBloom1, vUv).rgb * 0.7 + texture2D(tBloom2, vUv).rgb * 0.9) * uBloom;   // bloom (HDR, antes do tone mapping)
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          // correcao de cor de cinema (ja em sRGB): sombras azul-petroleo, luzes quentes, contraste em S, saturacao, vinheta e grao leve
          vec3 c = gl_FragColor.rgb;
          float L = dot(c, vec3(0.299, 0.587, 0.114));
          c = mix(c, c * vec3(0.90, 1.0, 1.08), (1.0 - smoothstep(0.0, 0.5, L)) * 0.7 * uGrade);
          c = mix(c, c * vec3(1.08, 1.0, 0.88), smoothstep(0.45, 1.0, L) * 0.8 * uGrade);
          c = mix(vec3(L), c, 1.0 + 0.10 * uGrade);
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.35 * uGrade);
          vec2 q = vUv - 0.5; q.x *= uAspect;
          c *= 1.0 - 0.30 * uGrade * smoothstep(0.35, 0.95, length(q));
          c += (fract(sin(dot(vUv * uRes + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.018 * uGrade;
          gl_FragColor.rgb = clamp(c, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    const rtOpt = { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.bA = new THREE.WebGLRenderTarget(4, 4, rtOpt); this.bB = new THREE.WebGLRenderTarget(4, 4, rtOpt);
    this.cA = new THREE.WebGLRenderTarget(4, 4, rtOpt); this.cB = new THREE.WebGLRenderTarget(4, 4, rtOpt);
    for (const t of [this.bA, this.bB, this.cA, this.cB]) t.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.mat.uniforms.tBloom1.value = this.bA.texture; this.mat.uniforms.tBloom2.value = this.cA.texture;
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    this.matBright = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, th: { value: 1 } }, vertexShader: vs, depthTest: false, depthWrite: false, toneMapped: false,
      fragmentShader: `uniform sampler2D t; uniform vec2 px; uniform float th; varying vec2 vUv;
        vec3 pick(vec2 uv){ vec3 c = texture2D(t, uv).rgb; if (th < 0.5) return c; float l = max(c.r, max(c.g, c.b)); float k = clamp((l - 0.85) / 0.6, 0.0, 1.0); return c * k * k * (3.0 - 2.0 * k); }
        void main(){ vec3 s = pick(vUv + px * vec2(-1.0, -1.0)) + pick(vUv + px * vec2(1.0, -1.0)) + pick(vUv + px * vec2(-1.0, 1.0)) + pick(vUv + px * vec2(1.0, 1.0));
          gl_FragColor = vec4(min(s * 0.25, vec3(6.0)), 1.0); }` });
    this.matBlur = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } }, vertexShader: vs, depthTest: false, depthWrite: false, toneMapped: false,
      fragmentShader: `uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
        void main(){ vec3 s = texture2D(t, vUv).rgb * 0.2270;
          s += (texture2D(t, vUv + dir * 1.3846).rgb + texture2D(t, vUv - dir * 1.3846).rgb) * 0.3162;
          s += (texture2D(t, vUv + dir * 3.2308).rgb + texture2D(t, vUv - dir * 3.2308).rgb) * 0.0703;
          gl_FragColor = vec4(s, 1.0); }` });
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
    if (this.rt.width !== w || this.rt.height !== h) {
      this.rt.setSize(w, h);
      const a = Math.max(2, w >> 2), b = Math.max(2, h >> 2), c = Math.max(2, w >> 3), e = Math.max(2, h >> 3);
      this.bA.setSize(a, b); this.bB.setSize(a, b); this.cA.setSize(c, e); this.cB.setSize(c, e);
    }
    this.mat.uniforms.uAspect.value = w / h; this.mat.uniforms.uRes.value.set(w, h);
  }
  pass(mat, tex, target, name, x, y) {
    mat.uniforms.t.value = tex;
    if (name === 'px') { mat.uniforms.px.value.set(x, y); mat.uniforms.th.value = y > 0 ? 1 : 0; } else mat.uniforms.dir.value.set(x, y);
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }
  // want: desejado (0/1); focus: distancia ate o personagem
  render(scene, camera, want, focus, dt, mbWant = 0, post = false) {
    const k = Math.min(1, 6 * dt);
    this.strength += ((want ? 1 : 0) - this.strength) * k;
    this.focus += (focus - this.focus) * Math.min(1, 8 * dt);
    this.mb += (mbWant - this.mb) * Math.min(1, 7 * dt);
    camera.updateMatrixWorld();
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.strength < 0.015 && !want && this.mb < 0.02 && !post) { this.prevVP.copy(this.vp); this.hasPrev = true; this.renderer.setRenderTarget(null); this.renderer.render(scene, camera); return false; }
    this.resize();
    const u = this.mat.uniforms;
    u.uMB.value = this.hasPrev ? this.mb : 0; u.uPrevVP.value.copy(this.prevVP); u.uInvVP.value.copy(this.vp).invert();
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uFocus.value = this.focus; u.uStr.value = this.strength;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.pass(this.matBright, this.rt.texture, this.bA, 'px', 1 / this.rt.width, 1 / this.rt.height);
    this.pass(this.matBlur, this.bA.texture, this.bB, 'dir', 1 / this.bA.width, 0); this.pass(this.matBlur, this.bB.texture, this.bA, 'dir', 0, 1 / this.bA.height);
    this.pass(this.matBright, this.bA.texture, this.cA, 'px', 0.5 / this.bA.width, 0);           // desce de escala (sem filtro de brilho: ja filtrado)
    this.pass(this.matBlur, this.cA.texture, this.cB, 'dir', 1 / this.cA.width, 0); this.pass(this.matBlur, this.cB.texture, this.cA, 'dir', 0, 1 / this.cA.height);
    u.uBloom.value = post ? 0.55 : 0; u.uGrade.value = post ? 1 : 0; u.uTime.value = (u.uTime.value + dt * 7) % 97;
    this.renderer.setRenderTarget(null);
    this.quad.material = this.mat;
    this.renderer.render(this.scene, this.cam);
    this.prevVP.copy(this.vp); this.hasPrev = true;
    return true;
  }
}

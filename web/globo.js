"use strict";
/* O planeta à noite. Cada torre de luz é um quadrado de 0,25 grau com imóveis embargados pelo Ibama que o Sicar ainda não marca; a altura é a
   quantidade. Usa a three.js (tres.js). Só desenha: quem decide para onde olhar é entrada.js. */
const Globo = (() => {
  const FOV = 32, RAD = Math.PI / 180, TAN = Math.tan(FOV / 2 * RAD), R = 6378137, FOTO = [-9350000, -4350000, -3550000, 1450000];
  const lim = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  function montar(tela, luzes, linhas, avisos, foto = "img/brasil.webp") {
    const T = TRES, ponto = (lo, la, r = 1, v = new T.Vector3()) => { lo *= RAD; la *= RAD; const c = Math.cos(la) * r; return v.set(c * Math.sin(lo), Math.sin(la) * r, c * Math.cos(lo)) };
    const gl = new T.WebGLRenderer({ canvas: tela, antialias: true, alpha: false, powerPreference: "high-performance" }), cena = new T.Scene(), cam = new T.PerspectiveCamera(FOV, 1, .002, 60);
    gl.setClearColor(0x050f14, 1);
    const u = { noite: { value: 0 }, luz: { value: 0 }, torre: { value: 1 }, px: { value: 1 }, alt: { value: 1 }, sel: { value: -1 }, esc: { value: 1 }, uf: { value: -1 } }, lua = { value: ponto(-88, 28) };
    let W = 1, H = 1, vivas = 0, perdido = false; const chegou = () => { if (++vivas === 2) avisos.pronto() };
    tela.addEventListener("webglcontextlost", e => { e.preventDefault(); perdido = true; avisos.perdeu() });

    /* ---------- a Terra ---------- */
    const carrega = new T.TextureLoader(), t1 = carrega.load("img/terra.webp", chegou, undefined, avisos.perdeu), t2 = carrega.load(foto, chegou, undefined, avisos.perdeu);
    t1.generateMipmaps = false; t1.minFilter = T.LinearFilter; t2.minFilter = T.LinearMipmapLinearFilter; t2.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    cena.add(new T.Mesh(new T.SphereGeometry(1, 192, 128), new T.ShaderMaterial({
      uniforms: { t1: { value: t1 }, t2: { value: t2 }, noite: u.noite, lua },
      vertexShader: `varying vec3 n; varying vec3 v; void main(){ n=normalize(position); vec4 p=modelMatrix*vec4(position,1.); v=normalize(cameraPosition-p.xyz); gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `precision highp float; varying vec3 n; varying vec3 v; uniform sampler2D t1,t2; uniform float noite; uniform vec3 lua;
        void main(){ vec3 m=normalize(n); float lo=atan(m.x,m.z), la=asin(clamp(m.y,-1.,1.));
          vec3 c=texture2D(t1,vec2(lo/6.2831853+.5,la/3.1415927+.5)).rgb;
          float mx=lo*${R}.0, my=${R}.0*log(tan(.78539816+clamp(la,-1.4,1.4)*.5));
          vec2 p=vec2((mx-(${FOTO[0]}.0))/${FOTO[2] - FOTO[0]}.0,(my-(${FOTO[1]}.0))/${FOTO[3] - FOTO[1]}.0);
          vec2 b=smoothstep(0.,.07,p)*smoothstep(0.,.07,1.-p); c=mix(c,texture2D(t2,clamp(p,0.,1.)).rgb,b.x*b.y);
          float l=dot(m,lua); c*=mix(.42,1.25,smoothstep(-.35,1.,l));
          c=mix(c,c*vec3(.42,.52,.58)+vec3(.0,.004,.006),noite);
          float f=pow(1.-max(dot(m,normalize(v)),0.),3.2); c+=vec3(.16,.33,.34)*f*mix(.55,1.,smoothstep(-.4,.9,l));
          gl_FragColor=vec4(c,1.); }` })));
    cena.add(new T.Mesh(new T.SphereGeometry(1.13, 96, 64), new T.ShaderMaterial({ side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { lua },
      vertexShader: `varying vec3 n; varying vec3 p; void main(){ n=normalize(position); vec4 q=modelMatrix*vec4(position,1.); p=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`,
      fragmentShader: `precision highp float; varying vec3 n; varying vec3 p; uniform vec3 lua; void main(){ vec3 d=normalize(p-cameraPosition); float h=length(cross(cameraPosition,d));
        float a=(exp(-max(h-1.,0.)*42.)*step(1.,h+.004)*.62+exp(-max(h-1.,0.)*13.)*.16)*smoothstep(1.128,1.05,h); gl_FragColor=vec4(vec3(.34,.62,.62)*a*mix(.35,1.1,smoothstep(-.6,.9,dot(n,lua))),1.); }` })));

    /* ---------- estrelas e divisas ---------- */
    const geo = (a, k = {}) => { const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(a), 3)); for (const n in k) g.setAttribute(n, new T.BufferAttribute(k[n][0], k[n][1])); return g };
    { const a = [], s = new Float32Array(900); for (let i = 0; i < 900; i++) { const z = Math.random() * 2 - 1, t = Math.random() * 6.283, r = Math.sqrt(1 - z * z) * 30; a.push(r * Math.cos(t), z * 30, r * Math.sin(t)); s[i] = Math.random() ** 4 }
      cena.add(new T.Points(geo(a, { s: [s, 1] }), new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: u.px },
        vertexShader: `attribute float s; varying float a; uniform float px; void main(){ a=.18+.7*s; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_PointSize=(1.+1.6*s)*px; }`,
        fragmentShader: `varying float a; void main(){ gl_FragColor=vec4(vec3(.82,.92,.95)*a,a); }` }))) }
    const tracos = (ls, cor, op, r) => { const v = []; for (const l of ls) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], q = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 1.2)); for (let k = 0; k < q; k++) for (const t of [k / q, (k + 1) / q]) v.push(...ponto(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r).toArray()) }
      const m = new T.LineSegments(geo(v), new T.LineBasicMaterial({ color: cor, transparent: true, opacity: op, depthWrite: false })); cena.add(m); return m };
    const estados = tracos(linhas.estados, 0x9fc7bd, .2, 1.0012); tracos(linhas.contorno, 0xcfeee4, .5, 1.0014);

    /* ---------- torres de luz ---------- */
    const n = luzes.length, cpos = new Float32Array(n * 3), dado = new Float32Array(n * 3), dono = new Float32Array(luzes.map(l => l.uf)), v = new T.Vector3(), maior = Math.max(...luzes.map(l => l.n)), pos = [], id = [];
    luzes.forEach((l, i) => { ponto(l.lo, l.la, 1, v); cpos.set([v.x, v.y, v.z], i * 3); l.h = .005 + .15 * (l.n / maior) ** .6; dado.set([l.h, l.t, i], i * 3) });
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, z], i, c) => { const [x2, z2] = c[(i + 1) % 4], o = pos.length / 3; pos.push(x, 0, z, x2, 0, z2, x2, 1, z2, x, 1, z); id.push(o, o + 1, o + 2, o, o + 2, o + 3) }); pos.push(-1, 1, -1, 1, 1, -1, 1, 1, 1, -1, 1, 1); id.push(16, 17, 18, 16, 18, 19);
    const gt = new T.InstancedBufferGeometry(); gt.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3)); gt.setIndex(id); gt.setAttribute("c", new T.InstancedBufferAttribute(cpos, 3)); gt.setAttribute("d", new T.InstancedBufferAttribute(dado, 3)); gt.setAttribute("dono", new T.InstancedBufferAttribute(dono, 1)); gt.instanceCount = n;
    const torres = new T.Mesh(gt, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.CustomBlending, blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, side: 2, uniforms: u,
      vertexShader: `attribute vec3 c,d; attribute float dono; uniform float luz,torre,sel,esc,uf; varying float y,s,h,f; void main(){ f=uf<0.||abs(uf-dono)<.5?1.:.22; vec3 up=normalize(c), e=normalize(cross(vec3(0.,1.,0.),up)), n=cross(up,e);
        float k=clamp((luz-d.y)/.09,0.,1.); k=1.-pow(1.-k,3.); y=position.y; h=d.x; s=step(abs(sel-d.z),.5); float w=.00125*esc*(1.+s*.5)*step(.001,k);
        vec3 p=up*(1.0006+d.x*esc*k*position.y*torre)+e*position.x*w+n*position.z*w; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `precision highp float; varying float y,s,h,f; uniform float torre; void main(){ vec3 c=mix(vec3(.80,.27,.06),mix(vec3(.98,.62,.27),vec3(1.,.90,.68),smoothstep(.012,.05,h)),smoothstep(0.,1.,y)); float a=mix(.55,1.,y)*mix(.72,1.,smoothstep(.006,.04,h)); gl_FragColor=vec4(mix(c,vec3(1.),s)*a*(1.+s)*torre*f,1.); }` }));
    torres.frustumCulled = false; cena.add(torres);
    const disco = `precision mediump float; varying float a; varying vec3 c; void main(){ float r=length(gl_PointCoord-.5)*2.; `;
    const brilho = new T.Points(geo(cpos, { d: [dado, 3], dono: [dono, 1] }), new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending, uniforms: u,
      vertexShader: `attribute vec3 d; attribute float dono; uniform float luz,px,alt,torre,esc,uf; varying float a; varying vec3 c; void main(){ c=vec3(1.,.60,.26); float t=luz-d.y, k=clamp(t/.05,0.,1.), f=exp(-max(t,0.)*11.)*step(0.,t); vec4 p=modelViewMatrix*vec4(position*1.001,1.);
        float frente=dot(normalize(cameraPosition-position),normalize(position)); a=k*(.05+min(.30,d.x*2.6)+f*1.)*smoothstep(.02,.2,frente)*torre*(uf<0.||abs(uf-dono)<.5?1.:.2); gl_Position=projectionMatrix*p; gl_PointSize=(.0105+d.x*.20+f*.018)*esc*alt/-p.z*px; }`,
      fragmentShader: disco + `gl_FragColor=vec4(c*pow(max(0.,1.-r),2.6)*a,1.); }` }));
    brilho.frustumCulled = false; cena.add(brilho);

    /* ---------- a lista de quem consulta: um ponto por município, na cor do que foi achado ---------- */
    let marcas = null, postas = [];
    const matMarca = new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: u,
      vertexShader: `attribute vec4 d; uniform float px; varying float a; varying vec3 c; void main(){ c=d.rgb; vec4 p=modelViewMatrix*vec4(position*1.001,1.); a=smoothstep(.02,.1,dot(normalize(cameraPosition-position),normalize(position))); gl_Position=projectionMatrix*p; gl_PointSize=d.a*px; }`,
      fragmentShader: disco + `float m=smoothstep(1.,.86,r), b=smoothstep(.72,.62,r); gl_FragColor=vec4(mix(vec3(1.),c,b),m*a); }` });

    /* ---------- câmera ---------- */
    /* v: onde olha (lo, la), metros de mapa por ponto da tela (mpp), inclinação e onde o alvo cai na tela, a partir do centro (ox, oy). */
    const P = new T.Vector3(), Up = new T.Vector3(), Nn = new T.Vector3(), E = new T.Vector3(), Y = new T.Vector3(0, 1, 0), raio = new T.Vector3();
    function mirar(v) {
      const d = v.mpp * Math.cos(v.la * RAD) * H / (2 * TAN * R), c = Math.cos(v.inc * RAD), s = Math.sin(v.inc * RAD); ponto(v.lo, v.la, 1, P); Up.copy(P); E.crossVectors(Y, Up).normalize(); Nn.crossVectors(Up, E);
      cam.position.copy(P).addScaledVector(Up, d * c).addScaledVector(Nn, -d * s); cam.up.copy(Nn); cam.lookAt(P); cam.near = Math.max(.0004, d * .08); cam.far = d + 40; cam.aspect = W / H; cam.setViewOffset(W, H, -v.ox, -v.oy, W, H); u.alt.value = H / (2 * TAN); cam.updateMatrixWorld();
    }
    const naTela = (lo, la, r = 1) => { const p = ponto(lo, la, r).project(cam); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H] };
    return {
      u, get perdido() { return perdido },
      medir(w, h, dpr) { W = w; H = h; gl.setPixelRatio(dpr); gl.setSize(w, h, false); u.px.value = dpr },
      desenhar(v) { if (perdido) return; mirar(v); estados.material.opacity = .2 + .35 * (1 - u.noite.value); gl.render(cena, cam) },
      /* lon e lat do chão sob um ponto da tela, ou null se for o céu */
      embaixo(v, x, y) {
        mirar(v); raio.set(x / W * 2 - 1, 1 - y / H * 2, .5).unproject(cam).sub(cam.position).normalize(); const o = cam.position, b = o.dot(raio), q = b * b - o.dot(o) + 1; if (q < 0) return null;
        const p = P.copy(o).addScaledVector(raio, -b - Math.sqrt(q)); return [Math.atan2(p.x, p.z) / RAD, Math.asin(lim(p.y, -1, 1)) / RAD];
      },
      naTela(v, lo, la, r) { mirar(v); return naTela(lo, la, r) },
      /* lista: [{lo, la, cor: [r, g, b] de 0 a 1, tam}] */
      marcar(lista) { if (marcas) { cena.remove(marcas); marcas.geometry.dispose(); marcas = null } postas = lista || []; if (!postas.length) return; const p = [], d = new Float32Array(postas.length * 4); postas.forEach((m, i) => { p.push(...ponto(m.lo, m.la).toArray()); d.set([...m.cor, m.tam], i * 4) }); marcas = new T.Points(geo(p, { d: [d, 4] }), matMarca); marcas.frustumCulled = false; cena.add(marcas) },
      marcaEm(v, x, y) { mirar(v); let m = -1, perto = 26; postas.forEach((p, i) => { const [a, b] = naTela(p.lo, p.la), d = Math.hypot(a - x, b - y); if (d < perto) { perto = d; m = i } }); return m },
    };
  }
  return { montar, TAN, R };
})();

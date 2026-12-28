(() => {
  'use strict';
  const hero = document.querySelector('.hero');
  const canvas = document.getElementById('lights');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl', {
    alpha:true, antialias:false, depth:false, powerPreference:'low-power'
  });
  // The CSS sky remains available with software rendering or a lost context.
  if (!gl) return;

  // Displace a ribbon at its vertices. No full-screen noise pass and no
  // CPU drawing of separate gradients for every column of the aurora.
  const vertex = `
    attribute vec4 data;
    uniform vec2 viewport;
    uniform float time, ratio;
    uniform mediump float layer;
    uniform vec3 mood;
    varying mediump vec3 color;
    varying mediump float v;
    void main() {
      vec2 pos = data.xy;
      gl_PointSize = 1.;
      if (layer > 1.5) {
        float phase = data.z;
        float extra = step(viewport.x*viewport.y/3300., data.w);
        float a = mix(1.,mood.y,extra) * (1.-.72*mood.z);
        float radius = .26+1.04*pow(fract(phase*5.34),5.);
        gl_PointSize = max(2.,radius*3.*ratio);
        a *= min(1.,radius*ratio*1.5) * (.58+.32*sin(time*.94+phase));
        pos.x += 3.*sin(time*.11+phase)/viewport.x;
        color = vec3(.80,.92,1.)*a;
        v = 0.;
      } else {
        float t = time*.24;
        float s = pos.x + .012*sin(t*.7+7.*pos.x);
        float sweep = .168+.084*sin(6.8*s-2.17+t*.23)+.032*sin(15.*s-5.7+sin(t*.4)*.6);
        float fold = .016*sin(25.*s+t*.48)+.008*sin(53.*s-1.9+t*.28);
        float y = sweep+mix(fold*.68+.024*cos(14.*s+t*.7),.092+fold*.58,layer);
        float envelope = smoothstep(.12,.56,pos.x)*(.66+.34*cos(10.*s+t*.65));
        float rays = .81+.095*sin(151.*s+t)+.055*cos(531.*s-3.*t)+.07*sin(889.*s+t);
        float height = .27+.07*sin(14.*s+t*.38)+.055*cos(28.*s-1.4);
        v = pos.y;
        float dy = height*(v-.84);
        pos.x -= dy*(.14+.15*cos(pos.x*6.+t*.4))*viewport.y/viewport.x;
        pos.y = y*mix(.72,1.,smoothstep(520.,820.,viewport.x))+dy;
        color = mood.x*envelope*rays*mix(vec3(.36,.89,1.),vec3(.45,.39,1.),layer);
      }
      gl_Position = vec4(pos.x*2.-1.,1.-pos.y*2./.58,0.,1.);
    }`;
  const fragment = `
    precision mediump float;
    uniform float layer;
    varying vec3 color;
    varying float v;
    void main() {
      float a;
      if (layer>1.5) {
        vec2 d = gl_PointCoord*2.-1.;
        a = 1.-smoothstep(.04,.98,dot(d,d));
      } else {
        float y = v-.835;
        float body = exp2(-12.*(v-.69)*(v-.69));
        float glow = .42*exp2(-260.*y*y)+.36*body;
        a = glow*(1.-smoothstep(.84,1.,v))*mix(1.,.72,layer);
      }
      gl_FragColor = vec4(color*a,a);
    }`;

  const data = [];
  const segments = 640;
  for (let i=0; i<=segments; i++) {
    for (const edge of [0,1]) data.push(i/segments,edge,0,0);
  }
  const ribbon = data.length/4;
  let seed = 171;
  const random = () => (seed=seed*16807%2147483647)/2147483647;
  for (let i=0;i<950;i++) {
    const x = random(), y = random()*.58;
    if (y<.49-.23*x+.04*Math.sin(x*16)) data.push(x,y,random()*6.283,i);
  }
  const stars = data.length/4-ribbon;
  const uniforms = {};
  let program, frame, previous, time = 0, visible = false;
  const mood = [1,0,0];
  function setup() {
    program = gl.createProgram();
    for (const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader,src);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
      console.warn('Clover sky',gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      program = null;
      return;
    }
    gl.useProgram(program);
    const a = gl.getAttribLocation(program,'data');
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a,4,gl.FLOAT,false,0,0);
    for (const name of ['viewport','time','layer','ratio','mood']) {
      uniforms[name] = gl.getUniformLocation(program,name);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE);
    hero.classList.add('sky-ready');
    resize();
  }
  function resize() {
    if (!program) return;
    const w = hero.clientWidth, h = hero.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio,1.65,2200/w);
    const width = Math.round(w*dpr), height = Math.round(h*.58*dpr);
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0,0,width,height);
    gl.uniform2f(uniforms.viewport,w,h);
    gl.uniform1f(uniforms.ratio,dpr);
    schedule();
  }
  function draw(now) {
    frame = 0;
    if (!program || !visible || document.hidden) return;
    const dt = previous===undefined ? 0 : Math.min(.05,(now-previous)*.001);
    previous = now;
    time += dt;
    const target = Number(hero.dataset.scene);
    const blend = reduced.matches ? 1 : 1-Math.exp(-dt*5.6);
    for (let i=0; i<3; i++) mood[i] += ((i===target?1:0)-mood[i])*blend;
    gl.uniform1f(uniforms.time,time);
    gl.uniform3f(uniforms.mood,...mood);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (mood[0]>.001) {
      for (let layer=0;layer<2;layer++) {
        gl.uniform1f(uniforms.layer,layer);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,ribbon);
      }
    }
    gl.uniform1f(uniforms.layer,2);
    gl.drawArrays(gl.POINTS,ribbon,stars);
    if (!reduced.matches) frame = requestAnimationFrame(draw);
  }
  function schedule() {
    if (!program || !visible || document.hidden) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previous = undefined;
    } else if (!frame) frame = requestAnimationFrame(draw);
  }
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    hero.classList.remove('sky-ready');
    program = null;
    schedule();
  });
  canvas.addEventListener('webglcontextrestored',setup);
  new ResizeObserver(resize).observe(hero);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(canvas);
  new MutationObserver(schedule).observe(hero,{attributes:true,attributeFilter:['data-scene']});
  document.addEventListener('visibilitychange',schedule);
  reduced.addEventListener('change',schedule);
  setup();
})();

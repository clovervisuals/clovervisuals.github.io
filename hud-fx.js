(() => {
  'use strict';
  // One transparent layer for the entire preview. The image and all controls
  // remain ordinary DOM elements, including when hardware acceleration is off.
  const canvas = document.querySelector('#demo-fx');
  const hud = document.querySelector('#hud');
  const panels = [...hud.querySelectorAll('[data-panel]')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let gl, scene, rects = [], raf, previous, time = 0, visible = false;
  let width = 0, height = 0, dirty = true;
  let pointer = null, intensity = 0;
  const mouse = [0,0], light = [0,0];
  const vertex = `
    attribute vec2 corner;
    uniform vec2 viewport;
    uniform vec4 box;
    varying vec2 point;
    void main(){
      point = box.xy + corner * box.zw;
      gl_Position = vec4(point / viewport * vec2(2.,-2.) + vec2(-1.,1.),0.,1.);
    }`;
  const fragment = `
    precision highp float;
    varying vec2 point;
    uniform vec4 box;
    uniform vec2 viewport, pointer;
    uniform float radius, clock, density, pixel, intensity;
    // Port of clovervisuals:shaders/core/hud_panel/fragment.fsh.
    float shower(vec2 pos, float cell, float speed, float nearLayer) {
      vec2 q = mat2(.8,-.6,.6,.8)*pos/cell;
      q.y -= speed*clock;
      vec2 id = mod(floor(q),64.);
      vec3 h = fract(id.xyx*vec3(.1031,.11369,.13787));
      h += dot(h,h.yzx+19.19);
      vec3 seed = fract((h.xxy+h.yzz)*h.zyx);
      vec2 v = (fract(q)-vec2(.16+.68*seed.x,.39+.46*seed.y))*cell;
      float r = max(.9+.48*nearLayer,.71*pixel*density);
      float r2 = dot(v,v)/(r*r);
      float head = exp2(-1.6*r2)+.15*exp2(-.18*r2);
      float trail = max(0.,1.+v.y/(cell*.36));
      float tail = step(v.y,0.)*trail*trail*exp2(-3.5*v.x*v.x/(r*r));
      return (head+.54*nearLayer*tail)*(.38+.62*seed.z);
    }
    void main(){
      vec2 uv = point / viewport;
      vec2 d = (point-pointer)/viewport.x;
      float light = intensity*exp2(-dot(d,d)*74.);
      vec3 tint = mix(vec3(.53,.43,1.),vec3(.44,.87,1.),.5+.5*sin(3.*uv.x+clock*.58));
      if (radius < 0.) {
        float y = uv.y + .073*sin(uv.x*8.+clock*.45)+.03*sin(uv.x*15.-clock*.37);
        float arc = exp2(-105.*(y-.14)*(y-.14));
        float mist = .55+.45*sin(uv.x*11.+clock*.38+y*5.);
        float opacity = (.16*arc*mist+.04*light)*(1.-smoothstep(.26,.53,uv.y));
        gl_FragColor = vec4(tint*opacity,opacity);
      } else {
        vec2 h = box.zw*.5;
        vec2 p = point-box.xy-h;
        vec2 q = abs(p)-h+vec2(radius+5.);
        float sd = length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
        float rim = exp2(-sd*sd*1.4);
        float halo = exp2(-sd*sd*.19);
        float glint = .5+.5*sin(p.x/max(1.,h.x)*2.3+p.y/max(1.,h.y)+clock*1.35+box.x*.04);
        float stars = 0.;
        if(sd<0.) {
          vec2 pos = point*density;
          stars = .44*shower(pos,35.,.375,0.)+shower(pos+vec2(31.,9.),57.,.875,1.);
        }
        float edge = (.029*halo+.095*rim)*(.25+.67*glint+light);
        float dust = .48*stars*smoothstep(0.,7./density,-sd);
        float sheen = .08*light*(1.-smoothstep(-2.,0.,sd));
        gl_FragColor = vec4(tint*(edge+sheen)+vec3(.86,.84,1.)*dust,min(1.,edge+sheen+dust));
      }
    }`;
  function setup() {
    gl = canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,powerPreference:'low-power'});
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,code);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
      console.warn('Clover HUD',gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer(), a = gl.getAttribLocation(program,'corner');
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    scene = {};
    for (const key of ['box','radius','viewport','pointer','clock','density','pixel','intensity']) scene[key] = gl.getUniformLocation(program,key);
    hud.classList.add('gpu');
  }
  function measure() {
    const bounds = canvas.getBoundingClientRect();
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height || !bounds.width) return;
    const unzoom = width/bounds.width;
    const scale = Math.min(2,devicePixelRatio,2048/width);
    gl.uniform1f(scene.pixel,1/scale);
    const w = Math.round(width*scale), h = Math.round(height*scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      gl.viewport(0,0,w,h);
    }
    rects = [];
    const expanded = hud.querySelector('.island').getAttribute('aria-expanded')==='true';
    if (!hud.hidden) for (const panel of panels) {
      if (panel.dataset.panel===(expanded?'island':'player')) continue;
      const r = panel.getBoundingClientRect();
      if (!r.width) continue;
      const s = r.width*unzoom/panel.width;
      const add = (x,y,w,h,radius,density=1) => {
        rects.push([(r.x-bounds.x)*unzoom+x*s-5,(r.y-bounds.y)*unzoom+y*s-5,w*s+10,h*s+10,
          Math.min(radius,h*.5)*s,density/(2*s)]);
      };
      if (panel.dataset.panel==='keys') {
        add(180.5,32,132,132,23,2.25);
        for (const x of [32,180.5,329]) add(x,180.5,132,132,23,2.25);
        for (const x of [32,256.4]) add(x,329,204.6,132,23,2.25);
        add(32,477.5,429,62.7,23,2.25);
      } else {
        add(32,32,panel.width-64,panel.height-64,['island','player'].includes(panel.dataset.panel)?52:28);
      }
    }
    dirty = false;
  }
  function draw(x,y,w,h,radius,density=1) {
    gl.uniform1f(scene.density,density);
    gl.uniform4f(scene.box,x,y,w,h);
    gl.uniform1f(scene.radius,radius);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  function active() {
    return visible && !hud.hidden && !document.hidden && !reduce.matches;
  }
  function animate(now) {
    raf = 0;
    if (!active() || !scene) return;
    const dt = previous===undefined ? 0 : Math.min(.05,(now-previous)*.001);
    previous = now;
    time += dt;
    if (dirty) measure();
    if (width && height) {
      const follow = 1-Math.exp(-dt*23);
      if (pointer?.moved) {
        const r = canvas.getBoundingClientRect();
        mouse[0] = (pointer.x-r.left)*width/r.width;
        mouse[1] = (pointer.y-r.top)*height/r.height;
        if (intensity<.01) { light[0]=mouse[0]; light[1]=mouse[1]; }
        pointer.moved = false;
      }
      intensity += ((pointer?1:0)-intensity)*follow;
      for (let i=0;i<2;i++) light[i] += (mouse[i]-light[i])*follow;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(scene.viewport,width,height);
      gl.uniform2f(scene.pointer,...light);
      gl.uniform1f(scene.intensity,intensity);
      gl.uniform1f(scene.clock,time);
      // The sky fades completely at y=.53. Skip the rest of the screen.
      draw(0,0,width,height*.53,-1);
      for (const row of rects) draw(...row);
    }
    raf = requestAnimationFrame(animate);
  }
  function refresh() {
    dirty = true;
    if (!active()) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      previous = undefined;
      pointer = null;
      intensity = 0;
      if (reduce.matches && scene) gl.clear(gl.COLOR_BUFFER_BIT);
    } else if (!raf) {
      if (!gl) setup();
      if (scene) raf = requestAnimationFrame(animate);
    }
  }
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    scene = null;
    hud.classList.remove('gpu');
  });
  canvas.addEventListener('webglcontextrestored', () => { setup(); refresh(); });
  new IntersectionObserver(([entry]) => { visible=entry.isIntersecting; refresh(); }).observe(canvas);
  const resize = new ResizeObserver(refresh);
  resize.observe(canvas);
  for (const panel of panels) resize.observe(panel);
  new MutationObserver(refresh).observe(hud,{subtree:true,attributes:true,attributeFilter:['style','hidden','class','aria-expanded']});
  hud.addEventListener('pointermove', e => { pointer={x:e.clientX,y:e.clientY,moved:true}; });
  hud.addEventListener('pointerleave', () => { pointer=null; });
  hud.addEventListener('animationend',refresh);
  hud.addEventListener('transitionend',refresh);
  reduce.addEventListener('change',refresh);
  document.addEventListener('visibilitychange',refresh);
})();

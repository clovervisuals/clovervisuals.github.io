(() => {
  'use strict';
  const hud = document.getElementById('hud');
  const get = s => hud.querySelector(s);
  const all = s => [...hud.querySelectorAll(s)];
  const island = get('.island'), bar = get('.hud-hotbar'), toast = get('.hud-toast');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const widgets = all('[data-move]');
  // Clover's HudLayout uses a 6-unit screen inset and a 9-unit clearance.
  // Panel PNGs include 32 pixels of transparent glow outside the actual box.
  const layoutKey = 'clover.hud.positions.v1';
  const anchors = new Map(), boxes = new Map();
  const portrait = matchMedia('(max-width:660px) and (orientation:portrait)');
  const limit = (x,max) => Math.max(0,Math.min(max,x));
  let drag = null, layoutFrame = 0, board;
  try {
    const entries = JSON.parse(localStorage.getItem(layoutKey)||'[]');
    for (const [id,x,y] of entries) {
      const item = widgets.find(w=>w.dataset.panel===id);
      if (item && Number.isFinite(x) && Number.isFinite(y)) anchors.set(item,[limit(x,1),limit(y,1)]);
    }
  } catch { /* Storage is optional in embedded previews. */ }
  function saveLayout() {
    const rows = Array.from(anchors,([item,xy]) => [item.dataset.panel,...xy]);
    try {
      if (rows.length) localStorage.setItem(layoutKey,JSON.stringify(rows));
      else localStorage.removeItem(layoutKey);
    } catch { /* Keep the session layout in memory. */ }
  }

  function resolve(box, obstacles, width, height, target) {
    const {w,h} = box;
    const x = 6+limit(box.x-6,width-w-12);
    const y = 6+limit(box.y-6,height-h-12);
    function clear(a,b) {
      if (a<6 || b<6 || a+w>width-6 || b+h>height-6) return false;
      if (target && a<=width/2 && a+w>=width/2 && b<=height/2 && b+h>=height/2) return false;
      return !obstacles.some(r => a<r.x+r.w+9 && a+w+9>r.x && b<r.y+r.h+9 && b+h+9>r.y);
    }
    if (clear(x,y)) return {x,y,w,h};
    if (target && x<=width/2 && x+w>=width/2 && y<=height/2 && y+h>=height/2 &&
        clear(x,height/2+35)) return {x,y:height/2+35,w,h};
    let best, score = Infinity;
    function consider(a,b) {
      const d = (a-x)**2+(b-y)**2;
      if (d<score && clear(a,b)) { best={x:a,y:b,w,h}; score=d; }
    }
    for (const r of obstacles) {
      consider(r.x+r.w+12,y);
      consider(r.x-w-12,y);
      consider(x,r.y+r.h+12);
      consider(x,r.y-h-12);
    }
    if (best) return best;
    for (let b=12;b+h<height;b+=24) {
      for (let a=12;a+w<width;a+=24) consider(a,b);
    }
    return best;
  }

  function position(item,box,x,y) {
    box.x=x; box.y=y;
    item.style.left = (x-box.pad)/board.w*100+'%';
    item.style.top = (y-box.pad)/board.h*100+'%';
    if (item.dataset.panel==='modules') {
      const left = x+box.w/2<=board.w/2;
      if (item.classList.contains('left')!==left) {
        item.classList.toggle('left',left);
        drawModules();
      }
    }
  }
  // HudCanvas.approach runs at 20/s, except while grabbed (no mouse lag).
  function settle(now) {
    layoutFrame=0;
    let pending=false;
    for (const [item,box] of boxes) {
      if (item===drag?.item || (box.x===box.tx && box.y===box.ty)) continue;
      const elapsed = Math.max(0,now-box.time);
      box.time=now;
      const k = reduced.matches ? 0 : Math.exp(-.020*elapsed);
      const x = (box.x-box.tx)*k, y = (box.y-box.ty)*k;
      if (Math.max(Math.abs(x),Math.abs(y))<.08) position(item,box,box.tx,box.ty);
      else {
        position(item,box,box.tx+x,box.ty+y);
        pending=true;
      }
    }
    if (pending) layoutFrame=requestAnimationFrame(settle);
  }
  function layout(animate=false, changed=null) {
    if (hud.hidden) return;
    const bounds=hud.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const w=portrait.matches?1160:1694, scale=w/bounds.width, h=bounds.height*scale;
    const resized=!board || board.w!==w || Math.abs(board.h-h)>1;
    board={w,h};
    const obstacles=[];
    function protect(element,padding=0) {
      const r=element.getBoundingClientRect();
      if (!r.width) return;
      const pad=padding?padding*r.width*scale/element.width:0;
      obstacles.push({x:(r.left-bounds.left)*scale+pad,y:(r.top-bounds.top)*scale+pad,
        w:r.width*scale-pad*2,h:r.height*scale-pad*2});
    }
    protect(expanded?panels.player:panels.island,32);
    protect(bar);
    protect(get('#hud-reset'));
    protect(get('#hud-expand'));
    const close=hud.closest('dialog')?.querySelector('button');
    if (close) protect(close);
    if (!portrait.matches) obstacles.push({x:.896*w,y:.314*h,w:.104*w,h:.275*h});

    // Defaults first, followed by saved anchors. The last moved panel yields
    // to its neighbours, so dropping armour on a list never displaces it.
    const order = [...widgets.filter(item=>!anchors.has(item)),...anchors.keys()];
    const now=performance.now();
    for (const item of order) {
      const r=item.getBoundingClientRect(), style=getComputedStyle(item);
      const pad=32*r.width*scale/item.width;
      const box={w:r.width*scale-2*pad,h:r.height*scale-2*pad,pad};
      const rx=w-box.w-12, ry=h-box.h-12;
      const saved=anchors.get(item);
      box.x=saved ? 6+saved[0]*rx : parseFloat(style.getPropertyValue('--x'))*w/100+pad;
      box.y=saved ? 6+saved[1]*ry : parseFloat(style.getPropertyValue('--y'))*h/100+pad;
      const resolved=resolve(box,obstacles,w,h,item===panels.target);
      if (!resolved && changed===item) return false;
      const dest=resolved || box;
      obstacles.push(dest);
      const prior=boxes.get(item);
      const smooth=animate && prior && !resized && !reduced.matches;
      boxes.set(item,{...box,x:smooth?prior.x:dest.x,y:smooth?prior.y:dest.y,tx:dest.x,ty:dest.y,time:now});
    }
    for (const [item,box] of boxes) position(item,box,box.x,box.y);
    if (animate && !layoutFrame) layoutFrame=requestAnimationFrame(settle);
    return true;
  }
  function commit(item,x,y) {
    const prev=new Map(anchors);
    const box=boxes.get(item), rx=board.w-box.w-12, ry=board.h-box.h-12;
    anchors.delete(item);
    anchors.set(item,[limit((x-6)/rx,1),limit((y-6)/ry,1)]);
    if (layout(true,item)) {
      const placed=boxes.get(item);
      anchors.set(item,[(placed.tx-6)/rx,(placed.ty-6)/ry]);
      saveLayout();
    } else {
      anchors.clear();
      prev.forEach((xy,key)=>anchors.set(key,xy));
      layout(true);
    }
  }
  function stopDrag(save) {
    if (!drag) return;
    const {item,id,moved}=drag;
    drag=null;
    item.classList.remove('grabbed');
    if (item.hasPointerCapture(id)) item.releasePointerCapture(id);
    const box=boxes.get(item);
    if (save && moved) commit(item,box.x,box.y);
    else layout(true);
  }
  for (const item of widgets) {
    item.addEventListener('pointerdown', e => {
      if (!e.isPrimary || drag) return;
      if (e.button===2) {
        anchors.delete(item);
        saveLayout();
        layout(true);
        return;
      }
      if (e.button) return;
      if (!boxes.has(item)) layout();
      const box=boxes.get(item);
      if (!box) return;
      const scale=board.w/hud.getBoundingClientRect().width;
      item.setPointerCapture(e.pointerId);
      item.classList.add('grabbed');
      drag={item,id:e.pointerId,x:box.x,y:box.y,mx:e.clientX,my:e.clientY,scale};
    });
    item.addEventListener('pointermove',e=>{
      if (drag?.id!==e.pointerId || item!==drag.item) return;
      const dx=e.clientX-drag.mx, dy=e.clientY-drag.my;
      if (!drag.moved && Math.abs(dx)+Math.abs(dy)<2) return;
      drag.moved=true;
      const box=boxes.get(item);
      position(item,box,6+limit(drag.x+dx*drag.scale-6,board.w-box.w-12),
        6+limit(drag.y+dy*drag.scale-6,board.h-box.h-12));
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) {
      item.addEventListener(type,e=>{
        if (drag?.id===e.pointerId && drag.item===item) stopDrag(type==='pointerup');
      });
    }
    item.addEventListener('keydown',e=>{
      const delta={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      const box=boxes.get(item);
      if (!delta || !box || drag) return;
      e.preventDefault();
      commit(item,box.tx+delta[0]*12,box.ty+delta[1]*12);
    });
  }
  window.addEventListener('blur',()=>stopDrag(false));
  new ResizeObserver(()=>{if (!drag) layout();}).observe(hud);
  portrait.addEventListener('change',()=>{stopDrag(false);layout();});

  // Pixel coordinates below are in the 2x captures from WebCapture.java.
  // Replace each tile, including its alpha, instead of drawing over old text.
  const panels = Object.fromEntries(all('[data-panel]').map(c => [c.dataset.panel,c]));
  const frames = {};
  let ready = false, loading, visible = false, seconds = 0, ticker, timeout;
  const slots = ['Меч','Эндер-жемчуг','Золотое яблоко','Кирка','Тотем','Алмаз','Морковь','Нагрудник','Фейерверк'];
  const assets = [...Object.keys(panels),'modules-right','running','paused','metrics',
    'pressed','timers','clock','cps','reset',...slots.map((_,i) => 'bar'+i)];

  function paint(surface, id, offset = 0) {
    const ctx = surface.getContext('2d');
    ctx.clearRect(0,0,surface.width,surface.height);
    ctx.drawImage(frames[id],0,offset);
    return ctx;
  }
  function stamp(ctx, id, index, w, h, x, y) {
    const image = frames[id], cols = image.naturalWidth / w;
    ctx.clearRect(x,y,w,h);
    ctx.drawImage(image,index%cols*w,Math.floor(index/cols)*h,w,h,x,y,w,h);
  }
  function drawModules() {
    if (ready) paint(panels.modules,panels.modules.classList.contains('left')?'modules':'modules-right');
  }
  function drawTimers() {
    const buffs = panels.potions.getContext('2d'), cds = panels.cooldowns.getContext('2d');
    function timer(ctx, offset, duration, x, y) {
      stamp(ctx,'timers',offset+duration-1-seconds%duration,160,64,x,y);
    }
    timer(buffs,0,96,450,208);
    timer(buffs,96,38,450,308);
    timer(cds,134,15,506,208);
    timer(cds,149,30,506,308);
  }
  function notice(id) {
    clearTimeout(timeout);
    toast.getAnimations().forEach(animation => animation.cancel());
    paint(toast,id);
    toast.hidden = false;
    if (!reduced.matches) toast.animate([{opacity:0,offset:0},{opacity:1,offset:.12},
      {opacity:1,offset:.82},{opacity:0,offset:1}],{duration:1900,fill:'forwards'});
    timeout = setTimeout(() => { toast.hidden = true; },1900);
  }

  let expanded = false, paused = false, elapsed = 43;
  const down = new Set(), clicks = [[],[]], pointers = new Map();
  // Simulate the local HUD readings on level ground. Integrate at 20 ticks
  // per second, independently of the display refresh rate.
  const player = {x:148.5,y:68,z:-437.5,vx:0,vy:0,vz:0,speed:0};
  let simFrame=0, lastStep=0, jumpQueued=false, lastForward=-Infinity, sprint=false;
  const held = code => Number(down.has(code));
  const walking = () => held('KeyD')!==held('KeyA') || held('KeyW')!==held('KeyS');
  function stepPlayer() {
    const dx=held('KeyD')-held('KeyA'), forward=held('KeyW')-held('KeyS');
    const ground=player.y<=68;
    const crouching=down.has('ShiftLeft') || down.has('ShiftRight');
    const sprinting=forward>0 && !crouching && sprint;
    if (ground && (jumpQueued || down.has('Space'))) {
      player.vy=.42;
      if (sprinting) player.vz-=.2;
    }
    jumpQueued=false;
    const force=(ground ? .1:.02)*(sprinting?1.3:1)*(crouching ? .3:1)*.98/Math.max(1,Math.hypot(dx,forward));
    player.vx+=dx*force;
    player.vz-=forward*force;
    player.x+=player.vx;
    player.z+=player.vz;
    player.y=Math.max(68,player.y+player.vy);
    player.vy=player.y===68 ? 0 : (player.vy-.08)*.98;
    player.speed=Math.round(20*Math.hypot(player.vx,player.vz));
    const friction=ground ? .546:.91;
    player.vx*=friction;
    player.vz*=friction;
    if (Math.abs(player.vx)<.003) player.vx=0;
    if (Math.abs(player.vz)<.003) player.vz=0;
  }
  function simulate(now) {
    simFrame=0;
    if (hud.hidden || document.hidden || !visible) return;
    lastStep=Math.max(lastStep,now-200);
    if (now-lastStep>=50) {
      while (now-lastStep>=50) { stepPlayer(); lastStep+=50; }
      drawIsland();
    }
    if (walking() || jumpQueued || down.has('Space') || player.y>68 || player.vx || player.vz || player.speed) {
      simFrame=requestAnimationFrame(simulate);
    }
  }
  function simulateInput(code) {
    if (code==='Space') jumpQueued=true;
    if (code==='KeyW') {
      const now=performance.now();
      sprint=now-lastForward<=350;
      lastForward=now;
    }
    if (simFrame || !ready || (!walking() && !jumpQueued)) return;
    lastStep=performance.now()-50;
    simFrame=requestAnimationFrame(simulate);
  }
  function telemetry(ctx) {
    const offset=expanded?46:0;
    ctx.save();
    ctx.translate(offset,0);
    // Sample the empty dark strip of the original panel, keeping its alpha.
    function number(value,x,w,size,color) {
      ctx.clearRect(x,62,w,48);
      ctx.drawImage(frames.island,775,62,5,48,x,62,w,48);
      ctx.font=size+'px CloverHud, Onest, sans-serif';
      ctx.fillStyle=color;
      ctx.fillText(String(value),x+2,98,w-4);
    }
    number(player.speed,624,26,31,'#9a99ae');
    number(Math.floor(player.x),856,88,35,'#f7f7ff');
    number(Math.floor(player.y),980,80,35,'#f7f7ff');
    number(Math.floor(player.z),1104,109,35,'#f7f7ff');
    ctx.restore();
  }

  function drawIsland() {
    if (!ready) return;
    const c = expanded ? panels.player : panels.island;
    const id = expanded ? (paused?'paused':'player') : (walking()?'running':'island');
    const ctx = paint(c,id);
    stamp(ctx,'metrics',seconds%20,312,60,expanded?320:274,56);
    if (player.speed || player.x!==148.5 || player.y!==68 || player.z!==-437.5) telemetry(ctx);
    if (!expanded) return;
    stamp(ctx,'clock',elapsed,256,42,232,238);
    ctx.clearRect(72,306,1256,8);
    for (const [w,color] of [[1256,'#33303e'],[1256*elapsed/180,'#a66bff']]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(72,306,w,8,4);
      ctx.fill();
    }
  }
  island.addEventListener('click', e => {
    if (!ready) return;
    const r = island.getBoundingClientRect(), x = (e.clientX-r.left)/r.width, y = (e.clientY-r.top)/r.height;
    if (expanded && e.detail && y>.67 && y<.73 && x>.05 && x<.95) {
      elapsed = Math.min(179,Math.floor((x-.05)*200));
    } else if (expanded && e.detail && y>=.73 && x>.36 && x<.64) {
      if (Math.abs(x-.5)<.046) paused = !paused;
      else elapsed = (elapsed+(x<.5?165:15))%180;
    } else {
      expanded = !expanded;
      island.setAttribute('aria-expanded',String(expanded));
      layout(true);
    }
    drawIsland();
  });
  const buttons = slots.map((label,i) => {
    const button = document.createElement('button');
    button.setAttribute('aria-label',(i+1)+' · '+label);
    button.addEventListener('click', () => selectSlot(i));
    bar.append(button);
    return button;
  });
  const barCanvas = bar.querySelector('canvas');
  // The game's selectedPosition curve takes 155 ms and retargets mid-slide.
  let selected=-1, barFrame=0, fromSlot=0, slideStart=0;
  function currentSlot(now) {
    const t=limit((now-slideStart)/155,1);
    return selected+(fromSlot-selected)*(1-t)**3;
  }
  function drawSlot(now) {
    const pos=currentSlot(now);
    if (reduced.matches || Math.abs(pos-selected)<.001) {
      paint(barCanvas,'bar'+selected,-72);
      barFrame=0;
      return;
    }
    // Neutral strip from the unselected halves of the exported hotbars.
    // Move the native highlight below the items, keeping counts stationary.
    const ctx=barCanvas.getContext('2d');
    ctx.clearRect(0,134,768,26);
    ctx.drawImage(frames.bar8,0,206,384,26,0,134,384,26);
    ctx.drawImage(frames.bar0,384,206,384,26,384,134,384,26);
    ctx.drawImage(frames.bar0,30,220,68,12,30+pos*80,148,68,12);
    barFrame=requestAnimationFrame(drawSlot);
  }
  function selectSlot(i) {
    if (!ready || selected===i) return;
    const now=performance.now();
    fromSlot=selected<0?i:barFrame?currentSlot(now):selected;
    slideStart=now;
    selected=i;
    cancelAnimationFrame(barFrame);
    drawSlot(now);
    buttons.forEach((button,index)=>button.setAttribute('aria-pressed',String(index===i)));
  }
  let scroll=0, lastScroll=-Infinity;
  hud.addEventListener('wheel',e=>{
    if (!ready || !e.deltaY || e.ctrlKey || e.metaKey || drag ||
        (!hud.closest('dialog') && !bar.contains(e.target))) return;
    e.preventDefault();
    const now=performance.now();
    if (now-lastScroll>180 || scroll*e.deltaY<0) scroll=0;
    lastScroll=now;
    scroll+=e.deltaMode?Math.sign(e.deltaY)*50:e.deltaY;
    if (Math.abs(scroll)<50) return;
    selectSlot((selected+slots.length+Math.sign(scroll))%slots.length);
    scroll=0;
  },{passive:false});

  const keys = {KeyW:[172,22,149,149],KeyA:[22,172,149,149],KeyS:[172,172,149,149],
    KeyD:[321,172,149,149],LMB:[22,321,224,148],RMB:[247,321,224,148],Space:[22,469,449,85]};
  let wasMoving=false, keysFrame=0, lastKeys=0;
  const pressure=new Map();
  function updateKeys(now) {
    keysFrame=0;
    const ctx=panels.keys.getContext('2d');
    const dt=Math.max(0,Math.min(.05,(now-lastKeys)*.001));
    lastKeys=now;
    let active=false;
    for (const [code,rect] of Object.entries(keys)) {
      const pressed=down.has(code), goal=Number(pressed);
      let k=pressure.get(code)||0;
      if (k===goal && code!=='LMB' && code!=='RMB') continue;
      k=goal+(k-goal)*Math.exp(-(pressed?52:14)*dt);
      if (reduced.matches || Math.abs(k-goal)<.005) k=goal;
      else active=true;
      pressure.set(code,k);
      ctx.clearRect(...rect);
      ctx.save();
      ctx.globalCompositeOperation='lighter';
      if (k<1) {
        ctx.globalAlpha=1-k;
        ctx.drawImage(frames.keys,...rect,...rect);
      }
      if (k>0) {
        ctx.globalAlpha=k;
        ctx.drawImage(frames.pressed,...rect,...rect);
      }
      ctx.restore();
    }
    for (const [i,key] of ['LMB','RMB'].entries()) {
      const list=clicks[i];
      while (list.length && now-list[0]>=1000) list.shift();
      const n=Math.min(63,list.length), k=pressure.get(key), x=i?262:38;
      const row=Math.floor(n/8)*48;
      ctx.clearRect(x,397,192,48);
      ctx.save();
      ctx.globalCompositeOperation='lighter';
      ctx.globalAlpha=1-k;
      ctx.drawImage(frames.cps,n%8*192,row,192,48,x,397,192,48);
      ctx.globalAlpha=k;
      ctx.drawImage(frames.cps,n%8*192,row+384,192,48,x,397,192,48);
      ctx.restore();
    }
    if (active && visible && !document.hidden && !hud.hidden) keysFrame=requestAnimationFrame(updateKeys);
  }
  function drawKeys() {
    if (!ready) return;
    const moving=walking();
    if (!expanded && moving!==wasMoving) drawIsland();
    wasMoving=moving;
    if (hud.hidden || !visible || document.hidden) {
      cancelAnimationFrame(keysFrame);
      keysFrame=0;
      pressure.clear();
      paint(panels.keys,'keys');
    } else if (!keysFrame) {
      lastKeys=performance.now()-1000/60;
      updateKeys(performance.now());
    }
  }

  hud.addEventListener('pointerdown', e => {
    if (!ready || (e.button!==0 && e.button!==2)) return;
    let code = e.button===2 ? 'RMB' : 'LMB';
    if (e.target === panels.keys && !e.button) {
      const r = panels.keys.getBoundingClientRect();
      const x = (e.clientX-r.left)*494/r.width, y = (e.clientY-r.top)*572/r.height;
      code = Object.keys(keys).find(k=>{
        const [u,v,w,h] = keys[k];
        return x>=u && y>=v && x<u+w && y<v+h;
      }) || code;
    }
    pointers.set(e.pointerId,code);
    down.add(code);
    simulateInput(code);
    if (code==='LMB' || code==='RMB') {
      clicks[code==='LMB'?0:1].push(performance.now());
      setTimeout(drawKeys,1010);
    }
    drawKeys();
  });
  function release(e) {
    const code = pointers.get(e.pointerId);
    if (!code) return;
    pointers.delete(e.pointerId);
    if (![...pointers.values()].includes(code)) down.delete(code);
    drawKeys();
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  hud.addEventListener('contextmenu',e => e.preventDefault());
  // A mouse-selected tab or slot shouldn't consume Space as another click.
  // Keep normal button focus for keyboard navigation.
  function focusDemo(e) {
    if (e.detail && !hud.hidden) hud.focus({preventScroll:true});
  }
  const hudTab = document.querySelector('[aria-controls="hud"]');
  hudTab.addEventListener('click',focusDemo);
  hud.addEventListener('click',e=>{
    if (e.target.closest('button') && !e.target.closest('#hud-expand')) focusDemo(e);
  });
  window.addEventListener('keydown',e => {
    if (!visible || !ready || hud.hidden || e.altKey || e.metaKey || e.target.closest('input,textarea,[contenteditable=true]')) return;
    if (e.code.startsWith('Shift')) { down.add(e.code); return; }
    if (e.ctrlKey) return;
    if (/^Digit[1-9]$/.test(e.code)) selectSlot(Number(e.code.slice(-1))-1);
    if (!keys[e.code] || (e.code==='Space' && e.target.closest('button,a'))) return;
    if (e.code==='Space') e.preventDefault();
    if (!e.repeat) { down.add(e.code); simulateInput(e.code); drawKeys(); }
  });
  window.addEventListener('keyup',e => { if (down.delete(e.code)) drawKeys(); });
  function releaseAll() {
    cancelAnimationFrame(simFrame);
    simFrame=0;
    jumpQueued=false;
    sprint=false;
    lastForward=-Infinity;
    Object.assign(player,{vx:0,vy:0,vz:0,speed:0,y:68});
    pointers.clear();
    down.clear();
    clicks.forEach(list => list.length=0);
    drawKeys();
    drawIsland();
  }
  window.addEventListener('blur',releaseAll);
  get('#hud-reset').addEventListener('click',() => {
    stopDrag(false);
    Object.assign(player,{x:148.5,z:-437.5});
    releaseAll();
    anchors.clear();
    saveLayout();
    layout(true);
    if (ready) notice('reset');
  });
  function runClock() {
    clearInterval(ticker);
    if (!visible || document.hidden || hud.hidden || !ready) {
      releaseAll();
      return;
    }
    ticker = setInterval(() => {
      seconds++;
      if (!paused) elapsed = (elapsed+1)%180;
      drawTimers();
      drawIsland();
    },1000);
  }
  function load() {
    if (ready) return;
    if (loading) return;
    hud.setAttribute('aria-busy','true');
    document.fonts?.load('35px CloverHud').then(drawIsland).catch(()=>{});
    loading = Promise.all(assets.map(async id => {
      const image = new Image();
      image.src = 'assets/hud/'+id+'.png';
      await image.decode();
      frames[id] = image;
    })).then(() => {
      ready = true;
      for (const c of widgets) paint(c,c.dataset.panel);
      drawModules();
      drawTimers();
      selectSlot(0);
      drawKeys();
      drawIsland();
      if (!hud.hidden) notice('notice');
      runClock();
    }).catch(error => {
      loading = null;
      console.error('Clover HUD',error);
    }).finally(() => hud.removeAttribute('aria-busy'));
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    runClock();
  },{threshold:.15}).observe(hud);
  const preload = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    preload.disconnect();
    if (!navigator.connection?.saveData) load();
  },{rootMargin:'260px'});
  preload.observe(hud);
  new MutationObserver(() => {
    if (!hud.hidden) {
      layout();
      if (ready) notice('notice');
      else load();
    } else stopDrag(false);
    runClock();
  }).observe(hud,{attributes:true,attributeFilter:['hidden']});
  function openDemo() {
    if (location.hash!=='#hud') return;
    hudTab.click();
    requestAnimationFrame(() => document.querySelector('#features').scrollIntoView({behavior:'instant',block:'center'}));
  }
  window.addEventListener('hashchange',openDemo);
  openDemo();
})();

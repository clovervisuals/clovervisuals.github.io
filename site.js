'use strict';

const $ = selector => document.querySelector(selector);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const nav = $('#nav');
const toggle = $('#hamburger');
function showNav(open) {
  nav.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
}
toggle.addEventListener('click', () => showNav(!nav.classList.contains('open')));
document.addEventListener('click', e => {
  if (!toggle.contains(e.target)) showNav(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && nav.classList.contains('open')) {
    showNav(false);
    toggle.focus();
  }
});

document.querySelectorAll('.button').forEach(link => {
  let frame, x, y;
  link.addEventListener('pointermove', e => {
    if (reducedMotion.matches || e.pointerType==='touch') return;
    x=e.clientX; y=e.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const rect = link.getBoundingClientRect();
      link.style.setProperty('--x', (x - rect.left - rect.width/2) + 'px');
      link.style.setProperty('--y', (y - rect.top - rect.height/2) + 'px');
    });
  });
});

const moods = ['Северное сияние', 'Звёздная ночь', 'Сиреневый рассвет'];
const hero = $('.hero');
function switchMood(step) {
  const scene = (Number(hero.dataset.scene) + step + moods.length) % moods.length;
  hero.dataset.scene = scene;
  const name = $('#sky-name');
  name.textContent = moods[scene];
  name.getAnimations().forEach(animation => animation.cancel());
  if (!reducedMotion.matches) name.animate([
    {opacity:.25,transform:'translateX('+(step*7)+'px)'},
    {opacity:1,transform:'translateX(0)'}
  ],{duration:280,easing:'cubic-bezier(.22,.78,.24,1)'});
}
$('#prev').addEventListener('click', () => switchMood(-1));
$('#next').addEventListener('click', () => switchMood(1));
$('.picker').addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    switchMood(e.key === 'ArrowRight' ? 1 : -1);
  }
});

const modes = document.querySelectorAll('#modes button');
modes.forEach(button => button.addEventListener('click', () => {
  if (button.getAttribute('aria-expanded') === 'true') return;
  for (const other of modes) {
    other.setAttribute('aria-expanded', String(button === other));
    const panel = document.getElementById(other.getAttribute('aria-controls'));
    panel.inert = panel.hidden = other !== button;
  }
}));
const comparison = $('#compare');
const compare = comparison.querySelector('input');
function adjust() {
  comparison.style.setProperty('--fraction', compare.valueAsNumber / 100);
  const left = Math.round(compare.valueAsNumber);
  compare.setAttribute('aria-valuetext', `Без Clover ${left}%, с Clover ${100 - left}%`);
}
let splitFrame;
compare.addEventListener('input', () => {
  if (!splitFrame) splitFrame = requestAnimationFrame(() => {
    splitFrame = 0;
    adjust();
  });
});
adjust();

const showcase = $('.showcase');
const stageZoom = $('#stage-zoom');
const zoom = $('#zoom');
// Decode the hidden previews before a tab switch, outside the click handler.
const prefetch = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  prefetch.disconnect();
  for (const image of showcase.querySelectorAll('img')) {
    image.loading = 'eager';
    image.decode().catch(() => {});
  }
}, {rootMargin:'400px'});
prefetch.observe(showcase);

// Fit the dialog to the original preview using one uniform transform.
// The canvases retain their resolution throughout the zoom.
function setOrigin(dialog) {
  const from = showcase.getBoundingClientRect();
  const to = dialog.getBoundingClientRect();
  if (!to.width) return;
  const x = from.left-to.left+(from.width-to.width)/2;
  const y = from.top-to.top+(from.height-to.height)/2;
  dialog.style.setProperty('--origin','translate('+x+'px,'+y+'px) scale('+from.width/to.width+')');
}
function reveal(dialog) {
  dialog.showModal();
  if (reducedMotion.matches) return;
  setOrigin(dialog);
  dialog.classList.add('opening');
}
let expanded;
for (const id of ['compare', 'hud']) {
  const trigger = $('#' + id + '-expand');
  const demo = $('#' + id);
  const label = id === 'hud' ? 'HUD' : 'сравнение';
  trigger.addEventListener('click', () => {
    expanded = {demo, trigger};
    stageZoom.setAttribute('aria-label', trigger.getAttribute('aria-label'));
    stageZoom.querySelector('button').setAttribute('aria-label', 'Закрыть ' + label);
    stageZoom.append(demo);
    reveal(stageZoom);
    (id === 'hud' ? demo : compare).focus({preventScroll:true});
  });
}
$('#expand').addEventListener('click', () => reveal(zoom));
for (const dialog of [zoom, stageZoom]) {
  function finish() {
    dialog.close();
    dialog.classList.remove('opening','closing');
    // Restore the live canvas before the next paint, not in the queued close event.
    if (dialog===stageZoom && expanded) {
      showcase.append(expanded.demo);
      expanded.trigger.focus({preventScroll:true});
      expanded = null;
    }
  }
  function dismiss() {
    if (dialog.classList.contains('closing')) return;
    if (reducedMotion.matches) return finish();
    // Esc during the opening motion should reverse from the current frame.
    const current = getComputedStyle(dialog).transform;
    dialog.classList.remove('opening');
    setOrigin(dialog);
    dialog.style.setProperty('--current',current || 'none');
    dialog.classList.add('closing');
    const exit = dialog.getAnimations().find(a => a.animationName === 'close-dialog');
    if (exit) exit.finished.then(finish,finish);
    else finish();
  }
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    dismiss();
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target.closest('dialog > button')) dismiss();
  });
}


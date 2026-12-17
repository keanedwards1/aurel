import { GLAZES, state, setGlaze, onGlaze, damp, clamp, tween, easeInOut } from './store.js';
import { silhouettePath, innerPath, HEIGHT, MAX_R } from './profile.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function initUI() {
  const body = document.body;

  /* ---------------- Smooth scroll ----------------
     Off for now: the page uses the browser's native scrolling.
     Set SMOOTH_SCROLL to true to bring back the eased (Lenis) scroll.
     "The Making" eases its own animation either way. */
  const SMOOTH_SCROLL = false;
  let lenis = null;
  if (SMOOTH_SCROLL && window.Lenis && !state.reduced) {
    lenis = new window.Lenis({ duration: 1.2, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true });
    lenis.stop();
  }
  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    const el = id === '#top' ? document.body : $(id);
    if (!el) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(el, { offset: id === '#top' ? 0 : -40, duration: 1.6 });
    else el.scrollIntoView({ behavior: state.reduced ? 'auto' : 'smooth' });
  }));

  /* ---------------- Word splitting ---------------- */
  function split(el, cls = 'w') {
    let i = 0;
    const walk = (node) => {
      [...node.childNodes].forEach((ch) => {
        if (ch.nodeType === 3) {
          const frag = document.createDocumentFragment();
          ch.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            if (cls === 'w') {
              const w = document.createElement('span'); w.className = 'w';
              const inner = document.createElement('span'); inner.className = 'w__i';
              inner.style.setProperty('--i', i++);
              inner.textContent = part;
              w.appendChild(inner); frag.appendChild(w);
            } else {
              const w = document.createElement('span'); w.className = cls; w.textContent = part; frag.appendChild(w);
            }
          });
          ch.replaceWith(frag);
        } else if (ch.nodeType === 1) walk(ch);
      });
    };
    walk(el);
  }
  $$('[data-split], [data-intro-split]').forEach((el) => split(el));
  const heroTitle = $('[data-intro-split]');
  if (heroTitle) heroTitle.style.setProperty('--d', 0.15);

  // staged hero intro
  $$('.hero [data-intro]').forEach((el, i) => el.style.setProperty('--d', [0.05, 0.55, 0.75][i] ?? 0.8));
  $$('.figures > div').forEach((el, i) => el.style.setProperty('--d', i * 0.08));

  /* ---------------- Reveal on view ---------------- */
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
  $$('.reveal, [data-split], .batch, [data-drawing]').forEach((el) => io.observe(el));

  /* ---------------- Manifesto: words light up as you read ---------------- */
  const manifesto = $('[data-words]');
  split(manifesto, 'mw');
  const mWords = $$('.mw', manifesto);
  let mLit = -1;

  /* ---------------- Technical drawing ---------------- */
  buildDrawing($('[data-drawing]'));

  /* ---------------- Gold mend (scrubbed by scroll) ---------------- */
  const promise = $('.promise');
  const cracks = $$('[data-crack]');
  cracks.forEach((p) => { p.setAttribute('pathLength', '1'); p.style.strokeDasharray = '1'; p.style.strokeDashoffset = '1'; });

  /* ---------------- Glaze controls ---------------- */
  const swatches = $$('[data-glaze]');
  swatches.forEach((b) => b.addEventListener('click', () => setGlaze(b.dataset.glaze)));
  $('.glazes__list').addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const i = swatches.findIndex((s) => s.dataset.glaze === state.glaze);
    const n = swatches[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + swatches.length) % swatches.length];
    n.focus(); setGlaze(n.dataset.glaze);
  });
  const glazeWord = $('[data-glaze-word]');
  let wordT;
  function paintGlaze(key) {
    const g = GLAZES[key];
    swatches.forEach((s) => {
      const on = s.dataset.glaze === key;
      s.classList.toggle('is-active', on);
      s.setAttribute('aria-checked', on);
      s.tabIndex = on ? 0 : -1;
    });
    $$('[data-glaze-name]').forEach((el) => { el.textContent = g.name; });
    $('[data-glaze-desc]').textContent = g.desc;
    document.documentElement.style.setProperty('--glaze', g.hex);
    clearTimeout(wordT);
    glazeWord.classList.add('is-out');
    wordT = setTimeout(() => { glazeWord.textContent = g.name; glazeWord.classList.remove('is-out'); }, 450);
  }
  onGlaze(paintGlaze);
  paintGlaze(state.glaze);

  /* ---------------- Bag ---------------- */
  const bag = new Map(); // glaze → qty
  const PRICE = 145;
  const drawer = $('[data-drawer]');
  const countEl = $('[data-bag-count]');
  const listEl = $('[data-bag-list]');
  const totalEl = $('[data-bag-total]');
  const money = (n) => `$${n.toLocaleString('en-US')}`;

  function renderBag() {
    let count = 0;
    bag.forEach((q) => { count += q; });
    countEl.textContent = count;
    totalEl.textContent = money(count * PRICE);
    if (!count) { listEl.innerHTML = '<p class="drawer__empty muted">Your bag is empty.</p>'; return; }
    listEl.innerHTML = [...bag].map(([k, q]) => `
      <div class="line-item">
        <div class="line-item__thumb"><i style="--c:${GLAZES[k].hex}"></i></div>
        <div>
          <p class="line-item__name">Halde Vase</p>
          <p class="line-item__meta">${GLAZES[k].name} glaze</p>
          <div class="qty"><button data-dec="${k}" aria-label="One fewer">−</button><span>${q}</span><button data-inc="${k}" aria-label="One more">+</button></div>
        </div>
        <p class="line-item__price">${money(q * PRICE)}</p>
      </div>`).join('');
  }
  listEl.addEventListener('click', (e) => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
    if (inc) bag.set(inc.dataset.inc, bag.get(inc.dataset.inc) + 1);
    if (dec) { const k = dec.dataset.dec; const q = bag.get(k) - 1; q > 0 ? bag.set(k, q) : bag.delete(k); }
    if (inc || dec) renderBag();
  });

  function openBag() { drawer.classList.add('is-open'); drawer.setAttribute('aria-hidden', 'false'); lenis && lenis.stop(); }
  function closeBag() { drawer.classList.remove('is-open'); drawer.setAttribute('aria-hidden', 'true'); lenis && lenis.start(); }
  $$('[data-bag-open]').forEach((b) => b.addEventListener('click', openBag));
  $$('[data-bag-close]').forEach((b) => b.addEventListener('click', closeBag));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBag(); });

  $$('[data-add]').forEach((btn) => btn.addEventListener('click', () => {
    bag.set(state.glaze, (bag.get(state.glaze) || 0) + 1);
    renderBag();
    const label = $('.btn__label', btn);
    btn.classList.remove('is-added'); void btn.offsetWidth; btn.classList.add('is-added');
    setTimeout(() => { label.textContent = 'Added'; }, 240);
    setTimeout(() => { label.textContent = 'Add to bag'; btn.classList.remove('is-added'); }, 1800);
    countEl.classList.add('is-bump');
    setTimeout(() => countEl.classList.remove('is-bump'), 500);
    setTimeout(openBag, 650);
  }));

  /* ---------------- Sticky buy bar ---------------- */
  const buybar = $('[data-buybar]');
  let buyOut = false, closingIn = false;
  const syncBar = () => buybar.classList.toggle('is-visible', buyOut && !closingIn);
  new IntersectionObserver(([e]) => { buyOut = !e.isIntersecting && e.boundingClientRect.top < 0; syncBar(); }).observe($('#buy'));
  new IntersectionObserver(([e]) => { closingIn = e.isIntersecting; syncBar(); }, { threshold: 0.1 }).observe($('.closing'));

  /* ---------------- Accordions (animated <details>) ---------------- */
  $$('[data-accordion] details').forEach((d) => {
    const summary = $('summary', d), content = $('.accordion__body', d);
    let busy = false;
    summary.addEventListener('click', (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const opening = !d.open;
      if (opening) d.open = true;
      const h = content.scrollHeight;
      content.style.height = `${opening ? 0 : h}px`;
      tween(state.reduced ? 0.01 : 0.7, (t) => { content.style.height = `${opening ? h * t : h * (1 - t)}px`; }, easeInOut, () => {
        content.style.height = '';
        if (!opening) d.open = false;
        busy = false;
      });
    });
  });

  /* ---------------- Letters ---------------- */
  const letters = $('[data-letters]');
  letters.addEventListener('submit', (e) => {
    e.preventDefault();
    letters.classList.add('is-done');
    $('button', letters).innerHTML = 'Thank you <span aria-hidden="true">✓</span>';
    $('input', letters).disabled = true;
    $('.letters__label', letters).textContent = 'You’re on the list. The first letter leaves the studio on the first of the month.';
  });

  /* ---------------- Pointer + magnetic buttons ---------------- */
  window.addEventListener('pointermove', (e) => {
    state.mouse.x = e.clientX; state.mouse.y = e.clientY;
  }, { passive: true });

  if (!state.touch && !state.reduced) {
    $$('[data-magnetic]').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        el.style.transition = 'transform .4s cubic-bezier(.22,1,.36,1), color .5s';
        el.style.transform = `translate(${dx * 0.12}px, ${dy * 0.3}px)`;
        $$('span', el).forEach((s) => { s.style.transform = `translate(${dx * 0.06}px, ${dy * 0.12}px)`; });
      });
      el.addEventListener('pointerleave', () => {
        el.style.transition = 'transform 1s cubic-bezier(.22,1,.36,1), color .5s';
        el.style.transform = '';
        $$('span', el).forEach((s) => { s.style.transform = ''; });
      });
    });
  }

  /* ---------------- Nav state ---------------- */
  const darkSections = $$('.making, .promise, .closing, .footer');
  let darkRanges = [];
  let lastY = 0;
  function measure() {
    const sy = window.scrollY;
    darkRanges = darkSections.map((s) => { const r = s.getBoundingClientRect(); return [r.top + sy, r.bottom + sy]; });
  }

  /* ---------------- Per-frame ---------------- */
  function update(dt) {
    const y = state.scrollY;
    body.classList.toggle('is-scrolled', y > 30);
    const delta = y - lastY;
    if (Math.abs(delta) > 4) {
      body.classList.toggle('is-hidden-nav', delta > 0 && y > state.vh * 0.9 && !drawer.classList.contains('is-open'));
      lastY = y;
    }
    const probe = y + 40;
    body.classList.toggle('on-dark', darkRanges.some(([a, b]) => probe >= a && probe <= b));

    // manifesto
    const mr = manifesto.getBoundingClientRect();
    const mp = clamp((state.vh * 0.85 - mr.top) / (mr.height + state.vh * 0.35));
    const lit = Math.round(mp * mWords.length);
    if (lit !== mLit) { mWords.forEach((w, i) => w.classList.toggle('on', i < lit)); mLit = lit; }

    // gold mend
    const pr = promise.getBoundingClientRect();
    if (pr.top < state.vh && pr.bottom > 0) {
      const p = clamp((state.vh - pr.top) / (pr.height + state.vh * 0.2));
      cracks.forEach((c, i) => { c.style.strokeDashoffset = String(1 - clamp(p * 1.5 - (i ? 0.45 : 0))); });
    }
  }

  /* ---------------- Loader ---------------- */
  const loader = $('.loader');
  const line = $('.loader__line span');
  const temp = $('[data-temp]');
  function setProgress(p) {
    line.style.transform = `scaleX(${p})`;
    temp.textContent = `${(Math.round((20 + p * 1220) / 10) * 10).toLocaleString('en-US')}°C`;
  }
  function finishLoading() {
    setProgress(1);
    return new Promise((res) => {
      setTimeout(() => {
        loader.classList.add('is-done');
        body.classList.remove('is-loading');
        setTimeout(() => body.classList.add('is-ready'), 250);
        lenis && lenis.start();
        res();
      }, 380);
    });
  }

  measure();
  return { lenis, update, measure, setProgress, finishLoading };
}

/* ======================================================================== */
function buildDrawing(svg) {
  if (!svg) return;
  const NS = 'http://www.w3.org/2000/svg';
  svg.setAttribute('viewBox', '0 0 540 560');
  const cx = 230, base = 500, s = 185;
  const top = base - HEIGHT * s;
  const R = MAX_R * s;
  const shoulderY = base - 0.95 * s;
  const glazeY = base - 0.115 * HEIGHT * s;
  const el = (tag, attrs, parent = svg) => {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    parent.appendChild(n);
    return n;
  };
  const draw = (n, delay = 0) => { n.setAttribute('pathLength', '1'); n.setAttribute('data-draw', ''); n.style.strokeDasharray = '1'; n.style.strokeDashoffset = '1'; n.style.transitionDelay = `${delay}s`; return n; };
  const text = (x, y, str, cls = '', anchor = 'start', parent = svg) => { const t = el('text', { x, y, 'text-anchor': anchor, class: cls }, parent); t.textContent = str; return t; };

  el('line', { x1: cx, y1: top - 24, x2: cx, y2: base + 18, class: 'd-axis' });
  draw(el('path', { d: silhouettePath(cx, base, s), class: 'd-body' }));
  draw(el('path', { d: innerPath(cx, base, s), class: 'd-body', style: 'stroke-width:.7' }), 0.4);
  draw(el('line', { x1: cx - R * 0.66, y1: glazeY, x2: cx + R * 0.66, y2: glazeY, class: 'd-hatch', 'stroke-dasharray': '2 4' }), 0.8);

  // throwing rings, hinted
  for (let i = 0; i < 6; i++) {
    const yy = base - (0.45 + i * 0.16) * s;
    el('line', { x1: cx + 6, y1: yy, x2: cx + 26, y2: yy + 1, class: 'd-hatch d-fade' });
  }

  const g = el('g', { class: 'd-fade' });
  // height
  const hx = cx - R - 46;
  el('line', { x1: hx, y1: top, x2: hx, y2: base, class: 'd-dim' }, g);
  el('line', { x1: hx - 6, y1: top, x2: hx + 6, y2: top, class: 'd-tick' }, g);
  el('line', { x1: hx - 6, y1: base, x2: hx + 6, y2: base, class: 'd-tick' }, g);
  const ht = text(hx - 12, (top + base) / 2, '24 cm', 'd-big', 'middle', g);
  ht.setAttribute('transform', `rotate(-90 ${hx - 12} ${(top + base) / 2})`);

  // shoulder width
  const wy = base + 40;
  el('line', { x1: cx - R, y1: shoulderY, x2: cx - R, y2: wy + 6, class: 'd-axis' }, g);
  el('line', { x1: cx + R, y1: shoulderY, x2: cx + R, y2: wy + 6, class: 'd-axis' }, g);
  el('line', { x1: cx - R, y1: wy, x2: cx + R, y2: wy, class: 'd-dim' }, g);
  text(cx, wy + 24, '17 cm', 'd-big', 'middle', g);

  // call-outs
  const call = (px, py, ly, label) => {
    el('path', { d: `M${px} ${py} L${px + 18} ${ly} L${408} ${ly}`, class: 'd-hatch', fill: 'none' }, g);
    el('circle', { cx: px, cy: py, r: 2.2, fill: 'var(--clay)' }, g);
    text(414, ly + 3.5, label, '', 'start', g);
  };
  call(cx + 0.41 * s, top + 2, top + 10, 'Hand-rolled lip');
  call(cx + 0.88 * s, base - 1.25 * s, base - 1.25 * s - 14, 'Throwing rings');
  call(cx + 0.66 * s, glazeY, glazeY - 22, 'Glaze line');
  call(cx + 0.56 * s, base - 4, base - 4, 'Bare clay foot');
}

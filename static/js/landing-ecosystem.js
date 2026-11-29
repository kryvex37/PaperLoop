(() => {
  'use strict';

  const board = document.querySelector('[data-ecosystem-board]');
  if (!board) return;

  const center = board.querySelector('[data-ecosystem-center]');
  const svg = board.querySelector('[data-ecosystem-connectors]');
  const slots = Array.from(board.querySelectorAll('[data-star-slot]'));
  const cards = slots.map((slot) => slot.querySelector('.star-card')).filter(Boolean);
  if (!center || !svg || cards.length !== 5) return;

  const NS = 'http://www.w3.org/2000/svg';
  let activeIndex = 0;
  let timer = null;
  let paused = false;
  let frame = 0;

  function svgElement(name, attrs = {}) {
    const element = document.createElementNS(NS, name);
    Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
  }

  const rays = slots.map((slot, index) => {
    const group = svgElement('g', { 'data-ray-index': String(index) });
    const path = svgElement('path', { class: 'ecosystem-ray' });
    const source = svgElement('circle', { class: 'ecosystem-ray-anchor', r: '3' });
    const target = svgElement('circle', { class: 'ecosystem-ray-anchor', r: '3' });
    const pulse = svgElement('circle', { class: 'ecosystem-ray-pulse', r: '3.2' });
    const motion = svgElement('animateMotion', { dur: `${3.4 + index * 0.24}s`, repeatCount: 'indefinite', rotate: 'auto' });
    motion.appendChild(svgElement('mpath'));
    pulse.appendChild(motion);
    path.id = `ecosystem-ray-path-${index + 1}`;
    motion.firstElementChild.setAttribute('href', `#${path.id}`);
    motion.firstElementChild.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', `#${path.id}`);
    group.append(path, source, target, pulse);
    svg.appendChild(group);
    return { slot, path, source, target };
  });

  function relativeCenter(rect, boardRect) {
    return { x: rect.left + rect.width / 2 - boardRect.left, y: rect.top + rect.height / 2 - boardRect.top };
  }

  function facingPoint(rect, boardRect, origin) {
    const box = { left: rect.left - boardRect.left, right: rect.right - boardRect.left, top: rect.top - boardRect.top, bottom: rect.bottom - boardRect.top };
    const c = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    const dx = c.x - origin.x;
    const dy = c.y - origin.y;
    const scale = Math.min(dx ? (box.right - box.left) / 2 / Math.abs(dx) : Infinity, dy ? (box.bottom - box.top) / 2 / Math.abs(dy) : Infinity);
    return { x: c.x - dx * scale, y: c.y - dy * scale };
  }

  function renderRays() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const br = board.getBoundingClientRect();
      const cr = center.getBoundingClientRect();
      if (!br.width || !br.height || !cr.width || !cr.height) return;
      svg.setAttribute('viewBox', `0 0 ${br.width} ${br.height}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      const c = relativeCenter(cr, br);
      rays.forEach(({ slot, path, source, target }) => {
        const card = slot.querySelector('.star-card');
        if (!card) return;
        const end = facingPoint(card.getBoundingClientRect(), br, c);
        const dx = end.x - c.x;
        const dy = end.y - c.y;
        const ellipseScale = 1 / Math.sqrt((dx * dx) / ((cr.width / 2) ** 2) + (dy * dy) / ((cr.height / 2) ** 2));
        const start = { x: c.x + dx * ellipseScale, y: c.y + dy * ellipseScale };
        const d = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
        path.setAttribute('d', d);
        source.setAttribute('cx', start.x);
        source.setAttribute('cy', start.y);
        target.setAttribute('cx', end.x);
        target.setAttribute('cy', end.y);
      });
    });
  }

  function highlight(index) {
    activeIndex = (index + cards.length) % cards.length;
    cards.forEach((card, cardIndex) => card.toggleAttribute('data-step-active', cardIndex === activeIndex));
  }

  function startSequence() {
    window.clearInterval(timer);
    timer = window.setInterval(() => {
      if (!paused) highlight(activeIndex + 1);
    }, 2200);
  }

  cards.forEach((card, index) => {
    card.addEventListener('pointerenter', () => { paused = true; highlight(index); });
    card.addEventListener('pointerleave', () => { paused = false; });
    card.addEventListener('focusin', () => { paused = true; highlight(index); });
    card.addEventListener('focusout', (event) => { if (!card.contains(event.relatedTarget)) paused = false; });
    card.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      const rect = card.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width;
      const py = (event.clientY - rect.top) / rect.height;
      card.style.setProperty('--ecosystem-tilt-y', `${(px - 0.5) * 9}deg`);
      card.style.setProperty('--ecosystem-tilt-x', `${(0.5 - py) * 9}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--ecosystem-tilt-x', '0deg');
      card.style.setProperty('--ecosystem-tilt-y', '0deg');
    });
  });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion) startSequence();
  else highlight(0);
  renderRays();

  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(renderRays);
    [board, center, ...cards].forEach((element) => observer.observe(element));
  }
  window.addEventListener('resize', renderRays, { passive: true });
  window.addEventListener('load', renderRays, { once: true });
})();

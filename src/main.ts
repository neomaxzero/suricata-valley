import '@fontsource/cormorant-garamond/300.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/hanken-grotesk/400.css';
import '@fontsource/hanken-grotesk/500.css';
import './style.css';
import { createValley, supportsWebGL } from './valley';

const year = document.querySelector<HTMLElement>('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

const canvas = document.querySelector<HTMLCanvasElement>('[data-valley]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (canvas && supportsWebGL()) {
  createValley(canvas, { reducedMotion });
  document.documentElement.classList.add('has-valley');
}

const glow = document.querySelector<HTMLElement>('.sky-glow');
const ripple = document.querySelector<HTMLElement>('.sky-ripple');

if (glow && ripple && !reducedMotion) {
  let rippleAnimation: Animation | undefined;

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    glow.style.left = `${event.clientX}px`;
    glow.style.top = `${event.clientY}px`;
    glow.classList.add('is-visible');
  }, { passive: true });

  function hideGlow() {
    glow?.classList.remove('is-visible');
  }

  document.documentElement.addEventListener('pointerleave', hideGlow);
  window.addEventListener('blur', hideGlow);

  window.addEventListener('click', (event) => {
    if (!(event instanceof PointerEvent) || event.pointerType !== 'mouse' || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('a, button')) return;

    ripple.style.left = `${event.clientX}px`;
    ripple.style.top = `${event.clientY}px`;
    rippleAnimation?.cancel();
    rippleAnimation = ripple.animate([
      { transform: 'translate(-50%, -50%) scale(0.12)', opacity: 0.65 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
    ], { duration: 1050, easing: 'cubic-bezier(0.18, 0.6, 0.35, 1)' });
  });
}

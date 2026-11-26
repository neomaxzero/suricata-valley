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

// Pup Letters app: exposes window.RealPup (classic-script friendly).
import { getPup, OUTFIT_IDS } from './core.js';
window.RealPup = {
  OUTFITS: OUTFIT_IDS,
  supported() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } },
  get: getPup,
};

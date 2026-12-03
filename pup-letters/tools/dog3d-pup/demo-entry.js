// Standalone demo page (dog-3d-demo.html).
import { getPup } from './core.js';
const $ = (s) => document.querySelector(s);
const pup = getPup();
pup.mount($('#stage'));
pup.onStateChange((s) => { for (const [k, b] of [['stand', '#bStand'], ['walk', '#bWalk'], ['sit', '#bSit']]) $(b).classList.toggle('on', s === k); });
$('#bStand').onclick = () => pup.setState('stand');
$('#bWalk').onclick = () => pup.setState('walk');
$('#bSit').onclick = () => pup.setState('sit');
$('#bBark').onclick = () => pup.bark();
$('#spin').onchange = (e) => pup.setAutoRotate(e.target.checked);
document.querySelectorAll('[data-outfit]').forEach((b) => b.onclick = () => {
  pup.setOutfit(b.dataset.outfit);
  document.querySelectorAll('[data-outfit]').forEach((x) => x.classList.toggle('on', x === b));
});
$('#loading').remove();
window.__pup = { ...pup._debug, setState: pup.setState, bark: pup.bark, setOutfit: pup.setOutfit, freeze() { pup._debug.renderer.setAnimationLoop(null); } };

// Idiomas de la interfaz: español (original), portugués e inglés.
// La interfaz se escribe en español; este módulo traduce el texto de la página y los mensajes del código.
import DICT from './i18n-dict.js';

const IDX = { es: 0, pt: 1, en: 2 };
const SUPPORTED = Object.keys(IDX);

function detect() {
  try { const s = localStorage.getItem('lang'); if (s && IDX[s] != null) return s; } catch (e) {}
  const n = (navigator.language || 'es').slice(0, 2).toLowerCase();
  return IDX[n] != null ? n : 'es';
}

export let LANG = detect();

// Índices: exactos y con comodines «#».
const EXACT = new Map(), WILD = [];
for (const row of DICT) {
  const k = row[0];
  if (k.includes('#')) {
    const re = new RegExp('^' + k.split('#').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)') + '$');
    WILD.push({ re, row, n: (k.match(/#/g) || []).length, len: k.length });
  } else if (!EXACT.has(k)) EXACT.set(k, row);
}
WILD.sort((a, b) => b.len - a.len);

function fill(tpl, vals) { let i = 0; return tpl.replace(/#/g, () => { const v = vals[i++] ?? ''; return trCore(v); }); }

function trCore(s) {
  if (LANG === 'es' || !s) return s;
  const li = IDX[LANG];
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m[2];
  if (!core) return s;
  const hit = EXACT.get(core);
  if (hit) return m[1] + hit[li] + m[3];
  for (const w of WILD) {
    const r = w.re.exec(core);
    if (r) return m[1] + fill(w.row[li], r.slice(1)) + m[3];
  }
  if (core.includes(' · ')) return m[1] + core.split(' · ').map(trCore).join(' · ') + m[3];
  return s;
}

/** Traduce un texto escrito en español al idioma activo. */
export function tr(s) { return trCore(String(s ?? '')); }

// ---------- Traducción de la página ----------
const ORIG = new WeakMap();       // nodo de texto -> texto original en español
const LAST = new WeakMap();       // nodo de texto -> último texto que pusimos
const ATTRS = ['placeholder', 'title', 'aria-label'];
const AORIG = new WeakMap();      // elemento -> {attr: original}
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE']);

function doText(node) {
  const p = node.parentNode;
  if (!p || SKIP.has(p.nodeName) || (p.closest && p.closest('[data-notr]'))) return;
  const cur = node.nodeValue;
  if (!cur || !cur.trim()) return;
  if (!ORIG.has(node) || LAST.get(node) !== cur) ORIG.set(node, cur);
  if (p.nodeName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', ORIG.get(node).trim());
  const out = trCore(ORIG.get(node));
  LAST.set(node, out);
  if (out !== cur) node.nodeValue = out;
}

function doAttrs(el) {
  if (!el.getAttribute || (el.closest && el.closest('[data-notr]'))) return;
  let o = AORIG.get(el);
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v == null) continue;
    if (!o) { o = {}; AORIG.set(el, o); }
    if (!(a in o) || o['_' + a] !== v) o[a] = v;
    const out = trCore(o[a]);
    o['_' + a] = out;
    if (out !== v) el.setAttribute(a, out);
  }
}

function walk(root) {
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
  doAttrs(root);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = it.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
}

let obs = null;
function observe() {
  if (obs || typeof MutationObserver === 'undefined') return;
  obs = new MutationObserver(list => {
    if (LANG === 'es' && !document.documentElement.dataset.trd) return;
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

/** Cambia el idioma y vuelve a traducir toda la página. */
export function setLang(l) {
  if (IDX[l] == null) l = 'es';
  LANG = l;
  try { localStorage.setItem('lang', l); } catch (e) {}
  document.documentElement.lang = l;
  if (l !== 'es') document.documentElement.dataset.trd = '1';
  walk(document.body);
  document.title = l === 'es' ? 'Cortador para Estados' : trCore('Cortador para Estados');
  document.querySelectorAll('select[data-lang]').forEach(s => { s.value = l; });
  window.dispatchEvent(new CustomEvent('langchange', { detail: l }));
}

export const LANGS = SUPPORTED;

export function initI18n() {
  document.documentElement.lang = LANG;
  observe();
  if (LANG !== 'es') setLang(LANG);
}

import * as THREE from 'three';
import {OrbitControls} from './lib/OrbitControls.js';
import {GLTFLoader} from './lib/GLTFLoader.js';
import {MeshoptDecoder} from './lib/meshopt_decoder.module.js';

const $ = id => document.getElementById(id);
const TEXT = {
  en: {back: 'Back to project', loading: 'Loading the model', failed: 'The 3D model could not be loaded on this device.', hint: 'Drag to turn, pinch or scroll to zoom, two fingers or right-drag to move',
    views: 'View', levels: 'Look inside', cut: 'Cut height', finish: 'Finish', show: 'Show', clay: 'White model', colour: 'Materials',
    roof: 'Roof', furniture: 'Furniture', site: 'Terrain', canvas: '3D model of the house. Arrow keys turn it, plus and minus zoom.'},
  es: {back: 'Volver al proyecto', loading: 'Cargando el modelo', failed: 'No se pudo cargar el modelo 3D en este dispositivo.', hint: 'Arrastre para girar, pellizque o use la rueda para acercar, dos dedos o botón derecho para mover',
    views: 'Vista', levels: 'Ver el interior', cut: 'Altura de corte', finish: 'Acabado', show: 'Mostrar', clay: 'Maqueta blanca', colour: 'Materiales',
    roof: 'Techo', furniture: 'Mobiliario', site: 'Terreno', canvas: 'Modelo 3D de la casa. Las flechas lo giran, más y menos acercan.'}
};
let lang = 'en';
try { lang = localStorage.getItem('pxpLang') || ((navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en'); } catch {}
if (!TEXT[lang]) lang = 'en';

const labels = [];                       // [element, {en, es}] for buttons made from model.json
function setLang(l) {
  lang = l; document.documentElement.lang = l;
  document.querySelectorAll('[data-k]').forEach(e => { e.textContent = TEXT[l][e.dataset.k]; });
  labels.forEach(([e, t]) => { e.textContent = t[l]; });
  $('view').setAttribute('aria-label', TEXT[l].canvas);
  for (const x of ['en', 'es']) $('lang-' + x).setAttribute('aria-pressed', x === l);
  try { localStorage.setItem('pxpLang', l); } catch {}
}
$('lang-en').onclick = () => setLang('en');
$('lang-es').onclick = () => setLang('es');
setLang(lang);

function button(parent, text, onclick, pressed) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn'; b.textContent = text[lang]; labels.push([b, text]);
  if (pressed !== undefined) b.setAttribute('aria-pressed', pressed);
  b.onclick = () => onclick(b); $(parent).append(b); return b;
}
const both = k => ({en: TEXT.en[k], es: TEXT.es[k]});
const press = (parent, on) => $(parent).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === on));

async function download(url, bytes) {
  const r = await fetch(url);
  if (!r.ok) throw Error(url + ' ' + r.status);
  const reader = r.body.getReader(), parts = []; let n = 0;
  for (;;) {
    const {done, value} = await reader.read(); if (done) break;
    parts.push(value); n += value.length; $('fill').style.width = Math.min(100, 100 * n / bytes) + '%';
  }
  const blob = new Blob(parts);
  if (url.endsWith('.glb')) return blob.arrayBuffer();
  const text = atob(JSON.parse(await blob.text()).glb), out = new Uint8Array(text.length);   // same model as base64, for hosts that refuse .glb
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out.buffer;
}

async function start() {
  const info = await (await fetch(document.documentElement.dataset.model)).json();
  const canvas = $('view'), main = canvas.parentElement;
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe4e1da);

  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(await download(new URL(info.file, new URL(document.documentElement.dataset.model, location.href)).href, info.bytes), '');
  const model = gltf.scene; scene.add(model);

  const box = new THREE.Box3(new THREE.Vector3(...info.box[0]), new THREE.Vector3(...info.box[1]));
  const centre = new THREE.Vector3(...info.centre), radius = box.getSize(new THREE.Vector3()).length() / 2;
  const top = info.top, bottom = info.bottom;
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), top);

  // Cut solids show their inside faces. Painting those one flat dark tone reads as a filled section, as on a drawn plan.
  const cutUniform = {value: 0};
  // Brick courses and deck boards are drawn in the shader from the position on the wall, and fade out with distance.
  const PATTERN = {
    brick: `vec2 q = vec2(abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x, vWorld.y) / vec2(.25, .075); float row = floor(q.y); q.x += .5 * mod(row, 2.);
      vec2 w = fwidth(q), g = min(fract(q), 1. - fract(q)); float joint = 1. - min(smoothstep(.02, .02 + w.x * 1.5 + .02, g.x), smoothstep(.06, .06 + w.y * 1.5 + .04, g.y));
      float near = 1. - smoothstep(.25, .8, max(w.x, w.y)), tint = fract(sin(dot(vec2(floor(q.x), row), vec2(12.99, 78.23))) * 43758.5);
      if (abs(n.y) < .5) diffuseColor.rgb *= mix(1., mix(.82 + .36 * tint, 1.35, joint), near);`,
    deck: `float q = vWorld.x / .14, w = fwidth(q), g = min(fract(q), 1. - fract(q));
      diffuseColor.rgb *= mix(1., mix(.55, .92 + .16 * fract(sin(floor(q) * 91.7) * 4375.5), smoothstep(.03, .03 + w * 1.5, g)), 1. - smoothstep(.3, .9, w));`,
    teja: `if (abs(n.y) > .3 && abs(n.y) < .999) { vec2 d = normalize(n.xz), q = vec2(dot(vWorld.xz, vec2(-d.y, d.x)) / .22, dot(vWorld.xz, d) / .34);
      vec2 w = fwidth(q); float near = 1. - smoothstep(.25, .8, max(w.x, w.y)), tint = fract(sin(dot(floor(q), vec2(12.99, 78.23))) * 43758.5);
      diffuseColor.rgb *= mix(1., (.72 + .36 * sin(3.14159 * fract(q.x))) * (.9 + .2 * tint) * mix(.75, 1., smoothstep(0., .12, fract(q.y))), near); }`,
    floor: `vec2 q = vWorld.xz / .25, w = fwidth(q), g = min(fract(q), 1. - fract(q)); float tint = fract(sin(dot(floor(q), vec2(12.99, 78.23))) * 43758.5);
      if (abs(n.y) > .5) diffuseColor.rgb *= mix(1., mix(.72, .93 + .14 * tint, min(smoothstep(.02, .02 + w.x * 1.5, g.x), smoothstep(.02, .02 + w.y * 1.5, g.y))), 1. - smoothstep(.25, .8, max(w.x, w.y)));`
  };
  const poche = (m, pattern) => {
    m.onBeforeCompile = s => {
      s.uniforms.cutOn = cutUniform;
      if (pattern) {
        s.vertexShader = 'varying vec3 vWorld;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
        s.fragmentShader = 'varying vec3 vWorld;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n{ vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))); ${PATTERN[pattern]} }`);
      }
      s.fragmentShader = 'uniform float cutOn;\n' + s.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\nif (cutOn > .5 && !gl_FrontFacing) gl_FragColor = vec4(.17, .22, .26, 1.);');
    };
    m.customProgramCacheKey = () => 'poche' + pattern; return m;
  };
  const clipping = {clippingPlanes: [plane], clipShadows: true, side: THREE.DoubleSide};
  const cached = new Map();
  const make = (key, options, solid, pattern) => {
    if (!cached.has(key)) { const m = new THREE.MeshLambertMaterial({flatShading: true, ...clipping, ...options}); cached.set(key, solid ? poche(m, pattern) : m); }
    return cached.get(key);
  };
  const lineMaterial = new THREE.LineBasicMaterial({color: 0x1d262c, transparent: true, opacity: .55, clippingPlanes: [plane]});
  const groups = {};
  model.traverse(o => {
    if (!o.isMesh && !o.isLine) return;
    const {layer} = o.userData.layer ? o.userData : o.parent.userData;
    (groups[layer] ||= []).push(o);
    if (o.isLine) { o.material = lineMaterial; return; }
    const src = o.material, glass = src.opacity < .98, terrain = layer === 'site', solid = !glass && !terrain && layer !== 'furniture';
    const see = {transparent: true, opacity: .28, depthWrite: false};
    const c = '#' + src.color.getHexString();
    o.userData.clay = glass ? make('clay-glass', {color: 0x9fb4c0, ...see}) : terrain ? make('clay-site', {color: 0xc9c4ba, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1})
      : make('clay' + solid, {color: 0xf4f2ee, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1}, solid);
    o.userData.colour = glass ? make('glass' + c, {color: c, ...see}) : make(src.name + c + solid, {color: c, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1}, solid, PATTERN[src.name] ? src.name : '');
    o.castShadow = !glass; o.receiveShadow = !glass; o.renderOrder = glass ? 2 : 0;
  });

  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 1.75));
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.0);
  sun.position.copy(centre).add(new THREE.Vector3(...info.sun).normalize().multiplyScalar(radius * 2.5)); sun.target.position.copy(centre);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(innerWidth < 720 ? 2048 : 4096); sun.shadow.normalBias = .04; sun.shadow.bias = -.0004;
  Object.assign(sun.shadow.camera, {left: -radius, right: radius, top: radius, bottom: -radius, near: radius * .5, far: radius * 5});
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(35, 1, 1.5, radius * 30);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI * .56; controls.minDistance = 3; controls.maxDistance = radius * 6; controls.enableDamping = true;

  let queued = false, tween = null;
  const draw = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function frame(now) {
    queued = false;
    if (tween) {
      const t = still.matches ? 1 : Math.min(1, (now - tween.t0) / 900), e = t * t * (3 - 2 * t);
      tween.step(e); if (t === 1) tween = null; draw();
    }
    if (controls.update()) draw();
    renderer.render(scene, camera);
  }
  const animate = step => { tween = {t0: performance.now(), step}; draw(); };
  controls.addEventListener('change', draw);
  controls.addEventListener('start', () => { tween = null; $('hint').hidden = true; });

  function goTo(v) {
    const narrow = Math.max(1, 1.6 / camera.aspect), dir = new THREE.Vector3(...v.dir).normalize();
    const target = v.target ? new THREE.Vector3(...v.target) : centre.clone();
    const end = new THREE.Spherical().setFromVector3(dir.multiplyScalar(radius * v.zoom * narrow));
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), t0 = controls.target.clone();
    let turn = end.theta - from.theta; turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    return e => {
      controls.target.lerpVectors(t0, target, e);
      camera.position.setFromSphericalCoords(from.radius + (end.radius - from.radius) * e, from.phi + (end.phi - from.phi) * e, from.theta + turn * e).add(controls.target);
      camera.lookAt(controls.target);
    };
  }
  let height = top;
  function setCut(y) {
    height = y; plane.constant = y; cutUniform.value = y < top - .01 ? 1 : 0;
    $('cut').value = Math.round(1000 * (y - bottom) / (top - bottom)); renderer.shadowMap.needsUpdate = true; draw();
  }
  const visible = (layer, on) => { groups[layer].forEach(o => { o.visible = on; }); renderer.shadowMap.needsUpdate = true; draw(); };
  const finish = k => { model.traverse(o => { if (o.isMesh) o.material = o.userData[k]; }); draw(); };

  info.views.forEach(v => button('views', v.label, () => animate(goTo(v))));
  const levelButtons = info.levels.map(l => button('levels', l.label, b => {
    press('levels', b); const from = height, to = l.cut ?? top; animate(e => setCut(from + (to - from) * e));
  }, !l.cut));
  $('cut').oninput = e => { tween = null; press('levels', null); setCut(bottom + (top - bottom) * e.target.value / 1000); if (+e.target.value === 1000) press('levels', levelButtons[0]); };
  for (const k of ['colour', 'clay']) button('finish', both(k), b => { press('finish', b); finish(k); }, k === info.finish);
  for (const k of ['roof', 'furniture', 'site']) if (groups[k]) {
    const on = !(info.hidden || []).includes(k);
    button('layers', both(k), b => { const now = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', now); visible(k, now); }, on);
    visible(k, on);
  }
  canvas.addEventListener('keydown', e => {
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    if (e.key === 'ArrowLeft') s.theta -= .12; else if (e.key === 'ArrowRight') s.theta += .12;
    else if (e.key === 'ArrowUp') s.phi -= .08; else if (e.key === 'ArrowDown') s.phi += .08;
    else if (e.key === '+' || e.key === '=') s.radius *= .9; else if (e.key === '-') s.radius *= 1.1; else return;
    e.preventDefault(); s.phi = Math.min(controls.maxPolarAngle, Math.max(.02, s.phi)); s.radius = Math.max(controls.minDistance, Math.min(controls.maxDistance, s.radius));
    camera.position.setFromSpherical(s).add(controls.target); draw();
  });
  const resize = new ResizeObserver(() => {
    const w = main.clientWidth, h = main.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix(); draw();
  });
  const w = main.clientWidth, h = main.clientHeight; camera.aspect = w / h; camera.updateProjectionMatrix();
  camera.position.copy(centre).add(new THREE.Vector3(...info.views[0].dir)); controls.target.copy(centre);
  finish(info.finish); setCut(top); goTo(info.views[0])(1); resize.observe(main);
  $('msg').hidden = true; $('hint').hidden = false; setTimeout(() => { $('hint').hidden = true; }, 8000);
}
start().catch(e => { console.error(e); $('msgt').dataset.k = 'failed'; $('msgt').textContent = TEXT[lang].failed; $('fill').parentElement.hidden = true; });

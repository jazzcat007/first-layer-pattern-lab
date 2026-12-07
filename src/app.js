const catalog = JSON.parse(document.getElementById('catalog-data').textContent);
const $ = id => document.getElementById(id);
const initialPattern = 'circles-and-squares';
const featured = [initialPattern, 'circuit-board', 'overlapping-hexagons', 'bank-note', 'floor-tile', 'topography'];
const list = [...featured.map(id => catalog.find(pattern => pattern.id === id)).filter(Boolean),
  ...catalog.filter(pattern => !featured.includes(pattern.id)).sort((a, b) => a.name.localeCompare(b.name))];
const profiles = {
  standard: { repeat: 12, depth: 0.4, feature: 0.8, gap: 0.6 },
  single: { repeat: 12, depth: 0.2, feature: 0.8, gap: 0.6 },
  bold: { repeat: 18, depth: 0.6, feature: 1.0, gap: 0.8 }
};
const measurements = new Map();
const inputs = ['width', 'height', 'repeat', 'angle', 'offsetX', 'offsetY'];
const state = { width: 60, height: 60, repeat: 12, angle: 0, offsetX: 0, offsetY: 0,
  base: '#f9e7d7', accent: '#762823', invert: false, id: initialPattern };
const initial = { ...state };
let frame = 0, featureTimer = 0, busy = false, valid = true;
const selected = () => catalog.find(pattern => pattern.id === state.id);
const format = value => Number(value.toFixed(2)).toString();
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement(name, attributes) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function artwork(svg, pattern, settings, id) {
  const { width, height, repeat, angle, offsetX, offsetY, invert, base, accent } = settings;
  const [tw, th] = geometry.tileSize(pattern, repeat);
  const background = invert ? accent : base;
  const foreground = invert ? base : accent;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const tile = svgElement('pattern', {
    id, width: tw, height: th, patternUnits: 'userSpaceOnUse',
    patternTransform: `translate(${offsetX} ${offsetY}) rotate(${angle})`,
    viewBox: `0 0 ${pattern.width} ${pattern.height}`
  });
  for (const shape of pattern.paths) {
    tile.append(svgElement('path', { d: shape.d, 'fill-rule': shape.rule, fill: foreground }));
  }
  const defs = svgElement('defs', {});
  defs.append(tile);
  svg.replaceChildren(defs, svgElement('rect', { width, height, fill: background }),
    svgElement('rect', { width, height, fill: `url(#${id})` }));
}

const preview = svgElement('svg', { role: 'img' });
$('figure').append(preview);
function fit() {
  const el = $('figure');
  const css = getComputedStyle(el);
  const width = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
  const height = el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
  const factor = Math.min(width / state.width, height / state.height);
  preview.style.width = state.width * factor + 'px';
  preview.style.height = state.height * factor + 'px';
}
new ResizeObserver(fit).observe($('stage'));

function renderPreview() {
  frame = 0;
  const pattern = selected();
  artwork(preview, pattern, state, 'live-tile');
  preview.setAttribute('aria-label', `${pattern.name}, ${state.width} by ${state.height} millimeters`);
  $('selected-name').textContent = pattern.name;
  $('size-label').textContent = `${state.width} × ${state.height} mm`;
  fit();
}

function thumbnail(pattern) {
  const svg = svgElement('svg', { xmlns: SVG_NS, width: 144, height: 68 });
  artwork(svg, pattern, { width: 144, height: 68, repeat: 47, angle: 0, offsetX: 4, offsetY: 2,
    invert: false, base: '#f2e3d6', accent: '#924d3d' }, 'tile-' + pattern.id);
  return 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}

const cards = new Map();
for (const pattern of list) {
  const button = document.createElement('button');
  button.className = 'pattern-button';
  button.type = 'button';
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = thumbnail(pattern);
  const name = document.createElement('span');
  name.textContent = pattern.name;
  button.append(img, name);
  button.addEventListener('click', () => {
    if (state.id === pattern.id) return;
    cards.get(state.id).setAttribute('aria-pressed', 'false');
    state.id = pattern.id;
    button.setAttribute('aria-pressed', 'true');
    schedule();
  });
  cards.set(pattern.id, button);
}
function filter() {
  const terms = $('search').value.toLowerCase().match(/[a-z0-9]+/g) || [];
  const visible = list.filter(p => terms.every(term =>
    (p.name + ' ' + p.id).toLowerCase().includes(term)));
  const group = $('patterns');
  group.replaceChildren(...visible.map(p => {
    const card = cards.get(p.id);
    card.setAttribute('aria-pressed', String(p.id === state.id));
    return card;
  }));
  $('count').textContent = visible.length + ' / ' + catalog.length;
  group.scrollTop = 0;
  if (!visible.length) {
    const notice = document.createElement('p');
    notice.textContent = 'No matching patterns.';
    group.append(notice);
  }
}
$('search').addEventListener('input', filter);

// Chamfer distance transform with orthogonal and diagonal neighbors.
function distances(mask, width, height, target, threshold = 1) {
  const result = new Float32Array(mask.length);
  const diagonal = Math.SQRT2;
  for (let i = 0; i < mask.length; i++) {
    result[i] = target ? (mask[i] >= threshold ? 0 : Infinity) : (mask[i] < threshold ? 0 : Infinity);
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (x > 0) result[i] = Math.min(result[i], result[i - 1] + 1);
    if (y > 0) {
      result[i] = Math.min(result[i], result[i - width] + 1);
      if (x > 0) result[i] = Math.min(result[i], result[i - width - 1] + diagonal);
      if (x + 1 < width) result[i] = Math.min(result[i], result[i - width + 1] + diagonal);
    }
  }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x;
    if (x + 1 < width) result[i] = Math.min(result[i], result[i + 1] + 1);
    if (y + 1 < height) {
      result[i] = Math.min(result[i], result[i + width] + 1);
      if (x > 0) result[i] = Math.min(result[i], result[i + width - 1] + diagonal);
      if (x + 1 < width) result[i] = Math.min(result[i], result[i + width + 1] + diagonal);
    }
  }
  return result;
}

function thinFraction(mask, width, height, tileWidth, tileHeight, target, radius) {
  const interiorDistance = distances(mask, width, height, 1 - target);
  const centerDistance = distances(interiorDistance, width, height, 1, radius + 0.46);
  let area = 0, thin = 0;
  for (let y = tileHeight; y < 2 * tileHeight; y++) {
    for (let x = tileWidth; x < 2 * tileWidth; x++) {
      const i = y * width + x;
      if (mask[i] !== target) continue;
      area++;
      if (centerDistance[i] > radius + 0.68) thin++;
    }
  }
  return area ? thin / area : 0;
}

function estimate(pattern, settings, profile) {
  const key = [pattern.id, settings.repeat, settings.invert, profile.feature, profile.gap].join('/');
  if (measurements.has(key)) return measurements.get(key);
  const [tw, th] = geometry.tileSize(pattern, settings.repeat);
  const scale = Math.min(24, 288 / Math.max(tw, th));
  const tileWidth = Math.max(1, Math.round(tw * scale));
  const tileHeight = Math.max(1, Math.round(th * scale));
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = tileWidth;
  tileCanvas.height = tileHeight;
  const ctx = tileCanvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(tileWidth / pattern.width, tileHeight / pattern.height);
  for (const shape of pattern.paths) ctx.fill(new Path2D(shape.d), shape.rule);
  const data = ctx.getImageData(0, 0, tileWidth, tileHeight).data;
  // Repeat the tile so measurements on its center respect seamless neighbors.
  const width = tileWidth * 3, height = tileHeight * 3;
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    mask[y * width + x] = Number(data[((y % tileHeight) * tileWidth + x % tileWidth) * 4 + 3] >= 128);
  }
  const modifier = settings.invert ? 0 : 1;
  const result = {
    feature: thinFraction(mask, width, height, tileWidth, tileHeight, modifier, profile.feature * scale / 2),
    gap: thinFraction(mask, width, height, tileWidth, tileHeight, 1 - modifier, profile.gap * scale / 2)
  };
  if (measurements.size > 30) measurements.delete(measurements.keys().next().value);
  measurements.set(key, result);
  return result;
}

function featureNotice() {
  if (!valid) return;
  const profile = profiles[$('preset').value];
  const test = estimate(selected(), state, profile);
  const undersized = [];
  if (test.feature >= 0.02) undersized.push(`modifier detail under ${profile.feature.toFixed(2)} mm`);
  if (test.gap >= 0.02) undersized.push(`base gaps under ${profile.gap.toFixed(2)} mm`);
  const target = $('feature');
  const layout = geometry.limits(selected(), state);
  target.classList.toggle('warn', Boolean(undersized.length || layout.tooDense));
  const title = document.createElement('strong');
  title.textContent = layout.tooDense ? 'Footprint is too dense to export'
    : undersized.length ? 'Fine details may drop out' : 'Repeat detail looks suitable';
  let info = `${profile.feature.toFixed(2)} mm detail · ${profile.gap.toFixed(2)} mm gap targets. Estimates exclude cropped edges.`;
  if (undersized.length) info = 'Estimated ' + undersized.join(' and ') + '. Try a larger repeat.';
  if (layout.tooDense) info = 'Increase repeat size or reduce the footprint.';
  target.replaceChildren(title, info);
  $('export').disabled = busy || layout.tooDense;
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(renderPreview);
  clearTimeout(featureTimer);
  $('export').disabled = true;
  $('export-note').textContent = valid ? '' : 'Enter a value within the allowed range for every measurement.';
  if (valid) featureTimer = setTimeout(featureNotice, 100);
}

function readInputs() {
  valid = true;
  for (const id of inputs) {
    const input = $(id);
    const value = input.valueAsNumber;
    const inRange = Number.isFinite(value) && value >= Number(input.min) && value <= Number(input.max);
    input.setAttribute('aria-invalid', String(!inRange));
    if (inRange) state[id] = Number(value.toFixed(4));
    else valid = false;
  }
  state.base = $('base').value;
  state.accent = $('accent').value;
  state.invert = $('invert').checked;
  $('repeat-range').value = state.repeat;
  schedule();
}

function updateProfile() {
  const profile = profiles[$('preset').value];
  const layers = Math.round(profile.depth / 0.2);
  $('guide-depth').textContent = profile.depth.toFixed(2) + ' mm';
  $('guide-layers').textContent = layers === 1 ? 'layer 1' : 'layers 1–' + layers;
  $('guide-next').textContent = 'layer ' + (layers + 1);
  $('guide-detail').textContent = profile.depth.toFixed(2) + ' mm modifier depth';
}
$('preset').addEventListener('change', () => {
  $('repeat').value = profiles[$('preset').value].repeat;
  updateProfile();
  readInputs();
});
for (const id of [...inputs, 'base', 'accent', 'invert']) $(id).addEventListener('input', readInputs);
$('repeat-range').addEventListener('input', () => { $('repeat').value = $('repeat-range').value; readInputs(); });
$('reset').addEventListener('click', () => {
  Object.assign(state, initial);
  for (const id of [...inputs, 'base', 'accent']) $(id).value = initial[id];
  $('invert').checked = false;
  $('placement').open = false;
  $('search').value = '';
  $('preset').value = 'standard';
  filter();
  updateProfile();
  readInputs();
});

function download(contents, type, filename) {
  const blob = new Blob([contents], { type });
  if (typeof saveInOrca === 'function') return saveInOrca(blob, filename);
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function placementMessage(rings, settings) {
  const { left, right, top, bottom } = geometry.describeBounds(rings);
  const dx = (left + right - settings.width) / 2;
  const dy = (top + bottom - settings.height) / 2;
  const text = [];
  if (Math.abs(dx) >= 0.01) text.push(`${format(Math.abs(dx))} mm ${dx < 0 ? 'left' : 'right'}`);
  if (Math.abs(dy) >= 0.01) text.push(`${format(Math.abs(dy))} mm ${dy < 0 ? 'up' : 'down'}`);
  const bounds = `Artwork ${format(right - left)} × ${format(bottom - top)} mm.`;
  return text.length ? bounds + ' Artwork center is ' + text.join(' and ') + ' from the footprint center in the preview.' : bounds;
}

$('export').addEventListener('click', async () => {
  if (!valid || busy) return;
  const settings = { ...state };
  const pattern = selected();
  const button = $('export');
  const caption = button.firstElementChild;
  busy = button.disabled = true;
  caption.textContent = 'Building SVG…';
  const note = $('export-note');
  note.textContent = '';
  await new Promise(resolve => setTimeout(resolve, 30));
  try {
    const rings = geometry.build(pattern, settings);
    if (!rings.length) throw Error('No filled artwork intersects the footprint. Change the repeat, offsets, or inversion.');
    await download(geometry.exportSVG(pattern, settings, rings), 'image/svg+xml',
      `${pattern.id}-${settings.width}x${settings.height}mm${settings.invert ? '-inverted' : ''}.svg`);
    note.textContent = 'SVG downloaded. ' + placementMessage(rings, settings);
  } catch (error) {
    note.textContent = error.message;
  } finally {
    caption.textContent = 'Download modifier SVG';
    busy = false;
    button.disabled = !valid || geometry.limits(selected(), state).tooDense;
  }
});

function swatchSTL() {
  const verts = [[0,0,0],[60,0,0],[60,60,0],[0,60,0],[0,0,2],[60,0,2],[60,60,2],[0,60,2]];
  const sides = [
    [[0,0,-1],0,3,2,1], [[0,0,1],4,5,6,7], [[0,-1,0],0,1,5,4],
    [[1,0,0],1,2,6,5], [[0,1,0],2,3,7,6], [[-1,0,0],3,0,4,7]
  ];
  let data = 'solid First_Layer_Lab_60mm_swatch\n';
  for (const [normal, a, b, c, d] of sides) {
    for (const triangle of [[a,b,c],[a,c,d]]) {
      data += ' facet normal ' + normal.join(' ') + '\n  outer loop\n';
      for (const v of triangle) data += '   vertex ' + verts[v].join(' ') + '\n';
      data += '  endloop\n endfacet\n';
    }
  }
  return data + 'endsolid First_Layer_Lab_60mm_swatch\n';
}

$('swatch').addEventListener('click', async () => {
  $('width').value = $('height').value = '60';
  readInputs();
  try {
    await download(swatchSTL(), 'model/stl', 'first-layer-swatch-60x60x2mm.stl');
    $('swatch-note').textContent = 'Swatch STL downloaded. The pattern footprint is now 60 × 60 mm.';
  } catch (error) {
    $('swatch-note').textContent = error.message;
  }
});

filter();
updateProfile();
readInputs();

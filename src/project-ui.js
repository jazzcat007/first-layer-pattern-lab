{
  const form = $('project-form');
  const fileInput = $('project-file');
  const drop = $('project-drop');
  const status = $('project-status');
  const mode = $('project-mode');
  const profile = $('project-profile');
  const profileNote = $('project-profile-note');
  const speed = $('project-speed');
  const infillSpeed = $('project-infill');
  const skirtToggle = $('project-skirt');
  const seam = $('project-seam');
  const wipe = $('project-wipe');
  let manual;
  const quality = slicerProject.inlayQuality;
  const filament = $('project-filament');
  const firstFilament = $('project-first-filament');
  const button = $('project-export');
  let files, fileName, slicer, process, loadRequest = 0, working = false;

  function projectPatternLabel() {
    $('project-pattern-label').textContent = selected().name + ' · ' + state.repeat + ' mm repeat';
  }
  $('patterns').addEventListener('click', projectPatternLabel);
  $('reset').addEventListener('click', projectPatternLabel);
  $('preset').addEventListener('change', projectPatternLabel);
  $('repeat').addEventListener('input', projectPatternLabel);
  $('repeat-range').addEventListener('input', projectPatternLabel);

  // ---------- Book case ----------
  const book = (() => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const slotIds = ['pattern', 'spine', 'gilt', 'accent'];
    let faces = null, timer = 0, activated = false, lastError = '';
    const spineSelect = $('book-spine-pattern');
    for (const pattern of [...catalog].sort((a, b) => a.name.localeCompare(b.name))) spineSelect.append(new Option(pattern.name, pattern.id));
    const coverSelect = $('book-cover-pattern');
    for (const pattern of [...catalog].sort((a, b) => a.name.localeCompare(b.name))) coverSelect.append(new Option(pattern.name, pattern.id));
    let palette = bookCase.styles.gilt.look.palette;

    function slots() {
      return Object.fromEntries(slotIds.map(id => [id, Number($('book-slot-' + id).value) || 0]));
    }
    function options() {
      const style = $('book-style').value;
      return {
        style, tagline: $('book-tagline').value, panel: $('book-panel').value, title: $('book-title').value, spineTitle: $('book-spine-title').value, bendMargin: $('book-bend').valueAsNumber || 0, author: $('book-author').value, capitals: $('book-capitals').checked,
        font: $('book-font').value, spineAuthor: $('book-spine-author').value,
        stroke: Math.min(1.6, Math.max(0.8, $('book-stroke').valueAsNumber || 1)),
        halo: Math.min(4, Math.max(0.6, $('book-halo').valueAsNumber || 1.2)),
        coverHeight: Math.min(16, Math.max(4, $('book-cover-height').valueAsNumber || 8)),
        spineHeight: Math.min(12, Math.max(3, $('book-spine-height').valueAsNumber || 6)),
        initial: $('book-initial').checked, belly: $('book-belly').checked, bellyText: $('book-belly-text').value,
        usePattern: $('book-pattern').checked, cover: $('book-cover').value, slots: slots(),
      };
    }
    const patternCache = new Map();
    function tiled(pattern, target, repeat, bold) {
      const key = [pattern.id, target.width, target.height, repeat, bold].join('/');
      if (!patternCache.has(key)) {
        if (patternCache.size > 6) patternCache.delete(patternCache.keys().next().value);
        patternCache.set(key, geometry.build(pattern, {width: target.width, height: target.height, repeat, angle: 0,
          offsetX: 0, offsetY: 0, invert: false, bold}));
      }
      return patternCache.get(key);
    }
    const clamp = (id, lo, hi, fallback) => Math.min(hi, Math.max(lo, Number.isFinite($(id).valueAsNumber) ? $(id).valueAsNumber : fallback));
    function patternsFor(target, opts) {
      const result = {cover: null, spine: null};
      if (!opts.usePattern) return result;
      const bold = clamp('book-bold', 0, 0.8, 0.3);
      result.cover = tiled(catalog.find(p => p.id === coverSelect.value), target, clamp('book-cover-repeat', 6, 80, 36), bold);
      const spineId = spineSelect.value;
      if (spineId === 'same') result.spine = 'same';
      else if (spineId !== 'none') result.spine = tiled(catalog.find(p => p.id === spineId), target, clamp('book-spine-repeat', 6, 60, 20), bold);
      return result;
    }
    function compose(target) {
      const opts = options();
      const info = bookCase.analyse(target.footprint, target.samples, opts.cover);
      const result = bookCase.compose(info, opts, patternsFor(target, opts));
      return {info, result, opts};
    }
    function builder() {
      return target => compose(target).result.groups;
    }
    function paletteMap() {
      const picks = slots(), map = {};
      slotIds.forEach((id, k) => { if (picks[id] && !(picks[id] in map)) map[picks[id]] = palette[k]; });
      return map;
    }
    function colour(index) {
      if (mode.value === 'book' && $('book-palette').checked && paletteMap()[index]) return paletteMap()[index];
      const raw = process?.filament_colour?.[index - 1];
      return /^#[0-9a-f]{6}/i.test(raw || '') ? raw.slice(0, 7) : ['#e9e2d0', '#7a2e22', '#2f4f3a', '#c89b3c', '#26364f'][(index - 1) % 5];
    }
    function fillSlots() {
      const count = filament.options.length;
      const base = faces?.[0]?.bases?.[0] || 1;
      const others = Array.from({length: count}, (_, i) => i + 1).filter(i => i !== base);
      slotIds.forEach((id, k) => {
        const select = $('book-slot-' + id);
        const previous = Number(select.value);
        select.replaceChildren(...Array.from(filament.options, option => new Option(option.textContent, option.value)));
        select.value = String(previous && previous <= count && previous !== base ? previous : (others[k % Math.max(1, others.length)] || base));
      });
    }
    let previousStyle = bookCase.styles.gilt;
    function applyStyle() {
      const style = bookCase.styles[$('book-style').value];
      $('book-initial').checked = style.initial;
      $('book-spine-author').value = style.spineAuthor || 'surname';
      $('book-cover-height').value = style.coverHeight || 7;
      const look = style.look;
      coverSelect.value = look.cover;
      $('book-cover-repeat').value = look.coverRepeat;
      $('book-bold').value = look.bold;
      spineSelect.value = look.spine;
      $('book-spine-repeat').value = look.spineRepeat;
      palette = look.palette;
      // A style with its own wording fills the text fields; other styles keep the default text.
      if (style.title_text) {
        $('book-title').value = style.title_text;
        $('book-author').value = style.author_text;
        $('book-tagline').value = style.tagline || '';
        $('book-spine-title').value = style.spine_title || '';
      } else if (previousStyle?.title_text) {
        $('book-title').value = 'Brick Hammer';
        $('book-author').value = 'Your Name';
        $('book-tagline').value = '';
        $('book-spine-title').value = '';
      }
      previousStyle = style;
    }
    function legend(groups) {
      const items = groups.map(g => {
        const li = document.createElement('li');
        const dot = document.createElement('i');
        dot.style.background = colour(g.filament);
        li.append(dot, `Filament ${g.filament}: ${g.names.join(', ')}`);
        return li;
      });
      $('book-legend').replaceChildren(...items);
    }
    function draw(target, info, result) {
      const {width, height} = target;
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('role', 'img');
      const outside = $('book-outside').checked;
      svg.setAttribute('aria-label', `Book case bed face, ${outside ? 'seen from outside' : 'plate top view'}`);
      const g = document.createElementNS(svgNS, 'g');
      if (outside) g.setAttribute('transform', `translate(${width} 0) scale(-1 1)`);
      const path = (rings, fill) => {
        const el = document.createElementNS(svgNS, 'path');
        el.setAttribute('d', geometry.toPath(rings));
        el.setAttribute('fill', fill);
        el.setAttribute('fill-rule', 'nonzero');
        g.append(el);
      };
      path(info.footprint, colour(target.bases[0] || 1));
      for (const group of result.groups) path(group.rings, colour(group.filament));
      svg.append(g);
      const label = (text, [u, v]) => {
        const t = document.createElementNS(svgNS, 'text');
        t.setAttribute('x', outside ? width - u : u);
        t.setAttribute('y', -v + 3);
        t.setAttribute('class', 'book-label');
        t.setAttribute('text-anchor', 'middle');
        t.setAttribute('font-size', '5');
        t.setAttribute('fill', '#222521');
        t.setAttribute('opacity', '0.55');
        t.textContent = text;
        svg.append(t);
      };
      const below = ([u, v]) => [u, v - info.cover.halfH - 5];
      label('FRONT COVER', below(info.cover.center));
      label('SPINE', below(info.spine.center));
      label('BACK', below(info.back.center));
      svg.setAttribute('viewBox', `0 0 ${width} ${height + 8}`);
      $('book-stage').replaceChildren(svg);
    }
    function render() {
      timer = 0;
      if (mode.value !== 'book') return;
      const warn = $('book-warnings');
      if (!files) {
        $('book-stage').replaceChildren(Object.assign(document.createElement('p'), {textContent: 'Load the case project to see its bed face.'}));
        warn.hidden = true;
        return;
      }
      try {
        if (!faces) {
          faces = slicerProject.bedFaces(files);
          fillSlots();
        }
        if (faces.length !== 1) throw Error('Book case mode needs exactly one printable object: the case printed open flat.');
        const target = faces[0];
        const {info, result} = compose(target);
        draw(target, info, result);
        legend(result.groups);
        const notes = [...result.warnings];
        const used = new Set(result.groups.map(g => g.filament));
        if (used.has(target.bases[0])) notes.push('An inlay uses the case’s own filament. Choose a different filament for it.');
        notes.unshift(`${result.style}. Front cover: ${info.coverLow ? 'left or lower' : 'right or upper'} half (${info.coverReason}). ` +
          `${info.spine.bands.length} raised bands found. ${used.size} inlay ${used.size === 1 ? 'filament' : 'filaments'}.`);
        warn.hidden = false;
        warn.classList.toggle('warn', result.warnings.length > 0);
        warn.replaceChildren(...notes.map(text => Object.assign(document.createElement('p'), {textContent: text})));
        lastError = '';
      } catch (error) {
        lastError = error.message;
        $('book-stage').replaceChildren(Object.assign(document.createElement('p'), {textContent: error.message}));
        $('book-legend').replaceChildren();
        warn.hidden = true;
      }
    }
    function schedule() {
      if (mode.value !== 'book') return;
      clearTimeout(timer);
      timer = setTimeout(render, 250);
    }
    const watched = ['book-style', 'book-panel', 'book-tagline', 'book-cover-pattern', 'book-palette', 'book-title', 'book-spine-title', 'book-bend', 'book-author', 'book-font', 'book-spine-author', 'book-cover-height',
      'book-spine-height', 'book-stroke', 'book-halo', 'book-capitals', 'book-initial', 'book-belly', 'book-belly-text',
      'book-pattern', 'book-spine-pattern', 'book-spine-repeat', 'book-cover-repeat', 'book-bold', 'book-cover', 'book-outside', ...slotIds.map(id => 'book-slot-' + id)];
    for (const id of watched) $(id).addEventListener('input', () => {
      if (id === 'book-style') applyStyle();
      $('book-belly-field').hidden = !$('book-belly').checked;
      schedule();
    });
    for (const id of ['patterns', 'reset']) $(id).addEventListener('click', () => { patternLabel(); schedule(); });
    function patternLabel() {}
    return {
      slots, builder, schedule, paletteMap,
      reset() { faces = null; },
      loaded() { if (mode.value === 'book') schedule(); },
      activate() {
        if (mode.value !== 'book') return;
        if (!activated) applyStyle();
        activated = true;
        patternLabel();
        schedule();
      },
      error: () => lastError,
    };
  })();

  function sync() {
    const applying = mode.value === 'pattern' || mode.value === 'book';
    $('project-pattern-controls').hidden = !applying;
    $('project-filament-field').hidden = mode.value === 'book';
    $('project-book-controls').hidden = mode.value !== 'book';
    $('project-clear-controls').hidden = !files || mode.value !== 'book';
    $('project-clear-fields').hidden = $('project-clear-controls').hidden || !$('project-clear').checked;
    $('project-ext-controls').hidden = !files || mode.value !== 'book' || slicer !== 'Bambu Studio';
    $('project-ext-fields').hidden = $('project-ext-controls').hidden || !$('project-ext').checked;
    const passMode = Boolean(files) && slicer === 'Bambu Studio' && (mode.value === 'pattern' || mode.value === 'book');
    $('project-pass-controls').hidden = !passMode;
    const passes = passMode && $('project-pass-order').value === 'passes';
    $('project-order-controls').hidden = !files || slicer !== 'Bambu Studio' || filament.options.length < 2 || passes;
    const single = $('project-clear').checked && !$('project-clear-controls').hidden && $('project-layers').value === '1';
    if (passMode && single) $('project-pass-note').textContent = passes
      ? 'With one inlay layer the colours print first, then the base around them, so each colour still gets its own pass before the base. Clear layers print alone before it.'
      : 'Uses the first-layer filament order below, and Bambu Studio orders the other layers.';
    else if (passMode) $('project-pass-note').textContent = passes
      ? 'Layer 1 prints the inlay colours first, then the base. Layer 2 prints the base again, then the inlay colours, so the colours get a second pass into walls the base has already built. Needs one Bambu Studio plate in By layer mode; adds about one base pass per inlay layer and no extra filament loads.'
      : 'Uses the first-layer filament order below, and Bambu Studio orders the other layers.';
    $('project-seam-controls').hidden = !files || typeof process?.seam_position !== 'string';
    $('project-wipe-controls').hidden = !files || !process || !('wipe_before_external_loop' in process);
    profileNote.hidden = profile.value !== 'quality';
    if (!profileNote.hidden) {
      const motion = [];
      if (!files || 'initial_layer_acceleration' in process) motion.push(quality.acceleration.initial_layer_acceleration + ' mm/s² printing');
      if (!files || 'initial_layer_travel_acceleration' in process) motion.push(quality.acceleration.initial_layer_travel_acceleration + ' mm/s² travel');
      const details = motion.length ? [motion.join(' and ') + ' acceleration on layer 1'] : [];
      if (!files || 'reduce_crossing_wall' in process) details.push('Avoid crossing walls');
      profileNote.textContent = details.length
        ? details.join('. ') + '. You can adjust the speeds, seam and skirt below.'
        : 'Use the speeds and skirt below for this project.';
    }
    button.disabled = working || !files || (applying && !filament.options.length);
    projectPatternLabel();
  }

  function setOrderOptions() {
    const addingPattern = mode.value === 'pattern' || mode.value === 'book';
    firstFilament.replaceChildren(new Option('Keep project order', '0'),
      ...Array.from(filament.options, option => option.cloneNode(true)));
    if (addingPattern) firstFilament.prepend(new Option('Inlay first (default)', 'inlay'));
    firstFilament.value = addingPattern ? 'inlay' : '0';
    $('project-clear-filament').replaceChildren(...Array.from(filament.options, option => option.cloneNode(true)));
    $('project-clear-filament').value = String(filament.options.length || 1);
    $('project-ext-slot').replaceChildren(...Array.from(filament.options, option => option.cloneNode(true)));
    $('project-ext-pages').replaceChildren(...Array.from(filament.options, option => option.cloneNode(true)));
    $('project-ext-slot').value = String(Math.max(1, (filament.options.length || 1) - 1));
    $('project-ext-pages').value = String(filament.options.length || 1);
  }

  async function load(file) {
    files = undefined;
    book.reset();
    wipe.checked = false;
    const request = ++loadRequest;
    if (!file) return sync();
    $('project-filename').textContent = file.name;
    status.textContent = 'Reading project…';
    working = true;
    sync();
    try {
      if (!/\.3mf$/i.test(file.name) || file.size > 80*1024*1024) {
        throw Error('Choose an editable slicer .3mf under 80 MB.');
      }
      const data = new Uint8Array(await file.arrayBuffer());
      if (request !== loadRequest) return;
      const opened = slicerProject.open(data);
      slicer = slicerProject.slicerName(opened);
      files = opened;
      fileName = file.name;
      process = JSON.parse(fflate.strFromU8(files[slicerProject.processName]));
      filament.replaceChildren(...process.filament_type.map((type, index) => {
        const option = document.createElement('option');
        option.value = index+1;
        option.textContent = (index+1) + ' · ' + (process.filament_settings_id?.[index] || type);
        return option;
      }));
      if (filament.options.length > 1) filament.selectedIndex = 1;
      setOrderOptions();
      book.loaded();
      status.textContent = slicer + ' project loaded. Download saves a separate copy.';
    } catch (error) {
      if (request === loadRequest) status.textContent = error.message;
    } finally {
      if (request === loadRequest) {
        working = false;
        sync();
      }
    }
  }

  mode.addEventListener('change', () => {
    setOrderOptions();
    sync();
    book.activate();
  });
  profile.addEventListener('change', () => {
    if (profile.value === 'quality') {
      manual = {initial: speed.value, infill: infillSpeed.value, skirt: skirtToggle.checked, seam: seam.value};
    }
    const setup = profile.value === 'quality' ? quality : manual;
    if (setup) {
      speed.value = setup.initial;
      infillSpeed.value = setup.infill;
      skirtToggle.checked = setup.skirt;
      seam.value = setup.seam;
    }
    sync();
  });
  $('project-pass-order').addEventListener('change', sync);
  // Clearcoat pairs with a single inlay layer (it bonds well to the clear layers and flexes more); without it the default stays 2.
  $('project-ext').addEventListener('change', () => {
    if ($('project-ext').checked) {
      // The external spool carries the clear layer too, so Clearcoat uses the same slot.
      $('project-clear').checked = true;
      $('project-clear-filament').value = String(Math.max(1, Number($('project-ext-slot').value) - 1));
      $('project-layers').value = '1';
    }
    sync();
  });
  $('project-clear').addEventListener('change', () => {
    $('project-layers').value = $('project-clear').checked ? '1' : '2';
    sync();
  });
  $('project-layers').addEventListener('change', sync);
  fileInput.addEventListener('change', () => load(fileInput.files[0]));
  drop.addEventListener('dragover', event => {event.preventDefault(); drop.classList.add('dragging');});
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.classList.remove('dragging');
    if (event.dataTransfer.files.length === 1) load(event.dataTransfer.files[0]);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!files || working || !form.reportValidity()) return;
    const pattern = selected(), layout = {...state};
    const projectMode = mode.value;
    if (projectMode === 'pattern' && inputs.slice(2).some(id => $(id).getAttribute('aria-invalid') === 'true')) {
      status.textContent = 'Check the repeat, rotation and offsets above.';
      return;
    }
    const order = $('project-order-controls').hidden ? '0' : firstFilament.value;
    const inlayFilament = projectMode === 'book' ? book.slots().pattern : Number(filament.value);
    const options = {mode: projectMode, quality: profile.value === 'quality', pattern, layout, layers: Number($('project-layers').value),
      filament: inlayFilament, firstFilament: order === 'inlay' ? inlayFilament : Number(order), ext: !$('project-ext-controls').hidden && $('project-ext').checked ? {slot: Number($('project-ext-slot').value), pages: Number($('project-ext-pages').value), bodyZ: $('project-ext-z').valueAsNumber || 1.6} : undefined, clear: !$('project-clear-controls').hidden && $('project-clear').checked ? {filament: Number($('project-clear-filament').value), layers: Number($('project-clear-layers').value)} : undefined, passOrder: $('project-pass-controls').hidden ? 'first' : $('project-pass-order').value,
      skirt: skirtToggle.checked, arachne: $('project-arachne').checked,
      initial: speed.valueAsNumber, infill: infillSpeed.valueAsNumber,
      seam: seam.value, wipeBeforeOuterWall: wipe.checked,
      book: projectMode === 'book' ? book.builder() : undefined,
      palette: projectMode === 'book' && $('book-palette').checked ? book.paletteMap() : undefined};
    const source = files, originalName = fileName, sourceSlicer = slicer;
    const request = loadRequest;
    working = true;
    sync();
    status.textContent = 'Preparing your project copy…';
    await new Promise(resolve => setTimeout(resolve, 35));
    if (request !== loadRequest) return;
    try {
      const result = slicerProject.build(source, options);
      const patternSuffix = projectMode === 'pattern' ? '-' + pattern.id + '-inlay'
        : projectMode === 'book' ? '-book-' + $('book-style').value : '';
      const setupSuffix = options.quality ? '-inlay-quality' : patternSuffix ? '' : '-slow-first-layer';
      const suffix = patternSuffix + setupSuffix;
      const skirt = options.skirt ? '-skirt' : '';
      const seamSuffix = $('project-seam-controls').hidden || options.seam === 'keep' ? '' : '-seam-' + options.seam;
      const orderSuffix = options.clear ? '-clearcoat' : result.passes ? '-passes' : options.firstFilament ? '-filament-' + options.firstFilament + '-first' : '';
      await download(result.bytes, 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml',
        originalName.replace(/\.3mf$/i, '') + suffix + skirt + seamSuffix + orderSuffix + '.3mf');
      if (request !== loadRequest) return;
      const summary = options.quality ? 'Inlay Quality applied. ' : '';
      status.textContent = summary + (result.inlay
        ? `Added ${result.inlay.count} mesh ${result.inlay.count === 1 ? "modifier" : "modifiers"} at ${format(result.inlay.depth)} mm. Slice the new project in ${sourceSlicer}.`
        : `Saved initial layer at ${options.initial} mm/s and infill at ${options.infill} mm/s. Slice the new project in ${sourceSlicer}.`);
    } catch (error) {
      if (request === loadRequest) status.textContent = error.message;
    } finally {
      if (request === loadRequest) {
        working = false;
        sync();
      }
    }
  });
  sync();
}

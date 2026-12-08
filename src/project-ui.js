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
  function sync() {
    const applying = mode.value === 'pattern';
    $('project-pattern-controls').hidden = !applying;
    $('project-order-controls').hidden = !files || slicer !== 'Bambu Studio' || filament.options.length < 2;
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
    const addingPattern = mode.value === 'pattern';
    firstFilament.replaceChildren(new Option('Keep project order', '0'),
      ...Array.from(filament.options, option => option.cloneNode(true)));
    if (addingPattern) firstFilament.prepend(new Option('Inlay first (default)', 'inlay'));
    firstFilament.value = addingPattern ? 'inlay' : '0';
  }

  async function load(file) {
    files = undefined;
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
    const inlayFilament = Number(filament.value);
    const options = {mode: projectMode, quality: profile.value === 'quality', pattern, layout, layers: Number($('project-layers').value),
      filament: inlayFilament, firstFilament: order === 'inlay' ? inlayFilament : Number(order),
      skirt: skirtToggle.checked, arachne: $('project-arachne').checked,
      initial: speed.valueAsNumber, infill: infillSpeed.valueAsNumber,
      seam: seam.value, wipeBeforeOuterWall: wipe.checked};
    const source = files, originalName = fileName, sourceSlicer = slicer;
    const request = loadRequest;
    working = true;
    sync();
    status.textContent = 'Preparing your project copy…';
    await new Promise(resolve => setTimeout(resolve, 35));
    if (request !== loadRequest) return;
    try {
      const result = slicerProject.build(source, options);
      const patternSuffix = projectMode === 'pattern' ? '-' + pattern.id + '-inlay' : '';
      const setupSuffix = options.quality ? '-inlay-quality' : patternSuffix ? '' : '-slow-first-layer';
      const suffix = patternSuffix + setupSuffix;
      const skirt = options.skirt ? '-skirt' : '';
      const seamSuffix = $('project-seam-controls').hidden || options.seam === 'keep' ? '' : '-seam-' + options.seam;
      const orderSuffix = options.firstFilament ? '-filament-' + options.firstFilament + '-first' : '';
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

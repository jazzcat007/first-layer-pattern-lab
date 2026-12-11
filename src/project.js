const slicerProject = (() => {
  const modelName = '3D/3dmodel.model';
  const modelConfigName = 'Metadata/model_settings.config';
  const processName = 'Metadata/project_settings.config';
  const core = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
  const production = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
  const identity = [1,0,0,0,1,0,0,0,1,0,0,0];
  const mb = 1024 * 1024;
  const inlayQuality = {
    initial: 15,
    infill: 20,
    skirt: true,
    seam: 'back',
    acceleration: {
      initial_layer_acceleration: 400,
      initial_layer_travel_acceleration: 1500,
    },
  };
  const children = (el, name) => Array.from(el?.children || []).filter(child => child.localName === name);
  const child = (el, name) => children(el, name)[0];
  const byId = (el, name, id) => children(el, name).find(node => node.getAttribute('id') === id);
  const metadata = (el, key) => children(el, 'metadata').find(node => node.getAttribute('key') === key)?.getAttribute('value');

  function parse(files, name) {
    if (!files[name]) throw Error('Save an editable .3mf in Bambu Studio, OrcaSlicer or Creality Print, then load it here.');
    const doc = new DOMParser().parseFromString(fflate.strFromU8(files[name]), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw Error('This project contains unreadable XML.');
    return doc;
  }

  function uuid() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  function add(parent, name, attrs) {
    const el = parent.ownerDocument.createElementNS(parent.namespaceURI, name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  }

  function open(data) {
    if (data.byteLength > 80 * mb) throw Error('Choose a slicer project under 80 MB.');
    let bytes = 0;
    const seen = new Set();
    const files = fflate.unzipSync(data, { filter(entry) {
      if (entry.name.toLowerCase().endsWith('.gcode')) throw Error('Load the editable .3mf from File → Save Project As.');
      if (seen.has(entry.name)) {
        throw Error('The project contains duplicate archive entries. Save a new project copy in your slicer first.');
      }
      seen.add(entry.name);
      bytes += entry.originalSize;
      if (bytes > 250 * mb) throw Error('The project is too large to process in the browser.');
      return true;
    } });
    if (!files[processName] || !files[modelConfigName] || !files[modelName]) {
      throw Error('Save an editable .3mf in Bambu Studio, OrcaSlicer or Creality Print, then load it here.');
    }
    const settings = JSON.parse(fflate.strFromU8(files[processName]));
    if (!Array.isArray(settings.filament_type) || !settings.filament_type.length) throw Error('The project has no filament list.');
    return files;
  }

  function slicerName(files) {
    const root = parse(files, modelName).documentElement;
    const entries = children(root, 'metadata');
    const application = entries.find(entry => entry.getAttribute('name') === 'Application')?.textContent || '';
    if (files['Metadata/creality.config'] || /creality/i.test(application)) return 'Creality Print';
    if (entries.some(entry => entry.getAttribute('name') === 'OrcaSlicer') || /orca/i.test(application)) return 'OrcaSlicer';
    if (/bambu/i.test(application)) return 'Bambu Studio';
    throw Error('Choose an editable project from Bambu Studio, OrcaSlicer or Creality Print.');
  }

  function setSpeed(settings, key, speed) {
    const current = settings[key];
    if (Array.isArray(current) && current.length && current.every(value => typeof value === 'string')) {
      settings[key] = current.map(() => String(speed));
    } else if (typeof current === 'string') {
      settings[key] = String(speed);
    } else {
      throw Error('This project uses an unsupported format for ' + key + '.');
    }
  }

  function transform(el) {
    const raw = el.getAttribute('transform');
    if (!raw) return identity;
    const matrix = raw.trim().split(/\s+/).map(Number);
    if (matrix.length !== 12 || !matrix.every(Number.isFinite)) throw Error('A model has an unreadable transform.');
    return matrix;
  }

  function apply(m, [x,y,z]) {
    return [m[0]*x+m[3]*y+m[6]*z+m[9], m[1]*x+m[4]*y+m[7]*z+m[10], m[2]*x+m[5]*y+m[8]*z+m[11]];
  }

  function inverse(m) {
    const [a,d,g,b,e,h,c,f,i,x,y,z] = m;
    const cofactors = [e*i-f*h,f*g-d*i,d*h-e*g,c*h-b*i,a*i-c*g,b*g-a*h,b*f-c*e,c*d-a*f,a*e-b*d];
    const det = a*cofactors[0]+b*cofactors[1]+c*cofactors[2];
    if (Math.abs(det) < 1e-12) throw Error('A model has a singular transform.');
    const out = [...cofactors.map(v => v/det),0,0,0];
    const offset = apply(out, [-x,-y,-z]);
    out.splice(9,3,...offset);
    return { matrix: out, mirrored: det < 0 };
  }

  function topology(rings) {
    const engine = new ClipperLib.Clipper(ClipperLib.Clipper.ioStrictlySimple);
    engine.AddPaths(rings, ClipperLib.PolyType.ptSubject, true);
    const tree = new ClipperLib.PolyTree();
    const rule = ClipperLib.PolyFillType.pftNonZero;
    if (!engine.Execute(ClipperLib.ClipType.ctUnion, tree, rule, rule)) throw Error('The pattern could not be combined into a mesh.');
    return ClipperLib.JS.PolyTreeToExPolygons(tree);
  }

  function createMesh(rings, bounds, depth, worldToModel, z0 = 0) {
    const vertices = [], faces = [];
    const addFace = (a,b,c) => faces.push(worldToModel.mirrored ? [a,c,b] : [a,b,c]);
    for (const shape of topology(rings)) {
      const contours = [shape.outer, ...shape.holes];
      const points = [], holes = [];
      for (const ring of contours) {
        if (points.length) holes.push(points.length / 2);
        for (const {X,Y} of ring) points.push(X / 10000, -Y / 10000);
      }
      const ear = globalThis.earcut;
      const triangles = ear.default(points, holes);
      if (!triangles.length || ear.deviation(points, holes, 2, triangles) > 1e-6) {
        throw Error('This pattern has features that could not be triangulated. Try a larger repeat or use SVG export.');
      }
      const indices = new Map(), boundary = new Map();
      const vertex = i => {
        if (indices.has(i)) return indices.get(i);
        const index = vertices.length;
        const x = points[i*2] + bounds.left, y = points[i*2+1] + bounds.highY;
        for (const z of [z0, z0 + depth]) vertices.push(apply(worldToModel.matrix, [x,y,z]));
        indices.set(i, index);
        return index;
      };
      function edge(a,b) {
        const key = a < b ? a+'/'+b : b+'/'+a;
        if (boundary.has(key)) boundary.delete(key);
        else boundary.set(key, [a,b]);
      }
      for (let j = 0; j < triangles.length; j += 3) {
        let [i,jj,k] = triangles.slice(j,j+3);
        const ax = points[i*2], ay = points[i*2+1];
        const cross = (points[jj*2]-ax)*(points[k*2+1]-ay) - (points[jj*2+1]-ay)*(points[k*2]-ax);
        if (!cross) continue;
        if (cross < 0) [jj,k] = [k,jj];
        const [a,b,c] = [vertex(i),vertex(jj),vertex(k)];
        addFace(a+1,b+1,c+1);
        addFace(a,c,b);
        edge(a,b); edge(b,c); edge(c,a);
      }
      for (const [a,b] of boundary.values()) {
        addFace(a,b,b+1);
        addFace(a,b+1,a+1);
      }
    }
    if (!faces.length || faces.length > 650000) throw Error('The pattern mesh is empty or too dense. Try a larger repeat.');
    return {vertices, faces};
  }

  // Reads the printable objects. With faces, also collects each object's bed face
  // (triangles lying on the plate) and sampled vertex heights in its footprint frame.
  function collectTargets(files, faces = false) {
    const docs = new Map();
    function model(name) {
      if (!docs.has(name)) docs.set(name, parse(files, name));
      const root = docs.get(name).documentElement;
      if (root.namespaceURI !== core || root.getAttribute('unit') !== 'millimeter') throw Error('This helper expects a project in millimeters.');
      return root;
    }
    const main = model(modelName);
    const config = parse(files, modelConfigName);
    const configObjects = config.documentElement;
    const items = children(child(main, 'build'), 'item').filter(item => item.getAttribute('printable') !== '0');
    if (!items.length || items.length > 24 || new Set(items.map(item => item.getAttribute('objectid'))).size !== items.length) {
      throw Error('Use a plate with 1–24 printable objects and one instance of each object.');
    }
    if (children(configObjects, 'plate').length !== 1) throw Error('Automatic inlays currently support single-plate projects.');
    const own = (el, key) => el.getAttributeNS(production, key);
    const targets = items.map(item => {
      const id = item.getAttribute('objectid');
      const root = byId(child(main, 'resources'), 'object', id);
      const group = child(root, 'components');
      const info = byId(configObjects, 'object', id);
      const name = metadata(info, 'name') || 'Object ' + id;
      if (!group || !info || !children(group, 'component').length) throw Error(name + ' uses an unsupported mesh layout.');
      const bodyParts = children(info, 'part').filter(part => part.getAttribute('subtype') === 'normal_part');
      if (bodyParts.length !== children(info, 'part').length) {
        throw Error(name + ' already has a modifier or another special part. Choose “Tune an existing project”.');
      }
      const mb = transform(item);
      const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      const bases = new Set(), painted = [];
      const points = [], bottom = [];
      for (const component of children(group, 'component')) {
        const partId = component.getAttribute('objectid');
        const partConfig = bodyParts.find(part => part.getAttribute('id') === partId);
        const partPath = (own(component, 'path') || modelName).replace(/^\//,'');
        const part = byId(child(model(partPath), 'resources'), 'object', partId);
        const vertices = child(child(part, 'mesh'), 'vertices');
        if (!partConfig || !vertices || !vertices.children.length) throw Error(name + ' contains an unsupported component.');
        bases.add(Number(metadata(partConfig, 'extruder') || 0) || Number(metadata(info, 'extruder') || 0) || 1);
        const triangles = children(child(child(part, 'mesh'), 'triangles'), 'triangle');
        if (triangles.some(t => t.hasAttribute('paint_color'))) painted.push(name);
        const mc = transform(component);
        const world = [];
        for (const vertex of vertices.children) {
          const position = apply(mb, apply(mc, ['x','y','z'].map(axis => Number(vertex.getAttribute(axis)))));
          if (faces) world.push(position);
          for (let axis = 0; axis < 3; axis++) {
            bounds[axis] = Math.min(bounds[axis], position[axis]);
            bounds[axis+3] = Math.max(bounds[axis+3], position[axis]);
          }
        }
        if (faces) {
          points.push(...world);
          for (const t of triangles) {
            const tri = ['v1','v2','v3'].map(key => world[Number(t.getAttribute(key))]);
            if (tri.every(p => p && Math.abs(p[2]) < 0.02)) bottom.push(tri);
          }
        }
      }
      if (!bounds.every(Number.isFinite) || Math.abs(bounds[2]) > 0.05) {
        throw Error(name + ' must be placed on the build plate first.');
      }
      const padding = 2;
      const width = Number((bounds[3] - bounds[0] + 2*padding).toFixed(4));
      const height = Number((bounds[4] - bounds[1] + 2*padding).toFixed(4));
      if (width > 504 || height > 504) throw Error(name + ' has an unsupported footprint.');
      const target = { group, info, name, width, height, inverse: inverse(mb), left: bounds[0]-padding,
        highY: bounds[4]+padding, heightZ: bounds[5]-bounds[2], bases, painted };
      if (faces) {
        const units = 10000;
        target.footprint = bottom.map(tri => {
          const ring = tri.map(([x, y]) => ({X: Math.round((x - target.left) * units), Y: Math.round((target.highY - y) * units)}));
          return ClipperLib.Clipper.Orientation(ring) ? ring : ring.reverse();
        });
        const stride = Math.max(1, Math.floor(points.length / 60000));
        target.samples = points.filter((_, i) => i % stride === 0).map(([x, y, z]) => [x - target.left, y - target.highY, z]);
      }
      return target;
    });
    return {docs, main, config, targets};
  }

  function bedFaces(files) {
    return collectTargets(files, true).targets.map(({name, width, height, footprint, samples, bases, heightZ}) =>
      ({name, width, height, footprint, samples, bases: [...bases], heightZ}));
  }

  // options.pattern mode adds the selected pattern to every object; options.book composes
  // a multi-filament book case layout for a single object.
  function insertMeshes(files, settings, options) {
    if (files['Metadata/layer_heights_profile.txt']?.length) {
      throw Error('Automatic inlays need fixed layer heights. Use the SVG workflow or apply speeds only to this project.');
    }
    const {pattern, layout, layers, filament, book} = options;
    const {docs, main, config, targets} = collectTargets(files, Boolean(book || options.clear));
    for (const target of targets) {
      if (target.painted.length) throw Error(target.name + ' has painted filament regions. Use the SVG workflow for painted meshes.');
    }
    if (book && targets.length !== 1) throw Error('Book case mode needs exactly one printable object: the case printed open flat.');
    const depth = Number(settings.initial_layer_print_height) + Number(settings.layer_height) * (layers - 1);
    if (!Number.isFinite(depth) || depth <= 0 || depth > 2) throw Error('The project has unsupported layer heights.');
    const clearLayers = options.clear ? Number(options.clear.layers) : 0;
    const lift = clearLayers ? Number(settings.initial_layer_print_height) + Number(settings.layer_height) * (clearLayers - 1) : 0;
    if (targets.some(target => depth + lift >= target.heightZ)) throw Error('The requested inlay is thicker than one of the objects.');
    let id = Math.max(0, ...[...docs.values()].flatMap(doc => [...doc.getElementsByTagNameNS(core,'object')]
      .map(el => Number(el.getAttribute('id')))));
    const resource = child(main, 'resources');
    const coord = value => Number(value.toFixed(7));
    let trianglesTotal = 0;
    function addModifier(target, rings, extruder, label, z0 = lift, height = depth) {
      if (target.bases.has(extruder)) throw Error(target.name + ' already uses filament ' + extruder + ' as a base. Choose another inlay filament.');
      const {vertices, faces} = createMesh(rings, target, height, target.inverse, z0);
      trianglesTotal += faces.length;
      if (trianglesTotal > 850000) throw Error('The plate has too much pattern geometry. Increase repeat size.');
      id++;
      const object = add(resource, 'object', {id, type: 'other'});
      resource.insertBefore(object, resource.firstElementChild);
      const component = add(target.group, 'component', {objectid: id});
      if (main.lookupPrefix(production)) {
        object.setAttributeNS(production, 'p:UUID', uuid());
        component.setAttributeNS(production, 'p:UUID', uuid());
      }
      const mesh = add(object, 'mesh', {});
      const verts = add(mesh, 'vertices', {});
      const tris = add(mesh, 'triangles', {});
      for (const [x,y,z] of vertices) add(verts, 'vertex', {x:coord(x), y:coord(y), z:coord(z)});
      for (const [v1,v2,v3] of faces) add(tris, 'triangle', {v1,v2,v3});
      const part = add(target.info, 'part', {id, subtype: 'modifier_part'});
      add(part, 'metadata', {key: 'name', value: label});
      add(part, 'metadata', {key: 'extruder', value: extruder});
      add(part, 'metadata', {key: 'matrix', value: '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1'});
      add(part, 'mesh_stat', {face_count: faces.length, edges_fixed: 0, degenerate_facets: 0,
        facets_removed: 0, facets_reversed: 0, backwards_edges: 0});
    }
    let count = 0;
    const inlayFilaments = [];
    if (options.clear) {
      // Clearcoat: the base filament is replaced by clear filament across the whole bed face for the first layers.
      for (const target of targets) {
        if (!target.footprint?.length) throw Error('The clearcoat needs the bed face of the case. Use Book case mode.');
        const clipper = new ClipperLib.Clipper();
        clipper.AddPaths(target.footprint, ClipperLib.PolyType.ptSubject, true);
        const merged = new ClipperLib.Paths();
        clipper.Execute(ClipperLib.ClipType.ctUnion, merged, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
        const grown = new ClipperLib.Paths();
        const grow = new ClipperLib.ClipperOffset(2, 0.25 * 10000);
        grow.AddPaths(merged, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
        grow.Execute(grown, 0.2 * 10000);
        if (options.clear.filament !== [...target.bases][0]) {
          addModifier(target, grown, options.clear.filament, 'Clearcoat · First Layer Lab', 0, lift);
          count++;
        }
      }
    }
    if (book) {
      const target = targets[0];
      const groups = book(target);
      if (!groups.length) throw Error('The book case layout is empty. Turn on a pattern or add text.');
      for (const groupItem of groups) {
        addModifier(target, groupItem.rings, groupItem.filament, 'Book case · ' + groupItem.names.slice(0, 2).join(', ') + (groupItem.names.length > 2 ? ' +' + (groupItem.names.length - 2) : '') + ' · First Layer Lab');
        inlayFilaments.push(groupItem.filament);
        count++;
      }
    } else {
      for (const target of targets) {
        const rings = geometry.build(pattern, {...layout, width: target.width, height: target.height});
        addModifier(target, rings, filament, pattern.name + ' · First Layer Lab');
        inlayFilaments.push(filament);
        count++;
      }
    }
    if (options.ext && options.ext.pages) {
      // Body filament: everything from the switch height up prints in it, so the layers below stay one material.
      const pages = options.ext.pages;
      for (const target of targets) {
        if (target.bases.has(pages) || inlayFilaments.includes(pages) || options.clear?.filament === pages) throw Error('Choose a body filament slot that nothing else uses.');
        const z0 = Number(options.ext.bodyZ);
        if (z0 >= target.heightZ) throw Error('The body filament height is above the case.');
        const w = Math.round(target.width * 10000), h = Math.round(target.height * 10000);
        let ring = [{X: 0, Y: 0}, {X: w, Y: 0}, {X: w, Y: h}, {X: 0, Y: h}];
        if (!ClipperLib.Clipper.Orientation(ring)) ring = ring.reverse();
        addModifier(target, [ring], pages, 'Body filament from ' + z0 + ' mm · First Layer Lab', z0, target.heightZ - z0 + 0.01);
        count++;
      }
    }
    if (options.clear && inlayFilaments.includes(options.clear.filament)) throw Error('Choose a clear filament that is not an inlay filament.');
    if (pattern || book) {
      const attribution = main.ownerDocument.createComment('Pattern adapted from Hero Patterns by Steve Schoger. https://heropatterns.com/ CC BY 4.0 https://creativecommons.org/licenses/by/4.0/');
      main.insertBefore(attribution, resource);
    }
    const serialize = doc => fflate.strToU8(new XMLSerializer().serializeToString(doc));
    files[modelName] = serialize(main.ownerDocument);
    files[modelConfigName] = serialize(config);
    return {count, depth, lift, clearLayers, clear: options.clear?.filament || 0, base: [...targets[0].bases][0], inlays: [...new Set(inlayFilaments)]};
  }

  function setFirstLayerOrder(files, settings, first) {
    const config = parse(files, modelConfigName);
    const plates = children(config.documentElement, 'plate');
    if (plates.length !== 1) throw Error('Use a single plate to set the first-layer filament order here.');
    const plate = plates[0];
    const printSequence = metadata(plate, 'print_sequence') || settings.print_sequence;
    if (printSequence === 'by object' || printSequence === 'by_object') {
      throw Error('Set Print sequence to By layer in Bambu Studio to reorder the whole first layer.');
    }
    const count = settings.filament_type.length;
    if (!Number.isInteger(first) || first < 1 || first > count) throw Error('Choose a valid first-layer filament.');
    const key = 'first_layer_print_sequence';
    const existing = children(plate, 'metadata').find(node => node.getAttribute('key') === key);
    const previous = (existing?.getAttribute('value') || '').trim().split(/\s+/).map(Number);
    const order = new Set([first, ...previous, ...Array.from({length: count}, (_, index) => index + 1)]);
    const value = [...order].filter(id => Number.isInteger(id) && id >= 1 && id <= count).join(' ');
    if (existing) existing.setAttribute('value', value);
    else plate.insertBefore(add(plate, 'metadata', {key, value}), plate.firstElementChild);
    files[modelConfigName] = fflate.strToU8(new XMLSerializer().serializeToString(config));
  }

  // Colour, base, colour: the inlay colours print first on layer 1 (so they must stick on
  // their own), then the base builds walls on layers 1 and 2, then the colours return on layer 2
  // (and any further inlay layers) to deposit into those walls. Layer 1 ends on the base and layer 2
  // starts on it, so the two base passes share one filament load.
  function passSequence(count, base, inlays, layers, clear = 0, clearLayers = 0, passes = true, baseFirst = false) {
    const all = Array.from({length: count}, (_, index) => index + 1);
    const full = (...front) => [...new Set([...front.flat(), ...all])];
    const colours = inlays.filter(id => id !== base && id !== clear);
    const lead = clearLayers ? (clear || base) : 0;
    const ranges = [];
    if (clearLayers > 1) ranges.push([2, clearLayers, ...full([lead])]);
    if (passes) {
      const start = clearLayers + 1; // first inlay layer
      if (clearLayers) ranges.push([start, start, ...(baseFirst ? full([base], colours) : full(colours, [base]))]);
      if (layers > 1) ranges.push([clearLayers ? start + 1 : 2, start + layers - 1, ...full([base], colours)]);
    }
    const first = clearLayers ? full([lead]) : passes ? full(colours, [base]) : null;
    return {first, ranges, clearLayers};
  }

  function setPassOrder(files, settings, inlay, layers, passes = true, baseFirst = false) {
    const config = parse(files, modelConfigName);
    const plates = children(config.documentElement, 'plate');
    if (plates.length !== 1) throw Error('Use a single plate to set the print order.');
    const plate = plates[0];
    const printSequence = metadata(plate, 'print_sequence') || settings.print_sequence;
    if (printSequence === 'by object' || printSequence === 'by_object') {
      throw Error('Set Print sequence to By layer in Bambu Studio for this print order.');
    }
    const count = settings.filament_type.length;
    const sequence = passSequence(count, inlay.base, inlay.inlays, layers, inlay.clear, inlay.clearLayers, passes, baseFirst);
    const set = (key, value) => {
      const existing = children(plate, 'metadata').find(node => node.getAttribute('key') === key);
      if (value === null) { existing?.remove(); return; }
      if (existing) existing.setAttribute('value', value);
      else plate.insertBefore(add(plate, 'metadata', {key, value}), plate.firstElementChild);
    };
    if (sequence.first) set('first_layer_print_sequence', sequence.first.join(' '));
    const flat = sequence.ranges.flat();
    set('other_layers_print_sequence', sequence.ranges.length ? flat.join(' ') : null);
    set('other_layers_print_sequence_nums', sequence.ranges.length ? String(sequence.ranges.length) : null);
    files[modelConfigName] = fflate.strToU8(new XMLSerializer().serializeToString(config));
    return sequence;
  }

  // Single-AMS plan: one external spool slot carries clear TPU, then base TPU, then the body filament.
  // Every case part prints from that slot; pauses tell the person when to swap the spool.
  function useExternalSpool(files, slot) {
    const config = parse(files, modelConfigName);
    for (const object of children(config.documentElement, 'object')) {
      for (const node of [object, ...children(object, 'part')]) {
        const entry = children(node, 'metadata').find(item => item.getAttribute('key') === 'extruder');
        if (entry) entry.setAttribute('value', String(slot));
      }
    }
    files[modelConfigName] = fflate.strToU8(new XMLSerializer().serializeToString(config));
  }

  function addPauses(files, pauses) {
    const attr = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const rows = pauses.map(({z, text}) => `  <layer top_z="${z.toFixed(4)}" type="1" extruder="1" color="" extra="${attr(text)}" gcode="M400 U1"/>`).join('\n');
    files['Metadata/custom_gcode_per_layer.xml'] = fflate.strToU8(
      '<?xml version="1.0" encoding="utf-8"?>\n<custom_gcodes_per_layer>\n<plate>\n<plate_info id="1"/>\n' + rows +
      '\n<mode value="MultiAsSingle"/>\n</plate>\n</custom_gcodes_per_layer>\n');
  }

  function build(source, options) {
    const files = {...source};
    const slicer = slicerName(source);
    const settings = JSON.parse(fflate.strFromU8(files[processName]));
    setSpeed(settings, 'initial_layer_speed', options.initial);
    setSpeed(settings, 'initial_layer_infill_speed', options.infill);
    const overrides = ['initial_layer_speed', 'initial_layer_infill_speed'];
    if (options.quality) {
      for (const [key, value] of Object.entries(inlayQuality.acceleration)) {
        if (!(key in settings)) continue;
        setSpeed(settings, key, value);
        overrides.push(key);
      }
      if ('reduce_crossing_wall' in settings) {
        settings.reduce_crossing_wall = '1';
        overrides.push('reduce_crossing_wall');
      }
    }
    if (typeof settings.seam_position === 'string' && ['back', 'random'].includes(options.seam)) {
      settings.seam_position = options.seam;
      overrides.push('seam_position');
    }
    if (options.wipeBeforeOuterWall && 'wipe_before_external_loop' in settings) {
      settings.wipe_before_external_loop = '1';
      overrides.push('wipe_before_external_loop');
    }
    if (options.skirt) {
      Object.assign(settings, {skirt_loops: '2', skirt_distance: '4', skirt_height: '1'});
      overrides.push('skirt_loops', 'skirt_distance', 'skirt_height');
      if ('skirt_type' in settings) {
        settings.skirt_type = 'combined';
        overrides.push('skirt_type');
      }
      if ('skirt_per_object' in settings) {
        settings.skirt_per_object = '0';
        overrides.push('skirt_per_object');
      }
    }
    if ((options.mode === 'pattern' || options.mode === 'book') && options.arachne) {
      settings.wall_generator = 'arachne';
      overrides.push('wall_generator');
    }
    if (slicer !== 'Bambu Studio' || options.quality || overrides.includes('seam_position')) {
      // These slicers use the process override list when reloading the embedded preset.
      const differences = settings.different_settings_to_system ?? Array(settings.filament_type.length + 2).fill('');
      const processOverrides = new Set((differences[0] || '').split(';').filter(Boolean));
      for (const key of overrides) processOverrides.add(key);
      differences[0] = [...processOverrides].sort().join(';');
      settings.different_settings_to_system = differences;
    }
    if (options.ext && slicer === 'Bambu Studio') useExternalSpool(files, options.ext.slot);
    const inlay = options.mode === 'pattern' || options.mode === 'book' ? insertMeshes(files, settings, options) : null;
    if (options.ext && slicer === 'Bambu Studio' && inlay) {
      const first = Number(settings.initial_layer_print_height), step = Number(settings.layer_height);
      const clearLayers = inlay.clearLayers || 1;
      addPauses(files, [
        {z: first + step * clearLayers, text: 'SWAP 1 of 2: take the CLEAR TPU off the external spool and load the MAIN TPU, then resume.'},
        {z: Number(options.ext.bodyZ) + step, text: 'SWAP 2 of 2: take the MAIN TPU off the external spool and load the PAGES PLA, then resume.'},
      ]);
    }
    let passes = null;
    if (inlay && slicer === 'Bambu Studio' && (options.passOrder === 'passes' || inlay.clearLayers)) passes = setPassOrder(files, settings, inlay, options.layers, options.passOrder === 'passes', Boolean(options.ext));
    else if (options.firstFilament && slicer === 'Bambu Studio') setFirstLayerOrder(files, settings, options.firstFilament);
    if (options.palette) {
      // Style colours become the filament colours shown in the slicer.
      const colours = Array.isArray(settings.filament_colour) ? [...settings.filament_colour] : [];
      for (const [number, hex] of Object.entries(options.palette)) colours[Number(number) - 1] = hex;
      if (options.clear && options.clear.filament > 0) colours[options.clear.filament - 1] = '#DCE8EC';
      settings.filament_colour = colours;
    }
    files[processName] = fflate.strToU8(JSON.stringify(settings, null, 2));
    return { bytes: fflate.zipSync(files, {level: 4}), inlay, passes };
  }

  return {open, build, bedFaces, passSequence, processName, slicerName, inlayQuality};
})();

// Book case inlays: overall cover and spine patterns, inlaid lettering and vintage ornaments,
// placed on the bed face of a print-in-place book case that prints open flat.
const bookCase = (() => {
  const C = ClipperLib;
  const U = 10000;
  const fonts = JSON.parse(document.getElementById('font-data').textContent);
  const nonzero = C.PolyFillType.pftNonZero;

  // ---------- Clipper helpers (integer target frame: X right, Y down) ----------
  function run(type, subject, clip = []) {
    if (!subject.length) return [];
    const engine = new C.Clipper(C.Clipper.ioStrictlySimple);
    engine.AddPaths(subject, C.PolyType.ptSubject, true);
    if (clip.length) engine.AddPaths(clip, C.PolyType.ptClip, true);
    const out = new C.Paths();
    engine.Execute(type, out, nonzero, nonzero);
    return out;
  }
  const union = paths => run(C.ClipType.ctUnion, paths);
  const difference = (a, b) => b.length ? run(C.ClipType.ctDifference, a, b) : union(a);
  const intersection = (a, b) => run(C.ClipType.ctIntersection, a, b);
  function offset(paths, mm, end = C.EndType.etClosedPolygon) {
    if (!paths.length) return [];
    if (!mm && end === C.EndType.etClosedPolygon) return union(paths);
    const engine = new C.ClipperOffset(2, 0.01 * U);
    engine.AddPaths(paths, C.JoinType.jtRound, end);
    const out = new C.Paths();
    engine.Execute(out, mm * U);
    return out;
  }
  const area = paths => paths.reduce((sum, ring) => sum + C.Clipper.Area(ring), 0) / U / U;

  // ---------- local drawing frames ----------
  // Analysis coordinates (u, v) are millimetres with v pointing up (plate top view).
  // A frame maps local (x right, y up as seen from outside the case) to (u, v).
  const frame = (origin, right, up) => ({origin, right, up});
  const toUV = (f, x, y) => [f.origin[0] + x * f.right[0] + y * f.up[0], f.origin[1] + x * f.right[1] + y * f.up[1]];
  const toInt = ([u, v]) => ({X: Math.round(u * U), Y: Math.round(-v * U)});
  const ringIn = (f, pts) => pts.map(([x, y]) => toInt(toUV(f, x, y)));
  const fromInt = ({X, Y}) => [X / U, -Y / U];

  function strokes(f, lines, width, closed = false) {
    const paths = lines.filter(line => line.length >= 2).map(line => ringIn(f, line));
    const dots = lines.filter(line => line.length === 1).map(([[x, y]]) => circle(f, x, y, width / 2));
    return union([...offset(paths, width / 2, closed ? C.EndType.etClosedLine : C.EndType.etOpenRound), ...dots]);
  }
  function circle(f, x, y, r, n = 20) {
    return ringIn(f, Array.from({length: n}, (_, i) => [x + r * Math.cos(2 * Math.PI * i / n), y + r * Math.sin(2 * Math.PI * i / n)]));
  }
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const diamond = (x, y, rx, ry = rx) => [[x - rx, y], [x, y - ry], [x + rx, y], [x, y + ry]];
  function roundRect(x0, y0, x1, y1, r, n = 6) {
    const pts = [];
    const corners = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
    for (const [cx, cy, start] of corners) {
      for (let i = 0; i <= n; i++) {
        const a = (start + 90 * i / n) * Math.PI / 180;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
    }
    return pts;
  }
  function star4(cx, cy, r, k = 0.3) {
    const d = r * k * Math.SQRT1_2;
    return [[cx, cy - r], [cx + d, cy - d], [cx + r, cy], [cx + d, cy + d], [cx, cy + r], [cx - d, cy + d], [cx - r, cy], [cx - d, cy - d]];
  }
  // Solid background shapes for text, as polygons in a local frame.
  function panelPoints(shape, x0, y0, x1, y1) {
    const w = x1 - x0, h = y1 - y0;
    if (shape === 'rect') return rect(x0, y0, x1, y1);
    if (shape === 'oval') return roundRect(x0, y0, x1, y1, Math.min(w, h) / 2, 10);
    if (shape === 'stepped') return steppedRect(x0, y0, x1, y1, Math.min(2.4, h / 3, w / 3));
    if (shape === 'cartouche') {
      const c = Math.min(3.6, h / 2.5, w / 2.5);
      return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
    }
    return roundRect(x0, y0, x1, y1, Math.min(2.5, h / 2, w / 2));
  }
  // Rectangle with stepped (Art Deco) corners.
  function steppedRect(x0, y0, x1, y1, s) {
    return [[x0 + s, y0], [x1 - s, y0], [x1 - s, y0 + s], [x1, y0 + s], [x1, y1 - s], [x1 - s, y1 - s], [x1 - s, y1],
      [x0 + s, y1], [x0 + s, y1 - s], [x0, y1 - s], [x0, y0 + s], [x0 + s, y0 + s]];
  }

  // ---------- stroke font text ----------
  function glyphs(text, font) {
    return [...text].map(ch => font.glyphs[ch] || font.glyphs['?']);
  }
  function measure(text, fontKey, h, tracking = 0.08) {
    const font = fonts[fontKey];
    const s = h / font.cap;
    const list = glyphs(text, font);
    if (!list.length) return 0;
    return list.reduce((w, [adv]) => w + adv * s, 0) + tracking * h * (list.length - 1);
  }
  // Polylines for one line of text, left end of the baseline at (x, y).
  function textLines(text, fontKey, h, x, y, tracking = 0.08) {
    const font = fonts[fontKey];
    const s = h / font.cap;
    const out = [];
    let pen = x;
    for (const [adv, glyphStrokes] of glyphs(text, font)) {
      for (const st of glyphStrokes) {
        const line = [];
        for (let i = 0; i < st.length; i += 2) line.push([pen + st[i] * s, y + st[i + 1] * s]);
        out.push(line);
      }
      pen += adv * s + tracking * h;
    }
    return out;
  }
  function wrap(words, fits) {
    const lines = [];
    let current = '';
    for (const word of words) {
      const next = current ? current + ' ' + word : word;
      if (current && !fits(next, lines.length)) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    return lines;
  }

  // ---------- styles ----------
  const styles = {
    gilt: {name: 'Victorian gilt', panel: 'cartouche', look: {cover: 'overlapping-diamonds', coverRepeat: 24, bold: 0.3, spine: 'moroccan', spineRepeat: 20, palette: ['#7a2e22', '#2f4f3a', '#b88a2a', '#26364f']}, title: 'serif', author: 'serif', tracking: 0.1, frame: 'double', corners: 'diamond',
      initial: true, initialFont: 'serif', rule: 'fleuron', spine: 'rules', spineOrnament: 'diamond', headband: 'stripes'},
    deco: {name: 'Art Deco', panel: 'stepped', titleAnchor: 'center', look: {cover: 'cork-screw', coverRepeat: 24, bold: 0.3, spine: 'curtain', spineRepeat: 20, palette: ['#1f6f66', '#1d1d21', '#a8841f', '#b5342c']}, title: 'sans', author: 'sans', tracking: 0.28, frame: 'stepped', corners: 'bars',
      initial: false, initialFont: 'sans', rule: 'bars', spine: 'double-rules', spineOrnament: 'bar', headband: 'chevrons'},
    label: {name: 'Library cloth', panel: 'rounded', authorPos: 'top', look: {cover: 'parkay-floor', coverRepeat: 24, bold: 0.3, spine: 'diagonal-lines', spineRepeat: 14, palette: ['#7d8f69', '#5d6f4e', '#2b2b2b', '#a3342c']}, title: 'sans', author: 'serif', tracking: 0.14, frame: 'none', corners: 'none',
      initial: false, initialFont: 'serif', rule: 'none', spine: 'label', spineOrnament: 'none', headband: 'solid'},
    manuscript: {name: 'Illuminated manuscript', panel: 'oval', authorPos: 'top', titleAnchor: 'lower', look: {cover: 'rounded-plus-connected', coverRepeat: 28, bold: 0.4, spine: 'intersecting-circles', spineRepeat: 24, palette: ['#1f3f73', '#7a2e22', '#9c6f1c', '#2f6b4a']}, title: 'serif', author: 'serif', tracking: 0.1, frame: 'beads', corners: 'squares',
      initial: true, initialFont: 'blackletter', rule: 'dots', spine: 'beads', spineOrnament: 'quatrefoil', headband: 'stripes'},
  };
  styles.guide = {name: "Hitchhiker's Guide to Gaming", panel: 'rounded', look: {cover: '4-point-stars', coverRepeat: 11, bold: 0.3, spine: 'overlapping-circles', spineRepeat: 20, palette: ['#1f3a6e', '#2e7d8a', '#c98a00', '#c43d5c']}, title: 'sans', author: 'sans', tracking: 0.16, spineTracking: 0.02, spineMargin: 3,
    frame: 'single', corners: 'none', initial: false, initialFont: 'sans', rule: 'none', spine: 'double-rules',
    spineOrnament: 'star', headband: 'chevrons', art: 'guide', title_text: "The Hitchhiker's Guide to Gaming", spine_title: "Hitchhiker's Guide",
    author_text: 'Brick Hammer', spineAuthor: 'none', tagline: "Don't panic"};
  styles.arcade = {name: 'Ready Player One arcade', panel: 'stepped', authorPos: 'top', look: {cover: 'circuit-board', coverRepeat: 36, bold: 0.3, spine: 'pixel-dots', spineRepeat: 16, palette: ['#3d2c8d', '#00798c', '#d81b60', '#e08a00']}, title: 'sans', author: 'sans', tracking: 0.16,
    frame: 'arcade', corners: 'none', initial: false, initialFont: 'sans', rule: 'none', spine: 'double-rules',
    spineOrnament: 'plus', headband: 'stripes', art: 'arcade', title_text: 'Ready Player One',
    author_text: 'Brick Hammer', spineAuthor: 'none', tagline: 'Press start', coverHeight: 5.5};
  styles.dungeon = {name: 'Dungeon Crawler Carl', panel: 'stepped', taglineFirst: true, look: {cover: 'aztec', coverRepeat: 24, bold: 0.3, spine: 'brick-wall', spineRepeat: 20, palette: ['#555a5e', '#3b3e40', '#a8631a', '#8c1c13']}, taglinePanel: 'cartouche', title: 'sans', author: 'sans',
    tracking: 0.14, frame: 'brick', corners: 'none', initial: false, initialFont: 'sans', rule: 'none', spine: 'rules',
    spineOrnament: 'diamond', headband: 'chevrons', art: 'dungeon', title_text: 'Dungeon Crawler Carl',
    author_text: 'Brick Hammer', spineAuthor: 'none', tagline: 'Achievement', coverHeight: 6};
  styles.tarot = {name: 'Tarot', panel: 'rect', taglinePanel: 'oval', title: 'serif', author: 'serif', tracking: 0.18,
    frame: 'tarot', corners: 'none', initial: false, initialFont: 'serif', rule: 'none', spine: 'rules',
    spineOrnament: 'quatrefoil', headband: 'stripes', art: 'tarot', title_text: 'The Brick Hammer', author_text: '',
    spineAuthor: 'none', tagline: 'XIX', taglineFirst: true, titleAnchor: 'lower', coverHeight: 5.5,
    look: {cover: 'eyes', coverRepeat: 22, bold: 0.3, spine: 'endless-clouds', spineRepeat: 30, palette: ['#5b2b6b', '#1b2a4a', '#b8862b', '#a23b52']}};
  const defaults = {
    style: 'gilt', panel: 'style', title: 'Brick Hammer', author: 'Your Name', capitals: true, font: 'style',
    stroke: 1.0, halo: 1.2, coverHeight: 7, spineHeight: 6, initial: true, belly: false, bellyText: 'Collector edition',
    cover: 'auto', spinePattern: 'moroccan', spineRepeat: 10, spineAngle: 0,
    slots: {pattern: 2, spine: 3, gilt: 4, accent: 5}, usePattern: true,
  };

  // ---------- bed face analysis ----------
  // footprint: Clipper paths of the bed face in the target frame. samples: [u, v, z] mesh points.
  function analyse(footprint, samples, coverChoice = 'auto') {
    // Close hairline gaps between the plate-facing triangles and drop crumbs.
    const closed = offset(offset(union(footprint), 0.05), -0.05)
      .filter(ring => Math.abs(C.Clipper.Area(ring)) > 2 * U * U);
    const tree = new C.PolyTree();
    const engine = new C.Clipper(C.Clipper.ioStrictlySimple);
    engine.AddPaths(closed, C.PolyType.ptSubject, true);
    engine.Execute(C.ClipType.ctUnion, tree, nonzero, nonzero);
    const shapes = C.JS.PolyTreeToExPolygons(tree);
    const rings = shapes.flatMap(shape => [shape.outer, ...shape.holes]);
    if (!rings.length) throw Error('The project has no face on the build plate.');
    const pts = rings.flat().map(fromInt);
    const minU = Math.min(...pts.map(p => p[0])), maxU = Math.max(...pts.map(p => p[0]));
    const minV = Math.min(...pts.map(p => p[1])), maxV = Math.max(...pts.map(p => p[1]));
    const A = maxU - minU >= maxV - minV ? [1, 0] : [0, 1];
    const B = [-A[1], A[0]];
    const dot = (p, d) => p[0] * d[0] + p[1] * d[1];
    const segs = rings.map(ring => ring.map(fromInt).map(p => [dot(p, A), dot(p, B)]));
    const a0 = Math.min(...segs.flat().map(p => p[0])), a1 = Math.max(...segs.flat().map(p => p[0]));
    const step = 0.25;
    const profile = [];
    for (let a = a0 + step / 2; a < a1; a += step) {
      let lo = Infinity, hi = -Infinity;
      for (const ring of segs) {
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i], q = ring[(i + 1) % ring.length];
          if ((p[0] - a) * (q[0] - a) > 0 || p[0] === q[0]) continue;
          const b = p[1] + (q[1] - p[1]) * (a - p[0]) / (q[0] - p[0]);
          lo = Math.min(lo, b);
          hi = Math.max(hi, b);
        }
      }
      profile.push({a, lo, hi, ext: hi - lo});
    }
    const widest = Math.max(...profile.map(p => p.ext));
    const runs = [];
    let start = -1;
    profile.forEach((p, i) => {
      const narrow = p.ext < widest - 1.5;
      if (narrow && start < 0) start = i;
      if ((!narrow || i === profile.length - 1) && start >= 0) {
        runs.push([start, narrow ? i : i - 1]);
        start = -1;
      }
    });
    const inner = runs.filter(([s, e]) => s > 0 && e < profile.length - 1 && profile[s].a - a0 > 20 && a1 - profile[e].a > 20);
    let sa0, sa1, sb0, sb1;
    if (inner.length) {
      const [rs, re] = inner.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
      const runMin = Math.min(...profile.slice(rs, re + 1).map(p => p.ext));
      const plateau = profile.slice(rs, re + 1).filter(p => p.ext <= runMin + 0.15);
      sa0 = plateau[0].a - step / 2; sa1 = plateau[plateau.length - 1].a + step / 2;
      sb0 = Math.min(...plateau.map(p => p.lo)); sb1 = Math.max(...plateau.map(p => p.hi));
    } else {
      // Square-ended spines are not narrower than the covers. Find them from the band notches:
      // several holes of the same width across the bed face.
      const holes = [];
      for (const shape of shapes) for (const hole of shape.holes) {
        const hp = hole.map(fromInt).map(p => [dot(p, A), dot(p, B)]);
        const h0 = Math.min(...hp.map(p => p[0])), h1 = Math.max(...hp.map(p => p[0]));
        if (h1 - h0 > 15 && h0 - a0 > 20 && a1 - h1 > 20) holes.push({a0: h0, a1: h1});
      }
      const groups = holes.filter(h => holes.filter(o => Math.abs(o.a0 - h.a0) < 0.5 && Math.abs(o.a1 - h.a1) < 0.5).length >= 2);
      if (!groups.length) throw Error('No spine found. Book case mode needs a case printed open flat: cover, spine, back cover, with the outer faces down.');
      sa0 = groups[0].a0; sa1 = groups[0].a1;
      const inside = profile.filter(p => p.a > sa0 + 1 && p.a < sa1 - 1);
      sb0 = Math.min(...inside.map(p => p.lo)); sb1 = Math.max(...inside.map(p => p.hi));
    }
    // Band notches: holes in the bed face across the spine.
    const notches = [];
    for (const shape of shapes) {
      for (const hole of shape.holes) {
        const hp = hole.map(fromInt).map(p => [dot(p, A), dot(p, B)]);
        const ha0 = Math.min(...hp.map(p => p[0])), ha1 = Math.max(...hp.map(p => p[0]));
        const hb0 = Math.min(...hp.map(p => p[1])), hb1 = Math.max(...hp.map(p => p[1]));
        if ((ha0 + ha1) / 2 > sa0 && (ha0 + ha1) / 2 < sa1 && ha1 - ha0 > 0.4 * (sa1 - sa0)) notches.push({a0: ha0, a1: ha1, b0: hb0, b1: hb1});
      }
    }
    const stripA0 = notches.length ? Math.min(...notches.map(n => n.a0)) : sa0;
    const stripA1 = notches.length ? Math.max(...notches.map(n => n.a1)) : sa1;
    // The front cover is the taller half (the lid) unless the choice says otherwise.
    let low = -Infinity, high = -Infinity;
    for (const [u, v, z] of samples) {
      const a = u * A[0] + v * A[1];
      if (a < sa0 - 1) low = Math.max(low, z);
      else if (a > sa1 + 1) high = Math.max(high, z);
    }
    let coverLow = true, coverReason = 'taller half';
    if (coverChoice === 'low' || coverChoice === 'high') {
      coverLow = coverChoice === 'low';
      coverReason = 'chosen';
    } else if (Math.abs(low - high) < 0.3) {
      coverReason = 'equal heights, generator layout';
    } else coverLow = low > high;
    const sign = coverLow ? -1 : 1;
    const L = [A[0] * sign, A[1] * sign];
    const Up = [L[1], -L[0]];
    const point = (a, b) => [A[0] * a + B[0] * b, A[1] * a + B[1] * b];
    const upSign = dot(Up, B); // +1 when the book's top is toward +b
    // Strap tabs and other narrow extensions are not part of the cover face: size the panels from the full-height columns.
    const bodyCols = profile.filter(p => p.ext > 0.5 * widest);
    const bodyMin = Math.min(...bodyCols.map(p => p.a)) - step / 2, bodyMax = Math.max(...bodyCols.map(p => p.a)) + step / 2;
    const tabs = [];
    if (bodyMin - a0 > 1) tabs.push([a0, bodyMin]);
    if (a1 - bodyMax > 1) tabs.push([bodyMax, a1]);
    const coverA = coverLow ? [Math.max(a0, bodyMin), sa0] : [sa1, Math.min(a1, bodyMax)];
    const backA = coverLow ? [sa1, Math.min(a1, bodyMax)] : [Math.max(a0, bodyMin), sa0];
    const bLo = Math.min(...profile.map(p => p.lo)), bHi = Math.max(...profile.map(p => p.hi));
    const panel = ([p0, p1]) => ({center: point((p0 + p1) / 2, (bLo + bHi) / 2), halfW: (p1 - p0) / 2, halfH: (bHi - bLo) / 2});
    const cover = panel(coverA), back = panel(backA);
    // Spine positions measured along the book's height: t = 0 at the spine centre, + toward the top.
    const spineMidB = (sb0 + sb1) / 2;
    const tOf = b => (b - spineMidB) * upSign;
    const bands = notches.map(n => [tOf(n.b0), tOf(n.b1)].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]);
    const half = (sb1 - sb0) / 2;
    const compartments = [];
    let prev = -half;
    for (const [t0, t1] of bands) {
      compartments.push([prev, t0]);
      prev = t1;
    }
    compartments.push([prev, half]);
    const spineCenter = point((sa0 + sa1) / 2, spineMidB);
    return {
      A, B, L, Up, cover, back, coverLow, coverReason, shapes, footprint: shapes.flatMap(s => [s.outer, ...s.holes]),
      spine: {center: spineCenter, a0: sa0, a1: sa1, halfWidth: (sa1 - sa0) / 2, halfStrip: (stripA1 - stripA0) / 2,
        stripCenter: point((stripA0 + stripA1) / 2, spineMidB), halfLength: half, bands, compartments},
      bounds: {minU, maxU, minV, maxV}, tabs,
    };
  }

  // ---------- composition ----------
  function compose(info, options, patterns) {
    const o = {...defaults, ...options, slots: {...defaults.slots, ...(options.slots || {})}};
    const style = styles[o.style] || styles.gilt;
    const warnings = [];
    const w = Math.max(0.8, o.stroke);
    const fontFor = role => o.font !== 'style' ? o.font : style[role];
    const tracking = style.tracking;
    const caps = s => (o.capitals ? s.toUpperCase() : s).replace(/\s+/g, ' ').trim();
    const title = caps(o.title || ''), author = caps(o.author || '');
    const spineTitle = caps(o.spineTitle || '') || title;
    const layers = [];
    const add = (name, slot, rings, halo = 0, kind = 'ornament') => {
      if (rings.length) layers.push({name, slot, rings, halo, kind});
    };
    // Bend margin: strips at each long edge of the spine that stay plain base filament (they flex).
    const bend = Math.max(0, Number(o.bendMargin) || 0);
    const {L, Up, cover, back} = info;
    const spine = {...info.spine, halfStrip: info.spine.halfStrip - bend};
    const neg = d => [-d[0], -d[1]];
    const coverFrame = frame(cover.center, L, Up);
    const minHeight = 4 * w;
    const fit = (text, font, h, width, label) => {
      const m = measure(text, font, h, tracking);
      let size = h;
      if (m > width) size = h * width / m;
      if (size < minHeight) warnings.push(`${label} is ${size.toFixed(1)} mm tall. Letters under ${minHeight.toFixed(1)} mm may fill in at a ${w.toFixed(1)} mm stroke; shorten the text or reduce the stroke.`);
      return size;
    };

    // --- front cover ---
    const hw = cover.halfW, hh = cover.halfH;
    const frameInset = 4.5;
    // Text always sits on a solid panel wherever a pattern is present.
    const panelShape = o.panel === 'style' ? style.panel : o.panel;
    const solid = [];
    const panelOn = panelShape !== 'none' && (o.usePattern || style.frame === 'none');
    const panel = (f, name, x0, y0, x1, y1, shape = panelShape) => {
      const pts = panelPoints(shape, x0, y0, x1, y1);
      solid.push(ringIn(f, pts));
      add(name, null, union([ringIn(f, pts)]), 0, 'mask');
      add(name, 'gilt', strokes(f, [pts], 0.8, true), 0);
    };
    const textInset = style.frame === 'none' ? 6 : style.frame === 'brick' ? 9.5 : 8.5;
    const gilt = (name, rings) => add(name, 'gilt', rings, 0.8);
    if (style.frame === 'double') {
      gilt('Cover frame', strokes(coverFrame, [roundRect(-hw + frameInset, -hh + frameInset, hw - frameInset, hh - frameInset, 2.5)], w, true));
      const i2 = frameInset + w + 1.4;
      gilt('Cover frame', strokes(coverFrame, [roundRect(-hw + i2, -hh + i2, hw - i2, hh - i2, 1.5)], 0.8, true));
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        gilt('Corner fleurons', union([ringIn(coverFrame, diamond(sx * (hw - i2 - 3.6), sy * (hh - i2 - 3.6), 2.0))]));
      }
    } else if (style.frame === 'stepped') {
      gilt('Cover frame', strokes(coverFrame, [steppedRect(-hw + frameInset, -hh + frameInset, hw - frameInset, hh - frameInset, 5)], w, true));
      const i2 = frameInset + w + 1.6;
      for (const sy of [-1, 1]) {
        const y = sy * (hh - i2);
        gilt('Deco bars', strokes(coverFrame, [[[-hw + i2 + 6, y], [hw - i2 - 6, y]], [[-hw + i2 + 12, y - sy * 2.2], [hw - i2 - 12, y - sy * 2.2]]], 0.8));
      }
    } else if (style.frame === 'beads') {
      const i1 = frameInset + 0.8;
      const beads = [];
      const x0 = -hw + i1, x1 = hw - i1, y0 = -hh + i1, y1 = hh - i1;
      const pitch = 3.4;
      const side = (ax, ay, bx, by) => {
        const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / pitch));
        for (let i = 0; i < n; i++) beads.push(circle(coverFrame, ax + (bx - ax) * i / n, ay + (by - ay) * i / n, 0.9, 12));
      };
      side(x0 + 6, y0, x1 - 6, y0); side(x1, y0 + 6, x1, y1 - 6); side(x1 - 6, y1, x0 + 6, y1); side(x0, y1 - 6, x0, y0 + 6);
      gilt('Bead border', union(beads));
      const i2 = i1 + 2.6;
      gilt('Cover frame', strokes(coverFrame, [rect(-hw + i2, -hh + i2, hw - i2, hh - i2)], 0.8, true));
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        add('Corner blocks', 'accent', union([ringIn(coverFrame, rect(sx * (hw - i1) - 2.6, sy * (hh - i1) - 2.6, sx * (hw - i1) + 2.6, sy * (hh - i1) + 2.6))]), 0.6);
      }
    }

    if (style.frame === 'brick') {
      // Stone border: solid bricks with mortar gaps cleared of pattern.
      const a = 4.5, t = 3.0, len = 5.2, gap = 0.8;
      const x0 = -hw + a, x1 = hw - a, y0 = -hh + a, y1 = hh - a;
      const bricks = [];
      const course = (from, to, fixed, horizontal, size) => {
        const n = Math.max(1, Math.round((to - from) / (size + gap)));
        const step = (to - from + gap) / n;
        for (let i = 0; i < n; i++) {
          const a0 = from + i * step, a1 = a0 + step - gap;
          bricks.push(horizontal ? rect(a0, fixed, a1, fixed + t) : rect(fixed, a0, fixed + t, a1));
        }
      };
      course(x0, x1, y1 - t, true, len); course(x0, x1, y0, true, len);
      course(y0 + t + gap, y1 - t - gap, x0, false, 4.6); course(y0 + t + gap, y1 - t - gap, x1 - t, false, 4.6);
      add('Cover frame', null, difference([ringIn(coverFrame, rect(x0 - 0.4, y0 - 0.4, x1 + 0.4, y1 + 0.4))],
        [ringIn(coverFrame, rect(x0 + t + 0.4, y0 + t + 0.4, x1 - t - 0.4, y1 - t - 0.4))]), 0, 'mask');
      gilt('Cover frame', union(bricks.map(b => ringIn(coverFrame, b))));
    }
    if (style.frame === 'arcade') {
      // Pixel corner brackets instead of a full frame.
      const x0 = -hw + frameInset, x1 = hw - frameInset, y0 = -hh + frameInset, y1 = hh - frameInset, L = 14;
      gilt('Cover frame', strokes(coverFrame, [
        [[x0 + L, y0], [x0, y0], [x0, y0 + L]], [[x1 - L, y0], [x1, y0], [x1, y0 + L]],
        [[x0 + L, y1], [x0, y1], [x0, y1 - L]], [[x1 - L, y1], [x1, y1], [x1, y1 - L]]], 1.6));
      const m = 2.6;
      gilt('Cover frame', union([[x0 + m, y0 + m], [x1 - m - 1.4, y0 + m], [x0 + m, y1 - m - 1.4], [x1 - m - 1.4, y1 - m - 1.4]]
        .map(([x, y]) => ringIn(coverFrame, rect(x, y, x + 1.4, y + 1.4)))));
    }
    if (style.frame === 'tarot') {
      gilt('Cover frame', strokes(coverFrame, [roundRect(-hw + frameInset, -hh + frameInset, hw - frameInset, hh - frameInset, 5)], w, true));
      const i2 = frameInset + w + 1.2;
      gilt('Cover frame', strokes(coverFrame, [roundRect(-hw + i2, -hh + i2, hw - i2, hh - i2, 3.6)], 0.8, true));
    }
    if (style.frame === 'single') {
      gilt('Cover frame', strokes(coverFrame, [roundRect(-hw + frameInset, -hh + frameInset, hw - frameInset, hh - frameInset, 4)], w, true));
    }
    if (style.art === 'guide') {
      const yMid = -hh * 0.18, yTowel = -hh * 0.42;
      // Ringed planet.
      add('Planet', 'accent', union([ringIn(coverFrame, Array.from({length: 28}, (_, i) => [hw * 0.4 + 5 * Math.cos(i / 28 * 2 * Math.PI), yMid + 5 * Math.sin(i / 28 * 2 * Math.PI)]))]), 0.5);
      const ring = Array.from({length: 48}, (_, i) => {
        const a = i / 48 * 2 * Math.PI, x = 9.5 * Math.cos(a), y = 2.8 * Math.sin(a), t = -0.35;
        return [hw * 0.4 + x * Math.cos(t) - y * Math.sin(t), yMid + x * Math.sin(t) + y * Math.cos(t)];
      });
      gilt('Planet ring', strokes(coverFrame, [ring], 0.9, true));
      // Game controller icon: D-pad and two buttons.
      const cx = -hw * 0.42;
      add('Controller', 'accent', union([ringIn(coverFrame, rect(cx - 6, yMid - 1.8, cx + 6, yMid + 1.8)), ringIn(coverFrame, rect(cx - 1.8, yMid - 6, cx + 1.8, yMid + 6))]), 0.5);
      gilt('Controller buttons', union([circle(coverFrame, cx + 10, yMid - 1.6, 1.7, 14), circle(coverFrame, cx + 14.5, yMid + 1.6, 1.7, 14)]));
      // Towel: striped, with fringe.
      const tw = hw * 0.62, th2 = 4.6;
      add('Towel', 'accent', union([ringIn(coverFrame, rect(-tw, yTowel - th2, tw, yTowel + th2))]), 0.5);
      const stripes = [];
      for (const sx of [-1, 1]) for (const off of [4.0, 7.0]) stripes.push([[sx * (tw - off), yTowel - th2], [sx * (tw - off), yTowel + th2]]);
      const fringe = [];
      for (const sx of [-1, 1]) for (let y = yTowel - th2 + 0.9; y <= yTowel + th2 - 0.5; y += 1.8) fringe.push([[sx * tw, y], [sx * (tw + 2.6), y]]);
      gilt('Towel stripes', strokes(coverFrame, [...stripes, ...fringe], 0.9));
    }
    if (style.art === 'arcade') {
      // Pixel art: every cell is a square, so features never drop below the cell size.
      const px = 1.7;
      const pixels = (grid, cx, cy, marks = []) => {
        const rows = grid.length, cols = grid[0].length, body = [], mark = [];
        grid.forEach((row, r) => [...row].forEach((c, k) => {
          if (c !== '1') return;
          const x0 = cx + (k - cols / 2) * px, y0 = cy + (rows / 2 - r - 1) * px;
          (marks.some(([mr, mk]) => mr === r && mk === k) ? mark : body).push(ringIn(coverFrame, rect(x0, y0, x0 + px, y0 + px)));
        }));
        return {body: union(body), mark: union(mark)};
      };
      const yMid = -hh * 0.22, yRow2 = -hh * 0.5;
      const heart = pixels(['.11.11.', '1111111', '1111111', '.11111.', '..111..', '...1...'], -hw * 0.45, yMid, [[1, 1]]);
      add('Heart', 'accent', heart.body, 0.5);
      gilt('Heart', heart.mark);
      const egg = pixels(['..1..', '.111.', '.111.', '11111', '11111', '11111', '.111.'], 0, yMid, [[4, 2]]);
      add('Egg', 'accent', egg.body, 0.5);
      gilt('Egg', egg.mark);
      // Joystick: ball, stick, base and a fire button.
      const jx = hw * 0.45;
      add('Joystick', 'accent', union([ringIn(coverFrame, rect(jx - 7, yMid - 6.5, jx + 7, yMid - 3.5)), ringIn(coverFrame, rect(jx - 0.9, yMid - 3.5, jx + 0.9, yMid + 2.5))]), 0.5);
      gilt('Joystick ball', union([circle(coverFrame, jx, yMid + 4.4, 3, 18), circle(coverFrame, jx + 5, yMid - 5, 1.1, 10)]));
      // Cartridge with a label and contacts.
      add('Cartridge', 'accent', union([ringIn(coverFrame, rect(-9, yRow2 - 4.8, 9, yRow2 + 3.8)), ringIn(coverFrame, rect(-6.5, yRow2 + 3.8, 6.5, yRow2 + 5.4))]), 0.5);
      gilt('Cartridge label', strokes(coverFrame, [[[-6, yRow2 - 1.2], [6, yRow2 - 1.2], [6, yRow2 + 2.2], [-6, yRow2 + 2.2]], ...[-4, -1.3, 1.3, 4].map(x => [[x, yRow2 - 4.8], [x, yRow2 - 3.2]])], 0.9, false));
      // Equalizer bars either side of the cartridge.
      const heights = [3, 5.5, 8, 5, 9, 4.5];
      const bars = (sign, name, slot) => add(name, slot, union(heights.map((h, i) => {
        const x0 = sign * (13 + i * 3.4), x1 = x0 + sign * 2.2;
        return ringIn(coverFrame, rect(Math.min(x0, x1), yRow2 - 4.8, Math.max(x0, x1), yRow2 - 4.8 + h));
      })), 0.5);
      bars(-1, 'Equalizer', 'accent');
      bars(1, 'Equalizer', 'gilt');
    }
    if (style.art === 'dungeon') {
      const yMid = -hh * 0.16, yRow2 = -hh * 0.4;
      const at = (cx, cy, pts) => pts.map(([x, y]) => [cx + x, cy + y]);
      const polys = list => union(list.map(pts => ringIn(coverFrame, pts)));
      // Torches either side: handle, cup and flame.
      for (const [name, tx] of [['Torch', -hw * 0.46], ['Torch', hw * 0.46]]) {
        add(name, 'accent', polys([at(tx, yMid, rect(-0.9, -6.5, 0.9, 0.5)), at(tx, yMid, [[-2.4, 0.5], [2.4, 0.5], [1.6, -1.8], [-1.6, -1.8]])]), 0.5);
        gilt('Torch flame', polys([at(tx, yMid + 1.2, [[0, 0], [1.9, 2.2], [2.2, 4.4], [1.1, 6.2], [0, 7.6], [-1.1, 6.2], [-2.2, 4.4], [-1.9, 2.2]])]));
      }
      // Sitting cat silhouette with ears, tail and eyes.
      const cat = polys([at(0, yMid - 6, [[-4, 0], [4, 0], [3.4, 3], [2.4, 6.2], [-2.4, 6.2], [-3.4, 3]]),
        circle(coverFrame, 0, yMid + 1.8, 2.8, 16).map(({X, Y}) => [X / U, -Y / U]),
        at(0, yMid, [[-2.8, 3.2], [-2.3, 6.2], [-0.4, 4.2]]), at(0, yMid, [[2.8, 3.2], [2.3, 6.2], [0.4, 4.2]])]);
      const tail = strokes(coverFrame, [at(0, yMid - 6, [[4, 0.8], [6.4, 1.4], [7.6, 3.8], [6.6, 6.4]])], 1.4);
      add('Cat', 'accent', union([...cat, ...tail]), 0.5);
      gilt('Cat eyes', union([circle(coverFrame, -1.1, yMid + 2.2, 0.75, 10), circle(coverFrame, 1.1, yMid + 2.2, 0.75, 10)]));
      // Crossed swords with guards.
      const sx = -hw * 0.42;
      add('Swords', 'accent', strokes(coverFrame, [[[sx - 5.5, yRow2 - 5.5], [sx + 5.5, yRow2 + 5.5]], [[sx - 5.5, yRow2 + 5.5], [sx + 5.5, yRow2 - 5.5]]], 1.5), 0.5);
      gilt('Sword guards', strokes(coverFrame, [[[sx - 4.6, yRow2 - 2.6], [sx - 2.6, yRow2 - 4.6]], [[sx + 2.6, yRow2 - 4.6], [sx + 4.6, yRow2 - 2.6]]], 1.3));
      // Loot chest with straps and lock.
      add('Chest', 'accent', polys([rect(-8, yRow2 - 4.6, 8, yRow2 + 1.2),
        [[-8, yRow2 + 1.2], [8, yRow2 + 1.2], [7, yRow2 + 3.6], [4.5, yRow2 + 5], [-4.5, yRow2 + 5], [-7, yRow2 + 3.6]]]), 0.5);
      gilt('Chest straps', polys([rect(-5.6, yRow2 - 4.6, -4.4, yRow2 + 4.9), rect(4.4, yRow2 - 4.6, 5.6, yRow2 + 4.9), rect(-1.3, yRow2 - 0.6, 1.3, yRow2 + 2)]));
      // Coin stack.
      const cx = hw * 0.42;
      gilt('Coins', union([circle(coverFrame, cx - 1.6, yRow2 - 1.2, 2.6, 16), circle(coverFrame, cx + 2.2, yRow2 + 1.4, 2.6, 16), circle(coverFrame, cx - 0.6, yRow2 + 3.2, 2.6, 16)]));
    }
    // Title block, with an optional illuminated initial spanning two lines.
    const titleFont = fontFor('title');
    const th0 = options.coverHeight ?? style.coverHeight ?? defaults.coverHeight;
    const availableW = 2 * (hw - textInset);
    const useInitial = o.initial && style.initial !== undefined && title.length > 1 && /[A-Za-z]/.test(title[0]);
    let th = th0, lineGap = 0.62 * th0, linesOut = [], initialBox = null;
    const words = title.split(' ').filter(Boolean);
    for (let attempt = 0; attempt < 12; attempt++) {
      lineGap = 0.62 * th;
      const boxSize = 2 * th + lineGap + 2.4;
      const indent = useInitial ? boxSize + 2.2 : 0;
      const body = useInitial ? [words[0].slice(1), ...words.slice(1)] : words;
      const lines = wrap(body.filter(x => x !== ''), (line, index) =>
        measure(line, titleFont, th, tracking) <= availableW - (index < 2 ? indent : 0));
      const tooWide = lines.some((line, i) => measure(line, titleFont, th, tracking) > availableW - (i < 2 ? indent : 0) + 1e-6);
      const tooTall = lines.length * (th + lineGap) > hh;
      linesOut = lines;
      initialBox = useInitial ? boxSize : null;
      if ((!tooWide && !tooTall) || th <= 3) break;
      th *= 0.92;
    }
    if (th < th0 - 1e-6) warnings.push(`Cover title reduced to ${th.toFixed(1)} mm to fit.`);
    if (th < minHeight) warnings.push(`Cover title is ${th.toFixed(1)} mm tall. Letters under ${minHeight.toFixed(1)} mm may fill in.`);
    // Author and tagline layouts come first so each style can arrange the cover differently.
    const authorFont = fontFor('author');
    let cah = Math.min(5.5, Math.max(th * 0.8, 4.6)), aLines = [];
    if (author) {
      // Prefer one line: shrink down to 4.2 mm before wrapping to two.
      for (let size = cah; size >= 4.2; size *= 0.95) {
        if (measure(author, authorFont, size, tracking) <= availableW) { cah = size; break; }
      }
      for (let attempt = 0; attempt < 12; attempt++) {
        aLines = wrap(author.split(' ').filter(Boolean), line => measure(line, authorFont, cah, tracking) <= availableW);
        if (aLines.every(line => measure(line, authorFont, cah, tracking) <= availableW + 1e-6) && aLines.length <= 2) break;
        cah *= 0.92;
      }
      if (cah < minHeight) warnings.push(`Cover author is ${cah.toFixed(1)} mm tall. Letters under ${minHeight.toFixed(1)} mm may fill in.`);
    }
    const authorH = author ? (aLines.length - 1) * cah * 1.6 + cah + 6.4 : 0;
    const tagline = caps(o.tagline === undefined ? (style.tagline || '') : o.tagline);
    const tFont = fontFor('title');
    let tH = Math.min(7.5, Math.max(th, 5) * 1.1);
    if (tagline) {
      const tFit = measure(tagline, tFont, tH, tracking);
      if (tFit > availableW - 8) tH *= (availableW - 8) / tFit;
      if (tH < minHeight) warnings.push(`Tagline is ${tH.toFixed(1)} mm tall. Letters under ${minHeight.toFixed(1)} mm may fill in.`);
    }
    const pillH = tagline ? tH + 6 : 0;
    const ruleOn = style.rule !== 'none';
    const titleSpan = Math.max(initialBox ? initialBox - 1.2 : 0, linesOut.length * (th + lineGap) - lineGap);
    const titleBlockH = (title ? titleSpan + 4.7 + (ruleOn ? 8.5 : 3.5) : 0) + (tagline && !style.taglineFirst ? 3.5 + pillH : 0);
    let cursor = hh - textInset - 3 - (panelOn ? 3 : 0) + 4.7;          // top edge available for stacked blocks
    let authorTop = -hh + textInset + 4 - 3.2 + authorH, taglineTopY = null;
    let floor = authorTop - authorH - 3.5;                                // lowest edge for the title stack
    if (author && style.authorPos === 'top') {
      authorTop = cursor;
      cursor -= authorH + 3.5;
      floor = -hh + textInset;
    }
    if (tagline && style.taglineFirst) {
      taglineTopY = cursor;
      cursor -= pillH + 3.5;
    }
    let stackTop = cursor;
    if (style.titleAnchor === 'center') stackTop = (cursor + floor) / 2 + titleBlockH / 2;
    else if (style.titleAnchor === 'lower') stackTop = floor + titleBlockH + 2;
    const titleTop = stackTop - 4.7;
    const titleBottom = titleTop - titleSpan;
    const ruleY = titleBottom - 5;
    const coverText = [];
    if (style.art === 'tarot') {
      // A tarot card: arch with sun, moon, eye, mountains and stars, between the numeral and the nameplate.
      const artTop = cursor - 1, artBottom = titleTop + 4.7 + 3;
      const aw = Math.min(2 * (hw - textInset) - 8, 46), halfW = aw / 2, artH = artTop - artBottom;
      if (artH >= 36) {
        const y0 = artBottom, sy = artTop - halfW;
        const arch = (d, n = 18) => {
          const r = halfW - d, pts = [[-r, y0 + d], [r, y0 + d], [r, sy]];
          for (let i = 1; i < n; i++) { const a = Math.PI * i / n; pts.push([r * Math.cos(a), sy + r * Math.sin(a)]); }
          pts.push([-r, sy]);
          return pts;
        };
        add('Card field', null, union([ringIn(coverFrame, arch(0))]), 0, 'mask');
        gilt('Card frame', strokes(coverFrame, [arch(0.6)], 1.2, true));
        gilt('Card frame', strokes(coverFrame, [arch(2.6)], 0.8, true));
        const at = (cx, cy, pts) => pts.map(([x, y]) => [cx + x, cy + y]);
        // Sun with rays.
        const sunY = Math.min(sy + 8, artTop - 14);
        add('Sun', 'accent', union([circle(coverFrame, 0, sunY, 4.6, 24)]), 0.5);
        gilt('Sun rays', strokes(coverFrame, Array.from({length: 12}, (_, i) => {
          const a = i / 12 * 2 * Math.PI;
          return [[6.8 * Math.cos(a), sunY + 6.8 * Math.sin(a)], [10.2 * Math.cos(a), sunY + 10.2 * Math.sin(a)]];
        }), 1.0));
        // Crescent moon.
        const moonY = Math.max(y0 + 34, sy - 3);
        const moon = difference([circle(coverFrame, -11, moonY, 4.8, 22)], [circle(coverFrame, -9.2, moonY + 0.8, 4.2, 22)]);
        gilt('Moon', moon);
        // Eye.
        const eyeY = y0 + 22;
        gilt('Eye', strokes(coverFrame, [at(0, eyeY, [[-8, 0], [-4.5, 2.8], [0, 3.8], [4.5, 2.8], [8, 0], [4.5, -2.8], [0, -3.8], [-4.5, -2.8]])], 1.0, true));
        add('Eye pupil', 'accent', union([circle(coverFrame, 0, eyeY, 2.1, 16)]), 0.5);
        // Mountains.
        add('Mountains', 'accent', union([
          at(0, 0, [[-17, y0 + 2.8], [-9, y0 + 10], [-1, y0 + 2.8]]), at(0, 0, [[-8, y0 + 2.8], [1, y0 + 13], [10, y0 + 2.8]]),
          at(0, 0, [[5, y0 + 2.8], [12.5, y0 + 9], [19, y0 + 2.8]])].map(pts => ringIn(coverFrame, pts))), 0.5);
        // Stars inside the card and in the margins beside it.
        const spots = [[13, sy + 4], [-14, sy + 9], [-15, y0 + 22], [15, y0 + 24], [0, y0 + 30], [27.5, (artTop + artBottom) / 2 + 14], [-27.5, (artTop + artBottom) / 2 - 2], [27.5, (artTop + artBottom) / 2 - 18]];
        gilt('Tarot stars', union(spots.filter(([x]) => Math.abs(x) < hw - 12).map(([x, y]) => ringIn(coverFrame, star4(x, y, 2.4)))));
      }
    }
    if (title && panelOn) {
      const widths = linesOut.map(line => measure(line, titleFont, th, tracking));
      const indent = initialBox ? initialBox + 2.2 : 0;
      const blockW = Math.max(0, ...widths.map((wd, i) => wd + (i < 2 ? indent : 0)));
      const half = Math.min(blockW / 2 + 3.5, hw - textInset + 0.5);
      panel(coverFrame, 'Title panel', -half, (style.rule !== 'none' ? ruleY - 3.5 : titleBottom - 3.5), half, titleTop + 1.2 + 3.5);
    }
    if (title) {
      const firstBaseline = titleTop - th;
      if (initialBox) {
        const indent = initialBox + 2.2;
        const widths = linesOut.slice(0, 2).map(line => measure(line, titleFont, th, tracking));
        const blockW = indent + Math.max(0, ...widths);
        const left = -blockW / 2;
        const boxTop = titleTop + 1.2, boxBottom = titleTop - initialBox + 1.2;
        const boxRing = rect(left, boxBottom, left + initialBox, boxTop);
        add('Illuminated initial', 'accent', union([ringIn(coverFrame, boxRing)]), 0.6);
        gilt('Initial border', strokes(coverFrame, [rect(left + 0.9, boxBottom + 0.9, left + initialBox - 0.9, boxTop - 0.9)], 0.8, true));
        const letter = title[0];
        const ih = initialBox * 0.6;
        const iFont = style.initialFont;
        const iw = measure(letter, iFont, ih, 0);
        coverText.push(...textLines(letter, iFont, ih, left + (initialBox - iw) / 2, boxBottom + (initialBox - ih) / 2, 0));
        linesOut.forEach((line, i) => {
          const y = firstBaseline - i * (th + lineGap);
          const x = i < 2 ? left + indent : -measure(line, titleFont, th, tracking) / 2;
          coverText.push(...textLines(line, titleFont, th, x, y, tracking));
        });
      } else {
        linesOut.forEach((line, i) => {
          const y = firstBaseline - i * (th + lineGap);
          coverText.push(...textLines(line, titleFont, th, -measure(line, titleFont, th, tracking) / 2, y, tracking));
        });
      }
    }
    // Ornamental rule under the title.
    if (title && style.rule === 'fleuron') {
      gilt('Title rule', strokes(coverFrame, [[[-16, ruleY], [-4, ruleY]], [[4, ruleY], [16, ruleY]]], 0.8));
      gilt('Title rule', union([ringIn(coverFrame, diamond(0, ruleY, 2.2, 1.8))]));
    } else if (title && style.rule === 'bars') {
      gilt('Title rule', strokes(coverFrame, [[[-18, ruleY], [18, ruleY]], [[-10, ruleY - 2], [10, ruleY - 2]]], 0.8));
    } else if (title && style.rule === 'dots') {
      gilt('Title rule', union([-6, 0, 6].map(x => circle(coverFrame, x, ruleY, 1.1, 14))));
    }
    if (tagline) {
      const tW = measure(tagline, tFont, tH, tracking);
      const topEdge = style.taglineFirst ? taglineTopY : (title ? (ruleOn ? ruleY - 3.5 : titleBottom - 3.5) : titleTop) - 3.5;
      const yb = topEdge - pillH;
      if (panelOn) panel(coverFrame, 'Tagline panel', -tW / 2 - 5, yb, tW / 2 + 5, yb + pillH, style.taglinePanel || 'oval');
      coverText.push(...textLines(tagline, tFont, tH, -tW / 2, yb + (pillH - tH) / 2, tracking));
    }
    // Author at the foot of the cover, or at the head in styles that put it there.
    if (author) {
      const aBottom = authorTop - authorH;
      if (panelOn) {
        const half = Math.min(Math.max(...aLines.map(line => measure(line, authorFont, cah, tracking))) / 2 + 4, hw - textInset + 0.5);
        panel(coverFrame, 'Author panel', -half, aBottom, half, authorTop);
      }
      aLines.forEach((line, i) => {
        const y = aBottom + 3.2 + (aLines.length - 1 - i) * cah * 1.6;
        coverText.push(...textLines(line, authorFont, cah, -measure(line, authorFont, cah, tracking) / 2, y, tracking));
      });
    }
    if (style.art === 'guide' || style.art === 'arcade' || style.art === 'dungeon') {
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const keepOut = offset(union(solid), 1.6);
      const stars = [];
      for (let i = 0; i < 60 && stars.length < (style.art === 'guide' ? 26 : 14); i++) {
        const x = (rnd() * 2 - 1) * (hw - 9), y = (rnd() * 2 - 1) * (hh - 9), r = 0.9 + rnd() * 1.1;
        const cross = [rect(-r * 0.4, -r * 1.3, r * 0.4, r * 1.3), rect(-r * 1.3, -r * 0.4, r * 1.3, r * 0.4)].map(pts => ringIn(coverFrame, pts.map(([a, b]) => [a + x, b + y])));
        const shape = style.art === 'dungeon' ? ringIn(coverFrame, diamond(x, y, r * 1.1, r * 1.5)) : style.art === 'arcade' ? union(cross)[0] : r > 1.4 ? ringIn(coverFrame, star4(x, y, r * 1.5)) : circle(coverFrame, x, y, r * 0.7, 10);
        const clash = intersection([shape], keepOut);
        const others = intersection([shape], offset(layers.filter(l => l.kind === 'ornament' && !/frame|panel/i.test(l.name)).flatMap(l => l.rings), 1.4));
        if (Math.abs(area(clash)) < 1e-6 && Math.abs(area(others)) < 1e-6) stars.push(shape);
      }
      add('Stars', 'gilt', union(stars), 0.5);
    }
    add('Cover lettering', 'gilt', strokes(coverFrame, coverText, w), o.halo, 'text');

    // Belly band across back, spine and cover, with text on the cover part.
    if (o.belly) {
      const y = -hh * 0.36, half = 6.5;
      const ext = 400;
      const band = [toUV(coverFrame, -ext, y - half), toUV(coverFrame, ext, y - half), toUV(coverFrame, ext, y + half), toUV(coverFrame, -ext, y + half)];
      add('Belly band', 'accent', union([band.map(toInt)]), 0.6);
      const text = caps(o.bellyText || '');
      if (text) {
        const bh = fit(text, fontFor('author'), 5, availableW, 'Belly band text');
        add('Belly band lettering', 'gilt', strokes(coverFrame, textLines(text, fontFor('author'), bh, -measure(text, fontFor('author'), bh, tracking) / 2, y - bh / 2, tracking), w), o.halo, 'text');
      }
    }

    // --- spine ---
    const comps = spine.compartments;
    const tCenter = ([t0, t1]) => (t0 + t1) / 2;
    const longest = comps.reduce((best, c) => (c[1] - c[0] > best[1] - best[0] ? c : best), comps[0]);
    const spineAt = t => [spine.stripCenter[0] + Up[0] * t, spine.stripCenter[1] + Up[1] * t];
    const sFrame = frame(spineAt(tCenter(longest)), neg(Up), L); // reading top to bottom, letters face the cover
    const spineTracking = style.spineTracking ?? tracking;
    const room = longest[1] - longest[0] - 2 * (panelOn ? (style.spineMargin ?? 5) : 3.5);
    const across = 2 * spine.halfStrip - 6;
    const spineText = [];
    const sFont = fontFor('title'), saFont = fontFor('author');
    const spineMode = o.spineAuthor || style.spineAuthor || 'surname';
    const spineAuthor = spineMode === 'none' ? '' : spineMode === 'full' ? author : author.split(' ').filter(Boolean).slice(-1)[0] || '';
    let sh = o.spineHeight, ah = Math.max(minHeight, o.spineHeight * 0.72);
    let sLines = [];
    for (let attempt = 0; attempt < 14; attempt++) {
      sLines = spineTitle ? wrap(spineTitle.split(' ').filter(Boolean), line => measure(line, sFont, sh, spineTracking) <= room) : [];
      const gapS = Math.max(1.8, 0.4 * sh);
      const total = sLines.length * sh + Math.max(0, sLines.length - 1) * gapS + (spineAuthor ? gapS + ah : 0);
      const tooLong = sLines.some(line => measure(line, sFont, sh, spineTracking) > room + 1e-6)
        || (spineAuthor && measure(spineAuthor, saFont, ah, spineTracking) > room + 1e-6);
      if ((total <= across && !tooLong) || sh < 2.5) break;
      sh *= 0.93; ah *= 0.93;
    }
    if (spineTitle && sh < minHeight) warnings.push(`Spine title is ${sh.toFixed(1)} mm tall. Letters under ${minHeight.toFixed(1)} mm may fill in; shorten the title or reduce the stroke.`);
    else if (sh < o.spineHeight - 1e-6) warnings.push(`Spine title reduced to ${sh.toFixed(1)} mm to fit between the bands.`);
    const gap = Math.max(1.8, 0.4 * sh);
    const rows = [...sLines.map(text => ({text, font: sFont, h: sh})), ...(spineAuthor ? [{text: spineAuthor, font: saFont, h: ah}] : [])];
    const blockH = rows.reduce((sum, r) => sum + r.h, 0) + gap * Math.max(0, rows.length - 1);
    let yTop = blockH / 2;
    for (const row of rows) {
      spineText.push(...textLines(row.text, row.font, row.h, -measure(row.text, row.font, row.h, spineTracking) / 2, yTop - row.h, spineTracking));
      yTop -= row.h + gap;
    }
    if (panelOn && rows.length) {
      const halfLen = Math.min((longest[1] - longest[0]) / 2 - 1.5,
        Math.max(0, ...rows.map(r => measure(r.text, r.font, r.h, spineTracking))) / 2 + 3.5);
      const halfAcross = Math.min(spine.halfStrip - 1.5, blockH / 2 + 3);
      panel(sFrame, 'Spine panel', -halfLen, -halfAcross, halfLen, halfAcross);
    }
    add('Spine lettering', 'gilt', strokes(sFrame, spineText, w), o.halo, 'text');
    // Rules beside each raised band, and small ornaments in the short compartments.
    const stripHalf = spine.halfStrip - 1.2;
    const across0 = -stripHalf, across1 = stripHalf;
    const ruleAt = (t, width = 0.8) => strokes(frame(spineAt(t), neg(Up), L), [[[0, across0], [0, across1]]], width);
    for (const [t0, t1] of spine.bands) {
      const lo = t0 - 1.0 - 0.4, hi = t1 + 1.0 + 0.4;
      if (style.spine === 'rules' || style.spine === 'double-rules') {
        gilt('Band rules', union([...ruleAt(lo), ...ruleAt(hi)]));
        if (style.spine === 'double-rules') gilt('Band rules', union([...ruleAt(lo - 1.6), ...ruleAt(hi + 1.6)]));
      } else if (style.spine === 'beads') {
        const beads = [];
        for (const t of [lo - 0.2, hi + 0.2]) {
          for (let x = across0 + 1; x <= across1 - 1; x += 3.2) beads.push(circle(frame(spineAt(t), neg(Up), L), 0, x, 0.85, 12));
        }
        gilt('Band beads', union(beads));
      }
    }
    for (const comp of comps) {
      if (comp === longest) continue;
      const len = comp[1] - comp[0];
      const isEnd = comp === comps[0] || comp === comps[comps.length - 1];
      if (isEnd && comps.length > 1) continue;
      if (len < 7.5) continue;
      const f = frame(spineAt(tCenter(comp)), neg(Up), L);
      const r = Math.min(2.4, (len - 6) / 2);
      if (style.spineOrnament === 'diamond') gilt('Spine fleurons', union([ringIn(f, diamond(0, 0, r, r * 1.6))]));
      else if (style.spineOrnament === 'star') gilt('Spine stars', union([ringIn(f, star4(0, 0, Math.min(3.4, r * 1.5)))]));
      else if (style.spineOrnament === 'plus') gilt('Spine pixels', union([ringIn(f, rect(-0.8, -3, 0.8, 3)), ringIn(f, rect(-3, -0.8, 3, 0.8))]));
      else if (style.spineOrnament === 'bar') gilt('Spine bars', strokes(f, [[[0, -stripHalf + 3], [0, stripHalf - 3]]], w));
      else if (style.spineOrnament === 'quatrefoil') gilt('Spine quatrefoils', union([[r * 0.6, 0], [-r * 0.6, 0], [0, r * 0.6], [0, -r * 0.6]].map(([x, y]) => circle(f, x, y, r * 0.55, 14))));
    }
    // Headbands and tailbands at both ends of the spine strip.
    for (const end of [1, -1]) {
      const edge = end * spine.halfLength;
      let inner = edge - end * 3.2;
      const nearest = spine.bands.length ? (end > 0 ? spine.bands[spine.bands.length - 1][1] : spine.bands[0][0]) : null;
      if (nearest !== null) inner = end > 0 ? Math.max(inner, nearest + 0.9) : Math.min(inner, nearest - 0.9);
      const t0 = Math.min(edge, inner), t1 = Math.max(edge, inner);
      if (t1 - t0 < 1.2) continue;
      const f = frame(spineAt(0), Up, L); // x along the height, y across
      const blocks = {accent: [], gilt: []};
      const pitch = 1.8;
      const n = Math.floor(2 * stripHalf / pitch);
      for (let i = 0; i < n; i++) {
        const y0 = -n * pitch / 2 + i * pitch;
        if (style.headband === 'solid') { blocks.accent.push(ringIn(f, rect(t0, -n * pitch / 2, t1, n * pitch / 2))); break; }
        if (style.headband === 'chevrons') {
          const m = (t0 + t1) / 2, k = Math.min(0.9, (t1 - t0) / 2);
          (i % 2 ? blocks.gilt : blocks.accent).push(ringIn(f, [[t0, y0], [m - k * end, y0 + pitch / 2], [t0, y0 + pitch], [t1, y0 + pitch], [m + k * end, y0 + pitch / 2], [t1, y0]]));
        } else (i % 2 ? blocks.gilt : blocks.accent).push(ringIn(f, rect(t0, y0, t1, y0 + pitch)));
      }
      add(end > 0 ? 'Headband' : 'Tailband', 'accent', union(blocks.accent), 0);
      add(end > 0 ? 'Headband' : 'Tailband', 'gilt', union(blocks.gilt), 0);
    }

    // --- overall patterns: lowest priority ---
    const fp = info.footprint;
    const grown = offset(fp, 1.0);
    const spineBand = ringIn(frame([0, 0], info.A, info.B), rect(spine.a0, -1000, spine.a1, 1000));
    const spineWindow = ringIn(frame([0, 0], info.A, info.B), rect(spine.a0 + bend, -1000, spine.a1 - bend, 1000));
    const tabZones = (info.tabs || []).map(([t0, t1]) => ringIn(frame([0, 0], info.A, info.B), rect(t0 - 0.2, -1000, t1 + 0.2, 1000)));
    const bendZones = bend > 0 ? [ringIn(frame([0, 0], info.A, info.B), rect(spine.a0, -1000, spine.a0 + bend, 1000)),
      ringIn(frame([0, 0], info.A, info.B), rect(spine.a1 - bend, -1000, spine.a1, 1000))] : [];
    if (o.usePattern && patterns.cover) {
      const region0 = patterns.spine === 'same' ? (bend > 0 ? difference(grown, bendZones) : grown) : difference(grown, [spineBand]);
      const region = tabZones.length ? difference(region0, tabZones) : region0;
      const rings = intersection(patterns.cover, region);
      layers.unshift({name: 'Cover pattern', slot: 'pattern', rings, halo: 0, kind: 'pattern'});
    }
    if (o.usePattern && patterns.spine && patterns.spine !== 'same') {
      layers.splice(layers[0]?.kind === 'pattern' ? 1 : 0, 0, {name: 'Spine pattern', slot: 'spine',
        rings: intersection(patterns.spine, intersection(grown, [spineWindow])), halo: 0, kind: 'pattern'});
    }

    // --- resolve priorities: later layers win; text always wins with its clearance halo ---
    const inset = offset(fp, -0.4);
    const resolved = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (layer.kind === 'mask') continue;
      const above = layers.slice(i + 1);
      const cut = union(above.flatMap(next => next.kind === 'mask' ? next.rings
        : offset(next.rings, next.kind === 'text' ? Math.max(next.halo, 0.6) : next.halo)));
      let rings = difference(layer.rings, cut);
      if (layer.kind === 'pattern') {
        // Drop crumbs left where a panel or ornament slices a pattern shape (under about 1 mm across).
        rings = rings.filter(ring => {
          if (C.Clipper.Area(ring) < 0) return true;                      // holes stay
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const {X, Y} of ring) { x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
          return Math.min(x1 - x0, y1 - y0) >= 1.0 * U && C.Clipper.Area(ring) >= 1.2 * U * U;
        });
      } else rings = intersection(rings, inset);
      if (rings.length) resolved.push({...layer, rings});
    }
    const bySlot = new Map();
    for (const layer of resolved) {
      const filament = o.slots[layer.slot];
      if (!filament) continue;
      if (!bySlot.has(filament)) bySlot.set(filament, {filament, names: [], rings: []});
      const group = bySlot.get(filament);
      if (!group.names.includes(layer.name)) group.names.push(layer.name);
      group.rings.push(...layer.rings);
    }
    const groups = [...bySlot.values()].map(g => ({...g, rings: union(g.rings)})).filter(g => g.rings.length);
    return {groups: groups.filter(g => g.rings.length), layers: resolved, warnings, style: style.name,
      textHeights: {cover: th, spine: sh, spineAuthor: spineAuthor ? ah : 0}};
  }

  return {fonts, styles, defaults, analyse, compose, measure, area, union, offset};
})();

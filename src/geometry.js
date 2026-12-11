'use strict';

const geometry = (() => {
  const C = ClipperLib;
  const units = 10000;
  const tolerance = 0.008;
  const nonzero = C.PolyFillType.pftNonZero;
  const evenodd = C.PolyFillType.pftEvenOdd;
  const { ctIntersection, ctUnion, ctDifference } = C.ClipType;
  const tileCache = new Map();

  const point = (x, y) => ({ X: Math.round(x * units), Y: Math.round(y * units) });
  const rectangle = (width, height) => [
    point(0, 0), point(width, 0), point(width, height), point(0, height)
  ];

  function boolean(operation, subject, clip = [], fill = nonzero, strict = false) {
    if (!subject.length) return [];
    const engine = new C.Clipper(strict ? C.Clipper.ioStrictlySimple : 0);
    engine.AddPaths(subject, C.PolyType.ptSubject, true);
    engine.AddPaths(clip, C.PolyType.ptClip, true);
    const result = new C.Paths();
    engine.Execute(operation, result, fill, nonzero);
    return result;
  }

  function distanceSquared(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const fraction = (dx || dy) ? Math.max(0, Math.min(1,
      ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
    return (x - ax - dx * fraction) ** 2 + (y - ay - dy * fraction) ** 2;
  }

  // Subdivide in millimeters so large repeats receive more curve segments.
  function cubic(path, x0, y0, x1, y1, x2, y2, x3, y3, depth = 0) {
    if (depth === 16 || Math.max(distanceSquared(x1, y1, x0, y0, x3, y3),
      distanceSquared(x2, y2, x0, y0, x3, y3)) <= tolerance ** 2) {
      path.push(point(x3, y3));
      return;
    }
    const ax = (x0 + x1) / 2, ay = (y0 + y1) / 2;
    const bx = (x1 + x2) / 2, by = (y1 + y2) / 2;
    const cx = (x2 + x3) / 2, cy = (y2 + y3) / 2;
    const dx = (ax + bx) / 2, dy = (ay + by) / 2;
    const ex = (bx + cx) / 2, ey = (by + cy) / 2;
    const mx = (dx + ex) / 2, my = (dy + ey) / 2;
    cubic(path, x0, y0, ax, ay, dx, dy, mx, my, depth + 1);
    cubic(path, mx, my, ex, ey, cx, cy, x3, y3, depth + 1);
  }

  function flatten(commands, sx, sy) {
    let path = [], x = 0, y = 0, startX = 0, startY = 0;
    const contours = [];
    function close() {
      if (path.length >= 3) contours.push(path);
      path = [];
    }
    for (const [op, a, b, c, d, e, f] of commands) {
      if (op === 'M') {
        close();
        x = startX = a * sx;
        y = startY = b * sy;
        path.push(point(x, y));
        continue;
      }
      if (op === 'Z') {
        close();
        x = startX;
        y = startY;
        continue;
      }
      if (!path.length) path.push(point(x, y));
      if (op === 'C') {
        cubic(path, x, y, a * sx, b * sy, c * sx, d * sy, e * sx, f * sy);
        x = e * sx;
        y = f * sy;
      } else if (op === 'Q') {
        const cx = a * sx, cy = b * sy, ex = c * sx, ey = d * sy;
        cubic(path, x, y, (x + 2 * cx) / 3, (y + 2 * cy) / 3,
          (ex + 2 * cx) / 3, (ey + 2 * cy) / 3, ex, ey);
        x = ex;
        y = ey;
      } else {
        if (op !== 'V') x = a * sx;
        if (op !== 'H') y = (op === 'V' ? a : b) * sy;
        path.push(point(x, y));
      }
    }
    close();
    return contours;
  }

  function tileSize(pattern, repeat) {
    return [repeat * pattern.width / Math.max(pattern.width, pattern.height),
      repeat * pattern.height / Math.max(pattern.width, pattern.height)];
  }

  // bold (mm) widens every shape before tiling; the tile is grown inside a 3 × 3 block so
  // shapes that cross the tile edge stay seamless.
  function getTile(pattern, width, height, bold = 0) {
    const key = pattern.id + '/' + width + '/' + height + '/' + bold;
    if (tileCache.has(key)) return tileCache.get(key);
    const bounds = rectangle(width, height);
    const paths = pattern.paths.flatMap(source => boolean(ctIntersection,
      flatten(source.commands, width / pattern.width, height / pattern.height), [bounds],
      source.rule === 'evenodd' ? evenodd : nonzero));
    let tile = boolean(ctUnion, paths);
    if (bold > 0) {
      const block = [];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const dx = point(width * i, 0).X, dy = point(0, height * j).Y;
        for (const ring of tile) block.push(ring.map(({X, Y}) => ({X: X + dx, Y: Y + dy})));
      }
      const engine = new C.ClipperOffset(2, 0.01 * units);
      engine.AddPaths(boolean(ctUnion, block), C.JoinType.jtRound, C.EndType.etClosedPolygon);
      const grown = new C.Paths();
      engine.Execute(grown, bold * units);
      tile = boolean(ctIntersection, grown, [bounds]);
    }
    if (tileCache.size >= 12) tileCache.delete(tileCache.keys().next().value);
    tileCache.set(key, tile);
    return tile;
  }

  function plan(pattern, settings) {
    const { width, height, repeat, angle, offsetX, offsetY } = settings;
    const [tw, th] = tileSize(pattern, repeat);
    const radians = angle * Math.PI / 180;
    const cos = Math.cos(radians), sin = Math.sin(radians);
    const corners = [[0,0], [width,0], [width,height], [0,height]].map(([x, y]) =>
      [((x - offsetX) * cos + (y - offsetY) * sin) / tw,
        (-(x - offsetX) * sin + (y - offsetY) * cos) / th]);
    const minX = Math.floor(Math.min(...corners.map(p => p[0])) + 1e-9);
    const maxX = Math.ceil(Math.max(...corners.map(p => p[0])) - 1e-9);
    const minY = Math.floor(Math.min(...corners.map(p => p[1])) + 1e-9);
    const maxY = Math.ceil(Math.max(...corners.map(p => p[1])) - 1e-9);
    return { tw, th, cos, sin, minX, maxX, minY, maxY, tiles: (maxX - minX) * (maxY - minY) };
  }

  function limits(pattern, settings) {
    const layout = plan(pattern, settings);
    const tile = getTile(pattern, layout.tw, layout.th, settings.bold || 0);
    const vertices = tile.reduce((sum, ring) => sum + ring.length, 0);
    return { ...layout, tile, tooDense: layout.tiles > 16000 || layout.tiles * vertices > 600000 };
  }

  function build(pattern, settings) {
    const { width, height, invert, offsetX, offsetY } = settings;
    const { tw, th, cos, sin, minX, maxX, minY, maxY, tile, tooDense } = limits(pattern, settings);
    if (tooDense) throw Error('Too much geometry to export. Increase repeat size or reduce the footprint.');
    const tileX = point(tw, 0).X, tileY = point(0, th).Y;
    const tiled = [];
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        for (const ring of tile) {
          tiled.push(ring.map(({ X, Y }) => {
            const u = (x + X / tileX) * tw, v = (y + Y / tileY) * th;
            return point(offsetX + u * cos - v * sin, offsetY + u * sin + v * cos);
          }));
        }
      }
    }
    const frame = rectangle(width, height);
    // Union the repeated shapes while cropping. Opposite winding preserves holes.
    const foreground = boolean(ctIntersection, tiled, [frame], nonzero, true);
    const result = invert ? boolean(ctDifference, [frame], foreground, nonzero, true) : foreground;
    const maxWidth = frame[2].X, maxHeight = frame[2].Y;
    return result.map(ring => ring.map(({ X, Y }) => ({
      X: Math.min(maxWidth, Math.max(0, X)), Y: Math.min(maxHeight, Math.max(0, Y))
    })));
  }

  function describeBounds(rings) {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const ring of rings) for (const { X, Y } of ring) {
      left = Math.min(left, X);
      top = Math.min(top, Y);
      right = Math.max(right, X);
      bottom = Math.max(bottom, Y);
    }
    return { left: left / units, right: right / units, top: top / units, bottom: bottom / units };
  }

  function toPath(rings) {
    return rings.map(ring => ring.map(({ X, Y }, index) =>
      (index === 0 ? 'M' : 'L') + X / units + ' ' + Y / units).join('') + 'Z').join('');
  }

  function exportSVG(pattern, settings, rings) {
    const { width, height } = settings;
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">
  <desc>Adapted from ${pattern.name.replaceAll('&', '&amp;')} by Steve Schoger, Hero Patterns (https://heropatterns.com/), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Repeated, resized, flattened and cropped for use as a filament modifier.</desc>
  <path fill="#000000" fill-rule="nonzero" d="${toPath(rings)}"/>
</svg>
`;
  }

  return { tileSize, limits, build, toPath, describeBounds, exportSVG };
})();

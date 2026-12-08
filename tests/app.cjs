const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {zipSync, unzipSync, strFromU8, strToU8} = require('fflate');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-lab-'));

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH,
    headless: true,
    args: ['--no-first-run', '--disable-background-networking']
  });
  try {
    const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 1050 } });
    const page = await context.newPage();
    const errors = [];
    const remote = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (/^https?:/.test(req.url())) remote.push(req.url()); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../docs/index.html')).href);
    await page.getByRole('button', {name:'Download modifier SVG'}).waitFor();
    assert.equal(await page.locator('.pattern-button').count(), 87);
    assert.deepEqual(await page.locator('.pattern-button').evaluateAll(
      nodes => nodes.slice(0, 6).map(node => node.textContent)), [
      'Circles & Squares', 'Circuit Board', 'Overlapping Hexagons', 'Bank Note', 'Floor Tile', 'Topography']);
    await page.locator('.pattern-button img').first().evaluate(img => img.decode());
    assert.ok(await page.locator('.pattern-button img').first().evaluate(img => img.naturalWidth));
    const search = page.getByRole('searchbox');
    await search.fill('no matches here');
    assert.equal(await page.locator('.pattern-button').count(), 0);
    await search.fill('CIRCUIT board');
    await page.getByRole('button',{name:'Circuit Board'}).click();
    await page.getByRole('heading',{name:'Circuit Board', exact:true}).waitFor();
    await page.locator('#width').fill('51.5');
    await page.locator('#height').fill('37.25');
    await page.locator('#preset').selectOption('bold');
    assert.equal(await page.locator('#repeat').inputValue(), '18');
    assert.equal(await page.locator('#guide-depth').textContent(), '0.60 mm');
    assert.equal(await page.locator('#guide-next').textContent(), 'layer 4');
    await page.locator('#repeat').fill('2');
    await page.getByText('Fine details may drop out').waitFor();
    await page.locator('#repeat').fill('16');
    await page.locator('#placement summary').click();
    await page.locator('#angle').fill('31');
    await page.locator('#offsetX').fill('-2.5');
    await page.locator('#offsetY').fill('4.25');
    await page.locator('#base').fill('#325568');
    await page.getByRole('switch', {name:'Invert pattern'}).check();
    await page.waitForFunction(() => document.querySelector('#live-tile path').getAttribute('fill') === '#325568');
    assert.equal(await page.locator('#figure svg').getAttribute('viewBox'), '0 0 51.5 37.25');
    assert.equal(await page.locator('#live-tile').getAttribute('patternTransform'), 'translate(-2.5 4.25) rotate(31)');
    assert.equal(await page.locator('#live-tile path').first().getAttribute('fill'), '#325568');
    await page.locator('#width').fill('');
    assert.ok(await page.locator('#export').isDisabled());
    await page.locator('#width').fill('51.5');
    const [svgDownload] = await Promise.all([
      page.waitForEvent('download'), page.locator('#export').click()
    ]);
    assert.equal(svgDownload.suggestedFilename(), 'circuit-board-51.5x37.25mm-inverted.svg');
    await svgDownload.saveAs(path.join(temp, 'test-export.svg'));
    const xml = fs.readFileSync(path.join(temp, 'test-export.svg'), 'utf8');
    assert.match(xml, /width="51.5mm" height="37.25mm"/);
    assert.match(xml, /Steve Schoger/);
    const checkXML = await page.evaluate(xml => {
      const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
      return [...doc.documentElement.children].map(el => el.localName);
    }, xml);
    assert.deepEqual(checkXML, ['desc','path']);
    assert.match(xml.match(/ d="([^"]+)"/)[1], /^[MLZ\d. ]+$/);
    await page.getByText(/SVG downloaded/).waitFor();

    const [stlDownload] = await Promise.all([
      page.waitForEvent('download'), page.locator('#swatch').click()
    ]);
    await stlDownload.saveAs(path.join(temp, 'test-swatch.stl'));
    const stl = fs.readFileSync(path.join(temp, 'test-swatch.stl'), 'utf8');
    const vertices = [...stl.matchAll(/vertex (\d+) (\d+) (\d+)/g)].map(v => v.slice(1).map(Number));
    assert.equal(vertices.length, 36);
    assert.deepEqual([0,1,2].map(axis => Math.max(...vertices.map(v => v[axis]))), [60,60,2]);
    const edges = new Map();
    for (let i = 0; i < vertices.length; i += 3) {
      const tri = vertices.slice(i,i + 3).map(v => v.join(','));
      for (let j = 0; j < 3; j++) {
        const key = [tri[j], tri[(j + 1) % 3]].sort().join('/');
        edges.set(key, (edges.get(key) || 0) + 1);
      }
    }
    assert.ok([...edges.values()].every(n => n === 2));
    assert.equal(await page.locator('#width').inputValue(), '60');
    await page.locator('#reset').click();
    assert.equal(await page.locator('#repeat').inputValue(), '12');
    assert.equal(await page.locator('#search').inputValue(), '');
    assert.equal(await page.locator('.pattern-button').count(), 87);
    await page.locator('#width').fill('500');
    await page.locator('#height').fill('500');
    await page.locator('#repeat').fill('2');
    await page.getByText('Footprint is too dense to export').waitFor();
    assert.ok(await page.locator('#export').isDisabled());
    await page.locator('#reset').click();
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => window.scrollTo(0,0));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log('Offline Chromium controls, 87 visuals, responsive layout, SVG download, complexity check, and watertight STL passed.');
    await page.setViewportSize({width:1440,height:1050});
    const processPath = 'Metadata/project_settings.config';
    const modelConfigPath = 'Metadata/model_settings.config';
    const modelPath = '3D/3dmodel.model';
    const modelConfig = '<config><plate><metadata key="first_layer_print_sequence" value="2 1"/></plate></config>';
    const profilePicker = page.locator('#project-profile');
    const seamPicker = page.getByLabel('Seam placement');
    const wipeSwitch = page.getByRole('switch',{name:'Wipe before outer walls'});
    async function exportProject() {
      const [download] = await Promise.all([
        page.waitForEvent('download'), page.locator('#project-export').click()
      ]);
      const downloadPath = path.join(temp, download.suggestedFilename());
      await download.saveAs(downloadPath);
      await page.locator('#project-status').getByText(/Slice the new project/).waitFor();
      const files = unzipSync(fs.readFileSync(downloadPath));
      assert.equal(strFromU8(files[modelConfigPath]), modelConfig);
      return JSON.parse(strFromU8(files[processPath]));
    }
    for (const slicer of ['Bambu Studio', 'OrcaSlicer', 'Creality Print']) {
      const settings = {filament_type:['PLA','TPU'], initial_layer_speed:'25', initial_layer_infill_speed:'30',
        seam_position:'aligned', different_settings_to_system:['reduce_crossing_wall', '', '', '']};
      const supportsWipe = slicer !== 'Bambu Studio';
      if (supportsWipe) settings.wipe_before_external_loop = '0';
      const archive = zipSync({
        [modelPath]:strToU8('<model><metadata name="Application">' + slicer + '</metadata></model>'),
        [modelConfigPath]:strToU8(modelConfig),
        [processPath]:strToU8(JSON.stringify(settings))
      });
      await page.locator('#project-file').setInputFiles({name:'sample.3mf',
        mimeType:'application/octet-stream', buffer:Buffer.from(archive)});
      await page.getByText(slicer + ' project loaded.',{exact:false}).waitFor();
      assert.equal(await seamPicker.inputValue(), 'keep');
      assert.equal(await wipeSwitch.isVisible(), supportsWipe);
      assert.equal((await exportProject()).seam_position,'aligned');
      await profilePicker.selectOption('quality');
      assert.equal(await seamPicker.inputValue(), 'back');
      if (supportsWipe) await wipeSwitch.check();
      const back = await exportProject();
      assert.equal(back.seam_position,'back');
      assert.equal(back.wipe_before_external_loop, supportsWipe ? '1' : undefined);
      assert.ok(back.different_settings_to_system[0].split(';').includes('seam_position'));
      if (supportsWipe) assert.ok(back.different_settings_to_system[0].split(';').includes('wipe_before_external_loop'));
      await seamPicker.selectOption('random');
      assert.equal((await exportProject()).seam_position,'random');
      await profilePicker.selectOption('manual');
      assert.equal(await seamPicker.inputValue(), 'keep');
    }
    console.log('Back, Random and Keep seam modes verified for all three slicer project formats.');
    const geometryQA = await page.evaluate(() => {
      const results = [];
      for (const pattern of catalog) {
        for (const transformed of [false, true]) {
          const settings = {width:31.25,height:27.5,repeat:10.7,angle:transformed?29:0,
            offsetX:transformed?-2.3:0,offsetY:transformed?3.1:0,invert:false};
          const base = geometry.build(pattern,settings);
          const complement = geometry.build(pattern,{...settings,invert:true});
          if (!base.length || !complement.length) throw Error('Empty result for ' + pattern.name);
          if ([...base,...complement].flat().some(({X,Y}) => X < 0 || Y < 0 || X > 312500 || Y > 275000))
            throw Error('Outside crop: ' + pattern.name);
          const area = rings => rings.reduce((sum, ring) => sum + ClipperLib.Clipper.Area(ring)/1e8, 0);
          const areaError = Math.abs(area(base) + area(complement) - settings.width * settings.height);
          if (areaError > 0.002) throw Error('Area mismatch: ' + pattern.name + ' ' + areaError);
          const width=313,height=275;
          const canvas = document.createElement('canvas');
          canvas.width=width;canvas.height=height;
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          const scaleX=width/settings.width, scaleY=height/settings.height;
          ctx.setTransform(scaleX,0,0,scaleY,0,0);
          const [tw,th]=geometry.tileSize(pattern,settings.repeat);
          ctx.translate(settings.offsetX,settings.offsetY);
          ctx.rotate(settings.angle*Math.PI/180);
          const inv = ctx.getTransform().inverse();
          const corners = [[0,0],[width,0],[width,height],[0,height]].map(([x,y]) => inv.transformPoint(new DOMPoint(x,y)));
          const minX=Math.floor(Math.min(...corners.map(p=>p.x))/tw)-1, maxX=Math.ceil(Math.max(...corners.map(p=>p.x))/tw)+1;
          const minY=Math.floor(Math.min(...corners.map(p=>p.y))/th)-1, maxY=Math.ceil(Math.max(...corners.map(p=>p.y))/th)+1;
          for(let y=minY;y<=maxY;y++) for(let x=minX;x<=maxX;x++){
            ctx.save();
            ctx.translate(x*tw,y*th);
            ctx.scale(tw/pattern.width,th/pattern.height);
            ctx.beginPath();ctx.rect(0,0,pattern.width,pattern.height);ctx.clip();
            for(const shape of pattern.paths) ctx.fill(new Path2D(shape.d),shape.rule);
            ctx.restore();
          }
          const reference=ctx.getImageData(0,0,width,height).data;
          const raster = rings => {
            ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
            ctx.setTransform(scaleX,0,0,scaleY,0,0);
            ctx.fill(new Path2D(geometry.toPath(rings)), 'nonzero');
            return ctx.getImageData(0,0,width,height).data;
          };
          const normal=raster(base), inverse=raster(complement);
          let wrong=0;
          for(let i=3;i<reference.length;i+=4){
            if((reference[i]>235 && (normal[i]<25 || inverse[i]>235))
              || (reference[i]<20 && (normal[i]>235 || inverse[i]<25))) wrong++;
          }
          results.push({name:pattern.name,transformed,wrong,fraction:wrong/(width*height),areaError});
        }
      }
      // Deliberate nested topology: outer ring, hole, island within the hole.
      const nested = {id:'nested-test',width:10,height:10,paths:[{rule:'evenodd',commands:[
        ['M',0,0],['L',10,0],['L',10,10],['L',0,10],['Z'],
        ['M',2,2],['L',8,2],['L',8,8],['L',2,8],['Z'],
        ['M',4,4],['L',6,4],['L',6,6],['L',4,6],['Z']
      ]}]};
      const nestedRings = geometry.build(nested,{width:10,height:10,repeat:10,angle:0,offsetX:0,offsetY:0,invert:false});
      if(nestedRings.length !== 3 || nestedRings.filter(r=>ClipperLib.Clipper.Area(r) < 0).length !== 1)
        throw Error('Nested winding failure');
      return results.sort((a,b) => b.fraction-a.fraction);
    });
    console.log('Geometry checked for', geometryQA.length, 'pattern layouts and both inversions, including crop bounds and nested hole winding.');
    console.log('Largest raster differences', geometryQA.slice(0, 5));
    assert.ok(geometryQA[0].fraction < 0.003);
    const bookQA = await page.evaluate(() => {
      const C = ClipperLib, U = 10000;
      const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({X: Math.round(x * U), Y: Math.round(-y * U)}));
      // Open-flat case: base (17 mm tall), narrow spine strip with one band notch, lid (18.8 mm tall).
      const footprint = [box(0, 0, 80, 118), box(80, 8, 123, 110), box(123, 0, 203, 118)];
      const footprintWithBand = bookCase.union(footprint).concat([box(95, 40, 108, 46).reverse()]);
      const samples = [[40, 59, 17], [160, 59, 18.8], [100, 59, 1.6]];
      const info = bookCase.analyse(footprint, samples, 'auto');
      const result = {spineHalf: info.spine.halfWidth, coverLow: info.coverLow, coverCenter: info.cover.center.map(Math.round)};
      const pattern = catalog.find(p => p.id === 'circuit-board');
      const cover = geometry.build(pattern, {width: 205, height: 120, repeat: 36, angle: 0, offsetX: 0, offsetY: 0, invert: false, bold: 0.3});
      const outputs = {};
      for (const style of Object.keys(bookCase.styles)) {
        const out = bookCase.compose(info, {style, usePattern: true}, {cover, spine: 'same'});
        const text = out.layers.filter(l => l.kind === 'text').flatMap(l => l.rings);
        const clear = bookCase.offset(text, 0.55);
        const clash = [];
        for (const layer of out.layers) {
          if (layer.kind !== 'pattern' || !layer.rings.length) continue;
          const engine = new C.Clipper();
          engine.AddPaths(layer.rings, C.PolyType.ptSubject, true);
          engine.AddPaths(clear, C.PolyType.ptClip, true);
          const overlap = new C.Paths();
          engine.Execute(C.ClipType.ctIntersection, overlap, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
          clash.push(bookCase.area(overlap));
        }
        const fills = new Set(out.groups.map(g => g.filament));
        const panels = out.layers.filter(l => /panel$/.test(l.name)).length;
        outputs[style] = {panels, groups: out.groups.length, filaments: fills.size, textArea: bookCase.area(text), clash: Math.max(0, ...clash)};
      }
      result.outputs = outputs;
      result.noSpine = (() => { try { bookCase.analyse([box(0, 0, 80, 118)], samples); return 'no error'; } catch (e) { return e.message; } })();
      result.stroke = bookCase.measure('BRICK HAMMER', 'serif', 7) > 0;
      return result;
    });
    assert.equal(bookQA.coverLow, false);
    assert.ok(Math.abs(bookQA.spineHalf - 21.5) < 0.6, 'spine width ' + bookQA.spineHalf);
    assert.match(bookQA.noSpine, /No spine found/);
    for (const [style, out] of Object.entries(bookQA.outputs)) {
      assert.ok(out.groups >= 3 && out.filaments <= 4, style + ' uses at most 4 inlay filaments');
      assert.ok(out.textArea > 100, style + ' draws lettering');
      assert.ok(out.panels >= 3, style + ' puts title, author and spine text on solid panels');
      assert.ok(out.clash < 0.01, style + ' pattern clashes with lettering: ' + out.clash);
    }
    console.log('Book case layout checked for', Object.keys(bookQA.outputs).length, 'styles: spine detection, 4-filament limit, and clear room around lettering.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

process.on('exit', () => fs.rmSync(temp, {recursive:true, force:true}));

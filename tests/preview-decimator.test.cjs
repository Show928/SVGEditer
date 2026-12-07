'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');

function extractFunction(name) {
  const marker = `function ${name}(`;
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, `Missing function: ${name}`);
  const bodyStart = html.indexOf('{', start + marker.length);
  assert.notEqual(bodyStart, -1, `Missing body: ${name}`);

  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = bodyStart; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function body: ${name}`);
}

const names = [
  'previewPointDeviation',
  'previewPointChannelChanged',
  'compactPreviewPointState',
  'appendPreviewPoint',
  'replacePreviewPoint',
  'createPreviewPointState',
  'getPreviewPointList',
];
const declarations = names.map(extractFunction).join('\n');
const context = {
  module: { exports: {} },
  PEN_PREVIEW_POINT_LIMIT: 2399,
};
vm.runInNewContext(
  `const PEN_PREVIEW_POINT_LIMIT = 2399;\n${declarations}\nmodule.exports = {${names.join(',')}};`,
  context,
  { filename: 'preview-decimator-extracted.js' },
);
const api = context.module.exports;

const straight = Array.from({ length: 500 }, (_, i) => ({
  x: i * 0.1, y: 0, pressure: 0.5, speed: 0, tiltAmount: 0, tiltAngle: 0, hasTilt: false,
}));
const straightState = api.createPreviewPointState(straight, 0.45);
assert.ok(api.getPreviewPointList(straightState).length < 20, 'straight-line preview should compact');
assert.equal(straightState.sourceCount, 500, 'all source points should still be counted');

const curved = [
  { x: 0, y: 0, pressure: 0.5 },
  { x: 1, y: 1, pressure: 0.5 },
  { x: 2, y: 0, pressure: 0.5 },
];
assert.equal(api.getPreviewPointList(api.createPreviewPointState(curved, 0.1)).length, 3,
  'geometric deviation should preserve curved points');

const pressure = [
  { x: 0, y: 0, pressure: 0.2 },
  { x: 1, y: 0, pressure: 0.5 },
  { x: 2, y: 0, pressure: 0.9 },
];
assert.equal(api.getPreviewPointList(api.createPreviewPointState(pressure, 0.45)).length, 3,
  'pressure changes should preserve preview points');

const tilt = [
  { x: 0, y: 0, pressure: 0.5, tiltAmount: 0.1, tiltAngle: 0, hasTilt: true },
  { x: 1, y: 0, pressure: 0.5, tiltAmount: 0.5, tiltAngle: 0.4, hasTilt: true },
  { x: 2, y: 0, pressure: 0.5, tiltAmount: 0.8, tiltAngle: 0.8, hasTilt: true },
];
assert.equal(api.getPreviewPointList(api.createPreviewPointState(tilt, 0.45)).length, 3,
  'tilt changes should preserve preview points');

const replaceState = api.createPreviewPointState([{ x: 0, y: 0, pressure: 0.2 }], 0.45);
const replacement = { x: 0, y: 0, pressure: 0.9 };
api.replacePreviewPoint(replaceState, replacement);
assert.equal(api.getPreviewPointList(replaceState).at(-1).pressure, 0.9,
  'replaceLast should update the preview endpoint');

const longInput = Array.from({ length: 9000 }, (_, i) => ({
  x: i * 0.1, y: (i % 2) * 0.8, pressure: 0.5, speed: 0,
  tiltAmount: 0, tiltAngle: 0, hasTilt: false,
}));
const longState = api.createPreviewPointState(longInput, 0.005);
assert.ok(api.getPreviewPointList(longState).length <= 2400,
  'preview point count must stay within the configured cap plus the live candidate');
assert.equal(longState.sourceCount, 9000, 'preview compaction must not change the source point count');
assert.equal(longInput.length, 9000, 'original input array must not be mutated');

const workerStart = html.indexOf('  function penPreviewWorkerSource(){');
const workerEnd = html.indexOf('  function disablePenPreviewRenderer(', workerStart);
assert.notEqual(workerStart, -1, 'Missing pen preview worker source builder');
assert.notEqual(workerEnd, -1, 'Missing end marker for worker source builder');
const workerBuilder = html.slice(workerStart, workerEnd);
const workerContext = {
  module: { exports: {} },
  clampNumber: (value, min, max, fallback) =>
    Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback,
  fmtPath: value => String(Number(value) || 0),
  smoothFreehandPoints: function smoothFreehandPoints() { return []; },
  pencilPathData: function pencilPathData() { return ''; },
  brushOutlineData: function brushOutlineData() { return ''; },
  normalizePenPreviewAffine: function normalizePenPreviewAffine() { return null; },
};
vm.runInNewContext(
  `const PEN_PREVIEW_POINT_LIMIT = 2399;\\n${declarations}\\n${workerBuilder}\\nmodule.exports = penPreviewWorkerSource();`,
  workerContext,
  { filename: 'preview-worker-builder-test.js' },
);
const workerSource = workerContext.module.exports;
assert.ok(workerSource.includes('previewState=createPreviewPointState'),
  'Worker source should contain preview-only point decimation');
new vm.Script(workerSource, { filename: 'svgstudio-pen-preview-worker.js' });

console.log(JSON.stringify({
  ok: true,
  tests: 7,
  straightLinePreviewPoints: api.getPreviewPointList(straightState).length,
  longSourcePoints: longInput.length,
  longPreviewPoints: api.getPreviewPointList(longState).length,
}));

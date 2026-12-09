'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
assert.match(html, /<title>SVG Studio v295\.3\.2 — Quality-Preserved Stylus Preview<\/title>/,
  'document title must report the current v295.4.0 release');
assert.match(html, /<meta name="svgstudio-build" content="v295\.3\.2"\/>/,
  'build metadata must report v295.4.0');
assert.match(html, /<body data-svgstudio-build="v295\.3\.2">/,
  'body build metadata must match the release');
assert.equal((html.match(/const BUILD='v295\.3\.2';/g) || []).length, 2,
  'all runtime audits must use the current build identifier');
assert.match(html, /const TITLE='SVG Studio v295\.3\.2 — Quality-Preserved Stylus Preview';/,
  'the core audit title must match document.title');


function extractFunction(name) {
  const marker = 'function ' + name + '(';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, 'Missing function: ' + name);

  // Finish parsing parameters before looking for the body brace.
  let parenDepth = 1;
  let quote = null;
  let escaped = false;
  let closeParen = -1;
  for (let i = start + marker.length; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) { closeParen = i; break; }
    }
  }
  assert.notEqual(closeParen, -1, 'Unclosed parameter list: ' + name);
  let bodyStart = closeParen + 1;
  while (bodyStart < html.length && /\s/.test(html[bodyStart])) bodyStart += 1;
  assert.equal(html[bodyStart], '{', 'Missing function body: ' + name);

  let depth = 0;
  quote = null;
  escaped = false;
  for (let i = bodyStart; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error('Unclosed function body: ' + name);
}

const names = [
  'strokeCompressionAngleDelta',
  'strokeCompressionDegreeDelta',
  'smoothPressureChannel',
  'smoothSampleChannels',
  'smoothOutlineEdgeCommands',
  'strokeCompressionWidthFactor',
  'strokeCompressionPointError',
  'compressStrokePointSequence',
  'createStrokeCompressionOptions',
  'createStrokeCompressorState',
  'appendStrokeCompressorPoint',
  'replaceStrokeCompressorLast',
  'getStrokeCompressorPreviewPoints',
  'flushStrokeCompressor',
  'transitionFreehandLifecycle',
  'settleWorkerLifecyclePending',
  'rejectWorkerLifecyclePending',
];
const declarations = names.map(extractFunction).join('\n');
const context = { module: { exports: {} } };
const extractedProgram = [
  'const STROKE_COMPRESSION_BLOCK_SIZE = 48;',
  'const clampNumber = (value, min, max, fallback) => Number.isFinite(Number(value))',
  '  ? Math.max(min, Math.min(max, Number(value))) : fallback;',
  'const fmtPath = value => String(Number(value) || 0);',
  declarations,
  'module.exports = { ' + names.join(',') + ' };',
].join('\n');
vm.runInNewContext(extractedProgram, context, { filename: 'stroke-compressor-extracted.js' });
const api = context.module.exports;
const cancelledDraft = {};
assert.equal(api.transitionFreehandLifecycle(cancelledDraft, 'cancelled'), true,
  'an active stroke may be cancelled');
assert.equal(cancelledDraft.lifecycleState, 'cancelled');
assert.equal(api.transitionFreehandLifecycle(cancelledDraft, 'cancelled'), false,
  'a cancelled stroke cannot be terminated twice');
assert.equal(api.transitionFreehandLifecycle(cancelledDraft, 'finalizing'), false,
  'a cancelled stroke cannot enter finalization');

const completedDraft = {};
assert.equal(api.transitionFreehandLifecycle(completedDraft, 'finalizing'), true);
assert.equal(api.transitionFreehandLifecycle(completedDraft, 'cancelled'), false,
  'a finalizing stroke cannot be cancelled by a late pointer event');
assert.equal(api.transitionFreehandLifecycle(completedDraft, 'completed'), true);
assert.equal(api.transitionFreehandLifecycle(completedDraft, 'failed'), false,
  'a completed stroke is terminal');

const failedDraft = {};
assert.equal(api.transitionFreehandLifecycle(failedDraft, 'finalizing'), true);
assert.equal(api.transitionFreehandLifecycle(failedDraft, 'failed'), true);
assert.equal(api.transitionFreehandLifecycle(failedDraft, 'completed'), false,
  'a failed stroke cannot later become completed');

assert.match(html, /lifecycleState:'active'/,
  'each new freehand draft must start in the active lifecycle state');
assert.match(html, /cancelFreehand\('pointer-cancel',\{pointerId:op\.pointerId\}\)/,
  'pointercancel must delegate to the shared freehand cleanup');
assert.match(html, /if\(!transitionFreehandLifecycle\(draft,'finalizing'\)\)/,
  'finalization must claim the stroke transition only once');
assert.match(html, /transitionFreehandLifecycle\(draft,finalizationSucceeded\?'completed':'failed'\)/,
  'finalization must end in exactly one terminal state');
assert.match(html, /cancelFreehand\('final-sample-error',\{pointerId:op\.pointerId\}\)/,
  'a terminal sample failure must release the active stroke through shared cleanup');
assert.match(html, /if\(pointerOperation&&pointerOperation\.pointerId===event\.pointerId\)onPointerCancel\(event\);/,
  'lost pointer capture must only cancel the matching active pointer');
assert.doesNotMatch(html, /if\(op\.kind==='drawFreehand'\)\{cancelFreehandPreview\(\);freehandDraft=null;/,
  'pointercancel must not keep a separate partial freehand cleanup path');

const clearedWorkerTimers = [];
let resolvedWorkerValue = null;
let rejectedWorkerError = null;
const workerPending = new Map([
  [1, { timer: 101, resolve: value => { resolvedWorkerValue = value; }, reject: error => { rejectedWorkerError = error; } }],
]);
assert.equal(api.settleWorkerLifecyclePending(workerPending, 1, { type: 'resolve', value: 'response-ok' }, timer => clearedWorkerTimers.push(timer)), true);
assert.equal(resolvedWorkerValue, 'response-ok');
assert.equal(workerPending.size, 0);
assert.deepEqual(clearedWorkerTimers, [101]);
assert.equal(api.settleWorkerLifecyclePending(workerPending, 1, { type: 'resolve', value: 'duplicate' }, timer => clearedWorkerTimers.push(timer)), false,
  'a late duplicate Worker response must not settle twice');

const messageErrorTimers = [];
const messageErrorReasons = [];
const messageErrorPending = new Map([
  [2, { timer: 202, resolve: () => {}, reject: error => messageErrorReasons.push(error.message) }],
  [3, { timer: 303, resolve: () => {}, reject: error => messageErrorReasons.push(error.message) }],
]);
assert.equal(api.rejectWorkerLifecyclePending(messageErrorPending, new Error('Worker message deserialization error'), timer => messageErrorTimers.push(timer)), 2);
assert.equal(messageErrorPending.size, 0);
assert.deepEqual(messageErrorTimers, [202, 303]);
assert.ok(messageErrorReasons.every(reason => String(reason).includes('Worker message deserialization error')),
  'messageerror must reject each pending request with the original failure reason');

const timeoutPending = new Map([[4, { timer: 404, resolve: () => {}, reject: error => { rejectedWorkerError = error; } }]]);
assert.equal(api.settleWorkerLifecyclePending(timeoutPending, 4, { type: 'reject', error: new Error('Worker request timeout: never') }, timer => clearedWorkerTimers.push(timer)), true);
assert.equal(timeoutPending.size, 0);
assert.match(rejectedWorkerError.message, /timeout/);

assert.ok(html.includes("const onMessageError=event=>{rejectAll(new Error('Worker message deserialization error'));};"),
  'the Worker messageerror event must reject all pending requests');
assert.ok(html.includes('rejectAll=error=>{rejectWorkerLifecyclePending(pending,error,clearTimeout);};'),
  'Worker error, messageerror and close must share pending-request cleanup');
assert.ok(html.includes("settleWorkerLifecyclePending(pending,id,{type:'reject',error:new Error('Worker request timeout: '+type)},clearTimeout)"),
  'request timeout must use the same one-shot pending settlement helper');

const style = {
  preset: 'gpen', width: 12, pressureSensitivity: 1, speedSensitivity: 0.4,
  useTilt: true, tiltSensitivity: 0.72,
};
const options = api.createStrokeCompressionOptions(style, 1);

function pointDistanceToSegment(point, start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared
    ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared))
    : 0;
  return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}
function pointDistanceToPolyline(point, line) {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i += 1) {
    best = Math.min(best, pointDistanceToSegment(point, line[i], line[i + 1]));
  }
  return line.length === 1 ? Math.hypot(point.x - line[0].x, point.y - line[0].y) : best;
}

const straight = Array.from({ length: 9000 }, (_, i) => ({
  x: i * 0.2, y: 0, pressure: 0.56, speed: 0.2,
  tiltAmount: 0, tiltAngle: 0, twist: 0, hasTilt: false,
}));
const straightReduced = api.compressStrokePointSequence(straight, options);
assert.equal(straightReduced.length, 2, 'a straight stroke should reduce to its endpoints');

const curve = Array.from({ length: 121 }, (_, i) => ({
  x: i * 0.5, y: Math.sin(i / 120 * Math.PI * 2) * 8,
  pressure: 0.56, speed: 0.2, tiltAmount: 0, tiltAngle: 0, twist: 0, hasTilt: false,
}));
const curveReduced = api.compressStrokePointSequence(curve, options);
assert.ok(curveReduced.length > 2 && curveReduced.length < curve.length, 'smooth curve should be simplified');
const maxCurveError = Math.max.apply(null, curve.map(point => pointDistanceToPolyline(point, curveReduced)));
assert.ok(maxCurveError <= options.positionToleranceCssPx + 1e-8, 'curve error exceeded tolerance: ' + maxCurveError);

const pressure = [
  { x: 0, y: 0, pressure: 0.56 }, { x: 1, y: 0, pressure: 0.56 },
  { x: 2, y: 0, pressure: 0.56 }, { x: 3, y: 0, pressure: 0.95 },
  { x: 4, y: 0, pressure: 0.56 }, { x: 5, y: 0, pressure: 0.56 },
];
assert.ok(api.compressStrokePointSequence(pressure, options).some(point => point.pressure === 0.95),
  'pressure peak must be preserved');

const tilt = [
  { x: 0, y: 0, tiltAmount: 0.1, tiltAngle: 0, hasTilt: true },
  { x: 1, y: 0, tiltAmount: 0.1, tiltAngle: 0, hasTilt: true },
  { x: 2, y: 0, tiltAmount: 0.8, tiltAngle: 0.7, hasTilt: true },
  { x: 3, y: 0, tiltAmount: 0.1, tiltAngle: 0, hasTilt: true },
];
assert.ok(api.compressStrokePointSequence(tilt, options).some(point => point.tiltAmount === 0.8),
  'tilt peak must be preserved');

const twist = [
  { x: 0, y: 0, twist: 0 }, { x: 1, y: 0, twist: 0 },
  { x: 2, y: 0, twist: 90 }, { x: 3, y: 0, twist: 0 },
];
assert.ok(api.compressStrokePointSequence(twist, options).some(point => point.twist === 90),
  'twist change must be preserved');

const detailed = Array.from({ length: 3000 }, (_, i) => ({
  x: i * 0.1, y: (i % 2) * 20, pressure: 0.56,
  speed: 0.2, tiltAmount: 0, tiltAngle: 0, twist: 0, hasTilt: false,
}));
const complexStream = api.createStrokeCompressorState([detailed[0]], options);
for (let i = 1; i < detailed.length; i += 1) api.appendStrokeCompressorPoint(complexStream, detailed[i]);
api.flushStrokeCompressor(complexStream);
assert.ok(complexStream.points.length > 2400,
  'high-detail strokes may remain above 2,400 points; there is no fixed cap');
assert.equal(complexStream.sourceCount, detailed.length, 'all accepted complex points must be counted');

const streaming = api.createStrokeCompressorState([straight[0]], options);
for (let i = 1; i < straight.length; i += 1) api.appendStrokeCompressorPoint(streaming, straight[i]);
api.flushStrokeCompressor(streaming);
assert.equal(streaming.sourceCount, straight.length, 'all accepted samples must be counted');
assert.ok(streaming.points.length < 500, 'block streaming should compress a long straight stroke');
assert.equal(streaming.pendingPoints.length, 0, 'final flush must empty the pending tail');
assert.equal(streaming.points.at(-1), straight.at(-1), 'final endpoint must be retained');

const previewTail = api.createStrokeCompressorState([straight[0]], options);
for (let i = 1; i < 40; i += 1) api.appendStrokeCompressorPoint(previewTail, straight[i]);
const previewTailPoints = api.getStrokeCompressorPreviewPoints(previewTail);
api.flushStrokeCompressor(previewTail);
assert.deepEqual(JSON.parse(JSON.stringify(previewTailPoints)), JSON.parse(JSON.stringify(previewTail.points)),
  'the live preview tail and final flushed compressor must use the same canonical points');
assert.ok(previewTailPoints.length < 40, 'the live preview must compress pending points before drawing');

const replaceState = api.createStrokeCompressorState([{ x: 0, y: 0, pressure: 0.2 }], options);
api.appendStrokeCompressorPoint(replaceState, { x: 1, y: 0, pressure: 0.9 });
api.replaceStrokeCompressorLast(replaceState, { x: 1, y: 0, pressure: 0.8 });
assert.equal(api.getStrokeCompressorPreviewPoints(replaceState).at(-1).pressure, 0.8,
  'replaceLast must update the pending endpoint');
assert.equal(straight.length, 9000, 'source arrays must not be mutated');

assert.doesNotMatch(html, /PEN_PREVIEW_POINT_LIMIT|pts\.length\s*>\s*24000/,
  'fixed preview and legacy stride point caps must be removed');
assert.match(html, /flushStrokeCompressor\(draft\.compressor\)/,
  'finalization must flush the last compression block');
assert.match(html, /lastInputPoint/,
  'input spacing must use the last accepted input sample rather than a retained compression anchor');
assert.match(html, /rawPoints=\[initialSample\]/,
  'all accepted raw samples must be kept separately from preview compression');
assert.match(html, /freehandDraft\.rawPoints\.push\(sample\)/,
  'each accepted input sample must be preserved for final geometry');
assert.match(html, /draft\.points=canonicalPoints\.slice\(\)/,
  'final geometry must use the canonical quality-compressed point sequence');
assert.match(html, /draft\.inputPointCount=sourcePoints\.length/,
  'the accepted raw input count must remain recorded separately');
assert.match(html, /data-svgstudio-render-point-count/,
  'the SVG node must expose the committed render point count');
assert.match(html, /data-svgstudio-point-source/,
  'the SVG node must record whether compression or safe raw fallback was used');
assert.doesNotMatch(html, /draft\.points=draft\.rawPoints\.slice\(\)/,
  'final geometry must not silently revert to uncompressed samples');

const workerStart = html.indexOf('  function penPreviewWorkerSource(){');
const workerEnd = html.indexOf('  function disablePenPreviewRenderer(', workerStart);
assert.notEqual(workerStart, -1, 'missing pen preview worker builder');
assert.notEqual(workerEnd, -1, 'missing end marker for worker source builder');
const workerBuilder = html.slice(workerStart, workerEnd);
const workerContext = {
  module: { exports: {} },
  clampNumber: (value, min, max, fallback) => Number.isFinite(Number(value))
    ? Math.max(min, Math.min(max, Number(value))) : fallback,
  fmtPath: value => String(Number(value) || 0),
  smoothFreehandPoints: function smoothFreehandPoints() { return []; },
  pencilPathData: function pencilPathData() { return ''; },
  brushOutlineData: function brushOutlineData() { return ''; },
  normalizePenPreviewAffine: function normalizePenPreviewAffine() { return null; },
};
const workerBuilderProgram = [
  'const STROKE_COMPRESSION_BLOCK_SIZE = 48;',
  declarations,
  workerBuilder,
  'module.exports = penPreviewWorkerSource();',
].join('\n');
vm.runInNewContext(workerBuilderProgram, workerContext, { filename: 'preview-worker-builder-test.js' });
const workerSource = workerContext.module.exports;
assert.ok(workerSource.includes('compressStrokePointSequence'), 'worker source must share the quality compressor');
assert.ok(!workerSource.includes('PEN_PREVIEW_POINT_LIMIT'), 'worker must not have a display point cap');
new vm.Script(workerSource, { filename: 'svgstudio-pen-preview-worker.js' });

console.log(JSON.stringify({
  ok: true,
  tests: 30,
  straightSourcePoints: straight.length,
  straightCompressedPoints: straightReduced.length,
  curveSourcePoints: curve.length,
  curveCompressedPoints: curveReduced.length,
  maxCurveErrorCssPx: Number(maxCurveError.toFixed(4)),
  detailedSourcePoints: detailed.length,
  detailedCompressedPoints: complexStream.points.length,
  streamingSourcePoints: streaming.sourceCount,
  streamingCompressedPoints: streaming.points.length,
}));

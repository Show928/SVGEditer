'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const INDEX_PATH = path.join(__dirname, '..', 'index.html');

function createServer() {
  const html = fs.readFileSync(INDEX_PATH);
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
    if (pathname !== '/' && pathname !== '/index.html') {
      response.writeHead(404);
      response.end('Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    response.end(html);
  });
  return server;
}

function testInitScript() {
  return [
    "localStorage.setItem('svgStudio.motion.enabled.v1', '0');",
    "localStorage.setItem('svgStudio.penPresets.v1', JSON.stringify([" +
    "{id:'e2e-custom-tilt-nib',name:'E2E Tilt Nib',style:{color:'#315f9b',preset:'calligraphy',width:14,smoothing:.2,stabilization:.16,pressureCurve:.86,pressureSensitivity:.92,speedSensitivity:.14,speedCurve:1.1,taperStart:.24,taperEnd:.34,taperStartLength:.12,taperEndLength:.2,opacity:1,nibAngle:28,useTilt:true,tiltSensitivity:.9,tiltAffectsAngle:true,tiltAffectsWidth:true}}," +
    "{id:'e2e-custom-soft-ink',name:'E2E Soft Ink',style:{color:'#4b7b70',preset:'soft',width:23,smoothing:.46,stabilization:.3,pressureCurve:1.18,pressureSensitivity:.74,speedSensitivity:.28,speedCurve:1.2,taperStart:.3,taperEnd:.44,taperStartLength:.18,taperEndLength:.25,opacity:.48,nibAngle:52,useTilt:false,tiltSensitivity:.64}}," +
    "{id:'e2e-custom-speed-pencil',name:'E2E Speed Pencil',style:{color:'#72578f',preset:'pencil',width:8,smoothing:.38,stabilization:.28,pressureCurve:1.32,pressureSensitivity:.88,speedSensitivity:.82,speedCurve:1.6,taperStart:.56,taperEnd:.62,taperStartLength:.22,taperEndLength:.28,opacity:.78,nibAngle:43,useTilt:true,tiltSensitivity:.78}}" +
    "]));",
    "window.__svgstudioE2E = { fault: 'normal', geometryMessages: 0, workers: [] };",
    'const NativeWorker = window.Worker;',
    "if (typeof NativeWorker === 'function') {",
    '  window.Worker = class SVGStudioE2EWorker extends NativeWorker {',
    '    constructor(url, options) {',
    '      super(url, options);',
    '      const nativePostMessage = this.postMessage.bind(this);',
    '      const nativeTerminate = this.terminate.bind(this);',
    '      this.__e2eTerminated = false;',
    '      this.postMessage = (message, transfer) => {',
    '        if (message && Array.isArray(message.jobs)) {',
    '          this.__e2eGeometryWorker = true;',
    '          window.__svgstudioE2E.geometryMessages += 1;',
    '          const mode = window.__svgstudioE2E.fault;',
    "          if (mode !== 'normal' && mode !== 'delay-save') { this.__e2eFaultedRequestId = message.id; window.__svgstudioE2E.failedWorker = this; }",
    "          if (mode === 'postMessage') throw new Error('E2E injected geometry postMessage exception');",
    '          if (mode === "error") {',
    "            this.dispatchEvent(new ErrorEvent('error', { message: 'E2E dispatched geometry Worker error' }));",
    '            return;',
    '          }',
    "          if (mode === 'messageerror') { this.dispatchEvent(new MessageEvent('messageerror', { data: null })); return; }",
    "          if (mode === 'timeout' || mode === 'delay-save') return;",
    '        }',
    '        return nativePostMessage(message, transfer);',
    '      };',
    '      this.terminate = () => { this.__e2eTerminated = true; return nativeTerminate(); };',
    '      window.__svgstudioE2E.workers.push(this);',
    '    }',
    '  };',
    '}',
    'const nativeSetTimeout = window.setTimeout.bind(window);',
    'window.setTimeout = (callback, delay, ...args) => {',
    "  const mode = window.__svgstudioE2E.fault;",
    "  const shorten = mode === 'timeout' && Number(delay) === 12000;",
    "  const holdForSave = mode === 'delay-save' && Number(delay) === 12000;",
    '  return nativeSetTimeout(callback, shorten ? 90 : holdForSave ? 700 : delay, ...args);',
    '};',
  ].join('\n');
}

async function waitForApplication(page, origin) {
  await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(
    window.SVGStudioProjectBridge &&
    window.SVGStudioDocumentEngine &&
    window.SVGStudioPenGeometryWorker &&
    document.querySelector('#headingNewProject')
  ), { timeout: 20000 });
}

async function createBlankProject(page, name) {
  await page.locator('#headingNewProject').click();
  await page.waitForSelector('#managerNewProjectName', { state: 'visible', timeout: 5000 });
  await page.locator('#managerNewProjectName').fill(name);
  await page.locator('#managerProjectMode').selectOption('2d');
  await page.locator('#managerCanvasWidth').fill('1200');
  await page.locator('#managerCanvasHeight').fill('900');
  await page.locator('#modalApply').click();

  await page.waitForFunction(() => {
    const engine = window.SVGStudioDocumentEngine;
    return Boolean(
      document.querySelector('#editorApp')?.classList.contains('active') &&
      engine?.getActiveSvg?.() &&
      engine?.getState?.()?.projectId
    );
  }, { timeout: 20000 });

  const projectState = await page.evaluate(() => ({
    projectId: window.SVGStudioProjectBridge.getCurrentProjectId(),
    engine: window.SVGStudioDocumentEngine.getState(),
    viewBox: window.SVGStudioDocumentEngine.getActiveSvg()?.getAttribute('viewBox') || '',
  }));

  assert.ok(projectState.projectId, 'The project manager must create a persisted project');
  assert.equal(projectState.engine.mode, '2d', 'The editor must open in 2D mode');
  assert.match(projectState.viewBox, /1200\s+900/, 'The requested canvas dimensions must be active');
  return projectState.projectId;
}

async function drawThroughUi(page, faultMode) {
  await page.evaluate(mode => { window.__svgstudioE2E.fault = mode; }, faultMode);

  await page.locator('#tools2d [data-tool="鉛筆"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆', { timeout: 5000 });

  const root = page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
  await root.waitFor({ state: 'visible', timeout: 5000 });
  const bounds = await root.boundingBox();
  assert.ok(bounds && bounds.width > 100 && bounds.height > 100, 'The active SVG artboard must have a measurable input surface');

  const start = { x: bounds.x + bounds.width * 0.27, y: bounds.y + bounds.height * 0.32 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [dx, dy] of [[18, 8], [38, 22], [58, 12], [78, 34], [99, 24], [124, 48]]) {
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 2 });
  }
  await page.mouse.up();

  await page.waitForFunction(() => {
    const engine = window.SVGStudioDocumentEngine;
    const geometry = window.SVGStudioPenGeometryWorker?.getState?.();
    const paths = document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]');
    return Boolean(
      engine &&
      !engine.isPenFinalizationPending?.() &&
      !engine.getState?.().penFinalizationPending &&
      geometry &&
      geometry.pending === 0 &&
      paths.length >= 1
    );
  }, { timeout: 10000 });

  const result = await page.evaluate(() => {
    const engine = window.SVGStudioDocumentEngine;
    const geometry = window.SVGStudioPenGeometryWorker.getState();
    const preview = window.SVGStudioPenPreviewRenderer?.getState?.() || null;
    const node = document.querySelector('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]');
    let sampleCount = 0;
    try { sampleCount = JSON.parse(node?.getAttribute('data-svgstudio-stroke-points') || '[]').length; } catch (_) {}
    const inputPointCount = Number(node?.getAttribute('data-svgstudio-input-point-count')) || sampleCount;
    const renderPointCount = Number(node?.getAttribute('data-svgstudio-render-point-count')) || sampleCount;
    const pointSource = node?.getAttribute('data-svgstudio-point-source') || 'legacy';
    return {
      state: engine.getState(),
      geometry,
      preview,
      pathCount: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
      sampleCount,
      inputPointCount,
      renderPointCount,
      pointSource,
      pathDataLength: node?.getAttribute('d')?.length || 0,
      geometryMessages: window.__svgstudioE2E.geometryMessages,
      terminatedWorkers: window.__svgstudioE2E.workers.filter(worker => worker.__e2eGeometryWorker && worker.__e2eTerminated).length,
    };
  });

  assert.ok(result.pathCount >= 1, 'A freehand SVG path must be committed through the UI');
  assert.ok(result.inputPointCount >= 4, 'The final SVG must report all accepted source samples');
  assert.ok(result.renderPointCount >= 2, 'The committed geometry must keep enough quality-compressed samples');
  assert.equal(result.sampleCount, result.renderPointCount, 'Stroke metadata must contain actual committed render samples');
  assert.ok(result.inputPointCount >= result.renderPointCount, 'Compression must never increase the sample count');
  assert.ok(['quality-compressed', 'raw-fallback'].includes(result.pointSource),
    'The committed stroke must report whether quality compression or safe raw fallback was used');
  assert.ok(result.pathDataLength > 10, 'The final path must contain generated geometry');
  assert.equal(result.state.historyAligned, true, 'Undo/Redo stacks must remain aligned');
  assert.equal(result.state.penFinalizationPending, false, 'Finalization must not remain pending');
  assert.equal(result.geometry.pending, 0, 'No Worker request may remain pending');

  if (faultMode === 'normal') {
    assert.ok(result.geometryMessages >= 1, 'The normal UI stroke must submit geometry to a real Worker');
    assert.ok(result.geometry.workerJobs >= 1, 'The Worker result must be used for final geometry');
    assert.equal(result.geometry.workerErrors, 0, 'The normal Worker path must not report errors');
  } else {
    assert.ok(result.geometryMessages >= 1, 'The failure scenario must submit a production geometry request');
    assert.ok(result.geometry.workerErrors >= 1, 'The production Worker failure must be recorded');
    assert.ok(result.geometry.fallbackJobs >= 1, 'The final SVG must use synchronous fallback');
    assert.ok(result.terminatedWorkers >= 1, 'The failed Worker generation must be terminated');
  }

  await page.waitForFunction(() => {
    const button = document.querySelector('#undoBtn');
    return Boolean(button && !button.disabled);
  }, { timeout: 5000 });
  await page.locator('#undoBtn').click();
  await page.waitForFunction(() => {
    return document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length === 0 &&
      Number(window.SVGStudioDocumentEngine?.getState?.().redoCount) > 0;
  }, { timeout: 5000 });

  await page.waitForFunction(() => {
    const button = document.querySelector('#redoBtn');
    return Boolean(button && !button.disabled);
  }, { timeout: 5000 });
  await page.locator('#redoBtn').click();
  await page.waitForFunction(() => {
    const engine = window.SVGStudioDocumentEngine;
    return document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length === 1 &&
      engine?.getState?.().historyAligned === true;
  }, { timeout: 5000 });

  const afterHistory = await page.evaluate(() => ({
    engine: window.SVGStudioDocumentEngine.getState(),
    pathCount: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
    pending: window.SVGStudioPenGeometryWorker.getState().pending,
  }));
  assert.equal(afterHistory.pathCount, 1, 'Redo must restore the committed vector path');
  assert.equal(afterHistory.pending, 0, 'Undo/Redo must not leave geometry requests pending');
  assert.equal(afterHistory.engine.historyAligned, true, 'History alignment must survive Undo/Redo');

  return {
    faultMode,
    workerJobs: result.geometry.workerJobs,
    fallbackJobs: result.geometry.fallbackJobs,
    workerErrors: result.geometry.workerErrors,
    acceptedRawSamples: result.inputPointCount,
    renderPointCount: result.renderPointCount,
    pointSource: result.pointSource,
    finalPathLength: result.pathDataLength,
    undoRedo: 'passed',
  };
}

async function drawRecoveryStroke(page, scenario) {
  const before = await page.evaluate(() => ({
    paths: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
    geometry: window.SVGStudioPenGeometryWorker.getState(),
    workerCount: window.__svgstudioE2E.workers.filter(worker => worker.__e2eGeometryWorker).length,
  }));
  await page.evaluate(() => { window.__svgstudioE2E.fault = 'normal'; });
  await page.waitForTimeout(380);
  await page.locator('#tools2d [data-tool="鉛筆"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆', { timeout: 5000 });

  const root = page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
  const bounds = await root.boundingBox();
  assert.ok(bounds, 'The recovery stroke must have an active SVG canvas');
  const start = { x: bounds.x + bounds.width * 0.69, y: bounds.y + bounds.height * 0.68 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [dx, dy] of [[14, 7], [31, 21], [52, 11], [73, 32], [96, 19]]) {
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 2 });
  }
  await page.mouse.up();

  try {
    await page.waitForFunction(expected => {
      const paths = document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]');
      const engine = window.SVGStudioDocumentEngine;
      const worker = window.SVGStudioPenGeometryWorker?.getState?.();
      return paths.length === expected && !engine?.isPenFinalizationPending?.() &&
        worker?.pending === 0 && worker?.workerJobs >= 1;
    }, before.paths + 1, { timeout: 10000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      engine: window.SVGStudioDocumentEngine?.getState?.(),
      finalizationPending: window.SVGStudioDocumentEngine?.isPenFinalizationPending?.(),
      geometry: window.SVGStudioPenGeometryWorker?.getState?.(),
      pathCount: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
      fault: window.__svgstudioE2E.fault,
      geometryMessages: window.__svgstudioE2E.geometryMessages,
      workers: window.__svgstudioE2E.workers.map(worker => ({ terminated: worker.__e2eTerminated, onmessage: typeof worker.onmessage, onerror: typeof worker.onerror })),
    }));
    throw new Error('Worker recovery stroke failed (' + scenario + '): ' + JSON.stringify(diagnostics) + '; ' + error.message);
  }

  const after = await page.evaluate(() => ({
    paths: [...document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]')].map(node => node.getAttribute('d')),
    geometry: window.SVGStudioPenGeometryWorker.getState(),
    workerCount: window.__svgstudioE2E.workers.filter(worker => worker.__e2eGeometryWorker).length,
    activeWorkers: window.__svgstudioE2E.workers.filter(worker => worker.__e2eGeometryWorker && !worker.__e2eTerminated).length,
  }));
  assert.equal(after.paths.length, before.paths + 1, 'A new stroke must commit after Worker recovery');
  assert.ok(after.geometry.workerJobs > before.geometry.workerJobs, 'The recovery stroke must use a real Worker result');
  assert.ok(after.workerCount > before.workerCount, 'Recovery must create a fresh Worker instance');
  assert.equal(after.activeWorkers, 1, 'Only the recovered Worker generation may remain active');

  let staleEventIgnored = null;
  if (scenario !== 'freeze-resume') {
    staleEventIgnored = await page.evaluate(() => {
      const failed = window.__svgstudioE2E.failedWorker;
      if (!failed) return false;
      const beforePaths = [...document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]')].map(node => node.getAttribute('d'));
      const staleId = failed.__e2eFaultedRequestId;
      failed.dispatchEvent(new MessageEvent('message', { data: { id: staleId, paths: ['M 9999 9999'] } }));
      const afterPaths = [...document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]')].map(node => node.getAttribute('d'));
      return failed.onmessage === null && JSON.stringify(beforePaths) === JSON.stringify(afterPaths);
    });
    assert.equal(staleEventIgnored, true, 'A late message dispatched on the terminated Worker must not alter the current SVG document');
  }

  return {
    scenario: scenario + '-worker-recovery',
    workerRestarts: after.geometry.workerRestarts,
    workerJobsAfterRecovery: after.geometry.workerJobs,
    workerInstances: after.workerCount,
    activeWorkers: after.activeWorkers,
    staleEventIgnored,
    pathCount: after.paths.length,
  };
}

async function verifyFreehandCancellationUi(page) {
  const cancellationRuns = [];
  for (const eventType of ['pointercancel', 'lostpointercapture']) {
    await page.locator('#tools2d [data-tool="鉛筆"]').click();
    await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆', { timeout: 5000 });

    const root = page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
    const bounds = await root.boundingBox();
    assert.ok(bounds, 'The cancellation scenario requires an active SVG canvas');

    await page.evaluate(() => {
      window.__svgstudioE2E.cancelPointerId = null;
      const svg = document.querySelector('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
      svg.addEventListener('pointerdown', event => {
        if (event.button === 0 && window.__svgstudioE2E.cancelPointerId === null) {
          window.__svgstudioE2E.cancelPointerId = event.pointerId;
        }
      }, { capture: true, once: true });
    });

    const start = {
      x: bounds.x + bounds.width * (eventType === 'pointercancel' ? 0.24 : 0.62),
      y: bounds.y + bounds.height * 0.38,
    };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (const [dx, dy] of [[15, 8], [32, 21], [54, 12], [77, 31]]) {
      await page.mouse.move(start.x + dx, start.y + dy, { steps: 2 });
    }

    const active = await page.evaluate(() => ({
      pointerId: window.__svgstudioE2E.cancelPointerId,
      activeInteractions: window.SVGStudioFramePriority?.getState?.().activeInteractions || [],
      paths: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
      geometryPending: window.SVGStudioPenGeometryWorker?.getState?.().pending ?? -1,
      geometryMessages: window.__svgstudioE2E.geometryMessages,
    }));
    assert.ok(Number.isInteger(active.pointerId), 'The browser pointer ID must be captured for the synthetic cancellation');
    assert.ok(active.activeInteractions.some(([name]) => name === 'pen-stroke'),
      'The pen-stroke interaction must be active before cancellation');
    assert.equal(active.paths, 0, 'No final SVG path may exist before the stroke is committed');
    assert.equal(active.geometryPending, 0, 'A draft stroke must not leave a geometry request pending');

    await page.evaluate(({ pointerId, eventType }) => {
      const svg = document.querySelector('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
      const eventInit = {
        bubbles: true,
        cancelable: false,
        pointerId,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: 400,
        clientY: 300,
        button: -1,
        buttons: 0,
      };
      svg.dispatchEvent(new PointerEvent(eventType, eventInit));
      // A native cancel is commonly followed by capture loss. Dispatch the
      // follow-up explicitly so the lifecycle's duplicate-cleanup guard is tested.
      if (eventType === 'pointercancel') {
        svg.dispatchEvent(new PointerEvent('lostpointercapture', eventInit));
      }
    }, { pointerId: active.pointerId, eventType });

    await page.mouse.up();
    await page.waitForFunction(pointerId => {
      const engine = window.SVGStudioDocumentEngine?.getState?.();
      const geometry = window.SVGStudioPenGeometryWorker?.getState?.();
      const preview = window.SVGStudioPenPreviewRenderer?.getState?.();
      const frame = window.SVGStudioFramePriority?.getState?.();
      const svg = document.querySelector('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
      return Boolean(
        engine && engine.historyAligned && engine.penFinalizationPending === false &&
        geometry && geometry.pending === 0 &&
        preview && preview.pendingRender === false && preview.pendingOperationCount === 0 && preview.visibleContent === false &&
        frame && !frame.activeInteractions.some(([name]) => name === 'pen-stroke') &&
        svg && !svg.hasPointerCapture(pointerId) &&
        svg.querySelectorAll('path[data-svgstudio-pen-engine="unified"]').length === 0
      );
    }, active.pointerId, { timeout: 5000 });

    const cleaned = await page.evaluate(pointerId => {
      const engine = window.SVGStudioDocumentEngine.getState();
      const geometry = window.SVGStudioPenGeometryWorker.getState();
      const preview = window.SVGStudioPenPreviewRenderer.getState();
      const frame = window.SVGStudioFramePriority.getState();
      const svg = document.querySelector('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
      return {
        historyAligned: engine.historyAligned,
        undoCount: engine.undoCount,
        redoCount: engine.redoCount,
        penFinalizationPending: engine.penFinalizationPending,
        geometryPending: geometry.pending,
        previewPendingRender: preview.pendingRender,
        previewPendingOperations: preview.pendingOperationCount,
        previewVisibleContent: preview.visibleContent,
        activeInteractions: frame.activeInteractions,
        pointerCaptureRetained: svg.hasPointerCapture(pointerId),
        pathCount: svg.querySelectorAll('path[data-svgstudio-pen-engine="unified"]').length,
        geometryMessages: window.__svgstudioE2E.geometryMessages,
      };
    }, active.pointerId);
    assert.equal(cleaned.historyAligned, true, 'Cancellation must preserve history alignment');
    assert.equal(cleaned.penFinalizationPending, false);
    assert.equal(cleaned.geometryPending, 0);
    assert.equal(cleaned.previewPendingRender, false);
    assert.equal(cleaned.previewPendingOperations, 0);
    assert.equal(cleaned.previewVisibleContent, false);
    assert.equal(cleaned.activeInteractions.some(([name]) => name === 'pen-stroke'), false);
    assert.equal(cleaned.pointerCaptureRetained, false);
    assert.equal(cleaned.pathCount, 0, 'Cancelled draft geometry must not be committed');
    assert.equal(cleaned.geometryMessages, active.geometryMessages,
      'Cancelling a draft must not submit final geometry to the Geometry Worker');
    cancellationRuns.push({ eventType, pointerId: active.pointerId, cleanup: cleaned });
  }

  const recovery = await drawThroughUi(page, 'normal');
  assert.ok(recovery.acceptedRawSamples >= 4 && recovery.finalPathLength > 10,
    'A new stroke must commit after both cancellation paths');
  assert.ok(recovery.workerJobs >= 1, 'The recovery stroke must use the production Geometry Worker');
  return {
    scenario: 'freehand-pointer-cancel-and-lost-capture-recovery',
    cancellationRuns,
    recoveryAcceptedRawSamples: recovery.acceptedRawSamples,
    recoveryFinalPathLength: recovery.finalPathLength,
    recoveryWorkerJobs: recovery.workerJobs,
    undoRedo: recovery.undoRedo,
  };
}

async function verifyFreezeResumeRecovery(page) {
  const before = await page.evaluate(() => ({
    state: window.SVGStudioPenGeometryWorker.getState(),
    workers: window.__svgstudioE2E.workers.filter(worker => worker.__e2eGeometryWorker).length,
  }));
  assert.ok(before.state.created, 'A geometry Worker must exist before the lifecycle freeze probe');

  const frozen = await page.evaluate(() => {
    document.dispatchEvent(new Event('freeze'));
    const state = window.SVGStudioPenGeometryWorker.getState();
    return {
      state,
      oldWorkerTerminated: window.__svgstudioE2E.workers.filter(worker => worker.__e2eGeometryWorker).at(-1)?.__e2eTerminated === true,
    };
  });
  assert.equal(frozen.state.created, false, 'The freeze handler must terminate the active geometry Worker');
  assert.equal(frozen.state.lifecycle.paused, true);
  assert.equal(frozen.state.lifecycle.suspended, true);
  assert.equal(frozen.state.lifecycle.lastEvent, 'freeze');
  assert.equal(frozen.oldWorkerTerminated, true);

  const resumed = await page.evaluate(() => {
    document.dispatchEvent(new Event('resume'));
    return window.SVGStudioPenGeometryWorker.getState();
  });
  assert.equal(resumed.lifecycle.paused, false);
  assert.equal(resumed.lifecycle.suspended, false);
  assert.equal(resumed.lifecycle.lastEvent, 'resume');
  assert.equal(resumed.lifecycle.resumeCount, before.state.lifecycle.resumeCount + 1);

  const recovery = await drawRecoveryStroke(page, 'freeze-resume');
  return {
    freezeTerminatedWorker: true,
    resumeClearedLifecycleBlock: true,
    workerRecreatedAfterResume: recovery.workerInstances > before.workers,
    workerJobsAfterRecovery: recovery.workerJobsAfterRecovery,
    pathCount: recovery.pathCount,
  };
}

async function verifySaveWaitsForFinalizationAndProjectSwitch(page, originalProjectId) {
  await page.locator('#tools2d [data-tool="鉛筆"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆', null, { timeout: 5000 });
  await page.evaluate(() => { window.__svgstudioE2E.fault = 'delay-save'; });
  const baselineMessages = await page.evaluate(() => window.__svgstudioE2E.geometryMessages);

  const root = page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
  const bounds = await root.boundingBox();
  assert.ok(bounds, 'The original project canvas must remain measurable');

  const start = { x: bounds.x + bounds.width * 0.58, y: bounds.y + bounds.height * 0.56 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [dx, dy] of [[16, 9], [34, 24], [56, 13], [82, 35]]) {
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 2 });
  }
  await page.mouse.up();

  try {
    await page.waitForFunction(before => {
      return window.__svgstudioE2E.geometryMessages > before &&
        window.SVGStudioDocumentEngine?.isPenFinalizationPending?.() === true &&
        window.SVGStudioPenGeometryWorker?.getState?.().pending === 1;
    }, baselineMessages, { timeout: 5000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      tool: window.SVGStudioDocumentEngine?.getState?.().tool,
      engine: window.SVGStudioDocumentEngine?.getState?.(),
      geometry: window.SVGStudioPenGeometryWorker?.getState?.(),
      messages: window.__svgstudioE2E.geometryMessages,
      activePaths: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
    }));
    throw new Error('Save-wait stroke did not enter pending finalization: ' + JSON.stringify(diagnostics) + '; ' + error.message);
  }

  await page.evaluate(() => {
    window.__svgstudioE2E.saveDone = false;
    window.__svgstudioE2E.saveResult = null;
    window.__svgstudioE2E.saveError = null;
    window.__svgstudioE2E.savePromise = window.SVGStudioProjectBridge.save().then(
      value => {
        window.__svgstudioE2E.saveResult = value;
        window.__svgstudioE2E.saveDone = true;
        return value;
      },
      error => {
        window.__svgstudioE2E.saveError = String(error?.message || error);
        window.__svgstudioE2E.saveDone = true;
        throw error;
      }
    );
  });

  await page.waitForTimeout(120);
  const waiting = await page.evaluate(() => ({
    finalizationPending: window.SVGStudioDocumentEngine.isPenFinalizationPending(),
    saveDone: window.__svgstudioE2E.saveDone,
    workerPending: window.SVGStudioPenGeometryWorker.getState().pending,
  }));
  assert.equal(waiting.finalizationPending, true, 'The geometry Worker must still be pending during the save-wait probe');
  assert.equal(waiting.saveDone, false, 'Project save must wait for asynchronous geometry finalization');
  assert.equal(waiting.workerPending, 1, 'The delayed production Worker request must remain pending');

  await page.waitForFunction(() => window.__svgstudioE2E.saveDone === true, { timeout: 10000 });
  const saveResult = await page.evaluate(() => ({
    ok: window.__svgstudioE2E.saveResult,
    error: window.__svgstudioE2E.saveError,
    engine: window.SVGStudioDocumentEngine.getState(),
    geometry: window.SVGStudioPenGeometryWorker.getState(),
    paths: [...document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]')].map(node => node.getAttribute('d')),
  }));
  assert.equal(saveResult.ok, true, 'The save must complete after fallback finalization');
  assert.equal(saveResult.error, null, 'The save promise must not reject');
  assert.equal(saveResult.engine.penFinalizationPending, false, 'Finalization must be complete before save resolves');
  assert.equal(saveResult.geometry.pending, 0, 'The delayed Worker request must be settled');
  assert.equal(saveResult.geometry.workerErrors, 1, 'The delayed Worker timeout must be counted');
  assert.equal(saveResult.paths.length, 2, 'Both committed strokes must exist in the saved project');

  await page.evaluate(() => window.SVGStudioProjectBridge.openHome());
  await page.waitForFunction(() => !document.querySelector('#editorApp')?.classList.contains('active'));
  const targetProjectId = await createBlankProject(page, 'E2E-switch-target');
  assert.ok(targetProjectId && targetProjectId !== originalProjectId, 'A second project must be created');

  await page.evaluate(() => window.SVGStudioProjectBridge.openHome());
  const originalCard = page.locator('.project-item-card[data-project-id="' + originalProjectId + '"]');
  await originalCard.waitFor({ state: 'visible', timeout: 10000 });
  await originalCard.click();

  await page.waitForFunction(projectId => {
    const engine = window.SVGStudioDocumentEngine;
    return Boolean(
      document.querySelector('#editorApp')?.classList.contains('active') &&
      engine?.getState?.().projectId === projectId &&
      document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length === 2
    );
  }, originalProjectId, { timeout: 15000 });

  const originalReloaded = await page.evaluate(() => ({
    projectId: window.SVGStudioDocumentEngine.getState().projectId,
    paths: [...document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]')].map(node => node.getAttribute('d')),
    historyAligned: window.SVGStudioDocumentEngine.getState().historyAligned,
  }));
  assert.equal(originalReloaded.projectId, originalProjectId);
  assert.deepEqual(originalReloaded.paths, saveResult.paths, 'Saved geometry must survive project switching exactly');

  await page.evaluate(() => window.SVGStudioProjectBridge.openHome());
  const targetCard = page.locator('.project-item-card[data-project-id="' + targetProjectId + '"]');
  await targetCard.waitFor({ state: 'visible', timeout: 10000 });
  await targetCard.click();
  await page.waitForFunction(projectId => {
    return window.SVGStudioDocumentEngine?.getState?.().projectId === projectId &&
      document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length === 0;
  }, targetProjectId, { timeout: 15000 });

  return {
    saveWaitedForWorker: true,
    delayedTimeoutFallback: true,
    originalProjectPathCount: originalReloaded.paths.length,
    targetProjectPathCount: 0,
    geometryPreservedAcrossSwitch: true,
  };
}

async function verifyAllPresetGeometryParity(page, { exerciseFailure = false } = {}) {
  const normal = await page.evaluate(async () => {
    window.__svgstudioE2E.fault = 'normal';
    return await window.SVGStudioPenEngine.auditAllPresetGeometryParity({ requireWorker: true });
  });
  assert.equal(normal.ok, true, 'Every brush preset must match preview, synchronous fallback and the production Geometry Worker');
  assert.equal(normal.builtinPresetCount, 7, 'All seven built-in brush presets must be covered');
  assert.equal(normal.customPresetCount, 3, 'All seeded custom brush presets must be loaded and covered');
  assert.equal(normal.presetCount, 10);
  assert.equal(normal.fixtureCount, 3);
  assert.equal(normal.caseCount, 30);
  assert.equal(normal.previewFallbackParity, true);
  assert.equal(normal.workerParity, true);
  assert.equal(normal.workerComplete, true);
  assert.equal(normal.workerCoverage, 'all-cases');
  assert.equal(normal.workerUsedCount, 30);
  assert.equal(normal.workerMissingCount, 0);
  assert.ok(normal.results.every(item =>
    item.previewValid && item.fallbackValid && item.previewFallbackMatch &&
    item.workerUsed && item.workerValid && item.workerPreviewMatch
  ), 'Every preset/fixture pair must produce exactly equal valid preview, fallback and Worker paths');
  assert.equal(new Set(normal.results.map(item => item.presetId)).size, 10, 'Every preset must be represented');
  assert.equal(new Set(normal.results.map(item => item.fixture)).size, 3, 'Every geometry fixture must be represented');

  let fallbackAfterFailure = null, recovered = null;
  if (exerciseFailure) {
    const beforeFailure = await page.evaluate(() => window.SVGStudioPenGeometryWorker.getState());
    fallbackAfterFailure = await page.evaluate(async () => {
      window.__svgstudioE2E.fault = 'error';
      return await window.SVGStudioPenEngine.auditAllPresetGeometryParity({ requireWorker: false });
    });
    assert.equal(fallbackAfterFailure.ok, true, 'All preset shapes must remain valid and preview-matched after a production Worker error');
    assert.equal(fallbackAfterFailure.previewFallbackParity, true);
    assert.equal(fallbackAfterFailure.workerCoverage, 'fallback-only');
    assert.equal(fallbackAfterFailure.workerUsedCount, 0);
    assert.equal(fallbackAfterFailure.workerMissingCount, 30);
    assert.ok(fallbackAfterFailure.results.every(item => item.previewFallbackMatch && !item.workerUsed));
    const afterFailure = await page.evaluate(() => window.SVGStudioPenGeometryWorker.getState());
    assert.ok(afterFailure.workerErrors > beforeFailure.workerErrors, 'The injected production Worker error must be recorded');
    assert.equal(afterFailure.pending, 0, 'All failed Worker requests must settle');

    await page.evaluate(() => {
      window.__svgstudioE2E.fault = 'normal';
      window.SVGStudioPenGeometryWorker.retryNow();
    });
    recovered = await page.evaluate(async () =>
      await window.SVGStudioPenEngine.auditAllPresetGeometryParity({ requireWorker: true })
    );
    assert.equal(recovered.ok, true, 'All presets must match again after the production Worker is recreated');
    assert.equal(recovered.workerCoverage, 'all-cases');
    assert.equal(recovered.workerUsedCount, 30);
    assert.equal(recovered.workerParity, true);
  }

  const previewRaster = await page.evaluate(async () => {
    window.__svgstudioE2E.fault = 'normal';
    return await window.SVGStudioPreviewParityBenchmark.run({ trials: 3, timeoutMs: 5000 });
  });
  const worstProfile = key => !previewRaster.skipped
    ? previewRaster.profiles.reduce((best, item) =>
      !best || (Number(item[key]) || 0) > (Number(best[key]) || 0) ? item : best, null)
    : null;
  const qualityLimits = {
    minPixelMaskIoUP50: 0.85,
    maxPixelMaskMismatchP95: 1.5,
    maxRgbMaeVisibleP95: 4,
    maxRgbPixelMismatchP95: 80,
    maxContourMeanDistanceP95: 1.5,
    maxContourP95DistanceP95: 1.5,
    maxContourMaxDistanceP95: 5,
  };
  let minPixelMaskIoUP50 = null;
  let maxPixelMaskMismatchP95 = null;
  if (!previewRaster.skipped) {
    assert.equal(previewRaster.ok, true, 'The production OffscreenCanvas preview benchmark must complete its compressed-point comparison');
    assert.equal(previewRaster.profiles.length, 70, 'The raster benchmark must cover seven geometry/duration/symmetry fixtures for all ten presets');
    assert.equal(previewRaster.trials.length, 210, 'Each preset/fixture profile must have three counterbalanced raster trials');
    assert.equal(previewRaster.configuration.presetCount, 10);
    assert.equal(previewRaster.configuration.fixtureCount, 7);
    assert.equal(new Set(previewRaster.profiles.map(item => item.presetId)).size, 10);
    assert.equal(new Set(previewRaster.profiles.map(item => item.fixtureId)).size, 7);
    assert.deepEqual([...new Set(previewRaster.profiles.map(item => item.nominalDurationSeconds))].sort((a, b) => a - b), [1, 5, 15]);
    assert.deepEqual(previewRaster.configuration.fixtures.map(({ id, count, durationSeconds }) => ({ id, count, durationSeconds })), [
      { id: 'curve-1s-128', count: 128, durationSeconds: 1 },
      { id: 'straight-5s-256', count: 256, durationSeconds: 5 },
      { id: 'arc-5s-256', count: 256, durationSeconds: 5 },
      { id: 'micro-vibration-1s-256', count: 256, durationSeconds: 1 },
      { id: 'pressure-tilt-peaks-15s-1024', count: 1024, durationSeconds: 15 },
      { id: 'mirror-x-symmetry-5s-256', count: 256, durationSeconds: 5 },
      { id: 'radial-4-symmetry-5s-256', count: 256, durationSeconds: 5 },
    ]);
    const mirrorFixture = previewRaster.configuration.fixtures.find(item => item.id === 'mirror-x-symmetry-5s-256');
    const radialFixture = previewRaster.configuration.fixtures.find(item => item.id === 'radial-4-symmetry-5s-256');
    assert.equal(mirrorFixture?.symmetryX, true, 'A mirror-X fixture must be configured');
    assert.equal(radialFixture?.radial, 4, 'A four-way radial fixture must be configured');
    assert.ok(previewRaster.profiles.filter(item => item.fixtureId === mirrorFixture.id).every(item => item.symmetry.x === true && item.symmetry.radial === 1));
    assert.ok(previewRaster.profiles.filter(item => item.fixtureId === radialFixture.id).every(item => item.symmetry.radial === 4));
    assert.equal(previewRaster.configuration.canvas.maskWidth, 320, 'Raster parity must sample the full canvas width');
    assert.equal(previewRaster.configuration.canvas.maskHeight, 180, 'Raster parity must sample the full canvas height');
    assert.equal(previewRaster.configuration.canvas.pixelComparison, 'full-resolution RGBA plus alpha mask');
    assert.equal(previewRaster.configuration.canvas.alphaThreshold, 16);
    assert.equal(previewRaster.configuration.colorMetrics.rgbPixelMismatchThreshold, 4);
    assert.match(previewRaster.configuration.colorMetrics.rgbMae, /shared-visible pixels/);
    assert.equal(previewRaster.configuration.contourMetrics.method, 'symmetric 8-neighbor chamfer distance transform');
    assert.ok(previewRaster.trials.every(row =>
      row.workerSourcePointCount === row.inputPointCount &&
      row.workerPointCount > 0 && row.workerPointCount <= row.inputPointCount &&
      row.pixelMaskUnion > 0 &&
      [row.alphaMae,row.rgbMaeVisible,row.rgbPixelMismatchPercent,row.contourMeanDistancePx,row.contourP95DistancePx,row.contourMaxDistancePx].every(Number.isFinite) &&
      row.workerContourPixels > 0 && row.svgContourPixels > 0
    ), 'Every preview trial must report full RGBA error and symmetric contour-distance metrics');
    assert.ok(previewRaster.trials.some(row => row.workerPointCount < row.inputPointCount),
      'At least one preview profile must exercise actual streaming point compression');
    const maxRgbMaeP95 = Math.max(...previewRaster.profiles.map(item => item.rgbMaeVisibleP95 ?? 255));
    const maxRgbPixelMismatchP95 = Math.max(...previewRaster.profiles.map(item => item.rgbPixelMismatchP95 ?? 100));
    const maxContourMeanDistanceP95 = Math.max(...previewRaster.profiles.map(item => item.contourMeanDistanceP95 ?? 999));
    const maxContourP95DistanceP95 = Math.max(...previewRaster.profiles.map(item => item.contourP95DistanceP95 ?? 999));
    const maxContourMaxDistanceP95 = Math.max(...previewRaster.profiles.map(item => item.contourMaxDistanceP95 ?? 999));
    minPixelMaskIoUP50 = Math.min(...previewRaster.profiles.map(item => item.pixelMaskIoUP50 ?? 0));
    maxPixelMaskMismatchP95 = Math.max(...previewRaster.profiles.map(item => item.pixelMaskMismatchP95 ?? 100));
    const assertUpperBound = (label, actual, limit, unit, profile) => {
      assert.ok(Number.isFinite(actual), label + ' must be finite');
      assert.ok(actual <= limit,
        label + ' ' + actual + unit + ' exceeded ' + limit + unit + ' (worst profile: ' + (profile || 'unknown') + ')');
    };
    assert.ok(Number.isFinite(minPixelMaskIoUP50) && minPixelMaskIoUP50 >= qualityLimits.minPixelMaskIoUP50,
      'Minimum per-profile alpha-mask IoU P50 ' + minPixelMaskIoUP50 + ' fell below ' + qualityLimits.minPixelMaskIoUP50);
    assertUpperBound('Alpha-mask mismatch P95', maxPixelMaskMismatchP95, qualityLimits.maxPixelMaskMismatchP95, '%',
      worstProfile('pixelMaskMismatchP95')?.profile);
    assertUpperBound('Visible-pixel RGB MAE P95', maxRgbMaeP95, qualityLimits.maxRgbMaeVisibleP95, '',
      worstProfile('rgbMaeVisibleP95')?.profile);
    assertUpperBound('Visible-pixel RGB mismatch P95', maxRgbPixelMismatchP95, qualityLimits.maxRgbPixelMismatchP95, '%',
      worstProfile('rgbPixelMismatchP95')?.profile);
    assertUpperBound('Symmetric contour mean distance P95', maxContourMeanDistanceP95, qualityLimits.maxContourMeanDistanceP95, 'px',
      worstProfile('contourMeanDistanceP95')?.profile);
    assertUpperBound('Symmetric contour P95 distance P95', maxContourP95DistanceP95, qualityLimits.maxContourP95DistanceP95, 'px',
      worstProfile('contourP95DistanceP95')?.profile);
    assertUpperBound('Symmetric contour maximum distance P95', maxContourMaxDistanceP95, qualityLimits.maxContourMaxDistanceP95, 'px',
      worstProfile('contourMaxDistanceP95')?.profile);
  } else if (page.context().browser()?.browserType().name() === 'chromium') {
    assert.fail('Chromium must support the production OffscreenCanvas preview raster comparison: ' + (previewRaster.reason || 'unknown reason'));
  }

  const finalState = await page.evaluate(() => ({
    pending: window.SVGStudioPenGeometryWorker.getState().pending,
    paths: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
    historyAligned: window.SVGStudioDocumentEngine.getState().historyAligned,
  }));
  assert.equal(finalState.pending, 0);
  assert.equal(finalState.paths, 0, 'Preset auditing must not create project paths');
  assert.equal(finalState.historyAligned, true);

  return {
    scenario: 'all-brush-preset-geometry-parity',
    builtinPresets: normal.builtinPresetCount,
    customPresets: normal.customPresetCount,
    totalPresets: normal.presetCount,
    fixturesPerPreset: normal.fixtureCount,
    geometryComparisons: normal.caseCount,
    normalWorkerCoverage: normal.workerCoverage,
    normalPreviewFallbackParity: normal.previewFallbackParity,
    normalWorkerParity: normal.workerParity,
    fallbackAfterWorkerError: fallbackAfterFailure ? {
      ok: fallbackAfterFailure.ok,
      workerCoverage: fallbackAfterFailure.workerCoverage,
      comparisons: fallbackAfterFailure.caseCount,
      previewFallbackParity: fallbackAfterFailure.previewFallbackParity,
    } : null,
    recoveredWorkerCoverage: recovered?.workerCoverage || null,
    recoveredWorkerParity: recovered?.workerParity ?? null,
    projectPathsLeftBehind: finalState.paths,
    compressedPreviewRaster: previewRaster.skipped ? { skipped: true, reason: previewRaster.reason || null, unsupported: previewRaster.unsupported || [] } : {
      skipped: false, build: previewRaster.build, presets: previewRaster.configuration.presetCount,
      fixtures: previewRaster.configuration.fixtureCount, profiles: previewRaster.profiles.length,
      trials: previewRaster.trials.length,
      qualityLimits,
      minPixelMaskIoUP50,
      maxPixelMaskMismatchP95,
      maxRgbMaeVisibleP95: Math.max(...previewRaster.profiles.map(item => item.rgbMaeVisibleP95 ?? 255)),
      maxRgbPixelMismatchP95: Math.max(...previewRaster.profiles.map(item => item.rgbPixelMismatchP95 ?? 100)),
      maxContourMeanDistanceP95: Math.max(...previewRaster.profiles.map(item => item.contourMeanDistanceP95 ?? 999)),
      maxContourP95DistanceP95: Math.max(...previewRaster.profiles.map(item => item.contourP95DistanceP95 ?? 999)),
      maxContourMaxDistanceP95: Math.max(...previewRaster.profiles.map(item => item.contourMaxDistanceP95 ?? 999)),
      worstRgbMaeProfile: worstProfile('rgbMaeVisibleP95')?.profile || null,
      worstRgbPixelMismatchProfile: worstProfile('rgbPixelMismatchP95')?.profile || null,
      worstContourMeanProfile: worstProfile('contourMeanDistanceP95')?.profile || null,
      worstContourMaxProfile: worstProfile('contourMaxDistanceP95')?.profile || null,
      medianPreviewPointReduction: previewRaster.profiles.reduce((sum, item) => sum + (item.workerReductionPercentP50 || 0), 0) / previewRaster.profiles.length,
    },
  };
}

async function verifySymmetryCommitUi(page) {
  await page.locator('#tools2d [data-tool="鉛筆"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆');
  const root = page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
  const bounds = await root.boundingBox();
  assert.ok(bounds, 'The symmetry test requires a measurable SVG canvas');
  const start = { x: bounds.x + bounds.width * .27, y: bounds.y + bounds.height * .36 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    await page.mouse.move(start.x + bounds.width * .16 * t,
      start.y + Math.sin(t * Math.PI * 1.5) * bounds.height * .025, { steps: 2 });
  }
  await page.mouse.up();
  await page.waitForFunction(() => Boolean(window.SVGStudioDocumentEngine?.getActiveSvg?.()
    ?.querySelector('g[data-svgstudio-symmetry="true"] path[data-svgstudio-pen-engine="unified"]')), { timeout: 10000 });
  const committed = await page.evaluate(() => {
    const svg = window.SVGStudioDocumentEngine.getActiveSvg();
    const group = svg.querySelector('g[data-svgstudio-symmetry="true"]');
    const paths = [...(group?.querySelectorAll(':scope > path[data-svgstudio-pen-engine="unified"]') || [])];
    const points = paths.map(node => JSON.parse(node.getAttribute('data-svgstudio-stroke-points') || '[]'));
    const style = paths.map(node => JSON.parse(node.getAttribute('data-svgstudio-stroke-style') || '{}'));
    let maxMirrorError = 0;
    if (points.length === 2 && points[0].length === points[1].length) {
      for (let i = 0; i < points[0].length; i++) {
        maxMirrorError = Math.max(maxMirrorError,
          Math.abs(points[0][i].x + points[1][i].x - 1200),
          Math.abs(points[0][i].y - points[1][i].y));
      }
    } else maxMirrorError = Infinity;
    return {
      groupCount: svg.querySelectorAll('g[data-svgstudio-symmetry="true"]').length,
      pathCount: paths.length, pointCounts: points.map(items => items.length),
      styleSymmetry: style.map(item => ({ x: item.symmetryX, y: item.symmetryY, radial: item.radial })),
      maxMirrorError, state: window.SVGStudioDocumentEngine.getState(),
    };
  });
  assert.equal(committed.groupCount, 1);
  assert.equal(committed.pathCount, 2, 'Left-right symmetry must commit two editable paths');
  assert.ok(committed.pointCounts.every(count => count >= 4));
  assert.ok(committed.styleSymmetry.every(item => item.x === true && item.y === false));
  assert.ok(committed.maxMirrorError < .02, 'Committed metadata must mirror around the artboard center');
  assert.equal(committed.state.historyAligned, true);
  await page.locator('#undoBtn').click();
  await page.waitForFunction(() => !document.querySelector('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) g[data-svgstudio-symmetry="true"]'));
  await page.locator('#redoBtn').click();
  await page.waitForFunction(() => document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) g[data-svgstudio-symmetry="true"] path').length === 2);
  assert.equal((await page.evaluate(() => window.SVGStudioDocumentEngine.getState())).historyAligned, true);
  return { scenario:'symmetry-ui-commit-undo-redo',pathCount:committed.pathCount,pointCounts:committed.pointCounts,maxMirrorError:committed.maxMirrorError,undoRedo:'passed' };
}

async function verifyVectorEraserSplitUi(page) {
  await page.locator('#tools2d [data-tool="鉛筆"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆');
  const root = page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
  const bounds = await root.boundingBox();
  assert.ok(bounds, 'The eraser test requires a measurable SVG canvas');
  const y = bounds.y + bounds.height * .52, startX = bounds.x + bounds.width * .18, endX = bounds.x + bounds.width * .82;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) {
    const t = i / 24;
    await page.mouse.move(startX + (endX - startX) * t, y + Math.sin(t * Math.PI * 3) * 1.3, { steps: 2 });
  }
  await page.mouse.up();
  await page.waitForFunction(() => {
    const svg = window.SVGStudioDocumentEngine?.getActiveSvg?.();
    return Boolean(svg?.querySelector('path[data-svgstudio-pen-engine="unified"][data-svgstudio-stroke-points]')) &&
      window.SVGStudioPenGeometryWorker?.getState?.().pending === 0;
  }, { timeout: 10000 });
  const original = await page.evaluate(() => {
    const svg = window.SVGStudioDocumentEngine.getActiveSvg();
    const paths = [...svg.querySelectorAll('path[data-svgstudio-pen-engine="unified"][data-svgstudio-stroke-points]')];
    return { count: paths.length, d: paths[0]?.getAttribute('d') || '',
      points: JSON.parse(paths[0]?.getAttribute('data-svgstudio-stroke-points') || '[]').length,
      historyAligned: window.SVGStudioDocumentEngine.getState().historyAligned };
  });
  assert.equal(original.count, 1);
  assert.ok(original.points >= 8);
  await page.locator('#tools2d [data-tool="消しゴム"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '消しゴム');
  const eraserSize = page.locator('#svgstudioToolOptions input[type="range"]').first();
  await eraserSize.evaluate(input => {
    input.value = '64';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const eraseX = bounds.x + bounds.width * .5;
  await page.mouse.move(eraseX, bounds.y + bounds.height * .28);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    await page.mouse.move(eraseX + Math.sin(t * Math.PI) * 1.1,
      bounds.y + bounds.height * (.28 + .46 * t), { steps: 2 });
  }
  await page.mouse.up();
  await page.waitForFunction(() => {
    const svg = window.SVGStudioDocumentEngine?.getActiveSvg?.();
    return (svg?.querySelectorAll('path[data-svgstudio-pen-engine="unified"][data-svgstudio-stroke-points]').length || 0) >= 2;
  }, { timeout: 10000 });
  const split = await page.evaluate(() => {
    const svg = window.SVGStudioDocumentEngine.getActiveSvg();
    const paths = [...svg.querySelectorAll('path[data-svgstudio-pen-engine="unified"][data-svgstudio-stroke-points]')];
    return { count: paths.length,
      pointCounts: paths.map(node => JSON.parse(node.getAttribute('data-svgstudio-stroke-points') || '[]').length),
      historyAligned: window.SVGStudioDocumentEngine.getState().historyAligned };
  });
  assert.ok(split.count >= 2, 'The vector eraser must split a freehand path');
  assert.ok(split.pointCounts.every(count => count >= 2));
  assert.equal(split.historyAligned, true);
  await page.locator('#undoBtn').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getActiveSvg?.()
    ?.querySelectorAll('path[data-svgstudio-pen-engine="unified"][data-svgstudio-stroke-points]').length === 1);
  const restoredD = await page.locator('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').first().getAttribute('d');
  assert.equal(restoredD, original.d, 'Undo must restore the exact pre-erase path');
  await page.locator('#redoBtn').click();
  await page.waitForFunction(() => (window.SVGStudioDocumentEngine?.getActiveSvg?.()
    ?.querySelectorAll('path[data-svgstudio-pen-engine="unified"][data-svgstudio-stroke-points]').length || 0) >= 2);
  assert.equal((await page.evaluate(() => window.SVGStudioDocumentEngine.getState())).historyAligned, true);
  return { scenario:'vector-eraser-split-undo-redo',originalInputPoints:original.points,resultingFragments:split.count,
    fragmentPointCounts:split.pointCounts,undoRestoredExactPath:true,redoRestoredFragments:true };
}

async function verifyDiagnosticUiAndGeometryParity(page) {
  const metricsToggle = page.locator('#svgstudioFrameMetricsToggle');
  try {
    await metricsToggle.waitFor({ state: 'visible', timeout: 10000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => {
      const describe = node => {
        if (!node) return null;
        const style = getComputedStyle(node), rect = node.getBoundingClientRect();
        return {
          tag: node.tagName, id: node.id || '', className: typeof node.className === 'string' ? node.className : '',
          display: style.display, visibility: style.visibility, opacity: style.opacity,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          clientRects: node.getClientRects().length,
        };
      };
      const button = document.querySelector('#svgstudioFrameMetricsToggle');
      const chain = [];
      for (let node = button, depth = 0; node && depth < 9; node = node.parentElement, depth++) chain.push(describe(node));
      return {
        editor: describe(document.querySelector('#editorApp')),
        editorClass: document.querySelector('#editorApp')?.className || '',
        projectId: window.SVGStudioDocumentEngine?.getState?.()?.projectId || '',
        editorHeads: [...document.querySelectorAll('#editorApp .canvas-head')].map(describe),
        editorShells: [...document.querySelectorAll('#editorApp .canvas-shell')].map(describe),
        workspaceSwitcher: describe(document.querySelector('#workspaceSwitcher')),
        button: describe(button),
        parentChain: chain,
      };
    });
    throw new Error('Frame diagnostics control is hidden after opening the project: ' + JSON.stringify(diagnostics) + '; ' + error.message);
  }
  await metricsToggle.click();
  await page.waitForFunction(() => Boolean(
    document.querySelector('#svgstudioWorkerLifecycleDiagnostics .svgstudio-worker-lifecycle-actions button') &&
    document.querySelector('#svgstudioStabilityRegression .svgstudio-stability-actions button')
  ), { timeout: 10000 });

  await page.locator('#svgstudioWorkerLifecycleDiagnostics .svgstudio-worker-lifecycle-actions button').first().click();
  await page.waitForFunction(() => {
    const state = window.SVGStudioWorkerLifecycleDiagnostics?.getState?.();
    return Boolean(state?.hasReport && !state.running);
  }, { timeout: 20000 });

  const workerReport = await page.evaluate(() => {
    const report = window.SVGStudioWorkerLifecycleDiagnostics.getState().report;
    return {
      overall: report.overall,
      tests: report.tests,
      uiRows: document.querySelectorAll('#svgstudioWorkerLifecycleDiagnostics .svgstudio-worker-lifecycle-result').length,
      badge: document.querySelector('#svgstudioWorkerLifecycleDiagnostics .svgstudio-worker-lifecycle-badge')?.textContent || '',
      productionPendingBefore: report.production?.geometryBefore?.pending ?? null,
      productionPendingAfter: report.production?.geometryAfter?.pending ?? null,
      privacy: report.privacy,
    };
  });
  assert.notEqual(workerReport.overall, 'failed', 'The Worker lifecycle diagnostic UI must not report a failed run');
  const requiredWorkerTests = [
    'Worker往復通信',
    '並列要求・キュー上限',
    '遅延応答処理',
    'Worker異常検知・終了処理',
    'Worker再生成',
    '応答タイムアウト・破棄',
    '終了時の保留要求解放',
    '反復生成・終了',
    '本番Pen Geometry Worker復旧ポリシー',
    '本番Worker読み取り確認',
  ];
  for (const name of requiredWorkerTests) {
    const test = workerReport.tests.find(item => item.name === name);
    assert.ok(test, 'The Worker diagnostic UI must report ' + name);
    assert.equal(test.state, 'pass', name + ' must pass');
  }
  assert.equal(workerReport.uiRows, workerReport.tests.length, 'Every diagnostic result must be rendered in the actual UI');
  assert.equal(workerReport.productionPendingAfter, 0, 'The read-only production Worker diagnostic must leave no pending geometry request');
  assert.equal(workerReport.privacy.rawPointerCoordinatesStored, false);
  assert.equal(workerReport.privacy.artworkContentExported, false);
  assert.equal(workerReport.privacy.automaticNetworkUpload, false);

  const normalParity = await page.evaluate(async () => {
    window.__svgstudioE2E.fault = 'normal';
    return await window.SVGStudioPenEngine.runGeometryWorkerSelfTest();
  });
  assert.equal(normalParity.ok, true, 'The production Worker must return valid geometry for the fixed parity fixture');
  assert.equal(normalParity.usedWorker, true, 'The parity fixture must use the production Geometry Worker');
  assert.equal(normalParity.mainThreadParity, true, 'Worker output must exactly match synchronous fallback output for the same sample points and style');

  const stateBeforeFallback = await page.evaluate(() => window.SVGStudioPenGeometryWorker.getState());
  const fallbackParity = await page.evaluate(async () => {
    window.__svgstudioE2E.fault = 'error';
    return await window.SVGStudioPenEngine.runGeometryWorkerSelfTest();
  });
  assert.equal(fallbackParity.ok, true, 'The same fixed sample and style must remain valid when the Worker fails');
  assert.equal(fallbackParity.usedWorker, false, 'Injected Worker error must route the fixture through synchronous fallback');
  assert.equal(fallbackParity.mainThreadParity, true, 'Fallback path validity must be retained for the exact same sample points and style');
  assert.ok(fallbackParity.state.workerErrors > stateBeforeFallback.workerErrors, 'The production Geometry Worker error must be recorded');
  assert.equal(fallbackParity.state.pending, 0, 'Fallback must settle every production Geometry Worker request');

  await page.evaluate(() => { window.__svgstudioE2E.fault = 'normal'; });
  await page.waitForTimeout(380);
  const recoveredParity = await page.evaluate(async () => await window.SVGStudioPenEngine.runGeometryWorkerSelfTest());
  assert.equal(recoveredParity.ok, true, 'Recovered Worker geometry must remain valid');
  assert.equal(recoveredParity.usedWorker, true, 'A fresh production Geometry Worker must be used after fallback');
  assert.equal(recoveredParity.mainThreadParity, true, 'Recovered Worker output must exactly match fallback output');
  assert.ok(recoveredParity.state.workerRestarts > fallbackParity.state.workerRestarts, 'The failed production Worker generation must be replaced');

  const stabilityButton = page.locator('#svgstudioStabilityRegression .svgstudio-stability-actions button').first();
  await stabilityButton.click();
  await page.waitForFunction(() => {
    const state = window.SVGStudioStabilityRegressionSuite?.getState?.();
    return Boolean(state?.hasReport && !state.running);
  }, { timeout: 30000 });
  const stabilityReport = await page.evaluate(() => {
    const report = window.SVGStudioStabilityRegressionSuite.getState().report;
    return {
      overall: report.overall,
      durationMs: report.durationMs,
      tests: report.tests,
      uiRows: document.querySelectorAll('#svgstudioStabilityRegression .svgstudio-stability-result').length,
      status: document.querySelector('#svgstudioStabilityRegression .svgstudio-stability-status')?.textContent || '',
    };
  });
  assert.notEqual(stabilityReport.overall, 'failed', 'The actual stability regression UI must complete without failure');
  const parityTest = stabilityReport.tests.find(item => item.name === 'Pen Geometry Worker 反復処理');
  assert.ok(parityTest, 'The stability UI must expose its production Worker geometry parity run');
  assert.equal(parityTest.state, 'pass', 'All repeated Worker/fallback geometry comparisons must pass');
  assert.match(parityTest.detail, /18回の形状生成・同期フォールバック照合に成功/);
  assert.match(parityTest.detail, /Worker実行 18回/);
  assert.match(parityTest.detail, /保留0/);
  const restoredTest = stabilityReport.tests.find(item => item.name === '作品・履歴の最終整合性');
  assert.equal(restoredTest?.state, 'pass', 'The diagnostic suite must restore the blank project and history exactly');
  assert.equal(stabilityReport.uiRows, stabilityReport.tests.length, 'Every stability regression result must be rendered in the actual UI');

  const finalDocument = await page.evaluate(() => ({
    pathCount: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
    pending: window.SVGStudioPenGeometryWorker.getState().pending,
    historyAligned: window.SVGStudioDocumentEngine.getState().historyAligned,
  }));
  assert.equal(finalDocument.pathCount, 0, 'Diagnostic UI runs must not leave a synthetic drawing in the current project');
  assert.equal(finalDocument.pending, 0, 'Diagnostic UI runs must leave no pending production Worker request');
  assert.equal(finalDocument.historyAligned, true, 'The diagnostic suite must leave history aligned');

  return {
    scenario: 'diagnostic-ui-and-geometry-parity',
    workerDiagnosticTests: workerReport.tests.length,
    workerDiagnosticOverall: workerReport.overall,
    workerDiagnosticUiRows: workerReport.uiRows,
    fixedFixtureWorkerParity: normalParity.mainThreadParity,
    fixedFixtureFallbackAfterInjectedError: fallbackParity.ok && !fallbackParity.usedWorker,
    recoveredWorkerParity: recoveredParity.mainThreadParity,
    stabilityRegressionTests: stabilityReport.tests.length,
    workerParityRepeats: 18,
    stabilityRegressionOverall: stabilityReport.overall,
    projectRestored: restoredTest.state === 'pass',
    diagnosticPathsLeftBehind: finalDocument.pathCount,
  };
}

async function verifyZoomViewportLayout(page) {
  const report = await page.evaluate(async () => {
    const board = document.getElementById('artboard');
    const svg = board?.querySelector(':scope > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist)');
    const viewport = window.SVGStudioCanvasViewport;
    if (!board || !svg || !viewport?.zoomTo) throw new Error('The 2D vector viewport is unavailable.');
    const baseWidth = Number(board.dataset.svgstudioZoomBaseWidth);
    const baseHeight = Number(board.dataset.svgstudioZoomBaseHeight);
    if (!(baseWidth > 0 && baseHeight > 0)) throw new Error('The base artboard dimensions were not registered.');
    const originalViewBox = svg.getAttribute('viewBox');
    const rows = [];
    for (const zoom of [100, 200, 400, 800]) {
      viewport.zoomTo(zoom, null, null, false);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = board.getBoundingClientRect();
      const style = getComputedStyle(board);
      const matrix = style.transform === 'none' ? new DOMMatrix() : new DOMMatrix(style.transform);
      const svgRect = svg.getBoundingClientRect();
      rows.push({
        zoom,
        width: rect.width,
        height: rect.height,
        cssWidth: Number.parseFloat(style.width),
        cssHeight: Number.parseFloat(style.height),
        svgWidth: svgRect.width,
        svgHeight: svgRect.height,
        transformA: matrix.a,
        transformB: matrix.b,
        transformC: matrix.c,
        transformD: matrix.d,
        transformE: matrix.e,
        transformF: matrix.f,
        viewBox: svg.getAttribute('viewBox'),
      });
    }
    viewport.setPan(0, 0, false);
    viewport.zoomTo(100, null, null, false);
    return {
      baseWidth,
      baseHeight,
      dpr: Number(window.devicePixelRatio) || 1,
      originalViewBox,
      rows,
    };
  });

  const baseline = report.rows.find(row => row.zoom === 100);
  assert.ok(baseline && baseline.svgWidth > 0 && baseline.svgHeight > 0,
    'The baseline SVG viewport must have a measurable layout size.');
  for (const row of report.rows) {
    const scale = row.zoom / 100;
    assert.ok(Math.abs(row.cssWidth - report.baseWidth * scale) <= 1.1,
      'The artboard layout width must track the requested zoom instead of being compositor-scaled: ' + JSON.stringify(row));
    assert.ok(Math.abs(row.cssHeight - report.baseHeight * scale) <= 1.1,
      'The artboard layout height must track the requested zoom instead of being compositor-scaled: ' + JSON.stringify(row));
    assert.ok(Math.abs(row.transformA - 1) < 1e-6 && Math.abs(row.transformD - 1) < 1e-6 &&
      Math.abs(row.transformB) < 1e-6 && Math.abs(row.transformC) < 1e-6,
      'The 2D artboard transform must contain translation only; vector scale belongs to layout: ' + JSON.stringify(row));
    assert.equal(row.viewBox, report.originalViewBox,
      'Zoom must not rewrite SVG viewBox coordinates.');
    const fixedInsetWidth = baseline.width - baseline.svgWidth;
    const fixedInsetHeight = baseline.height - baseline.svgHeight;
    assert.ok(Math.abs(row.width - row.svgWidth - fixedInsetWidth) <= .25 &&
      Math.abs(row.height - row.svgHeight - fixedInsetHeight) <= .25,
      'The inner SVG viewport must fill the artboard content box while preserving its fixed border inset: ' + JSON.stringify({ baseline, row, fixedInsetWidth, fixedInsetHeight }));
    assert.ok(Math.abs((row.svgWidth + fixedInsetWidth) / (baseline.svgWidth + fixedInsetWidth) - scale) < .005 &&
      Math.abs((row.svgHeight + fixedInsetHeight) / (baseline.svgHeight + fixedInsetHeight) - scale) < .005,
      'The inner SVG viewport plus its fixed border inset must scale proportionally: ' + JSON.stringify({ baseline, row, fixedInsetWidth, fixedInsetHeight }));
  }
  assert.ok([1, 2, 3].includes(Math.round(report.dpr)) && report.dpr > 0,
    'The browser must expose a positive devicePixelRatio.');
  return {
    scenario: 'vector-zoom-layout-stability',
    dpr: report.dpr,
    testedZooms: report.rows.map(row => row.zoom),
    baseSize: [Number(report.baseWidth.toFixed(2)), Number(report.baseHeight.toFixed(2))],
    scaleTransformRemoved: true,
    viewBoxPreserved: true,
  };
}

async function verifyPenSettingsResetUi(page) {
  await page.locator('#tools2d [data-tool="鉛筆"]').click();
  await page.waitForFunction(() => window.SVGStudioDocumentEngine?.getState?.().tool === '鉛筆', { timeout: 5000 });
  await page.locator('#svgstudioToolOptions [data-pen-settings-trigger]').click();
  const dialog = page.locator('#svgstudioPenSettingsPanel');
  await dialog.waitFor({ state: 'visible', timeout: 5000 });

  const initial = await page.evaluate(() => ({
    style: JSON.parse(localStorage.getItem('svgStudio.vectorPen.v2') || '{}'),
    presets: JSON.parse(localStorage.getItem('svgStudio.penPresets.v1') || '[]'),
    input: JSON.parse(localStorage.getItem('svgStudio.penInputBridge.v1') || '{}'),
  }));
  assert.equal(initial.style.color, '#123456');
  assert.equal(initial.style.width, 31);
  assert.equal(initial.style.activeBrushPresetId, 'e2e-custom-tilt-nib');
  assert.equal(initial.presets.length, 3);
  assert.equal(initial.input.mode, 'external-bridge');

  await dialog.locator('[data-pen-action="reset-defaults"]').click();
  const draft = await page.evaluate(() => {
    const panel = document.querySelector('#svgstudioPenSettingsPanel');
    const basic = panel.querySelector('[data-pen-settings-section="basic"]');
    const pressure = panel.querySelector('[data-pen-settings-section="pressure"]');
    return {
      color: basic.querySelector('input[type="color"]')?.value,
      width: basic.querySelector('input[type="range"]')?.value,
      preset: basic.querySelector('select')?.value,
      pressureCurve: pressure.querySelector('input[type="range"]')?.value,
      persistedStyle: JSON.parse(localStorage.getItem('svgStudio.vectorPen.v2') || '{}'),
      presetIds: JSON.parse(localStorage.getItem('svgStudio.penPresets.v1') || '[]').map(item => item.id),
      input: JSON.parse(localStorage.getItem('svgStudio.penInputBridge.v1') || '{}'),
    };
  });
  assert.equal(draft.color, '#4f78c8', 'Reset must restore the default pen color');
  assert.equal(draft.width, '10', 'Reset must restore the default pen width');
  assert.equal(draft.preset, 'builtin:gpen', 'Reset must select the initial G-pen profile');
  assert.equal(draft.pressureCurve, '0.9', 'Reset must restore the initial pressure curve');
  assert.equal(draft.persistedStyle.width, 31, 'Reset inside the dialog must remain an uncommitted draft');
  assert.equal(draft.persistedStyle.activeBrushPresetId, 'e2e-custom-tilt-nib');
  assert.deepEqual(draft.presetIds, initial.presets.map(item => item.id), 'Saved custom presets must remain intact');
  assert.equal(draft.input.mode, 'external-bridge', 'External stylus configuration must remain intact');

  await dialog.locator('.pen-settings-cancel').click();
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  const cancelled = await page.evaluate(() => JSON.parse(localStorage.getItem('svgStudio.vectorPen.v2') || '{}'));
  assert.equal(cancelled.color, '#123456', 'Cancel must restore the style that was active before opening');
  assert.equal(cancelled.width, 31, 'Cancel must restore the original width');
  assert.equal(cancelled.activeBrushPresetId, 'e2e-custom-tilt-nib', 'Cancel must restore the selected custom preset');

  await page.locator('#svgstudioToolOptions [data-pen-settings-trigger]').click();
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  await dialog.locator('[data-pen-action="reset-defaults"]').click();
  await dialog.locator('.pen-settings-save').click();
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  const saved = await page.evaluate(() => ({
    style: JSON.parse(localStorage.getItem('svgStudio.vectorPen.v2') || '{}'),
    presetIds: JSON.parse(localStorage.getItem('svgStudio.penPresets.v1') || '[]').map(item => item.id),
    input: JSON.parse(localStorage.getItem('svgStudio.penInputBridge.v1') || '{}'),
  }));
  assert.equal(saved.style.color, '#4f78c8');
  assert.equal(saved.style.width, 10);
  assert.equal(saved.style.smoothing, .32);
  assert.equal(saved.style.symmetryX, false);
  assert.equal(saved.style.symmetryY, false);
  assert.equal(saved.style.radial, 1);
  assert.equal(saved.style.eraserSize, 28);
  assert.equal(saved.style.activeBrushPresetId, '');
  assert.deepEqual(saved.presetIds, initial.presets.map(item => item.id), 'Saving reset settings must not delete saved custom presets');
  assert.equal(saved.input.mode, 'external-bridge', 'Saving reset pen style must not reset external input configuration');

  return {
    scenario: 'custom-pen-reset-defaults',
    draftReset: true,
    cancelRestoresOriginal: true,
    savePersistsDefaults: true,
    customPresetsPreserved: saved.presetIds.length,
    externalInputPreserved: true,
  };
}

async function runEngine(config, origin, scenarios) {
  const browser = await config.engine.launch({ headless: true, ...config.launchOptions });
  const results = [];
  try {
    for (const mode of scenarios) {
      const context = await browser.newContext({
        viewport: config.viewport || { width: 1280, height: 900 },
        deviceScaleFactor: config.deviceScaleFactor || 1,
        hasTouch: Boolean(config.hasTouch),
      });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-' + config.name.replace(/\W+/g, '-') + '-' + mode);
        const result = await drawThroughUi(page, mode);
        assert.deepEqual(pageErrors, [], 'The application must not raise uncaught page errors');
        results.push({ engine: config.name, ...result });
        if (config.name === 'Chromium' && ['error', 'messageerror', 'timeout', 'postMessage'].includes(mode)) {
          const recovery = await drawRecoveryStroke(page, mode);
          results.push({ engine: config.name, ...recovery });
        }
        if (config.name === 'Chromium' && mode === 'normal') {
          const projectId = await page.evaluate(() => window.SVGStudioProjectBridge.getCurrentProjectId());
          const switching = await verifySaveWaitsForFinalizationAndProjectSwitch(page, projectId);
          results.push({ engine: config.name, scenario: 'save-wait-and-project-switch', ...switching });
        }
      } finally {
        await context.close();
      }
    }
    {
      const context = await browser.newContext({
        viewport: config.viewport || { width: 1280, height: 900 },
        deviceScaleFactor: config.deviceScaleFactor || 1,
        hasTouch: Boolean(config.hasTouch),
      });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-' + config.name.replace(/\\W+/g, '-') + '-zoom-layout');
        const zoom = await verifyZoomViewportLayout(page);
        assert.deepEqual(pageErrors, [], 'The zoomed vector artboard must not raise uncaught page errors');
        results.push({ engine: config.name, ...zoom });
      } finally {
        await context.close();
      }
    }
    if (config.name === 'Chromium') {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        deviceScaleFactor: 3,
      });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-Chromium-DPR3-zoom-layout');
        const zoom = await verifyZoomViewportLayout(page);
        assert.deepEqual(pageErrors, [], 'The DPR 3 zoomed vector artboard must not raise uncaught page errors');
        results.push({ engine: 'Chromium DPR 3', ...zoom });
      } finally {
        await context.close();
      }
    }
    if (config.name === 'Chromium') {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-Chromium-freeze-resume');
        await drawThroughUi(page, 'normal');
        const lifecycle = await verifyFreezeResumeRecovery(page);
        results.push({ engine: config.name, scenario: 'freeze-resume-worker-recovery', ...lifecycle });
      } finally {
        await context.close();
      }
    }
    {
      const context = await browser.newContext({
        viewport: config.viewport || { width: 1280, height: 900 },
        deviceScaleFactor: config.deviceScaleFactor || 1,
        hasTouch: Boolean(config.hasTouch),
      });
      try {
        const initialStyle = {
          color: '#123456', width: 31, smoothing: .11, stabilization: .15,
          pressureSmoothing: .3, tiltSmoothing: .4, preset: 'calligraphy',
          pressureCurve: 1.45, pressureSensitivity: .72, speedSensitivity: .65,
          speedCurve: 1.6, taperStart: .8, taperEnd: .7,
          taperStartLength: .3, taperEndLength: .4, opacity: .7,
          nibAngle: 77, useTilt: true, tiltAffectsAngle: false,
          tiltAffectsWidth: false, tiltSensitivity: .9,
          symmetryX: true, symmetryY: true, radial: 4, eraserSize: 42,
          activeBrushPresetId: 'e2e-custom-tilt-nib',
        };
        const externalInput = {
          mode: 'external-bridge',
          sonarPen: { enabled: false, sourceId: 'sonarpen-audio', pressureMin: 0, pressureMax: 1, pressureCurve: 1, deadZone: .015, invert: false, sampleMaxAgeMs: 140 },
          tilt: { enabled: true, source: 'external-bridge', sourceId: 'e2e-stylus', prefer: 'tiltXY-only', mapping: 'angle-and-width', sensitivity: .45 },
        };
        await context.addInitScript(testInitScript() + `\nlocalStorage.setItem('svgStudio.vectorPen.v2', JSON.stringify(${JSON.stringify(initialStyle)}));\nlocalStorage.setItem('svgStudio.penInputBridge.v1', JSON.stringify(${JSON.stringify(externalInput)}));`);
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-' + config.name.replace(/\\W+/g, '-') + '-pen-reset');
        const reset = await verifyPenSettingsResetUi(page);
        assert.deepEqual(pageErrors, [], 'Custom pen reset UI must not raise uncaught page errors');
        results.push({ engine: config.name, ...reset });
      } finally {
        await context.close();
      }
    }
    if (config.name === 'Chromium') {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-Chromium-pointer-cancel-recovery');
        const cancellation = await verifyFreehandCancellationUi(page);
        assert.deepEqual(pageErrors, [], 'Pointer cancellation and recovery must not raise uncaught page errors');
        results.push({ engine: config.name, ...cancellation });
      } finally {
        await context.close();
      }
    }
    if (config.name === 'Chromium') {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        await context.addInitScript(testInitScript());
        await context.addInitScript("localStorage.setItem('svgStudio.vectorPen.v2', JSON.stringify({symmetryX:true,symmetryY:false,radial:1}));");
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-Chromium-symmetry-stroke');
        const symmetry = await verifySymmetryCommitUi(page);
        assert.deepEqual(pageErrors, [], 'The actual symmetry UI flow must not raise uncaught page errors');
        results.push({ engine: config.name, ...symmetry });
      } finally {
        await context.close();
      }
    }
    if (config.name === 'Chromium') {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-Chromium-vector-eraser');
        const eraser = await verifyVectorEraserSplitUi(page);
        assert.deepEqual(pageErrors, [], 'The actual vector eraser UI flow must not raise uncaught page errors');
        results.push({ engine: config.name, ...eraser });
      } finally {
        await context.close();
      }
    }
    if (config.name === 'Chromium') {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-Chromium-diagnostic-ui');
        const diagnostic = await verifyDiagnosticUiAndGeometryParity(page);
        assert.deepEqual(pageErrors, [], 'The diagnostic and parity UI flows must not raise uncaught page errors');
        results.push({ engine: config.name, ...diagnostic });
      } finally {
        await context.close();
      }
    }
    {
      const context = await browser.newContext({
        viewport: config.viewport || { width: 1280, height: 900 },
        deviceScaleFactor: config.deviceScaleFactor || 1,
        hasTouch: Boolean(config.hasTouch),
      });
      try {
        await context.addInitScript(testInitScript());
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await waitForApplication(page, origin);
        await createBlankProject(page, 'E2E-' + config.name.replace(/\\W+/g, '-') + '-all-presets');
        const presetParity = await verifyAllPresetGeometryParity(page, { exerciseFailure: config.name === 'Chromium' });
        assert.deepEqual(pageErrors, [], 'The all-preset geometry parity audit must not raise uncaught page errors');
        results.push({ engine: config.name, ...presetParity });
      } finally {
        await context.close();
      }
    }

  } finally {
    await browser.close();
  }
  return results;
}

async function main() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const results = [];
    results.push(...await runEngine({
      name: 'Chromium',
      engine: chromium,
      launchOptions: { args: ['--no-sandbox'] },
    }, origin, ['normal', 'error', 'messageerror', 'timeout', 'postMessage']));

    results.push(...await runEngine({
      name: 'WebKit tablet viewport',
      engine: webkit,
      launchOptions: {},
      viewport: { width: 1024, height: 1366 },
      deviceScaleFactor: 2,
      hasTouch: true,
    }, origin, ['normal']));

    console.log(JSON.stringify({
      ok: true,
      suite: 'svgstudio-freehand-editor-ui-e2e',
      scenarios: results.length,
      results,
      note: 'Uses actual editor UI controls for project creation, freehand input, left-right symmetry commit, vector eraser splitting, Undo/Redo, Worker lifecycle diagnostics and stability regression; compares preview, synchronous fallback and Worker path strings across all seven built-in presets, three seeded custom presets and three deterministic point fixtures in Chromium and WebKit. It also runs the production OffscreenCanvas preview worker source with the real streaming compressor and compares full-resolution 320x180 RGBA buffers against raw-point SVG raster output for seven fixtures per preset (straight, curve, arc, micro-vibration, pressure/tilt peaks, mirror-X and four-way radial symmetry) representing 1s, 5s and 15s nominal durations, including visible-pixel RGB error and symmetric chamfer contour distance. Chromium also verifies all presets through an injected Worker failure and after Worker recreation. Error/lifecycle events are dispatched by the test, not naturally emitted by the browser; it is not Apple Pencil input or physical iPad Safari validation.',
    }));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

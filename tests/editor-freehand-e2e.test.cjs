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
    '          window.__svgstudioE2E.geometryMessages += 1;',
    '          const mode = window.__svgstudioE2E.fault;',
    "          if (mode === 'postMessage') throw new Error('E2E injected geometry postMessage exception');",
    '          if (mode === "error") {',
    "            this.onerror?.({ message: 'E2E injected geometry Worker error', preventDefault() {} });",
    '            return;',
    '          }',
    "          if (mode === 'messageerror') { this.onmessageerror?.({ data: null }); return; }",
    "          if (mode === 'timeout') return;",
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
    "  const shorten = window.__svgstudioE2E.fault === 'timeout' && Number(delay) === 12000;",
    '  return nativeSetTimeout(callback, shorten ? 90 : delay, ...args);',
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
    return {
      state: engine.getState(),
      geometry,
      preview,
      pathCount: document.querySelectorAll('#artboard > svg:not(.svgstudio-selection-overlay):not(.svgstudio-canvas-assist) path[data-svgstudio-pen-engine="unified"]').length,
      sampleCount,
      pathDataLength: node?.getAttribute('d')?.length || 0,
      geometryMessages: window.__svgstudioE2E.geometryMessages,
      terminatedWorkers: window.__svgstudioE2E.workers.filter(worker => worker.__e2eTerminated).length,
    };
  });

  assert.ok(result.pathCount >= 1, 'A freehand SVG path must be committed through the UI');
  assert.ok(result.sampleCount >= 4, 'Final SVG metadata must retain accepted raw input samples');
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
    acceptedRawSamples: result.sampleCount,
    finalPathLength: result.pathDataLength,
    undoRedo: 'passed',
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
      note: 'Uses the actual project creation modal, pen toolbar, browser-generated mouse PointerEvents, production Geometry Worker, SVG commit and Undo/Redo controls. It is not Apple Pencil input or physical iPad Safari validation.',
    }));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

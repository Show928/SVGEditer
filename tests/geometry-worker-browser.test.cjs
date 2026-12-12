'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, webkit } = require('playwright');

const html = fs.readFileSync('index.html', 'utf8');

function extractFunction(name) {
  const marker = 'function ' + name + '(';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, 'Missing production function: ' + name);

  let depth = 0, quote = null, escaped = false;
  let lineComment = false, blockComment = false;
  let parenDepth = 0, closeParen = -1;

  for (let i = start + marker.length - 1; i < html.length; i += 1) {
    const ch = html[i], next = html[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { quote = ch; continue; }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')' && --parenDepth === 0) { closeParen = i; break; }
  }
  assert.notEqual(closeParen, -1, 'Unclosed production function parameters: ' + name);
  let bodyStart = closeParen + 1;
  while (/\s/.test(html[bodyStart] || '')) bodyStart += 1;
  assert.equal(html[bodyStart], '{', 'Missing production function body: ' + name);

  depth = 0; quote = null; escaped = false;
  lineComment = false; blockComment = false;
  for (let i = bodyStart; i < html.length; i += 1) {
    const ch = html[i], next = html[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('Unclosed production function body: ' + name);
}

function extractSingleLineDeclaration(keyword, name) {
  const marker = keyword + ' ' + name + '=';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, 'Missing production declaration: ' + name);
  const end = html.indexOf('\n', start);
  assert.notEqual(end, -1, 'Expected single-line declaration: ' + name);
  return html.slice(start, end).trim().replace(new RegExp('^' + keyword + '\\s+'), 'const ');
}

const helpers = [
  extractSingleLineDeclaration('const', 'clampNumber'),
  extractSingleLineDeclaration('const', 'fmtPath'),
  extractSingleLineDeclaration('const', 'DEFAULT_PEN_STYLE'),
  extractSingleLineDeclaration('let', 'penStyle'),
  extractFunction('smoothFreehandPoints'),
  extractFunction('pencilPathData'),
  extractFunction('smoothOutlineEdgeCommands'),
  extractFunction('brushOutlineData'),
].join('\n');

const productionFunctions = [
  'penGeometryRetryDelay',
  'penGeometryWorkerAllowed',
  'settlePenGeometryRequests',
  'terminatePenGeometryWorker',
  'ensurePenGeometryWorker',
  'buildPenGeometryInWorker',
  'buildPenGeometryFallback',
].map(extractFunction).join('\n');

const browserHarness = [
  "'use strict';",
  helpers,
  "const penPerformanceProfiler={begin:()=>0,end:()=>{},increment:()=>{}};",
  "let penGeometryWorker=null,penGeometryWorkerUrl='',penGeometryWorkerFailed=false,penGeometryRequestId=0;",
  "const penGeometryPending=new Map();",
  "const PEN_GEOMETRY_RETRY_DELAYS=Object.freeze([350,900,2200,5200,12000]);",
  "const penGeometryLifecycle={paused:false,suspended:false,lastEvent:'test',resumeCount:0};",
  "let penGeometryFailureStreak=0,penGeometryRetryAt=0,penGeometryGeneration=0;",
  "const penGeometryStats={jobs:0,workerJobs:0,fallbackJobs:0,workerErrors:0,lastWorkerMs:0,lastError:'',lastLifecycleReason:'',workerRestarts:0,hiddenFallbackJobs:0,lifecyclePauses:0,lateMessages:0};",
  productionFunctions,
  String.raw`
const NativeWorker=window.Worker;
let nextWorkerMode='normal';
const workerInstances=[];
window.Worker=class FaultInjectableWorker extends NativeWorker {
  constructor(url) {
    const mode=nextWorkerMode;
    nextWorkerMode='normal';
    if(mode==='constructor')throw new Error('injected Worker constructor failure');
    super(url);
    this.__testMode=mode;
    const nativePost=this.postMessage.bind(this);
    this.postMessage=(message,transfer)=>{
      if(mode==='silent')return;
      if(mode==='postMessage')throw new Error('injected postMessage failure');
      return nativePost(message,transfer);
    };
    const nativeTerminate=this.terminate.bind(this);
    this.terminate=()=>{this.__testTerminated=true;return nativeTerminate();};
    workerInstances.push(this);
  }
};
const nativeSetTimeout=window.setTimeout.bind(window);
window.setTimeout=(callback,delay,...args)=>nativeSetTimeout(callback,delay===12000?45:delay,...args);

window.__geometryWorkerBrowserHarness={
  async run(mode='normal') {
    nextWorkerMode=mode;
    const pointSets=[[
      {x:10,y:10,pressure:.42,speed:.2,tiltAngle:0,tiltAmount:0,hasTilt:false},
      {x:17,y:22,pressure:.61,speed:.3,tiltAngle:0,tiltAmount:0,hasTilt:false},
      {x:31,y:15,pressure:.88,speed:.1,tiltAngle:0,tiltAmount:0,hasTilt:false}
    ]];
    const draft={kind:'brush',style:{
      width:8,smoothing:.2,stabilization:.1,preset:'gpen',nibAngle:45,
      useTilt:false,tiltAffectsAngle:true,tiltAffectsWidth:true,tiltSensitivity:.72,
      pressureCurve:1,pressureSensitivity:1,speedSensitivity:.18,speedCurve:1,
      taperStart:0,taperEnd:0,taperStartLength:.14,taperEndLength:.22
    }};
    const pendingPromise=buildPenGeometryInWorker(pointSets,draft);
    const worker=penGeometryWorker||workerInstances[workerInstances.length-1]||null;
    if(mode==='error'&&worker)worker.dispatchEvent(new ErrorEvent('error',{message:'synthetic browser error event',cancelable:true}));
    if(mode==='messageerror'&&worker&&typeof worker.onmessageerror==='function')worker.onmessageerror(new MessageEvent('messageerror',{data:null}));
    const workerPaths=await pendingPromise;
    const usedFallback=!Array.isArray(workerPaths);
    const finalPaths=usedFallback?buildPenGeometryFallback(pointSets,draft):workerPaths;
    const referencePaths=buildPenGeometryFallback(pointSets,draft);
    const state={
      pending:penGeometryPending.size,
      workerJobs:penGeometryStats.workerJobs,
      fallbackJobs:penGeometryStats.fallbackJobs,
      workerErrors:penGeometryStats.workerErrors,
      failed:penGeometryWorkerFailed,
      generation:penGeometryGeneration,
      workerTerminated:Boolean(worker&&worker.__testTerminated),
      pathCount:finalPaths.length
    };
    if(penGeometryWorker)terminatePenGeometryWorker('browser test cleanup',{retryable:false});
    return {mode,workerPaths,finalPaths,referencePaths,usedFallback,state,rawPointCount:pointSets[0].length};
  },
  pauseAndRun:async()=>{
    penGeometryLifecycle.paused=true;
    const points=[[{x:1,y:2},{x:3,y:4},{x:5,y:7}]];
    const draft={kind:'brush',style:{width:4,smoothing:.2,preset:'gpen'}};
    const result=await buildPenGeometryInWorker(points,draft);
    const fallback=buildPenGeometryFallback(points,draft);
    return {workerResult:result,fallback,workerCount:workerInstances.length,hiddenFallbackJobs:penGeometryStats.hiddenFallbackJobs,pending:penGeometryPending.size};
  }
};
`,
].join('\n');

function makePageHtml() {
  return '<!doctype html><html><head><meta charset="utf-8"></head><body><script>' +
    browserHarness.replace(/<\/script/gi, '<\\/script>') +
    '</script></body></html>';
}

async function main() {
  const results = [];
  const engines = [
    { name: 'Chromium', engine: chromium, launchOptions: { args: ['--no-sandbox'] }, pageOptions: {} },
    {
      name: 'WebKit tablet viewport',
      engine: webkit,
      launchOptions: {},
      pageOptions: { viewport: { width: 1024, height: 1366 }, deviceScaleFactor: 2, hasTouch: true },
    },
  ];

  for (const config of engines) {
    const browser = await config.engine.launch({ headless: true, ...config.launchOptions });
    try {
      for (const mode of ['normal', 'error', 'messageerror', 'silent', 'postMessage', 'constructor']) {
        const page = await browser.newPage(config.pageOptions);
        try {
          await page.setContent(makePageHtml());
          let result = await page.evaluate(mode => window.__geometryWorkerBrowserHarness.run(mode), mode);
          let startupRecovery = null;
          if (mode === 'normal' && result.usedFallback) {
            // A browser may fail to boot a newly-created Blob Worker transiently. Exercise the
            // production retry backoff once before treating the browser as Worker-incompatible.
            await page.waitForTimeout(500);
            startupRecovery = await page.evaluate(() => window.__geometryWorkerBrowserHarness.run('normal'));
            if (!startupRecovery.usedFallback) result = startupRecovery;
          }
          assert.equal(result.state.pending, 0, config.name + ' ' + mode + ': pending requests must be cleared');
          assert.equal(result.finalPaths.length, 1, config.name + ' ' + mode + ': exactly one final path must be available');
          assert.ok(result.finalPaths[0].startsWith('M '), config.name + ' ' + mode + ': final path must be a valid SVG path');
          assert.deepEqual(result.finalPaths, result.referencePaths, config.name + ' ' + mode + ': Worker and synchronous fallback geometry must match');
          assert.equal(result.rawPointCount, 3, config.name + ' ' + mode + ': source point count must remain unchanged');
          if (mode === 'normal') {
            assert.equal(result.usedFallback, false,
              config.name + ': real Worker must return its geometry (startup retry: ' +
              JSON.stringify(startupRecovery ? { usedFallback: startupRecovery.usedFallback, state: startupRecovery.state } : null) + ')');
            assert.ok(result.state.workerJobs >= 1, config.name + ': real Worker response must be recorded');
          } else {
            assert.equal(result.usedFallback, true, config.name + ' ' + mode + ': failure must use synchronous fallback');
            assert.ok(result.state.fallbackJobs >= 1, config.name + ' ' + mode + ': fallback must be counted');
            if (['error', 'messageerror', 'silent', 'postMessage'].includes(mode)) {
              assert.equal(result.state.failed, true, config.name + ' ' + mode + ': Worker failure must enter retry backoff');
              assert.equal(result.state.workerTerminated, true, config.name + ' ' + mode + ': faulty Worker must be terminated');
            }
          }
          results.push({
            engine: config.name,
            mode,
            usedFallback: result.usedFallback,
            workerJobs: result.state.workerJobs,
            fallbackJobs: result.state.fallbackJobs,
            workerErrors: result.state.workerErrors,
            startupRetryUsed: Boolean(startupRecovery),
            startupRetryRecovered: startupRecovery ? !startupRecovery.usedFallback : false,
          });
        } finally {
          await page.close();
        }
      }

      const lifecyclePage = await browser.newPage(config.pageOptions);
      try {
        await lifecyclePage.setContent(makePageHtml());
        const result = await lifecyclePage.evaluate(() => window.__geometryWorkerBrowserHarness.pauseAndRun());
        assert.equal(result.workerResult, null, config.name + ': paused lifecycle must bypass Worker');
        assert.equal(result.workerCount, 0, config.name + ': paused lifecycle must not create a Worker');
        assert.equal(result.hiddenFallbackJobs, 1, config.name + ': paused lifecycle must take hidden fallback');
        assert.equal(result.pending, 0, config.name + ': paused lifecycle must not leave pending requests');
        assert.equal(result.fallback.length, 1, config.name + ': paused lifecycle fallback must return geometry');
        results.push({
          engine: config.name,
          mode: 'paused-lifecycle',
          workerCount: result.workerCount,
          hiddenFallbackJobs: result.hiddenFallbackJobs,
        });
      } finally {
        await lifecyclePage.close();
      }
    } finally {
      await browser.close();
    }
  }

  console.log(JSON.stringify({
    ok: true,
    suite: 'production-geometry-worker-cross-browser',
    browsers: ['Chromium', 'WebKit'],
    scenarios: results.length,
    results,
    note: 'Uses real browser Workers and compares their paths with synchronous fallback. error and messageerror are injected as synthetic handler events. WebKit runs with an iPad-sized viewport and touch enabled; this is not physical iPad Safari validation.',
  }));
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

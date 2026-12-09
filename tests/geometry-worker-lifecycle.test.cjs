'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');

function extractFunction(name) {
  const marker = 'function ' + name + '(';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, 'Missing production function: ' + name);

  function scan(startAt, stopAtCloseParen) {
    let depth = 0;
    let quote = null;
    let escaped = false;
    let lineComment = false;
    let blockComment = false;
    for (let i = startAt; i < html.length; i += 1) {
      const ch = html[i], next = html[i + 1];
      if (lineComment) {
        if (ch === '\n') lineComment = false;
        continue;
      }
      if (blockComment) {
        if (ch === '*' && next === '/') { blockComment = false; i += 1; }
        continue;
      }
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
      if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
      if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { quote = ch; continue; }
      if (stopAtCloseParen) {
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          depth -= 1;
          if (depth === 0) return i;
        }
      } else {
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) return i + 1;
        }
      }
    }
    return -1;
  }

  const openParen = start + marker.length - 1;
  const closeParen = scan(openParen, true);
  assert.notEqual(closeParen, -1, 'Unclosed parameters: ' + name);
  let bodyStart = closeParen + 1;
  while (/\s/.test(html[bodyStart] || '')) bodyStart += 1;
  assert.equal(html[bodyStart], '{', 'Missing body: ' + name);
  const bodyEnd = scan(bodyStart, false);
  assert.notEqual(bodyEnd, -1, 'Unclosed body: ' + name);
  return html.slice(start, bodyEnd);
}

const productionHelpers = [
  'smoothOutlineEdgeCommands',
].map(extractFunction).join('\n');

const productionFunctions = [
  'penGeometryRetryDelay',
  'penGeometryWorkerAllowed',
  'settlePenGeometryRequests',
  'terminatePenGeometryWorker',
  'ensurePenGeometryWorker',
  'buildPenGeometryInWorker',
  'buildPenGeometryFallback',
].map(extractFunction).join('\n');

function createHarness(options = {}) {
  let now = 1000;
  let nextTimerId = 1;
  let nextUrlId = 1;
  let nextProfileId = 1;
  const timers = new Map();
  const workers = [];
  const revokedUrls = [];
  const profileEnds = [];
  const fallbackInputs = [];
  const controls = {
    constructorError: options.constructorError || null,
    postMessageError: options.postMessageError || null,
  };

  class FakeBlob {
    constructor(parts, blobOptions) {
      this.parts = parts;
      this.type = blobOptions && blobOptions.type;
    }
  }

  class FakeWorker {
    constructor(url) {
      if (controls.constructorError) {
        const error = controls.constructorError;
        controls.constructorError = null;
        throw error;
      }
      this.url = url;
      this.terminated = false;
      this.lastMessage = null;
      this.onmessage = null;
      this.onerror = null;
      this.onmessageerror = null;
      workers.push(this);
    }
    postMessage(message) {
      if (controls.postMessageError) {
        const error = controls.postMessageError;
        controls.postMessageError = null;
        throw error;
      }
      this.lastMessage = message;
    }
    terminate() {
      this.terminated = true;
    }
  }

  const context = {
    module: { exports: {} },
    document: { visibilityState: 'visible' },
    window: {},
    Worker: options.workerAvailable === false ? undefined : FakeWorker,
    Blob: FakeBlob,
    URL: {
      createObjectURL() { return 'blob:geometry-' + nextUrlId++; },
      revokeObjectURL(url) { revokedUrls.push(url); },
    },
    performance: { now: () => now },
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    penPerformanceProfiler: {
      begin() { return nextProfileId++; },
      end(token, detail) { profileEnds.push({ token, detail }); },
      increment() {},
    },
    clampNumber(value) { return Number(value) || 0; },
    fmtPath(value) { return String(value); },
    smoothFreehandPoints(points) { return points; },
    pencilPathData() { return 'M 0 0'; },
    brushOutlineData(points) {
      fallbackInputs.push(points);
      return 'M 0 0';
    },
  };

  const declarations = [
    "let penGeometryWorker=null,penGeometryWorkerUrl='',penGeometryWorkerFailed=false,penGeometryRequestId=0;",
    "const penGeometryPending=new Map();",
    "const PEN_GEOMETRY_RETRY_DELAYS=Object.freeze([350,900,2200,5200,12000]);",
    "const penGeometryLifecycle={paused:document.visibilityState==='hidden',suspended:false,lastEvent:'startup',resumeCount:0};",
    "let penGeometryFailureStreak=0,penGeometryRetryAt=0,penGeometryGeneration=0;",
    "const penGeometryStats={jobs:0,workerJobs:0,fallbackJobs:0,workerErrors:0,lastWorkerMs:0,lastError:'',lastLifecycleReason:'',workerRestarts:0,hiddenFallbackJobs:0,lifecyclePauses:0,lateMessages:0};",
    productionHelpers,
    productionFunctions,
    "function snapshot(){return {worker:penGeometryWorker,failed:penGeometryWorkerFailed,pending:penGeometryPending.size,failureStreak:penGeometryFailureStreak,retryAt:penGeometryRetryAt,generation:penGeometryGeneration,stats:{...penGeometryStats},pendingIds:[...penGeometryPending.keys()]};}",
    "function setLifecycle(paused,suspended){penGeometryLifecycle.paused=paused;penGeometryLifecycle.suspended=suspended;}",
    "module.exports={penGeometryRetryDelay,penGeometryWorkerAllowed,ensurePenGeometryWorker,buildPenGeometryInWorker,buildPenGeometryFallback,snapshot,setLifecycle};",
  ].join('\n');

  vm.runInNewContext(declarations, context, { filename: 'production-geometry-worker-harness.js' });

  return {
    api: context.module.exports,
    workers,
    timers,
    revokedUrls,
    profileEnds,
    fallbackInputs,
    setNow(value) { now = value; },
    getNow() { return now; },
    fireTimer(id) {
      const timer = timers.get(id);
      assert.ok(timer, 'expected timer to be pending');
      timers.delete(id);
      now += timer.delay;
      timer.fn();
    },
    fireNextTimer() {
      const first = timers.entries().next().value;
      assert.ok(first, 'expected a timer to be pending');
      this.fireTimer(first[0]);
    },
    controls,
  };
}

async function run() {
  let assertions = 0;
  const check = (condition, message) => { assert.ok(condition, message); assertions += 1; };

  const delayHarness = createHarness();
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map(delayHarness.api.penGeometryRetryDelay),
    [350, 900, 2200, 5200, 12000, 12000],
  );
  assertions += 1;

  // Normal production message path: resolve once, clear the request timeout.
  {
    const h = createHarness();
    const points = [{ x: 1, y: 2, pressure: 0.5 }, { x: 3, y: 4, pressure: 0.7 }];
    const promise = h.api.buildPenGeometryInWorker([points], { kind: 'brush', style: { width: 8 } });
    const worker = h.workers[0];
    check(Boolean(worker), 'production factory must create a Worker');
    check(h.api.snapshot().pending === 1, 'request must be registered before postMessage');
    check(h.timers.size === 1, 'request timeout must be registered');
    const requestId = worker.lastMessage.id;
    worker.onmessage({ data: { id: requestId, paths: ['M 0 0'] } });
    assert.deepEqual(await promise, ['M 0 0']);
    assertions += 1;
    check(h.api.snapshot().pending === 0, 'successful reply must remove pending request');
    check(h.timers.size === 0, 'successful reply must clear timeout');
    check(h.api.snapshot().stats.workerJobs === 1, 'successful reply must increment worker job count');
    check(h.profileEnds.filter(entry => entry.detail && entry.detail.outcome === 'completed').length === 1,
      'successful reply must end its round-trip profiler span once');
  }

  // Worker error must terminate the generation and resolve pending geometry to fallback.
  {
    const h = createHarness();
    const promise = h.api.buildPenGeometryInWorker([[{ x: 10, y: 20 }]], { kind: 'brush', style: { width: 5 } });
    const worker = h.workers[0];
    const oldHandler = worker.onmessage;
    worker.onerror({ message: 'simulated worker error', preventDefault() {} });
    assert.equal(await promise, null);
    assertions += 1;
    const state = h.api.snapshot();
    check(worker.terminated, 'error must terminate the faulty Worker');
    check(state.pending === 0 && h.timers.size === 0, 'error must settle pending work and clear timers');
    check(state.failed && state.failureStreak === 1, 'error must enter retry backoff');
    check(state.stats.lastError === 'simulated worker error', 'error reason must be retained');
    check(h.revokedUrls.length === 1, 'terminated Worker Blob URL must be revoked');
    check(h.api.ensurePenGeometryWorker() === null, 'retry must be blocked during backoff');
    h.setNow(state.retryAt);
    const replacement = h.api.ensurePenGeometryWorker();
    check(Boolean(replacement) && replacement !== worker, 'Worker must be recreated when backoff expires');
    check(h.api.snapshot().stats.workerRestarts === 1, 'successful retry must count a Worker restart');
    oldHandler({ data: { id: worker.lastMessage.id, paths: ['M 99 99'] } });
    check(h.api.snapshot().pending === 0, 'a retired generation message must not mutate current pending state');
  }

  // Browser messageerror event must take the same production termination/fallback path.
  {
    const h = createHarness();
    const promise = h.api.buildPenGeometryInWorker([[{ x: 2, y: 3 }]], { kind: 'brush', style: { width: 4 } });
    const worker = h.workers[0];
    worker.onmessageerror({ data: null });
    assert.equal(await promise, null);
    assertions += 1;
    check(worker.terminated, 'messageerror must terminate the Worker');
    check(h.api.snapshot().pending === 0, 'messageerror must settle all pending requests');
    check(h.api.snapshot().failed, 'messageerror must enable bounded retry');
    check(h.timers.size === 0, 'messageerror must clear every pending timer');
    check(h.api.snapshot().stats.workerErrors === 1, 'messageerror must increment production error metrics');
  }

  // A request that never responds must timeout, settle, and permit a later retry.
  {
    const h = createHarness();
    const promise = h.api.buildPenGeometryInWorker([[{ x: 5, y: 6 }]], { kind: 'brush', style: { width: 3 } });
    const worker = h.workers[0];
    const timeout = [...h.timers.entries()][0];
    check(timeout[1].delay === 12000, 'production geometry request timeout must remain 12 seconds');
    h.fireTimer(timeout[0]);
    assert.equal(await promise, null);
    assertions += 1;
    check(worker.terminated, 'timeout must terminate the unresponsive Worker');
    check(h.api.snapshot().pending === 0 && h.timers.size === 0, 'timeout must settle and clear pending work');
    check(h.api.snapshot().stats.workerErrors === 1, 'timeout must increment worker error metrics');
    check(h.api.snapshot().failed, 'timeout must enter retry backoff');
  }

  // Synchronous postMessage failure and invalid/error payloads must all use fallback.
  {
    const h = createHarness({ postMessageError: new Error('postMessage failed') });
    const promise = h.api.buildPenGeometryInWorker([[{ x: 7, y: 8 }]], { kind: 'brush', style: { width: 2 } });
    assert.equal(await promise, null);
    assertions += 1;
    check(h.workers[0].terminated, 'postMessage exception must terminate the Worker');
    check(h.api.snapshot().pending === 0 && h.timers.size === 0, 'postMessage exception must clear pending request');

    const invalid = createHarness();
    const invalidPromise = invalid.api.buildPenGeometryInWorker([[{ x: 1, y: 1 }]], { kind: 'brush', style: { width: 2 } });
    invalid.workers[0].onmessage({ data: { id: invalid.workers[0].lastMessage.id, paths: ['invalid'] } });
    assert.equal(await invalidPromise, null);
    assertions += 1;
    check(invalid.workers[0].terminated, 'invalid path payload must terminate the Worker');
    check(invalid.api.snapshot().stats.workerErrors === 1, 'invalid path payload must be recorded as an error');

    const workerError = createHarness();
    const workerErrorPromise = workerError.api.buildPenGeometryInWorker([[{ x: 9, y: 9 }]], { kind: 'brush', style: { width: 2 } });
    workerError.workers[0].onmessage({ data: { id: workerError.workers[0].lastMessage.id, error: 'geometry calculation failed' } });
    assert.equal(await workerErrorPromise, null);
    assertions += 1;
    check(workerError.workers[0].terminated, 'Worker-reported geometry error must terminate the Worker');
  }

  // Unsupported/paused lifecycle states must bypass Worker and preserve the full fallback point set.
  {
    const unavailable = createHarness({ workerAvailable: false });
    const points = [{ x: 0, y: 0 }, { x: 10, y: 4 }, { x: 20, y: 9 }];
    assert.equal(await unavailable.api.buildPenGeometryInWorker([points], { kind: 'brush', style: { width: 4 } }), null);
    assertions += 1;
    check(unavailable.api.snapshot().stats.fallbackJobs === 1, 'unsupported Worker must count a fallback job');
    const path = unavailable.api.buildPenGeometryFallback([points], { kind: 'brush', style: { width: 4, smoothing: 0.2 } });
    assert.equal(Array.from(path).join('|'), 'M 0 0');
    assertions += 1;
    check(unavailable.fallbackInputs.length === 1, 'fallback geometry function must run');
    check(unavailable.fallbackInputs[0] === points, 'fallback must receive the original uncompressed point array');
    check(unavailable.fallbackInputs[0].length === 3, 'fallback must preserve every supplied raw point');

    const paused = createHarness();
    paused.api.setLifecycle(true, false);
    assert.equal(await paused.api.buildPenGeometryInWorker([points], { kind: 'brush', style: { width: 4 } }), null);
    assertions += 1;
    check(paused.workers.length === 0, 'paused lifecycle must not create a Worker');
    check(paused.api.snapshot().stats.hiddenFallbackJobs === 1, 'paused lifecycle must count hidden fallback');
    paused.api.setLifecycle(false, true);
    assert.equal(paused.api.ensurePenGeometryWorker(), null);
    assertions += 1;
    check(paused.workers.length === 0, 'suspended lifecycle must block Worker creation');
    paused.api.setLifecycle(false, false);
    check(Boolean(paused.api.ensurePenGeometryWorker()), 'resumed lifecycle must permit Worker creation');
  }

  // Constructor failure must revoke its URL, enter retry handling, and leave no pending request.
  {
    const h = createHarness({ constructorError: new Error('Worker constructor failed') });
    assert.equal(h.api.ensurePenGeometryWorker(), null);
    assertions += 1;
    check(h.api.snapshot().failed, 'constructor failure must enter retry backoff');
    check(h.revokedUrls.length === 1, 'constructor failure must revoke the allocated Blob URL');
    check(h.api.snapshot().pending === 0, 'constructor failure must not leak pending requests');
  }

  console.log(JSON.stringify({
    ok: true,
    suite: 'production-geometry-worker-lifecycle',
    assertions,
    scenarios: 8,
    note: 'Production Worker handlers are exercised with a deterministic Worker/timer harness; this is not a real-browser or iPad test.',
  }));
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const match = html.match(/<script id="svgstudio-v289-pen-logger">([\s\S]*?)<\/script>/);
assert.ok(match, 'production pen logger script must exist');

function createHarness() {
  let clock = 0;
  const documentListeners = new Map();
  const windowListeners = new Map();
  const document = {
    addEventListener(type, handler) {
      documentListeners.set(type, handler);
    },
    querySelector() {
      return null;
    },
    visibilityState: 'visible',
    documentElement: { dataset: {} },
  };
  const window = {
    addEventListener(type, handler) {
      windowListeners.set(type, handler);
    },
  };
  const context = {
    document,
    window,
    performance: {
      now() {
        clock += 1;
        return clock;
      },
    },
  };
  vm.runInNewContext(match[1], context, { timeout: 1000 });
  const api = window.SVGStudioPenLogger;
  assert.ok(api, 'production pen logger API must initialize');
  return {
    api,
    dispatch(type, event) {
      const handler = documentListeners.get(type);
      assert.equal(typeof handler, 'function', 'missing document handler: ' + type);
      handler(event);
    },
  };
}

function pointerEvent(timeStamp, coalesced = []) {
  return {
    pointerId: 7,
    pointerType: 'pen',
    timeStamp,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    button: 0,
    buttons: 1,
    target: {
      closest(selector) {
        return selector === '#artboard' ? {} : null;
      },
    },
    getCoalescedEvents() {
      return coalesced;
    },
  };
}

function sample(timeStamp) {
  return { timeStamp, pressure: 0.5, tiltX: 0, tiltY: 0 };
}

function start(harness, downTime) {
  assert.equal(harness.api.start(), true);
  harness.dispatch('pointerdown', pointerEvent(downTime));
}

function finish(harness, upTime) {
  harness.dispatch('pointerup', pointerEvent(upTime));
  const payload = JSON.parse(harness.api.serializeLog());
  return payload.entries.find(entry => entry.kind === 'stroke');
}

let assertions = 0;

// Basic definitions: sampleCount includes down/move/up accepted samples;
// sampleRate is processing throughput, and valid adjacent intervals reconcile.
{
  const harness = createHarness();
  start(harness, 100);
  harness.dispatch('pointermove', pointerEvent(102, [sample(101), sample(102)]));
  const stroke = finish(harness, 103);

  assert.equal(stroke.eventCount, 3);
  assert.equal(stroke.sampleCount, 4);
  assert.equal(stroke.coalescedSampleCount, 1);
  assert.equal(stroke.reportedCoalescedSampleCount, 1);
  assert.equal(stroke.sampleRateBasis, 'accepted-samples-per-handler-duration');
  assert.equal(stroke.sampleThroughputHz, stroke.sampleRate);
  assert.equal(stroke.sampleRate, Number((stroke.sampleCount / (stroke.durationMs / 1000)).toFixed(2)));
  assert.equal(stroke.sampleTiming.eventTimestampSamples, 4);
  assert.equal(stroke.sampleTiming.performanceFallbackSamples, 0);
  assert.equal(stroke.sampleTiming.eventTimestampRangeMs, 3);
  assert.equal(stroke.sampleTiming.expectedIntervals, 3);
  assert.equal(stroke.sampleTiming.measuredIntervals, 3);
  assert.equal(stroke.sampleTiming.excludedIntervals, 0);
  assert.equal(stroke.interSampleGapMs.count, 3);
  assertions += 14;
}

// Negative timestamp deltas and deltas >= 10,000 ms are counted as exclusions.
{
  const harness = createHarness();
  start(harness, 100);
  harness.dispatch('pointermove', pointerEvent(10200, [sample(99), sample(10200)]));
  const stroke = finish(harness, 10201);

  assert.equal(stroke.sampleCount, 4);
  assert.equal(stroke.sampleTiming.expectedIntervals, 3);
  assert.equal(stroke.sampleTiming.measuredIntervals, 1);
  assert.equal(stroke.sampleTiming.excludedNegativeIntervals, 1);
  assert.equal(stroke.sampleTiming.excludedLongIntervals, 1);
  assert.equal(stroke.sampleTiming.excludedClockSourceTransitions, 0);
  assert.equal(stroke.sampleTiming.excludedIntervals, 2);
  assert.equal(stroke.interSampleGapMs.count, 1);
  assertions += 8;
}

// Do not mix Event.timeStamp and performance.now intervals.
{
  const harness = createHarness();
  start(harness, 10);
  harness.dispatch('pointermove', pointerEvent(NaN, [sample(NaN)]));
  const stroke = finish(harness, 12);

  assert.equal(stroke.sampleTiming.eventTimestampSamples, 2);
  assert.equal(stroke.sampleTiming.performanceFallbackSamples, 1);
  assert.equal(stroke.sampleTiming.excludedClockSourceTransitions, 2);
  assert.equal(stroke.sampleTiming.expectedIntervals, 2);
  assert.equal(stroke.sampleTiming.measuredIntervals, 0);
  assert.equal(stroke.sampleTiming.excludedIntervals, 2);
  assert.equal(stroke.interSampleGapMs, undefined);
  assertions += 7;
}

// The per-event cap retains the latest 512 samples and reports truncation separately.
{
  const harness = createHarness();
  start(harness, 0);
  const coalesced = Array.from({ length: 520 }, (_, index) => sample(index + 1));
  harness.dispatch('pointermove', pointerEvent(520, coalesced));
  const stroke = finish(harness, 521);

  assert.equal(stroke.sampleCount, 514);
  assert.equal(stroke.coalescedSampleCount, 511);
  assert.equal(stroke.truncatedSampleCount, 8);
  assert.equal(stroke.reportedCoalescedSampleCount, 519);
  assert.equal(stroke.sampleTiming.truncatedSampleCount, 8);
  assert.equal(stroke.sampleTiming.expectedIntervals, 513);
  assert.equal(stroke.sampleTiming.measuredIntervals, 513);
  assert.equal(stroke.sampleTiming.excludedIntervals, 0);
  assertions += 8;
}

console.log(JSON.stringify({
  ok: true,
  suite: 'pen-logger-sampling-diagnostics',
  assertions,
  scenarios: 4,
  note: 'Deterministic unit harness; it verifies metric semantics, not hardware sampling frequency or iPad input.',
}));

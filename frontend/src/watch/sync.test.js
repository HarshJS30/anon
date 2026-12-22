import test from 'node:test';
import assert from 'node:assert/strict';
import { bestClockOffset, driftCorrection, expectedPosition, formatTime, momentBars } from './sync.js';
import { parseYouTubeId } from './youtube.js';

const source = { kind: 'library', id: 'sintel' };

test('expected position extrapolates playing state from the server clock', () => {
    assert.equal(expectedPosition(null, 5000), 0);
    assert.equal(expectedPosition({ source: null, paused: false, position: 9, updatedAt: 0 }, 5000), 0);
    assert.equal(expectedPosition({ source, paused: true, position: 12, updatedAt: 1000 }, 9000), 12);
    assert.equal(expectedPosition({ source, paused: false, position: 12, updatedAt: 1000 }, 3500), 14.5);
});

test('drift correction nudges rate for small drift and seeks for large drift', () => {
    assert.deepEqual(driftCorrection(0.05, { canAdjustRate: true }), { type: 'rate', rate: 1 });
    assert.deepEqual(driftCorrection(0.4, { canAdjustRate: true }), { type: 'rate', rate: 0.9 });
    assert.deepEqual(driftCorrection(-0.1 - 0.2, { canAdjustRate: true }), { type: 'rate', rate: 1.1 });
    assert.deepEqual(driftCorrection(-0.16, { canAdjustRate: true }), { type: 'rate', rate: 1.08 });
    assert.deepEqual(driftCorrection(3, { canAdjustRate: true }), { type: 'seek' });
    assert.deepEqual(driftCorrection(0.8, { canAdjustRate: false }), { type: 'rate', rate: 1 });
    assert.deepEqual(driftCorrection(1.2, { canAdjustRate: false }), { type: 'seek' });
});

test('clock offset uses the lowest round-trip sample', () => {
    const result = bestClockOffset([
        { sentAt: 1000, receivedAt: 1300, serverNow: 6200 },
        { sentAt: 2000, receivedAt: 2040, serverNow: 7020 },
        { sentAt: 3000, receivedAt: 3100, serverNow: null },
    ]);
    assert.deepEqual(result, { offset: 5000, roundTrip: 40 });
    assert.equal(bestClockOffset([]), null);
});

test('time formatting handles minutes, hours and invalid input', () => {
    assert.equal(formatTime(0), '0:00');
    assert.equal(formatTime(75.9), '1:15');
    assert.equal(formatTime(3725), '1:02:05');
    assert.equal(formatTime(Number.NaN), '0:00');
});

test('moment bars are positioned on the timeline and flag the peak', () => {
    const bars = momentBars({ 0: 2, 3: 8, 40: 5, nope: 3 }, 5, 100);
    assert.deepEqual(bars.map((bar) => bar.bucket), [0, 3]);
    assert.equal(bars[1].left, 15);
    assert.equal(bars[1].isPeak, true);
    assert.equal(bars[0].intensity, 0.25);
    assert.deepEqual(momentBars({ 1: 1 }, 5, 0), []);
});

test('YouTube links resolve to a video id and other hosts are rejected', () => {
    assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=30'), 'aqz-KE-bpKQ');
    assert.equal(parseYouTubeId('youtu.be/aqz-KE-bpKQ?si=abc'), 'aqz-KE-bpKQ');
    assert.equal(parseYouTubeId('https://youtube.com/shorts/aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
    assert.equal(parseYouTubeId('aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
    assert.equal(parseYouTubeId('https://evil.example/watch?v=aqz-KE-bpKQ'), null);
    assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=short'), null);
    assert.equal(parseYouTubeId(''), null);
});

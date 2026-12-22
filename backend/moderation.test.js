const test = require('node:test');
const assert = require('node:assert/strict');
const { maskPii, moderateMessage } = require('./moderation');

test('PII rules mask Aadhaar, PAN, Indian phone, email, and card-like values', () => {
  const input = 'Aadhaar 1234 5678 9012; PAN ABCDE1234F; phone +91 9876543210; email user@example.com; card 4111 1111 1111 1111';
  const result = maskPii(input);
  assert.equal(result.text.includes('1234 5678 9012'), false);
  assert.equal(result.text.includes('ABCDE1234F'), false);
  assert.equal(result.text.includes('9876543210'), false);
  assert.equal(result.text.includes('user@example.com'), false);
  assert.equal(result.text.includes('4111 1111 1111 1111'), false);
  assert.deepEqual(new Set(result.matched), new Set(['card', 'aadhaar', 'pan', 'email', 'indian_phone']));
});

test('toxicity service receives only PII-masked message text', async () => {
  let sentBody;
  const result = await moderateMessage('Email me at person@example.com', {
    toxicityUrl: 'http://classifier.test/classify',
    fetchImpl: async (_url, options) => {
      sentBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ is_toxic: false, score: 0.1 }) };
    },
  });
  assert.equal(sentBody.text.includes('person@example.com'), false);
  assert.equal(result.allowed, true);
  assert.equal(result.text.includes('[REDACTED]'), true);
});

test('toxicity blocks are distinct from generic classifier failures', async () => {
  const blocked = await moderateMessage('attack them', {
    toxicityUrl: 'http://classifier.test/classify',
    fetchImpl: async () => ({ ok: true, json: async () => ({ is_toxic: true, score: 0.99 }) }),
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'toxicity');

  let failures = 0;
  const open = await moderateMessage('safe text', {
    toxicityUrl: 'http://classifier.test/classify',
    failurePolicy: 'fail_open',
    fetchImpl: async () => { throw new Error('network error'); },
    onClassifierFailure: () => { failures += 1; },
  });
  const closed = await moderateMessage('safe text', {
    toxicityUrl: 'http://classifier.test/classify',
    failurePolicy: 'fail_closed',
    fetchImpl: async () => { throw new Error('network error'); },
    onClassifierFailure: () => { failures += 1; },
  });
  assert.equal(open.allowed, true);
  assert.equal(closed.allowed, false);
  assert.equal(closed.reason, 'classifier_unavailable');
  assert.equal(failures, 2);
});

test('classifier requests are aborted at the configured short timeout', async () => {
  let aborted = false;
  const keepEventLoopAlive = setTimeout(() => {}, 50);
  const result = await moderateMessage('safe text', {
    toxicityUrl: 'http://classifier.test/classify',
    timeoutMs: 10,
    fetchImpl: async (_url, { signal }) => new Promise((resolve, reject) => {
      const fail = () => {
        aborted = true;
        reject(signal.reason);
      };
      if (signal.aborted) fail();
      else signal.addEventListener('abort', fail, { once: true });
    }),
  });
  clearTimeout(keepEventLoopAlive);
  assert.equal(aborted, true);
  assert.equal(result.allowed, true);
});

test('circuit breaker skips a failing classifier, then probes it again after the cooldown', async () => {
  const { createBreaker, moderateMessage } = require('./moderation');
  let clock = 0;
  const breaker = createBreaker({ threshold: 3, cooldownMs: 1000, now: () => clock });
  let calls = 0;
  let healthy = false;
  const fetchImpl = async () => {
    calls += 1;
    if (!healthy) throw new Error('down');
    return { ok: true, json: async () => ({ is_toxic: false, score: 0.1 }) };
  };
  let opened = 0;
  const options = { toxicityUrl: 'http://classifier.test', fetchImpl, breaker, onBreakerOpen: () => { opened += 1; } };

  for (let index = 0; index < 3; index += 1) await moderateMessage('hi', options);
  assert.equal(calls, 3);
  assert.equal(opened, 1);

  const skipped = await moderateMessage('hi', options);
  assert.equal(calls, 3, 'open breaker must not call the classifier');
  assert.equal(skipped.allowed, true, 'fail_open policy still applies while open');

  clock = 1500;
  healthy = true;
  const probe = await moderateMessage('hi', options);
  assert.equal(calls, 4, 'half-open breaker sends one trial request');
  assert.equal(probe.score, 0.1);
  assert.equal(breaker.open, false);
});

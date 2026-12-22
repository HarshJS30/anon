const PII_PATTERNS = [
  ['card', /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g],
  ['indian_phone', /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g],
  ['aadhaar', /(?<!\d)(?:\d[ -]?){11}\d(?!\d)/g],
  ['pan', /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi],
  ['email', /\b[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+\b/gi],
];

// Circuit breaker: when the classifier keeps failing (usually overload), stop
// calling it for a cooldown and apply the failure policy immediately, instead
// of making every message wait for a timeout and churning connections.
function createBreaker({ threshold = 5, cooldownMs = 5000, now = Date.now } = {}) {
  let failures = 0;
  let openUntil = 0;
  let probing = false;
  return {
    canRequest() {
      if (failures < threshold) return true;
      if (now() < openUntil || probing) return false;
      probing = true; // half-open: let a single trial request through
      return true;
    },
    success() { failures = 0; probing = false; },
    failure() {
      failures += 1;
      probing = false;
      const opened = failures === threshold || (failures > threshold && now() >= openUntil);
      if (failures >= threshold) openUntil = now() + cooldownMs;
      return opened;
    },
    get open() { return failures >= threshold; },
    reset() { failures = 0; openUntil = 0; probing = false; },
  };
}

const classifierBreaker = createBreaker();

function maskPii(text) {
  let maskedText = text;
  const matched = [];
  for (const [kind, pattern] of PII_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(maskedText)) {
      matched.push(kind);
      pattern.lastIndex = 0;
      maskedText = maskedText.replace(pattern, '[REDACTED]');
    }
    pattern.lastIndex = 0;
  }
  return { text: maskedText, matched };
}

async function moderateMessage(text, options = {}) {
  const {
    toxicityUrl = process.env.TOXICITY_URL,
    timeoutMs = Number(process.env.TOXICITY_TIMEOUT_MS) || 400,
    failurePolicy = process.env.TOXICITY_FAILURE_POLICY === 'fail_closed' ? 'fail_closed' : 'fail_open',
    fetchImpl = fetch,
    onClassifierFailure = () => {},
    onBreakerOpen = () => {},
    breaker = classifierBreaker,
  } = options;
  const sanitized = maskPii(text);
  if (process.env.TOXICITY_DISABLED === 'true' && !options.toxicityUrl) {
    return { allowed: true, text: sanitized.text, piiTypes: sanitized.matched, reason: null, score: null };
  }
  const skipped = !toxicityUrl || !breaker.canRequest();
  try {
    if (skipped) throw new Error('Classifier skipped');
    const response = await fetchImpl(toxicityUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: sanitized.text }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error('Classifier returned an unsuccessful status');
    const result = await response.json();
    if (typeof result.is_toxic !== 'boolean' || !Number.isFinite(result.score)) {
      throw new Error('Classifier returned an invalid result');
    }
    breaker.success();
    return {
      allowed: !result.is_toxic,
      text: sanitized.text,
      piiTypes: sanitized.matched,
      reason: result.is_toxic ? 'toxicity' : null,
      score: result.score,
    };
  } catch {
    if (!skipped) {
      onClassifierFailure();
      if (breaker.failure()) onBreakerOpen();
    }
    return {
      allowed: failurePolicy !== 'fail_closed',
      text: sanitized.text,
      piiTypes: sanitized.matched,
      reason: failurePolicy === 'fail_closed' ? 'classifier_unavailable' : null,
      score: null,
    };
  }
}

module.exports = { createBreaker, maskPii, moderateMessage };

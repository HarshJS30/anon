const PII_PATTERNS = [
  ['card', /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g],
  ['indian_phone', /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g],
  ['aadhaar', /(?<!\d)(?:\d[ -]?){11}\d(?!\d)/g],
  ['pan', /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi],
  ['email', /\b[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+\b/gi],
];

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
  } = options;
  const sanitized = maskPii(text);
  try {
    if (!toxicityUrl) throw new Error('Classifier URL is not configured');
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
    return {
      allowed: !result.is_toxic,
      text: sanitized.text,
      piiTypes: sanitized.matched,
      reason: result.is_toxic ? 'toxicity' : null,
      score: result.score,
    };
  } catch {
    onClassifierFailure();
    return {
      allowed: failurePolicy !== 'fail_closed',
      text: sanitized.text,
      piiTypes: sanitized.matched,
      reason: failurePolicy === 'fail_closed' ? 'classifier_unavailable' : null,
      score: null,
    };
  }
}

module.exports = { maskPii, moderateMessage };

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  classifyAndExtractResume,
  ResumeAiProcessingError,
} = require('../lib/services/aiResume.js');

test('classifies provider HTTP failures without logging response content', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('private provider response details', { status: 401 });

  try {
    await assert.rejects(
      classifyAndExtractResume('Synthetic resume content.', 'server-test-key'),
      (error) => {
        assert.ok(error instanceof ResumeAiProcessingError);
        assert.equal(error.code, 'openrouter_http_401');
        assert.equal(error.message.includes('private provider response details'), false);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('classifies provider network failures with a safe code', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('private network failure details');
  };

  try {
    await assert.rejects(
      classifyAndExtractResume('Synthetic resume content.', 'server-test-key'),
      (error) => {
        assert.ok(error instanceof ResumeAiProcessingError);
        assert.equal(error.code, 'openrouter_network_error');
        assert.equal(error.message.includes('private network failure details'), false);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('bounds provider requests and classifies timeouts without exposing details', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  let timeoutMs;
  AbortSignal.timeout = (milliseconds) => {
    timeoutMs = milliseconds;
    return originalTimeout(milliseconds);
  };
  globalThis.fetch = async (_url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    const error = new Error('private timeout details');
    error.name = 'TimeoutError';
    throw error;
  };

  try {
    await assert.rejects(
      classifyAndExtractResume('Synthetic resume content.', 'server-test-key'),
      (error) => {
        assert.ok(error instanceof ResumeAiProcessingError);
        assert.equal(error.code, 'openrouter_timeout');
        assert.equal(error.message.includes('private timeout details'), false);
        assert.equal(timeoutMs, 90_000);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }
});

test('classifies a response-body read timeout as a provider timeout', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  const controller = new AbortController();
  AbortSignal.timeout = () => controller.signal;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => {
      controller.abort();
      throw new Error('private timeout details');
    },
  });

  try {
    await assert.rejects(
      classifyAndExtractResume('Synthetic resume content.', 'server-test-key'),
      (error) => {
        assert.ok(error instanceof ResumeAiProcessingError);
        assert.equal(error.code, 'openrouter_timeout');
        assert.equal(error.message.includes('private timeout details'), false);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }
});

test('reports only a safe category when the response body cannot be read', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => {
      throw new TypeError('private body read details');
    },
  });

  try {
    await assert.rejects(
      classifyAndExtractResume('Synthetic resume content.', 'server-test-key'),
      (error) => {
        assert.ok(error instanceof ResumeAiProcessingError);
        assert.equal(error.code, 'openrouter_body_read_failed');
        assert.deepEqual(error.details, {
          providerStatus: 200,
          providerContentType: 'application/json',
          providerReadError: 'type_error',
        });
        assert.equal(error.message.includes('private body read details'), false);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reports only safe metadata for malformed provider JSON', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('private provider response details', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

  try {
    await assert.rejects(
      classifyAndExtractResume('Synthetic resume content.', 'server-test-key'),
      (error) => {
        assert.ok(error instanceof ResumeAiProcessingError);
        assert.equal(error.code, 'openrouter_invalid_json');
        assert.deepEqual(error.details, {
          providerStatus: 200,
          providerContentType: 'text/html',
          responseBytes: Buffer.byteLength('private provider response details'),
        });
        assert.equal(error.message.includes('private provider response details'), false);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

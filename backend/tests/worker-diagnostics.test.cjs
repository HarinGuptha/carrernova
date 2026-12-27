const assert = require('node:assert/strict');
const test = require('node:test');
const {
  QueuePollingError,
  queuePollingRetryDelay,
} = require('../lib/worker/workerDiagnostics.js');

test('queue polling errors expose safe database diagnostics only', () => {
  const error = new QueuePollingError('Queue claim failed.', {
    code: 'PGRST202',
    status: 404,
    name: 'PostgrestError',
    message: 'Details that must not be logged',
  });

  assert.deepEqual(error.safeDetails, {
    databaseErrorCode: 'PGRST202',
    httpStatus: 404,
    errorName: 'PostgrestError',
  });
  assert.equal(JSON.stringify(error.safeDetails).includes('Details that must not be logged'), false);
});

test('queue polling failures back off and cap retry delay', () => {
  assert.equal(queuePollingRetryDelay(3000, 1), 3000);
  assert.equal(queuePollingRetryDelay(3000, 3), 12000);
  assert.equal(queuePollingRetryDelay(3000, 20), 60000);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { loadEnv } from '../../backend/src/config/env.js';
import { createLogger, sanitizeLogValue } from '../../backend/src/utils/logger.js';
import { createApp } from '../../backend/src/app.js';
import { validate } from '../../backend/src/middleware/validate.js';
import { healthQuerySchema } from '../../backend/src/modules/health/health.schema.js';
import { createDatabaseManager, mapReadyState } from '../../backend/src/database/connections.js';

const silentLogger = Object.freeze({
  debug() {},
  info() {},
  warn() {},
  error() {}
});

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`
      });
    });
  });
}

test('loadEnv validates required MongoDB URIs and applies defaults', () => {
  const config = loadEnv({
    MONGODB_OPERATIONAL_URI: 'mongodb://127.0.0.1:27017/tholan_operational',
    MONGODB_ANALYTICAL_URI: 'mongodb://127.0.0.1:27017/janaswara_analytical'
  });

  assert.equal(config.NODE_ENV, 'development');
  assert.equal(config.PORT, 5000);
  assert.equal(config.CORS_ORIGIN, 'http://localhost:3000');

  assert.throws(
    () => loadEnv({ MONGODB_OPERATIONAL_URI: 'http://invalid', MONGODB_ANALYTICAL_URI: '' }),
    /Invalid environment configuration/
  );
});

test('sanitizeLogValue redacts credentials and secret keys', () => {
  const sanitized = sanitizeLogValue({
    uri: 'mongodb://user:pass@localhost:27017/db',
    nested: 'Connecting to mongodb+srv://alice:supersecret@cluster.example/db'
  });

  assert.equal(sanitized.uri, '[REDACTED]');
  assert.equal(
    sanitized.nested,
    'Connecting to mongodb+srv://***:***@cluster.example/db'
  );
});

test('validate middleware rejects invalid query inputs with 400 ValidationError', () => {
  const middleware = validate({
    query: healthQuerySchema
  });

  let capturedError = null;
  middleware(
    { body: {}, query: { extra: true }, params: {} },
    {},
    (err) => {
      capturedError = err;
    }
  );

  assert.ok(capturedError);
  assert.equal(capturedError.statusCode, 400);
  assert.equal(capturedError.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(capturedError.details));
  assert.ok(capturedError.details.length >= 1);
});

test('GET /api/v1/health returns 200 when both DBs are connected and exposes no secrets', async () => {
  const app = createApp({
    config: {
      NODE_ENV: 'test',
      CORS_ORIGIN: 'http://localhost:3000',
      RATE_LIMIT_WINDOW_MS: 60000,
      RATE_LIMIT_MAX: 50
    },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' })
  });

  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.application.name, 'THOLAN');
    assert.equal(body.application.status, 'ok');
    assert.equal(body.server.status, 'up');
    assert.deepEqual(body.databases, {
      operational: 'connected',
      analytical: 'connected'
    });

    // Security & rate-limit headers
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('ratelimit-limit'));

    // Ensure no connection strings leak
    const raw = JSON.stringify(body);
    assert.equal(raw.includes('mongodb://'), false);
    assert.equal(raw.includes('127.0.0.1'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/v1/health returns 503 degraded when a database is disconnected', async () => {
  const app = createApp({
    config: {
      NODE_ENV: 'test',
      CORS_ORIGIN: 'http://localhost:3000',
      RATE_LIMIT_WINDOW_MS: 60000,
      RATE_LIMIT_MAX: 50
    },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'disconnected' })
  });

  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    const body = await res.json();

    assert.equal(res.status, 503);
    assert.equal(body.application.status, 'degraded');
    assert.equal(body.databases.analytical, 'disconnected');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Express handles 404 routes, strict Zod query rejection, and malformed JSON safely', async () => {
  const app = createApp({
    config: {
      NODE_ENV: 'production',
      CORS_ORIGIN: 'http://localhost:3000',
      RATE_LIMIT_WINDOW_MS: 60000,
      RATE_LIMIT_MAX: 50
    },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' })
  });

  const { server, baseUrl } = await startTestServer(app);
  try {
    const notFoundRes = await fetch(`${baseUrl}/api/v1/unknown-route`);
    const notFoundBody = await notFoundRes.json();
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundBody.error.code, 'NOT_FOUND');

    const strictQueryRes = await fetch(`${baseUrl}/api/v1/health?unexpected=1`);
    const strictQueryBody = await strictQueryRes.json();
    assert.equal(strictQueryRes.status, 400);
    assert.equal(strictQueryBody.error.code, 'VALIDATION_ERROR');

    const badJsonRes = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken": '
    });
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonRes.status, 400);
    assert.equal(badJsonBody.error.code, 'INVALID_JSON');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('mapReadyState and createDatabaseManager handle connection errors gracefully', async () => {
  assert.equal(mapReadyState(1, false), 'connected');
  assert.equal(mapReadyState(0, false), 'disconnected');
  assert.equal(mapReadyState(0, true), 'error');

  const failingMongoose = {
    createConnection() {
      return {
        readyState: 0,
        on() {},
        async asPromise() {
          const err = new Error('Connection refused');
          err.name = 'MongoServerSelectionError';
          throw err;
        },
        async close() {}
      };
    }
  };

  const dbManager = createDatabaseManager({
    operationalUri: 'mongodb://127.0.0.1:27017/tholan_operational',
    analyticalUri: 'mongodb://127.0.0.1:27017/janaswara_analytical',
    logger: createLogger('error'),
    mongooseInstance: failingMongoose
  });

  await dbManager.connectAll();
  assert.deepEqual(dbManager.getStatus(), {
    operational: 'error',
    analytical: 'error'
  });
  await dbManager.closeAll();
});

test('createDatabaseManager connects independently to local operational and analytical MongoDBs', async () => {
  const dbManager = createDatabaseManager({
    operationalUri: 'mongodb://127.0.0.1:27017/tholan_operational',
    analyticalUri: 'mongodb://127.0.0.1:27017/janaswara_analytical',
    logger: silentLogger,
    serverSelectionTimeoutMS: 3000
  });

  await dbManager.connectAll();
  try {
    const status = dbManager.getStatus();
    assert.equal(status.operational, 'connected');
    assert.equal(status.analytical, 'connected');
    assert.notEqual(
      dbManager.getOperationalConnection(),
      dbManager.getAnalyticalConnection()
    );
    assert.equal(dbManager.getOperationalConnection().name, 'tholan_operational');
    assert.equal(dbManager.getAnalyticalConnection().name, 'janaswara_analytical');
  } finally {
    await dbManager.closeAll();
  }
});

import http from 'node:http';
import { loadEnv } from './config/env.js';
import { createLogger } from './utils/logger.js';
import { createDatabaseManager } from './database/connections.js';
import { createOperationalModels } from './database/operationalModels.js';
import { createApp } from './app.js';

async function bootstrap() {
  const config = loadEnv();
  const logger = createLogger(config.LOG_LEVEL);

  const dbManager = createDatabaseManager({
    operationalUri: config.MONGODB_OPERATIONAL_URI,
    analyticalUri: config.MONGODB_ANALYTICAL_URI,
    logger
  });

  await dbManager.connectAll();

  const operationalConnection = dbManager.getOperationalConnection();
  const operationalModels = operationalConnection
    ? createOperationalModels(operationalConnection)
    : null;

  const app = createApp({
    config,
    logger,
    getDatabaseStatus: dbManager.getStatus,
    operationalConnection,
    operationalModels,
    supportsTransactions: dbManager.supportsOperationalTransactions
  });

  const server = http.createServer(app);

  server.listen(config.PORT, () => {
    logger.info('THOLAN backend server listening', { port: config.PORT, env: config.NODE_ENV });
  });

  let shuttingDown = false;

  /**
   * Gracefully shuts down HTTP server and both MongoDB connections.
   * @param {string} signal
   */
  async function shutdown(signal) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info('Shutdown signal received', { signal });

    server.close(async () => {
      await dbManager.closeAll();
      logger.info('Graceful shutdown complete');
      process.exit(0);
    });

    // Force exit if connections hang beyond 10s
    setTimeout(() => {
      logger.warn('Forced exit after shutdown timeout');
      process.exit(1);
    }, 10000).unref();
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'tholan-backend',
      message: 'Failed to start backend server',
      errorName: err?.name || 'StartupError',
      errorMessage: err?.message || 'Unknown startup error'
    })
  );
  process.exit(1);
});

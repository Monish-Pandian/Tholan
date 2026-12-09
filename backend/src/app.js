import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createApiRateLimiter } from './middleware/rateLimiter.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createHealthService } from './services/health.service.js';
import { createNeedComponentService } from './modules/needComponents/needComponent.service.js';
import { createSchemeService } from './modules/schemes/scheme.service.js';
import { createCitizenService } from './modules/citizens/citizen.service.js';
import { createApiV1Router } from './routes/index.js';

/**
 * Creates and configures the Express application instance without binding a network port.
 * @param {{
 *   config: {
 *     NODE_ENV: string,
 *     CORS_ORIGIN: string,
 *     RATE_LIMIT_WINDOW_MS: number,
 *     RATE_LIMIT_MAX: number
 *   },
 *   logger: ReturnType<import('./utils/logger.js').createLogger>,
 *   getDatabaseStatus: () => { operational: string, analytical: string },
 *   operationalConnection?: import('mongoose').Connection | null,
 *   operationalModels?: ReturnType<import('./database/operationalModels.js').createOperationalModels> | null,
 *   supportsTransactions?: () => Promise<boolean>,
 *   authMiddleware?: import('express').RequestHandler
 * }} deps
 * @returns {import('express').Express}
 */
export function createApp({
  config,
  logger,
  getDatabaseStatus,
  operationalConnection = null,
  operationalModels = null,
  supportsTransactions = async () => false,
  authMiddleware
}) {
  if (authMiddleware && config.NODE_ENV !== 'test') {
    throw new Error('Injected authMiddleware is strictly forbidden outside test environments');
  }

  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());

  const allowedOrigins = config.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true
    })
  );

  app.use(
    createApiRateLimiter({
      windowMs: config.RATE_LIMIT_WINDOW_MS,
      max: config.RATE_LIMIT_MAX
    })
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(createRequestLogger(logger));

  const healthService = createHealthService({ getDatabaseStatus });
  const needComponentService = operationalModels
    ? createNeedComponentService({ NeedComponent: operationalModels.NeedComponent })
    : undefined;
  const schemeService = operationalModels
    ? createSchemeService({
        ...operationalModels,
        operationalConnection,
        supportsTransactions
      })
    : undefined;
  const citizenService = operationalModels
    ? createCitizenService({
        CitizenProfile: operationalModels.CitizenProfile,
        CitizenNeedProfile: operationalModels.CitizenNeedProfile,
        NeedComponent: operationalModels.NeedComponent,
        operationalConnection,
        supportsTransactions
      })
    : undefined;

  app.use(
    '/api/v1',
    createApiV1Router({
      healthService,
      needComponentService,
      schemeService,
      citizenService,
      authMiddleware
    })
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, nodeEnv: config.NODE_ENV }));

  return app;
}

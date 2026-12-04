import { Router } from 'express';
import { createHealthController } from '../modules/health/health.controller.js';
import { createHealthRouter } from '../modules/health/health.routes.js';

/**
 * Registers all /api/v1 routes.
 * @param {{ healthService: ReturnType<import('../services/health.service.js').createHealthService> }} deps
 * @returns {import('express').Router}
 */
export function createApiV1Router({ healthService }) {
  const router = Router();
  const healthController = createHealthController({ healthService });
  router.use('/health', createHealthRouter({ healthController }));
  return router;
}

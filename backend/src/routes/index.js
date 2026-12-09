import { Router } from 'express';
import { createHealthController } from '../modules/health/health.controller.js';
import { createHealthRouter } from '../modules/health/health.routes.js';
import { createNeedComponentController } from '../modules/needComponents/needComponent.controller.js';
import { createNeedComponentRouter } from '../modules/needComponents/needComponent.routes.js';
import { createSchemeController } from '../modules/schemes/scheme.controller.js';
import { createSchemeRouter } from '../modules/schemes/scheme.routes.js';
import { createCitizenController } from '../modules/citizens/citizen.controller.js';
import { createCitizenRouter } from '../modules/citizens/citizen.routes.js';

/**
 * Registers all /api/v1 routes.
 * @param {{
 *   healthService: ReturnType<import('../services/health.service.js').createHealthService>,
 *   needComponentService?: ReturnType<import('../modules/needComponents/needComponent.service.js').createNeedComponentService>,
 *   schemeService?: ReturnType<import('../modules/schemes/scheme.service.js').createSchemeService>,
 *   citizenService?: ReturnType<import('../modules/citizens/citizen.service.js').createCitizenService>,
 *   authMiddleware?: import('express').RequestHandler
 * }} deps
 * @returns {import('express').Router}
 */
export function createApiV1Router({
  healthService,
  needComponentService,
  schemeService,
  citizenService,
  authMiddleware
}) {
  const router = Router();
  const healthController = createHealthController({ healthService });
  router.use('/health', createHealthRouter({ healthController }));

  if (needComponentService) {
    const needComponentController = createNeedComponentController({ needComponentService });
    router.use(
      '/need-components',
      createNeedComponentRouter({ needComponentController, authMiddleware })
    );
  }

  if (schemeService) {
    const schemeController = createSchemeController({ schemeService });
    router.use('/schemes', createSchemeRouter({ schemeController, authMiddleware }));
  }

  if (citizenService) {
    const citizenController = createCitizenController({ citizenService });
    router.use('/citizens', createCitizenRouter({ citizenController, authMiddleware }));
  }

  return router;
}

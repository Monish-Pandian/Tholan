import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import {
  CURATOR_OR_ADMIN_ROLES,
  requirePrivilegedRole
} from '../../middleware/requirePrivilegedRole.js';
import {
  createNeedComponentSchema,
  listNeedComponentsQuerySchema,
  needComponentCodeParamSchema,
  updateNeedComponentSchema
} from './needComponent.schema.js';

/**
 * Registers /api/v1/need-components routes.
 * @param {{
 *   needComponentController: ReturnType<import('./needComponent.controller.js').createNeedComponentController>,
 *   authMiddleware?: import('express').RequestHandler
 * }} deps
 * @returns {import('express').Router}
 */
export function createNeedComponentRouter({ needComponentController, authMiddleware }) {
  const router = Router();
  const curatorGuard = authMiddleware
    ? [authMiddleware, requirePrivilegedRole(CURATOR_OR_ADMIN_ROLES)]
    : [requirePrivilegedRole(CURATOR_OR_ADMIN_ROLES)];

  router.get(
    '/',
    validate({ query: listNeedComponentsQuerySchema }),
    needComponentController.list
  );
  router.get(
    '/:code',
    validate({ params: needComponentCodeParamSchema }),
    needComponentController.getByCode
  );
  router.post(
    '/',
    ...curatorGuard,
    validate({ body: createNeedComponentSchema }),
    needComponentController.create
  );
  router.patch(
    '/:code',
    ...curatorGuard,
    validate({ params: needComponentCodeParamSchema, body: updateNeedComponentSchema }),
    needComponentController.update
  );

  return router;
}

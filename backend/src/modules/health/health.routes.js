import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { healthQuerySchema } from './health.schema.js';

/**
 * Registers /health routes.
 * @param {{ healthController: ReturnType<import('./health.controller.js').createHealthController> }} deps
 * @returns {import('express').Router}
 */
export function createHealthRouter({ healthController }) {
  const router = Router();
  router.get('/', validate({ query: healthQuerySchema }), healthController.getHealth);
  return router;
}

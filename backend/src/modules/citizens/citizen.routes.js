import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import {
  CITIZEN_OR_ADMIN_ROLES,
  requirePrivilegedRole
} from '../../middleware/requirePrivilegedRole.js';
import {
  createCitizenNeedProfileSchema,
  createCitizenProfileSchema,
  eligibilityFactInputSchema,
  listNeedProfilesQuerySchema,
  needProfileIdParamSchema,
  profileIdParamSchema,
  reconcilePeriodSchema,
  supersedeNeedProfileSchema,
  updateCitizenPreferencesSchema,
  updateDraftNeedProfileSchema
} from './citizen.schema.js';

/**
 * Registers /api/v1/citizens routes for CitizenProfile and CitizenNeedProfile.
 * All endpoints fail closed (401) for anonymous callers until JWT auth is implemented.
 * @param {{
 *   citizenController: ReturnType<import('./citizen.controller.js').createCitizenController>,
 *   authMiddleware?: import('express').RequestHandler
 * }} deps
 * @returns {import('express').Router}
 */
export function createCitizenRouter({ citizenController, authMiddleware }) {
  if (authMiddleware && process.env.NODE_ENV === 'production') {
    throw new Error('Injected authMiddleware is strictly forbidden in production');
  }

  const router = Router();
  const citizenGuard = authMiddleware
    ? [authMiddleware, requirePrivilegedRole(CITIZEN_OR_ADMIN_ROLES)]
    : [requirePrivilegedRole(CITIZEN_OR_ADMIN_ROLES)];

  // CitizenProfile endpoints
  router.post(
    '/profiles',
    ...citizenGuard,
    validate({ body: createCitizenProfileSchema }),
    citizenController.createProfile
  );
  router.get(
    '/profiles/:profileId',
    ...citizenGuard,
    validate({ params: profileIdParamSchema }),
    citizenController.getProfileById
  );
  router.patch(
    '/profiles/:profileId/preferences',
    ...citizenGuard,
    validate({ params: profileIdParamSchema, body: updateCitizenPreferencesSchema }),
    citizenController.updatePreferences
  );
  router.put(
    '/profiles/:profileId/facts',
    ...citizenGuard,
    validate({ params: profileIdParamSchema, body: eligibilityFactInputSchema }),
    citizenController.upsertFact
  );
  router.post(
    '/profiles/:profileId/erase',
    ...citizenGuard,
    validate({ params: profileIdParamSchema }),
    citizenController.eraseProfile
  );

  // CitizenNeedProfile endpoints scoped to a profile
  router.post(
    '/profiles/:profileId/needs',
    ...citizenGuard,
    validate({ params: profileIdParamSchema, body: createCitizenNeedProfileSchema }),
    citizenController.createNeedProfile
  );
  router.get(
    '/profiles/:profileId/needs',
    ...citizenGuard,
    validate({ params: profileIdParamSchema, query: listNeedProfilesQuerySchema }),
    citizenController.listNeedProfiles
  );
  router.post(
    '/profiles/:profileId/needs/reconcile-period',
    ...citizenGuard,
    validate({ params: profileIdParamSchema, body: reconcilePeriodSchema }),
    citizenController.reconcilePeriod
  );

  // Specific CitizenNeedProfile version endpoints
  router.get(
    '/needs/:needProfileId',
    ...citizenGuard,
    validate({ params: needProfileIdParamSchema }),
    citizenController.getNeedProfileById
  );
  router.patch(
    '/needs/:needProfileId',
    ...citizenGuard,
    validate({ params: needProfileIdParamSchema, body: updateDraftNeedProfileSchema }),
    citizenController.updateDraftNeedProfile
  );
  router.post(
    '/needs/:needProfileId/activate',
    ...citizenGuard,
    validate({ params: needProfileIdParamSchema }),
    citizenController.activateNeedProfile
  );
  router.post(
    '/needs/:needProfileId/supersede',
    ...citizenGuard,
    validate({ params: needProfileIdParamSchema, body: supersedeNeedProfileSchema }),
    citizenController.supersedeNeedProfile
  );

  return router;
}

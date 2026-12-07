import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import {
  CURATOR_OR_ADMIN_ROLES,
  REVIEWER_OR_ADMIN_ROLES,
  requirePrivilegedRole
} from '../../middleware/requirePrivilegedRole.js';
import {
  attachSchemeSourceSchema,
  createSchemeSchema,
  createSchemeVersionSchema,
  lifecycleActionSchema,
  listSchemesQuerySchema,
  reviewDecisionSchema,
  schemeAndVersionParamSchema,
  schemeIdParamSchema,
  sourceIdParamSchema,
  supersedeSchemeSourceSchema,
  updateDraftVersionSchema,
  verifySchemeSourceSchema,
  versionIdParamSchema
} from './scheme.schema.js';

/**
 * Registers /api/v1/schemes routes for Scheme, SchemeVersion, and SchemeSource workflows.
 * @param {{
 *   schemeController: ReturnType<import('./scheme.controller.js').createSchemeController>,
 *   authMiddleware?: import('express').RequestHandler
 * }} deps
 * @returns {import('express').Router}
 */
export function createSchemeRouter({ schemeController, authMiddleware }) {
  const router = Router();
  const curatorGuard = authMiddleware
    ? [authMiddleware, requirePrivilegedRole(CURATOR_OR_ADMIN_ROLES)]
    : [requirePrivilegedRole(CURATOR_OR_ADMIN_ROLES)];
  const reviewerGuard = authMiddleware
    ? [authMiddleware, requirePrivilegedRole(REVIEWER_OR_ADMIN_ROLES)]
    : [requirePrivilegedRole(REVIEWER_OR_ADMIN_ROLES)];

  // Scheme endpoints
  router.get('/', validate({ query: listSchemesQuerySchema }), schemeController.listSchemes);
  router.post(
    '/',
    ...curatorGuard,
    validate({ body: createSchemeSchema }),
    schemeController.createScheme
  );

  // Version-specific endpoints (registered before /:schemeId to avoid route shadowing)
  router.get(
    '/versions/:versionId',
    validate({ params: versionIdParamSchema }),
    schemeController.getVersionById
  );
  router.patch(
    '/versions/:versionId',
    ...curatorGuard,
    validate({ params: versionIdParamSchema, body: updateDraftVersionSchema }),
    schemeController.updateDraftVersion
  );
  router.post(
    '/versions/:versionId/submit',
    ...curatorGuard,
    validate({ params: versionIdParamSchema, body: lifecycleActionSchema }),
    schemeController.submitForReview
  );
  router.post(
    '/versions/:versionId/return-to-draft',
    ...reviewerGuard,
    validate({ params: versionIdParamSchema, body: reviewDecisionSchema.pick({ reviewNotes: true }) }),
    schemeController.returnToDraft
  );
  router.post(
    '/versions/:versionId/review-decision',
    ...reviewerGuard,
    validate({ params: versionIdParamSchema, body: reviewDecisionSchema }),
    schemeController.reviewDecision
  );
  router.post(
    '/versions/:versionId/publish',
    ...reviewerGuard,
    validate({ params: versionIdParamSchema, body: reviewDecisionSchema.pick({ reviewNotes: true }) }),
    schemeController.publishVersion
  );

  // Source verification (reviewer/admin) and controlled supersession (curator/admin)
  router.patch(
    '/sources/:sourceId/verify',
    ...reviewerGuard,
    validate({ params: sourceIdParamSchema, body: verifySchemeSourceSchema }),
    schemeController.verifySource
  );
  router.post(
    '/sources/:sourceId/supersede',
    ...curatorGuard,
    validate({ params: sourceIdParamSchema, body: supersedeSchemeSourceSchema }),
    schemeController.supersedeSource
  );

  // Scheme-scoped endpoints
  router.get('/:schemeId', validate({ params: schemeIdParamSchema }), schemeController.getSchemeById);
  router.post(
    '/:schemeId/reconcile-pointer',
    ...reviewerGuard,
    validate({ params: schemeIdParamSchema }),
    schemeController.reconcilePointer
  );
  router.get(
    '/:schemeId/versions',
    validate({ params: schemeIdParamSchema }),
    schemeController.listVersions
  );
  router.post(
    '/:schemeId/versions',
    ...curatorGuard,
    validate({ params: schemeIdParamSchema, body: createSchemeVersionSchema }),
    schemeController.createVersion
  );

  // Version-scoped sources
  router.get(
    '/:schemeId/versions/:versionId/sources',
    validate({ params: schemeAndVersionParamSchema }),
    schemeController.listSources
  );
  router.post(
    '/:schemeId/versions/:versionId/sources',
    ...curatorGuard,
    validate({ params: schemeAndVersionParamSchema, body: attachSchemeSourceSchema }),
    schemeController.attachSource
  );

  return router;
}

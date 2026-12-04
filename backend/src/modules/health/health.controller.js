import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * Creates the health controller.
 * @param {{ healthService: ReturnType<import('../../services/health.service.js').createHealthService> }} deps
 */
export function createHealthController({ healthService }) {
  const getHealth = asyncHandler(async (_req, res) => {
    const { httpStatus, payload } = healthService.getHealthReport();
    res.status(httpStatus).json(payload);
  });

  return Object.freeze({ getHealth });
}

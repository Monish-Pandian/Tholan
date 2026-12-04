import { z } from 'zod';

/**
 * Validates optional query parameters on GET /api/v1/health (strict empty query or no unknown flags).
 */
export const healthQuerySchema = z.object({}).strict();

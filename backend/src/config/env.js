import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRootEnvPath = path.resolve(__dirname, '../../../.env');
const backendEnvPath = path.resolve(__dirname, '../../.env');

// Load root .env first, then allow backend/.env overrides if present
dotenv.config({ path: repoRootEnvPath });
dotenv.config({ path: backendEnvPath, override: true });

const mongoUriSchema = z
  .string()
  .trim()
  .min(1, 'MongoDB URI is required')
  .refine(
    (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
    'Must be a valid mongodb:// or mongodb+srv:// connection string'
  );

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:3000'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(100),
  MONGODB_OPERATIONAL_URI: mongoUriSchema,
  MONGODB_ANALYTICAL_URI: mongoUriSchema
});

/**
 * Validates environment variables using Zod.
 * @param {NodeJS.ProcessEnv} [sourceEnv=process.env]
 * @returns {z.infer<typeof envSchema>}
 */
export function loadEnv(sourceEnv = process.env) {
  const parsed = envSchema.safeParse(sourceEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return Object.freeze(parsed.data);
}

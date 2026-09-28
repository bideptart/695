import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  GROQ_API_KEY: z.string().min(1, 'GROQ_API_KEY is required'),
  PORT: z.coerce.number().int().positive().default(4500),
  NODE_ENV: z.enum(['development', 'production']).default('production'),
  MAIN_API_BASE_URL: z.string().url(),
  CORS_ORIGINS: z.string().min(1),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const corsOrigins = env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean);

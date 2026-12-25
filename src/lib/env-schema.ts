import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_TIME_ZONE: z.literal('America/Chicago').default('America/Chicago'),
    APP_URL: z.url().optional(),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must use a MongoDB connection scheme')
      .optional(),
    MONGODB_DB: z.string().min(1).default('banh_can_ops'),
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters').optional(),
    ACCESS_PASSCODE: z
      .string()
      .min(4, 'ACCESS_PASSCODE must be at least 4 characters')
      .max(128)
      .optional(),
    GOOGLE_MAPS_SERVER_KEY: z.string().min(1).optional(),
    NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: z.string().min(1).optional(),
  })
  .superRefine((env, context) => {
    if (env.MONGODB_URI && env.MONGODB_DB.trim() === '') {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_DB'],
        message: 'MONGODB_DB is required when MONGODB_URI is configured',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(input: Record<string, string | undefined>): AppEnv {
  const normalized = Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, value?.trim() === '' ? undefined : value]),
  );
  const parsed = envSchema.safeParse(normalized);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration — ${details}`);
  }
  return parsed.data;
}

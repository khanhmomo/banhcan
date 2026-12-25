import { z } from 'zod';

const emailList = z
  .string()
  .optional()
  .refine(
    (value) =>
      value === undefined ||
      value
        .split(',')
        .map((email) => email.trim())
        .every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
    'ALLOWLISTED_EMAILS must be a comma-separated list of valid email addresses',
  );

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
    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters').optional(),
    AUTH_GOOGLE_ID: z.string().min(1).optional(),
    AUTH_GOOGLE_SECRET: z.string().min(1).optional(),
    ALLOWLISTED_EMAILS: emailList,
    AUTH_USER_ROLES: z
      .string()
      .optional()
      .refine(
        (value) =>
          value === undefined ||
          value
            .split(',')
            .map((entry) => entry.trim())
            .every((entry) =>
              /^[^\s@]+@[^\s@]+\.[^\s@]+:(owner|operator|driver)(\+(owner|operator|driver))*$/.test(
                entry,
              ),
            ),
        'AUTH_USER_ROLES entries must use email:owner+operator+driver, comma-separated',
      ),
    AUTH_TEST_MODE: z.string().min(3).optional(),
    GOOGLE_MAPS_SERVER_KEY: z.string().min(1).optional(),
    NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: z.string().min(1).optional(),
  })
  .superRefine((env, context) => {
    if (Boolean(env.AUTH_GOOGLE_ID) !== Boolean(env.AUTH_GOOGLE_SECRET)) {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_GOOGLE_ID'],
        message: 'AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET must be configured together',
      });
    }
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

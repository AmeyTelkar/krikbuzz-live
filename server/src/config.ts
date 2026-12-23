import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env if present (never fails if absent, e.g. in containers)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_ORIGIN: z.string().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(100).default(20),
  PG_SSL: z.enum(['auto', 'true', 'false']).default('auto'),
  PG_SSL_REJECT_UNAUTHORIZED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false' && v !== '0'),

  JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
  JWT_EXPIRES_IN: z.string().default('7d'),

  SEED_FAN_EMAIL: z.string().email().default('fan@krikbuzz.demo'),
  SEED_FAN_PASSWORD: z.string().min(8).default('ChangeMeFan!2026'),
  SEED_FAN_NAME: z.string().min(1).max(60).default('Demo Fan'),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.demo'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('ChangeMeAdmin!2026'),
  SEED_ADMIN_NAME: z.string().min(1).max(60).default('Match Admin'),

  SIMULATOR_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false' && v !== '0'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(10000).default(2450),
  SIMULATOR_INSTANCE_ID: z.string().default('app-1'),
  ARCHIVE_KEEP_HOT_GAMES: z.coerce.number().int().min(1).max(50).default(5),
  BALLS_PAGE_MAX: z.coerce.number().int().min(100).max(5000).default(5000),

  LLM_BASE_URL: z
    .string()
    .default('https://generativelanguage.googleapis.com/v1beta/openai'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default('gemini-2.5-flash-lite'),
  LLM_DAILY_BUDGET: z.coerce.number().int().min(0).max(1000000).default(450),
  LLM_COMMENTARY_DAILY_BUDGET: z.coerce.number().int().min(0).max(1000000).default(300),
  LLM_RESERVED_DAILY_BUDGET: z.coerce.number().int().min(0).max(1000000).default(150),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(6000),
  LLM_BATCH_MAX: z.coerce.number().int().min(1).max(10).default(4),
  LLM_BATCH_WAIT_MS: z.coerce.number().int().min(200).max(10000).default(1800),
  COMMENTARY_JOB_TTL_MS: z.coerce.number().int().min(10000).max(3600000).default(180000),
  ASK_USER_DAILY_LIMIT: z.coerce.number().int().min(1).max(10000).default(120),
  MODERATION_USER_DAILY_LIMIT: z.coerce.number().int().min(1).max(10000).default(240),

  REDIS_URL: z.string().default(''),

  WS_MAX_CONNECTIONS_PER_IP: z.coerce.number().int().min(1).max(1000).default(120),
  WS_HEARTBEAT_MS: z.coerce.number().int().min(2000).max(120000).default(20000),
  WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(65536).max(16777216).default(1048576),

  VAPID_PUBLIC_KEY: z.string().default(''),
  VAPID_PRIVATE_KEY: z.string().default(''),
  VAPID_SUBJECT: z.string().default('mailto:admin@krikbuzz.demo'),
});

export type AppConfig = Omit<z.infer<typeof EnvSchema>, 'CORS_ORIGINS'> & {
  corsOrigins: string[];
  llmConfigured: boolean;
  pushConfigured: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse({
    ...env,
    DATABASE_URL:
      env.DATABASE_URL ||
      (env.NODE_ENV === 'production'
        ? ''
        : 'postgres://krikbuzz:krikbuzz_local_dev@localhost:5432/krikbuzz'),
    JWT_SECRET:
      env.JWT_SECRET ||
      (env.NODE_ENV === 'production'
        ? ''
        : 'dev-only-insecure-secret-do-not-use-in-production-32chars'),
  });

  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    const secretBytes = Buffer.byteLength(data.JWT_SECRET, 'utf8');
    const uniqueChars = new Set(data.JWT_SECRET).size;
    if (
      secretBytes < 32 ||
      uniqueChars < 10 ||
      /replace-with|dev-only|changeme|example/i.test(data.JWT_SECRET)
    ) {
      throw new Error(
        'Production startup blocked: JWT_SECRET must be a random secret of at least 32 bytes.',
      );
    }
  }

  const corsOrigins = data.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (!corsOrigins.includes(data.PUBLIC_ORIGIN)) {
    corsOrigins.push(data.PUBLIC_ORIGIN);
  }

  return {
    ...data,
    corsOrigins,
    llmConfigured: data.LLM_API_KEY.trim().length > 0 && data.LLM_BASE_URL.trim().length > 0,
    pushConfigured:
      data.VAPID_PUBLIC_KEY.trim().length > 0 && data.VAPID_PRIVATE_KEY.trim().length > 0,
  };
}

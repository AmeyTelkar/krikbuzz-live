import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      'password_hash',
      'token',
      'JWT_SECRET',
      'LLM_API_KEY',
      'apiKey',
      'DATABASE_URL',
      'p256dh',
      'auth',
      'subscription.keys',
    ],
    censor: '[REDACTED]',
  },
});

import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'headers.authorization',
      'headers.cookie',
      '*.authorization',
      '*.cookie',
      'req.body',
      'body',
      'password',
      '*.password',
      'passwordHash',
      'password_hash',
      'token',
      '*.token',
      'cookie',
      'authorization',
      'JWT_SECRET',
      'LLM_API_KEY',
      'VAPID_PRIVATE_KEY',
      'apiKey',
      'DATABASE_URL',
      'p256dh',
      'auth',
      'subscription.keys',
    ],
    censor: '[REDACTED]',
  },
});

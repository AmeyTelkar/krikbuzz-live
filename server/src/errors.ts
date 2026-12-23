import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger.js';

export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryAfterSeconds?: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { retryAfterSeconds?: number; details?: Record<string, unknown> },
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.details = options?.details;
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    if (err.retryAfterSeconds !== undefined) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(err.retryAfterSeconds))));
    }
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request payload.',
      details: { issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    (((err as { type?: string }).type === 'entity.too.large') ||
      ((err as { status?: number }).status === 413))
  ) {
    res.status(413).json({
      error: 'PAYLOAD_TOO_LARGE',
      message: 'Request body exceeds the 10KB size limit.',
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      error: 'INVALID_JSON',
      message: 'Malformed JSON body.',
    });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, 'Unhandled HTTP error');
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: 'An unexpected server error occurred.',
  });
}

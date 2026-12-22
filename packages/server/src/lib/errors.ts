export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(code: string, message: string, details?: unknown): AppError {
  return new AppError(400, code, message, details);
}

export function notFound(code: string, message: string): AppError {
  return new AppError(404, code, message);
}

export function upstream(statusCode: number, code: string, message: string, details?: unknown): AppError {
  return new AppError(statusCode, code, message, details);
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === 'string' ? err : JSON.stringify(err);
}

export function errorCode(err: unknown): string {
  if (err instanceof AppError) return err.code;
  return 'internal_error';
}

export function errorStatus(err: unknown): number {
  if (err instanceof AppError) return err.statusCode;
  return 500;
}

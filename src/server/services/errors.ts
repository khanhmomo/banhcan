export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code:
      'validation' | 'not_found' | 'conflict' | 'forbidden' | 'configuration' = 'validation',
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

export function conflict(message: string): ServiceError {
  return new ServiceError(message, 'conflict');
}

export function notFound(message = 'Record not found'): ServiceError {
  return new ServiceError(message, 'not_found');
}

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "EMAIL_NOT_VERIFIED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VERSION_CONFLICT"
  | "INVALID_TRANSITION"
  | "OUT_OF_SERVICE_AREA"
  | "LOW_LOCATION_ACCURACY"
  | "CATEGORY_INACTIVE"
  | "TEAM_INACTIVE"
  | "TEAM_DEPARTMENT_MISMATCH"
  | "NOT_TEAM_MEMBER"
  | "PHOTO_REQUIRED"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

const DEFAULT_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  EMAIL_NOT_VERIFIED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VERSION_CONFLICT: 409,
  INVALID_TRANSITION: 409,
  OUT_OF_SERVICE_AREA: 422,
  LOW_LOCATION_ACCURACY: 422,
  CATEGORY_INACTIVE: 422,
  TEAM_INACTIVE: 422,
  TEAM_DEPARTMENT_MISMATCH: 422,
  NOT_TEAM_MEMBER: 403,
  PHOTO_REQUIRED: 422,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details: ReadonlyArray<{ field: string; issue: string }> | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    options: { statusCode?: number; details?: ReadonlyArray<{ field: string; issue: string }> } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = options.statusCode ?? DEFAULT_STATUS[code];
    this.details = options.details;
  }
}

export const notFound = (entity: string): AppError => new AppError("NOT_FOUND", `${entity} bulunamadı.`);
export const forbidden = (message = "Bu işlem için yetkiniz yok."): AppError => new AppError("FORBIDDEN", message);

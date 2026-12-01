import type { FastifyError, FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { Prisma } from "../generated/prisma/client.ts";
import { fail } from "../lib/api-response.ts";
import { AppError } from "../lib/errors.ts";

interface Mapped {
  status: number;
  code: string;
  message: string;
  details?: ReadonlyArray<{ field: string; issue: string }>;
}

function mapError(error: unknown): Mapped {
  if (error instanceof AppError) {
    return {
      status: error.statusCode,
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  }
  if (error instanceof ZodError) {
    return {
      status: 422,
      code: "VALIDATION_ERROR",
      message: "Gönderilen veriler geçersiz.",
      details: error.issues.map((i) => ({ field: i.path.join(".") || "(root)", issue: i.message })),
    };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return { status: 409, code: "CONFLICT", message: "Bu kayıt zaten mevcut." };
    if (error.code === "P2025") return { status: 404, code: "NOT_FOUND", message: "Kayıt bulunamadı." };
    if (error.code === "P2003") return { status: 422, code: "VALIDATION_ERROR", message: "İlişkili kayıt bulunamadı." };
  }
  const fastifyError = error as Partial<FastifyError>;
  if (typeof fastifyError.statusCode === "number" && fastifyError.statusCode < 500) {
    const status = fastifyError.statusCode;
    const code =
      status === 413 || fastifyError.code === "FST_REQ_FILE_TOO_LARGE" || fastifyError.code === "FST_FILES_LIMIT"
        ? "PAYLOAD_TOO_LARGE"
        : status === 429
          ? "RATE_LIMITED"
          : status === 415
            ? "UNSUPPORTED_MEDIA_TYPE"
            : status === 401
              ? "UNAUTHORIZED"
              : status === 404
                ? "NOT_FOUND"
                : "VALIDATION_ERROR";
    return { status: code === "PAYLOAD_TOO_LARGE" ? 413 : status, code, message: fastifyError.message ?? "İstek geçersiz." };
  }
  return { status: 500, code: "INTERNAL_ERROR", message: "Beklenmeyen bir hata oluştu." };
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const mapped = mapError(error);
    if (mapped.status >= 500) request.log.error({ err: error }, "İşlenmeyen hata");
    else request.log.info({ code: mapped.code, status: mapped.status }, mapped.message);
    void reply.status(mapped.status).send(
      fail({ code: mapped.code, message: mapped.message, ...(mapped.details ? { details: mapped.details } : {}) }),
    );
  });

  app.setNotFoundHandler((request, reply) => {
    void reply.status(404).send(fail({ code: "NOT_FOUND", message: `${request.method} ${request.url} bulunamadı.` }));
  });
}

import type { FastifyRequest } from "fastify";
import { AppError } from "./errors.ts";
import type { IncomingFile } from "../modules/media/image-processing.ts";

export interface ParsedMultipart {
  fields: Record<string, string>;
  files: Record<string, IncomingFile[]>;
}

/**
 * multipart/form-data gövdesini okur. Dosyalar belleğe alınır (boyut ve adet sınırları
 * @fastify/multipart kaydında belirlenir); izin verilmeyen alan adındaki dosyalar reddedilir.
 */
export async function readMultipart(request: FastifyRequest, allowedFileFields: readonly string[]): Promise<ParsedMultipart> {
  if (!request.isMultipart()) {
    throw new AppError("UNSUPPORTED_MEDIA_TYPE", "Bu uç nokta multipart/form-data bekler.");
  }
  const fields: Record<string, string> = {};
  const files: Record<string, IncomingFile[]> = {};
  for await (const part of request.parts()) {
    if (part.type === "file") {
      if (!allowedFileFields.includes(part.fieldname)) {
        part.file.resume();
        throw new AppError("VALIDATION_ERROR", `Beklenmeyen dosya alanı: ${part.fieldname}`, {
          details: [{ field: part.fieldname, issue: "unexpected_file_field" }],
        });
      }
      const buffer = await part.toBuffer();
      (files[part.fieldname] ??= []).push({ filename: part.filename, buffer });
    } else if (typeof part.value === "string") {
      fields[part.fieldname] = part.value;
    }
  }
  return { fields, files };
}

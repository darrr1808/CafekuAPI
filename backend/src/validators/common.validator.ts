import { z } from "zod";

export function extractSingleParam(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  // Duplicate query parameters (string[]) or nested objects are rejected
  return null;
}

export const strictBooleanSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((val) => val === "true" || val === "false", {
    message: "must be 'true' or 'false'"
  })
  .transform((val) => val === "true");

export const strictIntSchema = z
  .string()
  .trim()
  .regex(/^-?\d+$/, "must be an integer")
  .transform((val) => Number.parseInt(val, 10));

export const strictNumberSchema = z
  .string()
  .trim()
  .refine((val) => val.length > 0 && Number.isFinite(Number(val)), {
    message: "must be a valid number"
  })
  .transform((val) => Number(val));

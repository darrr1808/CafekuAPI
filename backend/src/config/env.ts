import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// backend/src/config -> backend/
export const BACKEND_ROOT = path.resolve(currentDir, "..", "..");

export interface EnvConfig {
  port: number;
  nodeEnv: string;
  datasetPath: string | undefined;
  includeNeedsReview: boolean;
  corsOrigins: string[];
  cacheShortSeconds: number;
  cacheLongSeconds: number;
  logRequests: boolean;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function loadEnvConfig(env: NodeJS.ProcessEnv = process.env): EnvConfig {
  const corsOrigins = (env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return {
    port: parsePositiveInt(env.PORT, 3000),
    nodeEnv: env.NODE_ENV ?? "development",
    datasetPath: env.DATASET_PATH?.trim() || undefined,
    includeNeedsReview: env.INCLUDE_NEEDS_REVIEW === "true",
    corsOrigins,
    cacheShortSeconds: parsePositiveInt(env.CACHE_SHORT_SECONDS, 300),
    cacheLongSeconds: parsePositiveInt(env.CACHE_LONG_SECONDS, 3600),
    logRequests: env.LOG_REQUESTS !== "false" && env.NODE_ENV !== "test"
  };
}

import type { NextFunction, Request, Response } from "express";

export function cacheControl(maxAgeSeconds: number, sMaxAgeSeconds?: number) {
  const headerValue =
    maxAgeSeconds <= 0
      ? "no-store"
      : `public, max-age=${maxAgeSeconds}, s-maxage=${sMaxAgeSeconds ?? maxAgeSeconds * 2}, stale-while-revalidate=60`;

  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader("Cache-Control", headerValue);
    next();
  };
}

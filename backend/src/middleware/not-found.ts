import type { NextFunction, Request, Response } from "express";
import { routeNotFound } from "../utils/errors.js";

export function notFoundHandler(
  _req: Request,
  _res: Response,
  next: NextFunction
): void {
  next(routeNotFound());
}

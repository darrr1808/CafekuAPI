import { Router } from "express";
import { getHealth } from "../controllers/health.controller.js";
import { cacheControl } from "../middleware/cache-control.js";

export function createHealthRouter(): Router {
  const router = Router();
  router.get("/", cacheControl(0), getHealth);
  return router;
}

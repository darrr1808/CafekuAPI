import { Router } from "express";
import type { EnvConfig } from "../config/env.js";
import { createInsightsController } from "../controllers/insights.controller.js";
import type { DatasetProvider } from "../data/dataset.js";
import { cacheControl } from "../middleware/cache-control.js";

export function createInsightsRouter(
  datasetProvider: DatasetProvider,
  config: EnvConfig
): Router {
  const router = Router();
  const controller = createInsightsController(datasetProvider);
  router.get("/", cacheControl(config.cacheLongSeconds), controller.getInsights);
  return router;
}

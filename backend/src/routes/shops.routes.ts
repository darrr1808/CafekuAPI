import { Router } from "express";
import type { EnvConfig } from "../config/env.js";
import { createShopsController } from "../controllers/shops.controller.js";
import type { DatasetProvider } from "../data/dataset.js";
import { cacheControl } from "../middleware/cache-control.js";

export function createShopsRouter(
  datasetProvider: DatasetProvider,
  config: EnvConfig
): Router {
  const router = Router();
  const controller = createShopsController(datasetProvider);

  router.get("/", cacheControl(config.cacheShortSeconds), controller.list);
  router.get("/:id/similar", cacheControl(config.cacheLongSeconds), controller.getSimilar);
  router.get("/:id", cacheControl(config.cacheLongSeconds), controller.getById);

  return router;
}

import { Router } from "express";
import type { EnvConfig } from "../config/env.js";
import { createMetaController } from "../controllers/meta.controller.js";
import type { DatasetProvider } from "../data/dataset.js";
import { cacheControl } from "../middleware/cache-control.js";

export function createMetaRouter(
  datasetProvider: DatasetProvider,
  config: EnvConfig
): Router {
  const router = Router();
  const controller = createMetaController(datasetProvider);
  router.get("/", cacheControl(config.cacheShortSeconds), controller.getMeta);
  return router;
}

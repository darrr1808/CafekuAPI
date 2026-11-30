import type { Request, Response } from "express";
import type { DatasetProvider } from "../data/dataset.js";

export function createMetaController(datasetProvider: DatasetProvider) {
  return {
    getMeta(_req: Request, res: Response): void {
      const store = datasetProvider.getStore();
      res.status(200).json({
        data: store.meta
      });
    }
  };
}

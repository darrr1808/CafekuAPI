import type { Request, Response } from "express";
import type { DatasetProvider } from "../data/dataset.js";
import { getInsights } from "../services/insights.service.js";

export function createInsightsController(datasetProvider: DatasetProvider) {
  return {
    getInsights(_req: Request, res: Response): void {
      const store = datasetProvider.getStore();
      res.status(200).json({
        data: getInsights(store)
      });
    }
  };
}

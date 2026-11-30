import type { Request, Response } from "express";
import type { DatasetProvider } from "../data/dataset.js";
import { getSimilarVenues } from "../services/relationships.service.js";
import { getShopById, listShops } from "../services/shops.service.js";
import { venueNotFound } from "../utils/errors.js";
import { validateShopsQuery } from "../validators/shops.validator.js";

function extractRouteId(rawId: string | string[] | undefined): string {
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!id || id.trim().length === 0) {
    throw venueNotFound();
  }
  return id.trim();
}

export function createShopsController(datasetProvider: DatasetProvider) {
  return {
    list(req: Request, res: Response): void {
      const query = validateShopsQuery(req.query as Record<string, unknown>);
      const store = datasetProvider.getStore();
      const result = listShops(store, query);
      res.status(200).json(result);
    },

    getById(req: Request, res: Response): void {
      const id = extractRouteId(req.params.id);
      const store = datasetProvider.getStore();
      const shop = getShopById(store, id);
      res.status(200).json({
        data: shop
      });
    },

    getSimilar(req: Request, res: Response): void {
      const id = extractRouteId(req.params.id);
      const store = datasetProvider.getStore();
      const similar = getSimilarVenues(store, id);
      res.status(200).json({
        data: similar
      });
    }
  };
}

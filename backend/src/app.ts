import cors from "cors";
import express, { type Express } from "express";
import { loadEnvConfig, type EnvConfig } from "./config/env.js";
import {
  createCachedDatasetProvider,
  type DatasetProvider,
  type DatasetStore
} from "./data/dataset.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { requestLogger } from "./middleware/request-logger.js";
import { createDocsHandlers } from "./routes/docs.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createInsightsRouter } from "./routes/insights.routes.js";
import { createMetaRouter } from "./routes/meta.routes.js";
import { createShopsRouter } from "./routes/shops.routes.js";

export interface CreateAppOptions {
  config?: Partial<EnvConfig>;
  datasetProvider?: DatasetProvider;
  store?: DatasetStore;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config: EnvConfig = {
    ...loadEnvConfig(),
    ...options.config
  };

  const datasetProvider: DatasetProvider = options.store
    ? { getStore: () => options.store! }
    : options.datasetProvider ??
      createCachedDatasetProvider(config.datasetPath, {
        includeNeedsReview: config.includeNeedsReview
      });

  const app = express();
  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });

  // CORS: `CORS_ORIGINS=*` allows any origin (public read-only API, no credentials);
  // otherwise only the explicitly listed origins are allowed. Empty = CORS disabled.
  if (config.corsOrigins.length > 0) {
    const allowAnyOrigin = config.corsOrigins.includes("*");
    app.use(
      cors({
        origin: allowAnyOrigin ? "*" : config.corsOrigins,
        methods: ["GET", "HEAD", "OPTIONS"],
        maxAge: 86400
      })
    );
  }

  app.use(requestLogger(config.logRequests));

  const docs = createDocsHandlers(config);
  app.use("/", docs.rootRouter);

  const apiV1 = express.Router();
  apiV1.use("/", docs.v1Router);
  apiV1.use("/health", createHealthRouter());
  apiV1.use("/meta", createMetaRouter(datasetProvider, config));
  apiV1.use("/shops", createShopsRouter(datasetProvider, config));
  apiV1.use("/insights", createInsightsRouter(datasetProvider, config));

  app.use("/api/v1", apiV1);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;

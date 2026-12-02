import { Router, type Request, type Response } from "express";
import type { EnvConfig } from "../config/env.js";
import { openApiSpec } from "../docs/openapi.js";
import { cacheControl } from "../middleware/cache-control.js";

function renderDocsHtml(specUrl: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Jakarta Coffee Atlas — API Documentation</title>
    <style>
      body { margin: 0; padding: 0; }
    </style>
  </head>
  <body>
    <script
      id="api-reference"
      data-url="${specUrl}"
      data-configuration='${JSON.stringify({
        theme: "kepler",
        layout: "modern",
        defaultHttpClient: { targetKey: "shell", clientKey: "curl" },
        hideClientButton: true
      })}'
    ></script>
    <script
      src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.85.0"
      integrity="sha384-AFQZ3EtrUL5WZ6bmH4IJDGTnipFpTk1ot4TwMFuHfnV6KGSF31Q2aXGNuyhu0nNZ"
      crossorigin="anonymous"
    ></script>
  </body>
</html>`;
}

function buildSpecForRequest(req: Request) {
  const host = req.get("host") ?? "";
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  const servers = isLocal
    ? [
        { url: `http://${host}/api/v1`, description: "Local development" },
        {
          url: "https://jakarta-coffee-atlas-api.vercel.app/api/v1",
          description: "Production (Vercel)"
        }
      ]
    : [...openApiSpec.servers];

  return {
    ...openApiSpec,
    servers
  };
}

export function createDocsHandlers(config: EnvConfig) {
  const cache = cacheControl(config.cacheLongSeconds);

  const serveSpec = (req: Request, res: Response): void => {
    res.status(200).json(buildSpecForRequest(req));
  };

  const serveHtml = (_req: Request, res: Response): void => {
    res.status(200).type("text/html; charset=utf-8").send(renderDocsHtml("/api/v1/openapi.json"));
  };

  const rootRouter = Router();
  rootRouter.get("/", (_req, res) => {
    res.redirect(302, "/docs");
  });
  rootRouter.get("/docs", cache, serveHtml);
  rootRouter.get("/openapi.json", cache, serveSpec);

  const v1Router = Router();
  v1Router.get("/docs", cache, serveHtml);
  v1Router.get("/openapi.json", cache, serveSpec);

  return { rootRouter, v1Router };
}

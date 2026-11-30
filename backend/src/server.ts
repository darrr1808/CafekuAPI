import app from "./app.js";
import { loadEnvConfig } from "./config/env.js";

const config = loadEnvConfig();

app.listen(config.port, () => {
  console.info(
    `[api] Jakarta Coffee Atlas API listening on http://localhost:${config.port}/api/v1`
  );
});

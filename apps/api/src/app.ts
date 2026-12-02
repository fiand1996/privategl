import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import { CONFIG } from "./common/config/index.js";
import { requestLogger } from "./common/middleware/request-logger.middleware.js";
import { errorHandler } from "./common/middleware/error.middleware.js";
import { NotFoundError } from "./common/errors/index.js";
import { openApiRouter } from "./common/openapi/router.js";

// Feature Routers
import { healthRouter } from "./features/health/router/health.router.js";
import { authRouter } from "./features/auth/router/auth.router.js";
import { apiKeyRouter } from "./features/api-keys/router/api-key.router.js";
import { settingsRouter } from "./features/settings/router/settings.router.js";
import { backupRouter } from "./features/backups/router/backup.router.js";
import { eventsRouter } from "./features/events/router/events.router.js";
import { userRouter } from "./features/users/router/user.router.js";
import { spaceRouter } from "./features/spaces/router/space.router.js";
import { photoRouter } from "./features/photos/router/photo.router.js";
import { albumRouter } from "./features/albums/router/album.router.js";
import { folderRouter } from "./features/folders/router/folder.router.js";
import { exploreRouter } from "./features/explore/router/explore.router.js";
import { peopleRouter } from "./features/people/router/people.router.js";
import { tagRouter } from "./features/tags/router/tag.router.js";
import { libraryRouter } from "./features/libraries/router/library.router.js";
import { momentRouter } from "./features/moments/router/moment.router.js";
import { mlRouter } from "./features/ml/router/ml.router.js";
import { assistantRouter } from "./features/assistant/router/assistant.router.js";

const app = express();

// 1. Cross-Origin Resource Sharing
app.use(
  cors({
    origin: CONFIG.CORS_ORIGIN === "*" ? true : CONFIG.CORS_ORIGIN,
    credentials: true,
  })
);

// 2. Request Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 3. Structured Request Logging (Pino)
app.use(requestLogger);

// 4. API v1 Routes
const apiRouter = express.Router();
apiRouter.use("/health", healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/api-keys", apiKeyRouter);
apiRouter.use("/settings", settingsRouter);
apiRouter.use("/backups", backupRouter);
apiRouter.use("/events", eventsRouter);
apiRouter.use("/users", userRouter);
apiRouter.use("/spaces", spaceRouter);
apiRouter.use("/photos", photoRouter);
apiRouter.use("/albums", albumRouter);
apiRouter.use("/folders", folderRouter);
apiRouter.use("/explore", exploreRouter);
apiRouter.use("/people", peopleRouter);
apiRouter.use("/tags", tagRouter);
apiRouter.use("/libraries", libraryRouter);
apiRouter.use("/moments", momentRouter);
apiRouter.use("/ml", mlRouter);
apiRouter.use("/assistant", assistantRouter);

app.use(CONFIG.API_PREFIX, apiRouter);

if (CONFIG.ENABLE_SWAGGER) {
  app.use("/api", openApiRouter);
}

// 5. Static Web UI Serving (Production All-in-One)
const webDistCandidates = [
  process.env.WEB_DIST_DIR,
  path.resolve("./apps/web/dist"),
  path.resolve("../web/dist"),
  path.resolve("../../apps/web/dist"),
  path.resolve("./public"),
].filter((p): p is string => Boolean(p && fs.existsSync(p)));

if (webDistCandidates.length > 0) {
  const staticPath = webDistCandidates[0];
  app.use(express.static(staticPath));

  // SPA Fallback for client-side routing
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    if (req.path.startsWith("/api")) return next();

    const indexHtml = path.join(staticPath, "index.html");
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      next();
    }
  });
}

// 6. 404 Handler for undefined API routes
app.use("/api", (req) => {
  throw new NotFoundError(`Endpoint ${req.method} ${req.originalUrl} not found`);
});

// 7. Global Error Handler
app.use(errorHandler);

export default app;

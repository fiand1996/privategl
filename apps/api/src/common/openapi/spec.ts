import { CONFIG } from "../config/index.js";
import {
  AUTH_SECURITY,
  queryParamsFromZod,
  RouteDoc,
  SPACE_HEADER_PARAM,
  zodToOpenApiSchema,
} from "./helpers.js";

// Per-feature OpenAPI route definitions
import { healthOpenApiRoutes } from "../../features/health/health.openapi.js";
import { authOpenApiRoutes } from "../../features/auth/auth.openapi.js";
import { apiKeyOpenApiRoutes } from "../../features/api-keys/api-key.openapi.js";
import { settingsOpenApiRoutes } from "../../features/settings/settings.openapi.js";
import { backupOpenApiRoutes } from "../../features/backups/backup.openapi.js";
import { eventsOpenApiRoutes } from "../../features/events/events.openapi.js";
import { userOpenApiRoutes } from "../../features/users/user.openapi.js";
import { spaceOpenApiRoutes } from "../../features/spaces/space.openapi.js";
import { libraryOpenApiRoutes } from "../../features/libraries/library.openapi.js";
import { photoOpenApiRoutes } from "../../features/photos/photo.openapi.js";
import { albumOpenApiRoutes } from "../../features/albums/album.openapi.js";
import { folderOpenApiRoutes } from "../../features/folders/folder.openapi.js";
import { exploreOpenApiRoutes } from "../../features/explore/explore.openapi.js";
import { momentOpenApiRoutes } from "../../features/moments/moment.openapi.js";
import { peopleOpenApiRoutes } from "../../features/people/people.openapi.js";
import { tagOpenApiRoutes } from "../../features/tags/tag.openapi.js";
import { mlOpenApiRoutes } from "../../features/ml/ml.openapi.js";
import { assistantOpenApiRoutes } from "../../features/assistant/assistant.openapi.js";

const ROUTES: RouteDoc[] = [
  ...healthOpenApiRoutes,
  ...authOpenApiRoutes,
  ...apiKeyOpenApiRoutes,
  ...settingsOpenApiRoutes,
  ...backupOpenApiRoutes,
  ...eventsOpenApiRoutes,
  ...userOpenApiRoutes,
  ...spaceOpenApiRoutes,
  ...libraryOpenApiRoutes,
  ...photoOpenApiRoutes,
  ...albumOpenApiRoutes,
  ...folderOpenApiRoutes,
  ...exploreOpenApiRoutes,
  ...momentOpenApiRoutes,
  ...peopleOpenApiRoutes,
  ...tagOpenApiRoutes,
  ...mlOpenApiRoutes,
  ...assistantOpenApiRoutes,
];

let cachedSpec: Record<string, unknown> | null = null;

function buildOperation(route: RouteDoc): Record<string, unknown> {
  const parameters = [
    ...(route.spaceScoped ? [SPACE_HEADER_PARAM] : []),
    ...(route.params ?? []),
    ...(route.querySchema ? queryParamsFromZod(route.querySchema) : []),
  ];

  const descriptionParts: string[] = [];
  if (route.description) descriptionParts.push(route.description);
  if (route.role) {
    descriptionParts.push(
      route.role === "admin"
        ? "Requires `admin` user role."
        : `Requires Space role \`${route.role}\` (or higher).`
    );
  }

  const statusKey = String(route.status ?? 200);
  const responseMediaType = route.responseContentType ?? "application/json";
  const responseSchema =
    responseMediaType === "application/json"
      ? route.responseSchema
        ? {
            type: "object",
            properties: {
              success: { type: "boolean", enum: [true] },
              data: zodToOpenApiSchema(route.responseSchema, "output"),
              meta: { type: "object", additionalProperties: true },
            },
            required: ["success", "data"],
          }
        : { $ref: "#/components/schemas/ApiSuccessResponse" }
      : responseMediaType === "text/event-stream"
        ? { type: "string" }
        : { type: "string", format: "binary" };

  return {
    tags: [route.tag],
    summary: route.summary,
    ...(descriptionParts.length > 0 ? { description: descriptionParts.join(" ") } : {}),
    security: route.auth === false ? [] : AUTH_SECURITY,
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(route.bodySchema
      ? {
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: zodToOpenApiSchema(route.bodySchema),
              },
            },
          },
        }
      : route.binaryBodyDescription
        ? {
            requestBody: {
              required: true,
              content: {
                "application/octet-stream": {
                  schema: {
                    type: "string",
                    format: "binary",
                    description: route.binaryBodyDescription,
                  },
                },
              },
            },
          }
        : {}),
    responses: {
      [statusKey]: {
        description: route.responseDescription ?? "Successful response",
        content: {
          [responseMediaType]: {
            schema: responseSchema,
          },
        },
      },
      ...(route.auth === false
        ? {}
        : {
            "401": {
              description: "Missing or invalid JWT token / API key",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiErrorResponse" },
                },
              },
            },
          }),
      "400": {
        description: "Validation or request error",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ApiErrorResponse" },
          },
        },
      },
    },
  };
}

/**
 * Builds and caches the OpenAPI 3.1.0 document from per-feature route definitions.
 */
export function buildOpenApiSpec(): Record<string, unknown> {
  if (cachedSpec) return cachedSpec;

  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of ROUTES) {
    const fullPath = `${CONFIG.API_PREFIX}${route.path}`;
    paths[fullPath] ??= {};
    paths[fullPath][route.method] = buildOperation(route);
  }

  cachedSpec = {
    openapi: "3.1.0",
    info: {
      title: "PrivateGL API",
      version: CONFIG.APP_VERSION,
      description:
        "REST API documentation for PrivateGL — self-hosted multi-space photo & media gallery, directory scanner, photo editor, and optional ML service integration.",
    },
    servers: [{ url: "/", description: "Current server" }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
        ApiKeyHeader: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
        },
        ApiKeyQuery: {
          type: "apiKey",
          in: "query",
          name: "api_key",
        },
        TokenQuery: {
          type: "apiKey",
          in: "query",
          name: "token",
          description: "Signed JWT query parameter for <img>/<video>/EventSource streams",
        },
      },
      schemas: {
        ApiSuccessResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", enum: [true] },
            data: {},
            meta: { type: "object", additionalProperties: true },
          },
          required: ["success"],
        },
        ApiErrorResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", enum: [false] },
            error: {
              type: "object",
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                details: {},
              },
              required: ["code", "message"],
            },
          },
          required: ["success", "error"],
        },
      },
    },
    paths,
  };

  return cachedSpec;
}

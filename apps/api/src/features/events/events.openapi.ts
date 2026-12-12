import { SseEventType } from "@repo/contracts";
import { z } from "zod";
import { queryParam, type RouteDoc } from "../../common/openapi/helpers.js";

const BroadcastEventSchema = z.object({
  event: z.enum(SseEventType).default(SseEventType.SYSTEM_NOTICE),
  message: z.string().min(1).max(500),
  data: z.record(z.string(), z.unknown()).optional(),
});

export const eventsOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/events",
    tag: "Events",
    summary: "Subscribe to real-time Server-Sent Events (SSE)",
    auth: false,
    params: [
      queryParam(
        "token",
        { type: "string" },
        "Optional JWT token for authenticated SSE updates",
      ),
    ],
    responseContentType: "text/event-stream",
    responseDescription:
      "SSE stream emitting scan, media, tag, people, and ML events",
  },
  {
    method: "post",
    path: "/events/broadcast",
    tag: "Events",
    summary: "Broadcast an SSE notification event",
    auth: false,
    bodySchema: BroadcastEventSchema,
  },
];

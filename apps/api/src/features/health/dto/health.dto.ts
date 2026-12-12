import { SystemQueueAction, SystemQueueId } from "@repo/contracts";
import { z } from "zod";

export const QueueActionParamsSchema = z.object({
  queueId: z.enum(SystemQueueId),
  action: z.enum(SystemQueueAction),
});

export type QueueActionParamsInput = z.infer<typeof QueueActionParamsSchema>;

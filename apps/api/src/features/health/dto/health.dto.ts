import { z } from "zod";
import { SystemQueueAction, SystemQueueId } from "@repo/contracts";

export const QueueActionParamsSchema = z.object({
  queueId: z.nativeEnum(SystemQueueId),
  action: z.nativeEnum(SystemQueueAction),
});

export type QueueActionParamsInput = z.infer<typeof QueueActionParamsSchema>;

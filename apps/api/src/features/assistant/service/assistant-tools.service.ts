import type { LlmToolDefinition } from "../provider/assistant-provider.types.js";
import {
  AssistantToolExecutionContext,
  AssistantToolExecutionOutcome,
  parseArgs,
} from "../helper/assistant-tool-args.helper.js";
import { buildToolDefinitions } from "../helper/assistant-tool-definitions.js";
import { executeReadTool } from "./assistant-read-tools.service.js";
import { executeWriteProposalTool } from "./assistant-write-tools.service.js";

export type { AssistantToolExecutionContext, AssistantToolExecutionOutcome };

export class AssistantToolsService {
  public static getToolDefinitions(
    ctx: AssistantToolExecutionContext
  ): LlmToolDefinition[] {
    return buildToolDefinitions(ctx);
  }

  public static async executeTool(
    name: string,
    rawArgs: string,
    ctx: AssistantToolExecutionContext
  ): Promise<AssistantToolExecutionOutcome> {
    const args = parseArgs(rawArgs);

    const readOutcome = await executeReadTool(name, args, ctx);
    if (readOutcome) return readOutcome;

    const writeOutcome = await executeWriteProposalTool(name, args, ctx);
    if (writeOutcome) return writeOutcome;

    return {
      llmResultJson: JSON.stringify({ error: `Unknown tool: ${name}` }),
      summary: "Unsupported action",
    };
  }
}

import { z } from "zod";
import { ensureDuplicateDetectionRules } from "../../constants/prompts";
import type { LanguageModelProvider } from "../mcp/language-model-provider";
import { PromptManager, type PromptSummary } from "../prompt/prompt-manager";
import { UserInteractionService } from "../user-interaction/user-interaction-service";
import { defaultProjectPrompt } from "./prompts";
import { WorkflowCancelledError } from "./workflow-cancelled-error";

export interface PromptSelectionResult {
  id: string;
  name: string;
  description?: string;
  source: "local" | "remote";
  reason: string;
  confident: boolean;
}

export class PromptSelectionService {
  private static instance: PromptSelectionService;

  private constructor() {}

  public static getInstance(): PromptSelectionService {
    if (!PromptSelectionService.instance) {
      PromptSelectionService.instance = new PromptSelectionService();
    }
    return PromptSelectionService.instance;
  }

  public async getConfirmedProjectDetails(
    languageModelProvider: LanguageModelProvider,
    transcriptText: string,
    shaveId?: string,
    signal?: AbortSignal,
  ) {
    const promptManager = PromptManager.getInstance();
    const { prompts: projectPrompts, portalUnavailable } = await promptManager.getAllPrompts();
    if (!projectPrompts.length) {
      console.warn("[PromptSelectionService] No project prompts available for selection");
      return null;
    }

    // Use LLM to select the most relevant project based on video transcription. While the portal's
    // projects are missing the right one may not be in the list, so only the user can choose.
    const suggestedProject = portalUnavailable
      ? undefined
      : await this.selectProjectPrompt(languageModelProvider, projectPrompts, transcriptText);

    // Confirm the suggestion with the user unless YOLO mode or per-shave auto-approve skips
    // confirmation. Without a suggestion, or with an unsure one, the user is always asked.
    const selectedProject = await this.confirmSelectionWithUser(
      suggestedProject,
      projectPrompts,
      portalUnavailable,
      shaveId,
      signal,
    );
    if (!selectedProject) return null;

    const projectDetails = await promptManager.getProjectDetails(
      selectedProject.id,
      selectedProject.source,
    );

    if (projectDetails) {
      // use default prompt if project doesn't have a custom one
      projectDetails.desktopAgentProjectPrompt ||= defaultProjectPrompt;
      // #862: guarantee the deleted-item duplicate-detection guidance is present regardless of the
      // prompt's source. Stored local/custom and remote portal prompts skip the default fallback,
      // so without this they would never carry the rules (idempotent — defaults already include it).
      projectDetails.desktopAgentProjectPrompt = ensureDuplicateDetectionRules(
        projectDetails.desktopAgentProjectPrompt,
      );
      return {
        ...projectDetails,
        selectionReason: selectedProject.reason,
        projectSource: selectedProject.source,
      };
    }

    return projectDetails;
  }

  private async confirmSelectionWithUser(
    selectedProject: PromptSelectionResult | undefined,
    allProjects: PromptSummary[],
    portalUnavailable: boolean,
    shaveId?: string,
    signal?: AbortSignal,
  ): Promise<PromptSelectionResult | undefined> {
    try {
      // Send project selection to user for confirmation, allowing them to change the selection if they want
      // The UserInteractionService handles logic for yolo/wait/ask modes internally
      const userResponse = await UserInteractionService.getInstance().requestProjectSelection(
        {
          selectedProject: selectedProject && {
            id: selectedProject.id,
            name: selectedProject.name,
            description: selectedProject.description,
            reason: selectedProject.reason,
            source: selectedProject.source,
            confident: selectedProject.confident,
          },
          allProjects: allProjects.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            source: p.source,
          })),
          portalUnavailable,
        },
        { shaveId, signal },
      );
      if (signal?.aborted) throw new WorkflowCancelledError();

      // The user stopped the run from the dialog instead of picking a prompt. This must abort
      // the workflow, not fall through to the AI's suggestion below — hence a throw rather than
      // a return, and hence the rethrow in the catch, which otherwise swallows everything.
      if (userResponse.kind === "stop") {
        throw new WorkflowCancelledError();
      }

      // Update selected project if user changed it
      if (userResponse.projectId !== selectedProject?.id) {
        const newProject = allProjects.find((p) => p.id === userResponse.projectId);
        if (newProject) {
          const updatedProject = {
            id: newProject.id,
            name: newProject.name,
            description: newProject.description,
            reason: "User manually selected this project.",
            source: newProject.source,
            confident: true,
          };
          console.log("User changed project to:", updatedProject);
          return updatedProject;
        }
      }
    } catch (error) {
      if (error instanceof WorkflowCancelledError) {
        throw error;
      }
      console.error("Project selection interaction failed or was cancelled:", error);
    }

    return selectedProject;
  }

  public async selectProjectPrompt(
    languageModelProvider: LanguageModelProvider,
    promptSummaries: PromptSummary[],
    videoTranscription: string,
  ): Promise<PromptSelectionResult | undefined> {
    if (!videoTranscription?.trim()) {
      console.warn("[PromptSelectionService] Empty video transcription provided");
      return undefined;
    }

    const projectsList = promptSummaries
      .map((p) => `- ID: ${p.id}\n  Name: ${p.name}\n  Description: ${p.description || "N/A"}`)
      .join("\n\n");

    const systemPrompt = `You are an AI assistant helping to select the most relevant project for a video transcription.
Your task is to analyze the user's video transcription and match it to one of the most relevant projects based on the project name and description.
If no project is a good match, try your best to provide a reason why.

The transcription comes from speech recognition, so product and project names are often misheard.
Also say whether you are confident. A wrong project puts the work item in the wrong place, while asking the user costs one click, so when in doubt you are not confident.
You are confident only if the user says the project's full name in the exact words (ignoring case, spaces, punctuation and a company prefix), or if what they describe can only belong to that one project.
You are not confident in any of these cases, even if your guess is probably right:
- The name in the transcription only sounds like or resembles the project's name, or has other words in it.
- The user only says part of the name, and that part also occurs in the name of another project.
- The match relies on words like "test" or "bug" that describe the request, not the project.
- Another project could also fit, or the user names a project that is not in the list.

format example:
{
  "id": "the id of the selected project, or '0000-0000-0000-0000' if no project is relevant",
  "reason": "a brief explanation of why this project was selected or why no project was selected",
  "confident": true or false
}

Available Projects:
${projectsList}`;

    try {
      if (!languageModelProvider) {
        throw new Error("[PromptSelectionService]: LLM client not initialized");
      }

      const selectedProjectPromptSchema = z.object({
        id: z.string(),
        reason: z.string().describe("The reason why this project was selected"),
        confident: z
          .boolean()
          .describe("Whether this is certainly the right project, rather than a guess"),
      });

      const result = await languageModelProvider.generateObject(
        `Please select the best matching project for this transcription:\n\n"${videoTranscription}"`,
        selectedProjectPromptSchema,
        systemPrompt,
      );

      return this.mapLlmResultToProject(result, promptSummaries);
    } catch (error) {
      console.error("[ProjectSelectionService] Failed to select project prompt:", error);
      return undefined;
    }
  }

  private mapLlmResultToProject(
    result: { id?: string; reason?: string; confident?: boolean } | undefined,
    promptSummaries: PromptSummary[],
  ): PromptSelectionResult | undefined {
    if (result?.id) {
      const matchedProject = promptSummaries.find((p) => p.id === result.id);
      if (matchedProject) {
        return {
          id: matchedProject.id,
          name: matchedProject.name,
          description: matchedProject.description,
          reason: result.reason || "Project selected by AI",
          source: matchedProject.source,
          confident: result.confident ?? false,
        };
      }
    }

    console.warn(
      `[PromptSelectionService] No project matched (id: ${result?.id}): ${result?.reason ?? "no reason given"}`,
    );
    return undefined;
  }
}

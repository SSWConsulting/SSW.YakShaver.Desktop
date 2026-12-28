import { z } from "zod";
import { i18n } from "@/i18n";

export const PROMPT_NAME_MAX = 100;
export const PROMPT_DESCRIPTION_MAX = 200;

export const promptFormSchema = z.object({
  name: z
    .string()
    .min(1, { error: () => i18n.t("settings:prompts.nameRequired") })
    .max(PROMPT_NAME_MAX, {
      error: () => i18n.t("settings:prompts.nameTooLong", { max: PROMPT_NAME_MAX }),
    })
    .trim(),
  description: z
    .string()
    .max(PROMPT_DESCRIPTION_MAX, {
      error: () => i18n.t("settings:prompts.descriptionTooLong", { max: PROMPT_DESCRIPTION_MAX }),
    })
    .trim()
    .optional(),
  content: z
    .string()
    .min(1, { error: () => i18n.t("settings:prompts.contentRequired") })
    .trim(),
  selectedMcpServerIds: z.array(z.string()).optional(),
});

export type PromptFormValues = z.infer<typeof promptFormSchema>;

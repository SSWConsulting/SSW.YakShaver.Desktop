import { Brain, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type ParsedResult, RawTextDisplay } from "./FinalResultPanel";

interface ReasoningStepProps {
  reasoning: string;
}

export function ReasoningStep({ reasoning }: ReasoningStepProps) {
  const { t } = useTranslation("workflow");
  // Reasoning is normally a JSON-encoded `{ type, text }` payload, but fall back to rendering the
  // raw string when it isn't valid JSON so plain-text reasoning never renders blank.
  let parsed: ParsedResult = {};

  try {
    parsed = JSON.parse(reasoning);
  } catch {
    parsed = { text: reasoning };
  }

  return (
    <details className="group space-y-1" open>
      <summary className="flex items-center gap-2 cursor-pointer hover:text-primary/90 list-none [&::-webkit-details-marker]:hidden">
        <Brain className="w-4 h-4" />
        <span>{t("steps.reasoning")}</span>
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90 ml-auto" />
      </summary>
      <div className="ml-4 text-xs">
        <RawTextDisplay content={(parsed.text ?? "") as string} />
      </div>
    </details>
  );
}

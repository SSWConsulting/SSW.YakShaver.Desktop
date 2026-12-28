import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { deepParseJson } from "@/utils";

interface JsonDetailsProps {
  label: string;
  data: unknown;
  className?: string;
  summaryClassName?: string;
  contentClassName?: string;
}

/** A collapsed JSON value, only parsed and formatted the first time it is opened. */
export function JsonDetails({
  label,
  data,
  className,
  summaryClassName,
  contentClassName,
}: JsonDetailsProps) {
  const { t } = useTranslation("common");
  const [content, setContent] = useState<string | null>(null);

  const handleToggle = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open && content === null) {
      setContent(JSON.stringify(deepParseJson(data), null, 2));
    }
  };

  return (
    <details className={cn("text-xs group", className)} onToggle={handleToggle}>
      <summary
        className={cn(
          "flex items-center gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden",
          summaryClassName,
        )}
      >
        <span>{label}</span>
        <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
      </summary>
      <pre className={cn("mt-1 p-2 bg-black rounded overflow-x-auto", contentClassName)}>
        {content ?? t("loading")}
      </pre>
    </details>
  );
}

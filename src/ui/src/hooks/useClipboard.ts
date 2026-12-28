import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { i18n } from "@/i18n";

export const useClipboard = (duration = 2000) => {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const copyToClipboard = useCallback(
    async (text: string | null, message?: string) => {
      try {
        await navigator.clipboard.writeText(text ?? "");
        setCopied(true);
        toast.success(message ?? i18n.t("common:copied"));

        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        timeoutRef.current = setTimeout(() => setCopied(false), duration);
      } catch {
        toast.error(i18n.t("common:copyFailed"));
      }
    },
    [duration],
  );

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return { copied, copyToClipboard };
};

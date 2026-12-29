import { Ban, CheckCircle2, TriangleAlert, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { LoadingState } from "../common/LoadingState";

interface SuccessDetails {
  username?: string;
  scopes?: string[];
  rateLimitRemaining?: number;
}

interface HealthStatusProps extends React.HTMLAttributes<HTMLDivElement> {
  isDisabled: boolean;
  isChecking: boolean;
  isHealthy: boolean;
  successMessage?: string;
  successDetails?: SuccessDetails;
  error?: string;
  authFailed?: boolean;
}

export const HealthStatus = React.forwardRef<HTMLDivElement, HealthStatusProps>(
  (
    {
      className,
      isDisabled,
      isChecking,
      isHealthy,
      successMessage,
      successDetails,
      error,
      authFailed,
      ...props
    },
    ref,
  ) => {
    const { t } = useTranslation("workflow");
    const [animating, setAnimating] = React.useState(false);
    const prevIsHealthy = React.useRef(false);

    React.useEffect(() => {
      if (isHealthy && !prevIsHealthy.current) {
        setAnimating(true);
        const timer = setTimeout(() => setAnimating(false), 600);
        prevIsHealthy.current = true;
        return () => clearTimeout(timer);
      }
      prevIsHealthy.current = isHealthy;
    }, [isHealthy]);

    if (isDisabled && !isChecking) {
      return (
        <div
          ref={ref}
          className={cn("group relative flex items-center gap-2", className)}
          {...props}
        >
          <Ban className="h-5 w-5 text-gray-600" />
          <span className="invisible group-hover:visible absolute left-0 top-6 z-10 w-max max-w-xs rounded bg-neutral-800 px-2 py-1 text-xs shadow-lg">
            {t("health.disabled")}
          </span>
        </div>
      );
    }

    if (isChecking) {
      return (
        <div
          ref={ref}
          className={cn("group relative flex items-center gap-2", className)}
          {...props}
        >
          <LoadingState
            inline
            className="h-5 w-5 text-white/50"
            label={t("health.checkingLabel")}
          />
          <span className="invisible group-hover:visible absolute left-0 top-6 z-10 w-max max-w-xs rounded bg-neutral-800 px-2 py-1 text-xs shadow-lg">
            {t("health.checking")}
          </span>
        </div>
      );
    }

    if (isHealthy) {
      return (
        <div
          ref={ref}
          className={cn("group relative flex items-center gap-2", className)}
          {...props}
        >
          <CheckCircle2 className={cn("h-5 w-5 text-green-400", animating && "animate-tick-pop")} />
          <div className="invisible group-hover:visible absolute left-0 top-6 z-10 w-max max-w-xs rounded bg-neutral-800 px-2 py-2 text-xs shadow-lg break-words whitespace-normal">
            {successDetails ? (
              <div className="space-y-1">
                <div className="font-semibold text-green-400">{t("health.tokenValid")}</div>
                {successDetails.username ? (
                  <div>
                    <span className="text-white/80">{t("health.user")}</span>{" "}
                    {successDetails.username}
                  </div>
                ) : null}
                {successDetails.scopes && successDetails.scopes.length > 0 ? (
                  <div>
                    <span className="text-white/80">{t("health.scopes")}</span>{" "}
                    <span className="font-mono">{successDetails.scopes.join(", ")}</span>
                  </div>
                ) : null}
                {typeof successDetails.rateLimitRemaining === "number" ? (
                  <div>
                    <span className="text-white/80">{t("health.rateLimit")}</span>{" "}
                    {successDetails.rateLimitRemaining}
                  </div>
                ) : null}
              </div>
            ) : (
              <span>{successMessage}</span>
            )}
          </div>
        </div>
      );
    }

    if (authFailed) {
      return (
        <div
          ref={ref}
          className={cn("group relative flex items-center gap-2", className)}
          {...props}
        >
          <TriangleAlert className="h-5 w-5 text-warning" aria-label={t("health.authFailed")} />
          <div className="invisible group-hover:visible absolute left-0 top-6 z-10 w-max max-w-48 rounded bg-neutral-800 px-2 py-2 text-xs shadow-lg break-words whitespace-normal">
            <div className="font-semibold text-warning">{t("health.authFailed")}</div>
            {error ? <div className="text-white/90">{error}</div> : null}
          </div>
          <span className="sr-only">{t("health.authFailed")}</span>
        </div>
      );
    }

    return (
      <div ref={ref} className={cn("group relative flex items-center gap-2", className)} {...props}>
        <X
          className="h-5 w-5 text-ssw-red"
          aria-label={error ? t("health.unhealthyWithError", { error }) : t("health.unhealthy")}
        />
        <div className="invisible group-hover:visible absolute left-0 top-6 z-10 w-max max-w-48 rounded bg-neutral-800 px-2 py-2 text-xs shadow-lg break-words whitespace-normal">
          <div className="font-semibold text-ssw-red">{t("health.unhealthy")}</div>
          {error ? <div className="text-white/90">{error}</div> : null}
        </div>
        {error ? (
          <span className="sr-only">{t("health.unhealthyWithError", { error })}</span>
        ) : null}
      </div>
    );
  },
);

HealthStatus.displayName = "HealthStatus";

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { ConnectorPosition, OnboardingStep, StepStatus } from "@/types/onboarding";
import { STEPS } from "@/types/onboarding";
import logo from "/logos/SQ-YakShaver-LogoIcon-Red.svg?url";

interface OnboardingSidebarProps {
  connectorPositions: ConnectorPosition[];
  stepListRef: React.RefObject<HTMLDivElement | null>;
  stepIconRefs: React.MutableRefObject<(HTMLDivElement | null)[]>;
  getSidebarStepStatus: (step: OnboardingStep) => StepStatus;
}

export function OnboardingSidebar({
  connectorPositions,
  stepListRef,
  stepIconRefs,
  getSidebarStepStatus,
}: OnboardingSidebarProps) {
  const { t } = useTranslation("onboarding");
  return (
    <div className="hidden md:flex flex-col items-center md:w-[360px] lg:w-[440px] xl:w-[480px] h-full bg-[#1C0D05] rounded-md px-5 pt-[150px] pb-[150px]">
      <div className="w-[300px]">
        {/* Logo */}
        <div className="flex items-center mb-3">
          <img src={logo} alt="YakShaver" className="w-20 h-auto pr-2.5" />
          <span className="text-3xl font-bold text-ssw-red">Yak</span>
          <span className="text-3xl">Shaver</span>
        </div>
        <p className="text-base font-normal leading-5 text-white/[0.76] pb-6">{t("intro")}</p>

        <div ref={stepListRef} className="relative flex gap-10 flex-col">
          {connectorPositions.map((position, index) => {
            const nextSidebarStep = STEPS[index + 1];
            if (!nextSidebarStep) return null;

            const status = getSidebarStepStatus(nextSidebarStep);

            return (
              <div
                key={`connector-${nextSidebarStep.id}`}
                className={`absolute w-px transition-colors duration-300 ${
                  status === "pending" ? "bg-[#432A1D]" : "bg-[#75594B]"
                }`}
                style={{
                  left: position.left,
                  top: position.top,
                  height: position.height,
                }}
              />
            );
          })}

          {STEPS.map((step, index) => {
            const status = getSidebarStepStatus(step);
            const isCurrent = status === "current";

            return (
              <div
                key={step.id}
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "-mx-3 flex gap-8 rounded-lg px-3 py-2 transition-colors duration-300",
                  isCurrent && "bg-ssw-red/10 ring-1 ring-inset ring-ssw-red/40",
                )}
              >
                <div className="flex flex-col items-center">
                  <div
                    ref={(element) => {
                      stepIconRefs.current[index] = element;
                    }}
                    className={cn(
                      "flex h-10 w-10 items-center justify-center rounded-full transition-colors duration-300",
                      isCurrent
                        ? "bg-ssw-red shadow-sm ring-1 ring-inset ring-white/30"
                        : status === "pending"
                          ? "bg-[#432A1D]"
                          : "bg-[#75594B]",
                    )}
                  >
                    <img
                      src={step.icon}
                      alt={t(`steps.${step.textKey}.title`)}
                      className={`w-6 h-6 transition-opacity duration-300 ${
                        status === "pending" ? "opacity-40" : "opacity-100"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex flex-col justify-center w-[219px]">
                  <p
                    className={cn(
                      "text-sm font-medium leading-5 transition-colors duration-300",
                      isCurrent
                        ? "font-semibold text-white"
                        : status === "pending"
                          ? "text-white/[0.65]"
                          : "text-white/[0.98]",
                    )}
                  >
                    {t(`steps.${step.textKey}.title`)}
                    {isCurrent && <span className="sr-only"> {t("currentStep")}</span>}
                  </p>
                  <p className="text-sm font-normal leading-5 text-white/[0.55]">
                    {t(`steps.${step.textKey}.sidebarDescription`)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

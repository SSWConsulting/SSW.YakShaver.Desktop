import { HelpCircle } from "lucide-react";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { StepHandlers } from "@/types/onboarding";
import { LLM_STEP_ID, MCP_STEP_ID, STEPS, VIDEO_STEP_ID } from "@/types/onboarding";
import { ONBOARDING_COMPLETED_KEY } from "../../constants/onboarding";
import { useOnboardingWizard } from "../../hooks/useOnboardingWizard";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { LLMStep } from "./LLMStep";
import { MCPStep } from "./MCPStep";
import { OnboardingLanguageSelect } from "./OnboardingLanguageSelect";
import { OnboardingSidebar } from "./OnboardingSidebar";
import { StepFooter } from "./StepFooter";
import { VideoHostingStep } from "./VideoHostingStep";

interface OnboardingWizardProps {
  onVisibilityChange?: (isVisible: boolean) => void;
}

// Utility function to reset onboarding (can be called from settings)
export const resetOnboarding = () => {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.removeItem(ONBOARDING_COMPLETED_KEY);
};

interface StepLayoutWrapperProps {
  currentStep: number;
  children: ReactNode;
}

function StepLayoutWrapper({ currentStep, children }: StepLayoutWrapperProps) {
  if (currentStep === LLM_STEP_ID) {
    return (
      <ScrollArea className="w-full h-full [&>[data-radix-scroll-area-viewport]>div]:min-h-full [&>[data-radix-scroll-area-viewport]>div]:!flex [&>[data-radix-scroll-area-viewport]>div]:items-center">
        <div className="flex flex-col items-center w-full px-20 py-10">{children}</div>
      </ScrollArea>
    );
  }

  if (currentStep === MCP_STEP_ID) {
    return (
      <ScrollArea className="w-full h-full">
        <div className="flex flex-col px-20 py-40">{children}</div>
      </ScrollArea>
    );
  }

  return <div className="flex flex-col w-full px-20 py-40">{children}</div>;
}

export function OnboardingWizard({ onVisibilityChange }: OnboardingWizardProps) {
  const { t } = useTranslation("onboarding");
  const [isMcpFormOpen, setIsMcpFormOpen] = useState(false);
  const [stepIsReady, setStepIsReady] = useState(false);
  const wizard = useOnboardingWizard({ onVisibilityChange });
  const handlersRef = useRef<StepHandlers | null>(null);

  const registerHandlers = useCallback((handlers: StepHandlers) => {
    handlersRef.current = handlers;
    setStepIsReady(handlers.isReady);
  }, []);

  const handleNext = async () => {
    setStepIsReady(false); // disable immediately to prevent duplicate clicks
    const isValid = (await handlersRef.current?.validate()) ?? true;
    if (!isValid) {
      setStepIsReady(handlersRef.current?.isReady ?? false); // restore on failure
      return;
    }

    if (wizard.currentStep === STEPS.length) {
      wizard.completeOnboarding();
      return;
    }
    wizard.goToNextStep();
  };

  const handlePrevious = () => {
    wizard.goToPreviousStep();
  };

  if (!wizard.isVisible) return null;

  const currentStepData = STEPS[wizard.currentStep - 1];

  const rightPanelContent = (
    <div className="flex flex-col w-full max-w-[599px]">
      {/* Step indicator */}
      <div className="px-6">
        <p className="text-sm font-medium leading-6 text-white">
          {t("stepOf", { step: wizard.currentStep, total: STEPS.length })}
        </p>
      </div>

      {/* Card header */}
      <div className="flex flex-col gap-1.5 p-6 w-full">
        <div className="flex items-center gap-1.5">
          <p className="text-2xl font-semibold leading-6 tracking-[-0.015em] text-white/[0.98]">
            {t(`steps.${currentStepData.textKey}.title`)}
          </p>
          {wizard.currentStep === MCP_STEP_ID && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5 text-white/50 hover:bg-transparent hover:text-white/80 focus-visible:ring-white/30"
                  aria-label={t("mcpHelp.label")}
                >
                  <HelpCircle className="size-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                sideOffset={8}
                className="max-w-xs whitespace-normal bg-black text-left text-pretty leading-4 text-white [&_svg]:!hidden"
              >
                {t("mcpHelp.text")}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <p className="text-sm font-normal leading-5 text-white/[0.56]">
          {t(`steps.${currentStepData.textKey}.description`)}
        </p>
      </div>

      {/* Card content */}
      <div className="flex flex-col gap-6 px-6 pb-6 w-full">
        {wizard.currentStep === VIDEO_STEP_ID && (
          <VideoHostingStep onRegisterHandlers={registerHandlers} />
        )}
        {wizard.currentStep === LLM_STEP_ID && <LLMStep onRegisterHandlers={registerHandlers} />}
        {wizard.currentStep === MCP_STEP_ID && (
          <MCPStep onFormOpenChange={setIsMcpFormOpen} onRegisterHandlers={registerHandlers} />
        )}
      </div>

      {/* Card footer */}
      {!isMcpFormOpen && (
        <StepFooter
          currentStep={wizard.currentStep}
          isNextDisabled={!stepIsReady}
          onNext={handleNext}
          onPrevious={handlePrevious}
        />
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[40] flex items-center justify-center">
      <div className="fixed inset-0 bg-[url('/background/YakShaver-Background.jpg')] bg-cover bg-center bg-no-repeat" />

      <div className="relative flex w-full max-w-[1295px] h-[840px] max-h-full bg-black/[0.44] border border-white/[0.24] rounded-lg shadow-sm p-2.5 gap-10">
        <OnboardingSidebar
          connectorPositions={wizard.connectorPositions}
          stepListRef={wizard.stepListRef}
          stepIconRefs={wizard.stepIconRefs}
          getSidebarStepStatus={wizard.getSidebarStepStatus}
        />
        <div className="flex flex-col flex-1 min-w-0 h-full">
          <StepLayoutWrapper currentStep={wizard.currentStep}>
            {rightPanelContent}
          </StepLayoutWrapper>
        </div>
        <div className="absolute top-6 right-6 rounded-md bg-background">
          <OnboardingLanguageSelect />
        </div>
      </div>
    </div>
  );
}

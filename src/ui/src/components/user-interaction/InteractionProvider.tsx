import type { InteractionRequest } from "@shared/types/user-interaction";
import type React from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { i18n } from "@/i18n";
import { ipcClient } from "../../services/ipc-client";

interface InteractionContextType {
  currentRequest: InteractionRequest | null;
  submitResponse: (data: unknown) => Promise<void>;
}

const InteractionContext = createContext<InteractionContextType | null>(null);

export const useInteraction = () => {
  const context = useContext(InteractionContext);
  if (!context) {
    throw new Error("useInteraction must be used within an InteractionProvider");
  }
  return context;
};

import { ApprovalDialog } from "../workflow/ApprovalDialog";
import { PromptSelectionDialog } from "../workflow/PromptSelectionDialog";

export const InteractionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentRequest, setCurrentRequest] = useState<InteractionRequest | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let superseded = false;

    // The backend sends the question to show, or null when none is left
    const unsubscribe = ipcClient.userInteraction.onRequest((req: unknown) => {
      superseded = true;
      setCurrentRequest(req as InteractionRequest | null);
      setSubmitError(null);
    });

    // A question may already be open, for example when this window was reloaded
    ipcClient.userInteraction
      .getCurrentRequest()
      .then((request) => {
        if (!superseded) setCurrentRequest(request);
      })
      .catch((error) => console.error("Failed to load the open question:", error));

    return () => {
      superseded = true;
      unsubscribe();
    };
  }, []);

  const submitResponse = async (data: unknown) => {
    if (!currentRequest) {
      console.warn("Attempted to submit response without active request");
      return;
    }

    try {
      const success = await ipcClient.userInteraction.sendResponse({
        requestId: currentRequest.requestId,
        data,
      });

      if (success) {
        // The backend may already have sent the next question
        setCurrentRequest((shown) =>
          shown?.requestId === currentRequest.requestId ? null : shown,
        );
        setSubmitError(null);
      } else {
        console.error("Interaction request no longer valid or already handled");
        setSubmitError(i18n.t("workflow:interactionExpired"));
      }
    } catch (error) {
      console.error("Failed to submit interaction response:", error);
      setSubmitError(String(error));
    }
  };

  return (
    <InteractionContext.Provider value={{ currentRequest, submitResponse }}>
      {children}
      {currentRequest?.type === "tool_approval" && (
        <ApprovalDialog request={currentRequest} onSubmit={submitResponse} error={submitError} />
      )}
      {currentRequest?.type === "project_selection" && (
        <PromptSelectionDialog
          request={currentRequest}
          onSubmit={submitResponse}
          error={submitError}
        />
      )}
    </InteractionContext.Provider>
  );
};

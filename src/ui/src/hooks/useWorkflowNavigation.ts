import type { OrchestrationBackend } from "@shared/types/llm";
import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/** Optional router state carried to /workflow (e.g. which orchestrator backend this run used). */
export interface WorkflowNavState {
  backend?: OrchestrationBackend;
}

interface WorkflowNavigationTarget {
  shaveId?: string;
  state?: WorkflowNavState;
}

export function useWorkflowNavigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentBackend = (location.state as WorkflowNavState | null)?.backend;

  const navigateToWorkflow = useCallback(
    (target?: WorkflowNavigationTarget) => {
      const path = target?.shaveId
        ? `/workflow/${encodeURIComponent(target.shaveId)}`
        : "/workflow";
      // Live runs share one path, and the backend decides which view it shows.
      if (location.pathname !== path || currentBackend !== target?.state?.backend) {
        navigate(path, target?.state ? { state: target.state } : undefined);
      }
    },
    [navigate, location.pathname, currentBackend],
  );

  return navigateToWorkflow;
}

import type { ErrorInfo, MessageCodeFields } from "./backend-message";

export interface ProcessedRelease {
  prNumber: string;
  tag: string;
  version: string;
  publishedAt: string;
}

interface ReleaseListSuccess {
  status: "success";
  releases: ProcessedRelease[];
}

interface ReleaseListWarning extends MessageCodeFields {
  status: "warning";
  releases: ProcessedRelease[];
  warning: string;
}

interface ReleaseListError extends ErrorInfo {
  status: "error";
}

export type ReleaseListResult = ReleaseListSuccess | ReleaseListWarning | ReleaseListError;

interface ReleaseUpdateAvailable {
  status: "update-available";
  available: true;
  version: string;
  currentVersion: string;
}

interface ReleaseUpToDate {
  status: "up-to-date";
  available: false;
  currentVersion: string;
}

interface ReleaseUpdateWarning extends MessageCodeFields {
  status: "warning";
  available: false;
  warning: string;
  currentVersion: string;
}

interface ReleaseUpdateError extends ErrorInfo {
  status: "error";
  available: false;
  currentVersion: string;
}

export type ReleaseUpdateCheckResult =
  | ReleaseUpdateAvailable
  | ReleaseUpToDate
  | ReleaseUpdateWarning
  | ReleaseUpdateError;

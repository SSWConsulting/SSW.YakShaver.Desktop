import {
  type ErrorCodeFields,
  isBackendMessageCode,
  type MessageCodeFields,
  type SerializedParams,
} from "@shared/types/backend-message";
import { AppError, fromErrorInfo } from "@shared/utils/app-error";
import { i18n } from "@/i18n";
import type { MCPStep } from "@/types";

/** The error fields of a failed IPC result or workflow stage. */
interface FailedResult extends ErrorCodeFields {
  error?: string;
}

/** An error whose message is already in the app's language. */
export class TranslatedError extends Error {}

/** Translates a backend text by its code. Without a known code the text stays as it is. */
function translateByCode<Text extends string | undefined>(
  text: Text,
  code?: string,
  params?: SerializedParams,
): Text | string {
  return isBackendMessageCode(code) ? i18n.t(`backend:${code}`, { ...params }) : text;
}

/** Translates a text that isn't an error. The second argument is the object that carries its code. */
export function translateMessage<Text extends string | undefined>(
  text: Text,
  { messageCode, messageParams }: MessageCodeFields,
): Text | string {
  return translateByCode(text, messageCode, messageParams);
}

/** Translates the text of a workflow step. */
export function getStepMessage(step: MCPStep): string | undefined {
  return translateMessage(step.message, step);
}

/** Translates a failed result's error, to put inside a sentence that already says what failed. */
export function translateError<Result extends FailedResult>(
  result: Result,
): Result["error"] | string {
  return translateByCode(result.error, result.errorCode, result.errorParams);
}

/** Turns a failed result into an error to throw. The fallback must already be translated. */
export function resultError(result: FailedResult | null | undefined, fallback: string): Error {
  return result?.error
    ? fromErrorInfo({ ...result, error: result.error })
    : new TranslatedError(fallback);
}

/**
 * The text for an error shown on its own. One without a code gets a summary in the app's language
 * in front of the original text.
 */
export function describeError(error: unknown): string {
  if (error instanceof AppError) {
    return translateByCode(error.message, error.code, error.params);
  }
  if (error instanceof TranslatedError) return error.message;
  if (error instanceof Error) {
    return i18n.t("common:unexpectedError", { detail: error.message });
  }
  if (typeof error === "object" && error !== null && "error" in error) {
    const { error: detail, errorCode, errorParams } = error as FailedResult;
    if (typeof detail === "string") {
      return describeError(fromErrorInfo({ error: detail, errorCode, errorParams }));
    }
  }
  return i18n.t("common:unexpectedError", { detail: String(error) });
}

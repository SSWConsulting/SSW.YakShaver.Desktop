import { DEFAULT_USER_SETTINGS } from "@shared/types/user-settings";
import { Keyboard } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage } from "@/utils";
import { resultError } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";

const FUNCTION_KEY_REGEX = /^F([1-9]|1[0-9]|2[0-4])$/;

interface KeyMappingSettingProps {
  isActive: boolean;
}

export function KeyMappingSetting({ isActive }: KeyMappingSettingProps) {
  const { t } = useTranslation(["settings", "common"]);
  const inputId = useId();
  const [startRecording, setStartRecording] = useState<string>(
    DEFAULT_USER_SETTINGS.hotkeys.startRecording ?? "",
  );
  const [shortcutInput, setShortcutInput] = useState<string>("");
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const defaultShortcut = DEFAULT_USER_SETTINGS.hotkeys.startRecording ?? "";

  useEffect(() => {
    if (!isActive) {
      return;
    }

    let cancelled = false;
    const loadSettings = async () => {
      setIsLoading(true);
      try {
        const current = await ipcClient.userSettings.get();
        const recordShortcut = current.hotkeys.startRecording ?? "";
        if (!cancelled) {
          setStartRecording(recordShortcut);
          setShortcutInput(recordShortcut);
        }
      } catch (error) {
        console.error("Failed to load keyboard shortcut settings", error);
        toast.error(i18n.t("settings:shortcut.loadFailed", { error: formatErrorMessage(error) }));
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [isActive]);

  const handleShortcutSave = useCallback(async () => {
    if (!shortcutInput.trim()) {
      toast.error(i18n.t("settings:shortcut.empty"));
      return;
    }

    setIsSaving(true);
    try {
      const result = await ipcClient.userSettings.update({
        hotkeys: {
          startRecording: shortcutInput,
        },
      });
      if (!result.success) {
        throw resultError(result, i18n.t("settings:shortcut.registerFailed"));
      }

      setStartRecording(shortcutInput);
      toast.success(i18n.t("settings:shortcut.updated", { shortcut: shortcutInput }));
    } catch (error) {
      console.error("Failed to update record shortcut", error);
      toast.error(i18n.t("settings:shortcut.updateFailed", { error: formatErrorMessage(error) }));
    } finally {
      setIsSaving(false);
    }
  }, [shortcutInput]);

  const handleResetToDefault = useCallback(async () => {
    setIsSaving(true);
    try {
      const result = await ipcClient.userSettings.update({
        hotkeys: {
          startRecording: defaultShortcut,
        },
      });
      if (!result.success) {
        throw resultError(
          result,
          i18n.t("settings:shortcut.resetInUse", { shortcut: defaultShortcut }),
        );
      }

      setStartRecording(defaultShortcut);
      setShortcutInput(defaultShortcut);
      toast.success(i18n.t("settings:shortcut.resetDone", { shortcut: defaultShortcut }));
    } catch (error) {
      console.error("Failed to reset shortcut", error);
      toast.error(i18n.t("settings:shortcut.resetFailed", { error: formatErrorMessage(error) }));
    } finally {
      setIsSaving(false);
    }
  }, [defaultShortcut]);

  const handleKeyCapture = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const parts: string[] = [];

    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Command");

    const modifierKeys = ["Control", "Alt", "Shift", "Meta"];
    if (!modifierKeys.includes(event.key)) {
      if (event.key.startsWith("F") && FUNCTION_KEY_REGEX.test(event.key)) {
        parts.push(event.key);
      } else if (event.key.length === 1) {
        parts.push(event.key.toUpperCase());
      } else {
        parts.push(event.key);
      }
    }

    const shortcut = parts.join("+");
    if (shortcut) {
      setShortcutInput(shortcut);
    }
  }, []);

  const handleInputFocus = useCallback(() => {
    setIsCapturing(true);
  }, []);

  const handleInputBlur = useCallback(() => {
    setIsCapturing(false);
  }, []);

  const isDisabled = isLoading || isSaving;

  return (
    <SettingsSection
      title={
        <>
          <Keyboard className="h-4 w-4" />
          {t("shortcut.title")}
        </>
      }
      description={t("shortcut.description")}
    >
      <div className="grid gap-3 md:grid-cols-[130px_minmax(0,1fr)_auto] md:items-start">
        <Label htmlFor={inputId} className="pt-2 text-sm font-medium">
          {t("shortcut.record")}
        </Label>
        <div className="min-w-0 space-y-1">
          <Input
            id={inputId}
            value={shortcutInput}
            onKeyDown={handleKeyCapture}
            onFocus={handleInputFocus}
            onBlur={handleInputBlur}
            placeholder={isCapturing ? t("shortcut.placeholder") : defaultShortcut}
            disabled={isDisabled}
            className="font-mono"
            readOnly
          />
          <div className="h-5">
            {isCapturing && <p className="text-xs text-muted-foreground">{t("shortcut.hint")}</p>}
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={() => void handleShortcutSave()}
            disabled={isDisabled || !shortcutInput.trim() || shortcutInput === startRecording}
          >
            {t("common:save")}
          </Button>
          <Button
            variant="outline"
            onClick={() => void handleResetToDefault()}
            disabled={isDisabled || startRecording === defaultShortcut}
          >
            {t("common:reset")}
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}

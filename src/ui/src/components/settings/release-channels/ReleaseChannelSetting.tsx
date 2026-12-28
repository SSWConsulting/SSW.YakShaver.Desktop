import type { ProcessedRelease } from "@shared/types/release-channel";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getFormatLocale, i18n } from "@/i18n";
import { ipcClient } from "@/services/ipc-client";
import { formatErrorMessage, getVersionBumpType } from "@/utils";
import { translateError, translateMessage } from "@/utils/backend-message";
import { SettingsSection } from "../SettingsSection";
import type { ReleaseChannel } from "./types";

interface ReleaseChannelSettingProps {
  isActive: boolean;
}

interface DropdownOption {
  value: string;
  label: string;
  version: string;
  publishedAt: string;
}

const SELECT_LATEST = "channel:latest";

export function ReleaseChannelSetting({ isActive }: ReleaseChannelSettingProps) {
  const { t } = useTranslation("settings");
  const selectId = useId();
  const [channel, setChannel] = useState<ReleaseChannel>({ type: "latest" });
  const [releases, setReleases] = useState<ProcessedRelease[]>([]);
  const [currentVersion, setCurrentVersion] = useState<string>("");
  const [commitHash, setCommitHash] = useState<string>("");
  const [availableVersion, setAvailableVersion] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingReleases, setIsLoadingReleases] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string>("");

  const bumpType = useMemo(
    () => getVersionBumpType(currentVersion, availableVersion),
    [currentVersion, availableVersion],
  );

  const getChannelDisplay = useCallback((currentChannel: ReleaseChannel) => {
    if (currentChannel.type === "latest") {
      return i18n.t("settings:releases.latest");
    }

    if (currentChannel.type === "pr" && currentChannel.channel) {
      const prMatch = currentChannel.channel.match(/beta\.(\d+)/);
      return prMatch
        ? `PR #${prMatch[1]}`
        : i18n.t("settings:releases.prPrerelease", { channel: currentChannel.channel });
    }

    return currentChannel.type;
  }, []);

  const loadChannel = useCallback(async () => {
    try {
      const currentChannel = await ipcClient.releaseChannel.get();
      setChannel(currentChannel);
    } catch (error) {
      toast.error(
        i18n.t("settings:releases.channelLoadFailed", { error: formatErrorMessage(error) }),
      );
    }
  }, []);

  const loadReleases = useCallback(async () => {
    setIsLoadingReleases(true);
    try {
      const response = await ipcClient.releaseChannel.listReleases();
      switch (response.status) {
        case "success":
          setReleases(response.releases);
          break;
        case "warning":
          setReleases(response.releases);
          toast.warning(
            translateMessage(response.warning, response.messageCode, response.messageParams),
          );
          break;
        case "error":
          // Clear previously loaded releases so the dropdown matches the latest API result.
          setReleases([]);
          toast.error(i18n.t("settings:releases.loadFailed", { error: translateError(response) }));
          break;
        default: {
          const exhaustiveCheck: never = response;
          throw new Error(`Unhandled release-list result: ${JSON.stringify(exhaustiveCheck)}`);
        }
      }
    } catch (error) {
      setReleases([]);
      toast.error(i18n.t("settings:releases.loadFailed", { error: formatErrorMessage(error) }));
    } finally {
      setIsLoadingReleases(false);
    }
  }, []);

  const loadCurrentVersion = useCallback(async () => {
    try {
      const info = await ipcClient.releaseChannel.getCurrentVersion();
      setCurrentVersion(info.version);
      setCommitHash(info.commitHash ?? "");
    } catch (error) {
      toast.error(
        i18n.t("settings:releases.versionLoadFailed", { error: formatErrorMessage(error) }),
      );
    }
  }, []);

  useEffect(() => {
    if (!isActive) {
      return;
    }

    void loadChannel();
    void loadCurrentVersion();
    void loadReleases();
  }, [isActive, loadChannel, loadReleases, loadCurrentVersion]);

  const handleCheckUpdates = useCallback(async () => {
    setIsLoading(true);
    setUpdateStatus(i18n.t("settings:releases.checking"));
    setAvailableVersion("");

    try {
      await ipcClient.releaseChannel.set(channel);

      const channelDisplay = getChannelDisplay(channel);
      setUpdateStatus(i18n.t("settings:releases.checkingChannel", { channel: channelDisplay }));

      const result = await ipcClient.releaseChannel.checkUpdates();
      // Sync `currentVersion` state from the authoritative result so the version
      // card's bump label (which reads `currentVersion` state) and this toast/status
      // label always agree, even if `loadCurrentVersion()` hadn't resolved yet.
      const effectiveCurrentVersion = result.currentVersion;
      if (result.currentVersion !== currentVersion) {
        setCurrentVersion(result.currentVersion);
      }

      switch (result.status) {
        case "error": {
          const error = translateError(result);
          setUpdateStatus(i18n.t("settings:releases.error", { error }));
          toast.error(i18n.t("settings:releases.checkError", { error }));
          break;
        }
        case "warning": {
          const warning = translateMessage(
            result.warning,
            result.messageCode,
            result.messageParams,
          );
          setUpdateStatus(warning);
          toast.warning(warning);
          break;
        }
        case "update-available": {
          const newVersion = result.version;
          setAvailableVersion(newVersion);
          const bump = getVersionBumpType(effectiveCurrentVersion, newVersion);
          const versions = {
            bump: i18n.t(`settings:releases.bump.${bump}`),
            current: effectiveCurrentVersion,
            next: newVersion,
          };
          setUpdateStatus(i18n.t("settings:releases.availableStatus", versions));
          toast.success(i18n.t("settings:releases.available", versions));
          break;
        }
        case "up-to-date":
          setUpdateStatus(
            i18n.t("settings:releases.upToDateVersion", { version: effectiveCurrentVersion }),
          );
          toast.info(i18n.t("settings:releases.upToDate"));
          break;
        default: {
          const exhaustiveCheck: never = result;
          throw new Error(`Unhandled update-check result: ${JSON.stringify(exhaustiveCheck)}`);
        }
      }
    } catch (error) {
      const message = formatErrorMessage(error);
      setUpdateStatus(i18n.t("settings:releases.failed", { error: message }));
      toast.error(i18n.t("settings:releases.checkFailed", { error: message }));
    } finally {
      setIsLoading(false);
    }
  }, [channel, currentVersion, getChannelDisplay]);

  const selectValue = useMemo(() => {
    if (channel.type === "latest") {
      return SELECT_LATEST;
    }

    if (channel.type === "pr" && channel.channel) {
      const prMatch = channel.channel.match(/beta\.(\d+)/);
      return prMatch ? prMatch[1] : "";
    }

    return "";
  }, [channel]);

  const handleSelectionChange = useCallback((value: string) => {
    if (value === "__loading" || value === "__empty") {
      return;
    }

    if (value === SELECT_LATEST) {
      setChannel({ type: "latest" });
      return;
    }

    setChannel({ type: "pr", channel: `beta.${value}` });
  }, []);

  const dropdownOptions = useMemo<DropdownOption[]>(() => {
    return releases.map((release) => ({
      value: release.prNumber,
      label: `PR #${release.prNumber}`,
      version: release.version,
      publishedAt: release.publishedAt,
    }));
  }, [releases]);

  return (
    <SettingsSection
      title={t("releases.channel")}
      description={t("releases.channelDescription")}
      contentClassName="space-y-4"
    >
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <div className="flex flex-col gap-2">
          <Label htmlFor={selectId}>{t("releases.select")}</Label>
          <Select value={selectValue} onValueChange={handleSelectionChange}>
            <SelectTrigger id={selectId}>
              <SelectValue placeholder={t("releases.choose")}>
                {selectValue === SELECT_LATEST
                  ? t("releases.latestStable")
                  : selectValue
                    ? `PR #${selectValue}`
                    : t("releases.choose")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-80">
              <SelectItem value={SELECT_LATEST} textValue={t("releases.latestStable")}>
                {t("releases.latestStable")}
              </SelectItem>
              {isLoadingReleases && (
                <SelectItem value="__loading" disabled>
                  {t("releases.loading")}
                </SelectItem>
              )}
              {!isLoadingReleases && dropdownOptions.length === 0 && (
                <SelectItem value="__empty" disabled>
                  {t("releases.none")}
                </SelectItem>
              )}
              {!isLoadingReleases &&
                dropdownOptions.map((option) => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    className="text-white"
                    textValue={option.label}
                  >
                    <div className="flex flex-col">
                      <span>{option.label}</span>
                      <span className="text-xs">{option.version}</span>
                      <span className="text-xs">
                        {new Date(option.publishedAt).toLocaleString(getFormatLocale())}
                      </span>
                    </div>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <Button onClick={handleCheckUpdates} disabled={isLoading || !selectValue}>
          {t("releases.check")}
        </Button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {currentVersion && (
          <div className="rounded-md border border-border bg-card p-3">
            <p className="text-sm text-muted-foreground">{t("releases.currentVersion")}</p>
            <p className="text-lg">{currentVersion}</p>
            {commitHash && (
              <p className="text-xs text-muted-foreground font-mono break-all mt-1">
                {t("releases.build", { hash: commitHash })}
              </p>
            )}
          </div>
        )}

        {availableVersion && (
          <div className="rounded-md border border-border bg-card p-3">
            <p className="text-sm text-muted-foreground">{t("releases.newVersion")}</p>
            <p className="text-lg">
              {availableVersion}{" "}
              {bumpType !== "unknown" && (
                <span className="text-sm text-muted-foreground">
                  ({t(`releases.bump.${bumpType}`)})
                </span>
              )}
            </p>
          </div>
        )}

        {updateStatus && (
          <div className="rounded-md border border-border bg-card p-3">
            <p className="text-sm">{updateStatus}</p>
          </div>
        )}
      </div>
    </SettingsSection>
  );
}

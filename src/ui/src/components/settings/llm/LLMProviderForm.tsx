import type { ModelConfig } from "@shared/types/llm";
import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { DeleteConfirmDialog } from "@/components/dialogs/DeleteConfirmDialog";
import { LLMProviderFields, type ProviderOption } from "@/components/llm/LLMProviderFields";
import type { HealthStatusInfo } from "../../../types";
import { LoadingState } from "../../common/LoadingState";
import { Button } from "../../ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../../ui/form";
import { Input } from "../../ui/input";

export type LLMProvider = "openai" | "deepseek" | "azure";

type LLMProviderFormProps = {
  form: UseFormReturn<ModelConfig>;
  onSubmit: (values: ModelConfig) => Promise<void>;
  onClear: () => Promise<void>;
  isLoading: boolean;
  hasConfig: boolean;
  handleProviderChange: (value: "openai" | "deepseek" | "azure") => void;
  providerOptions?: ProviderOption[];
  healthStatus?: HealthStatusInfo | null;
};

export function LLMProviderForm({
  form,
  onSubmit,
  onClear,
  isLoading,
  hasConfig,
  handleProviderChange,
  providerOptions = [],
  healthStatus,
}: LLMProviderFormProps) {
  const { t } = useTranslation(["settings", "common"]);
  const provider = form.watch("provider");
  const isAzureProvider = provider === "azure";
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  return (
    <>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <LLMProviderFields
            control={form.control}
            providerField="provider"
            apiKeyField="apiKey"
            providerOptions={providerOptions}
            onProviderChange={(value) => handleProviderChange(value as LLMProvider)}
            healthStatus={healthStatus}
            apiKeyDescription={t("llm.keyStorage")}
            apiKeyPlaceholder={isAzureProvider ? t("llm.azureKeyPlaceholder") : "sk-..."}
            selectContentClassName="z-[70]"
          />

          {isAzureProvider && (
            <div className="grid gap-3">
              <FormField
                control={form.control}
                name="resourceName"
                render={({ field }) => (
                  <FormItem className="flex flex-col gap-2">
                    <FormLabel className="text-white">{t("llm.resourceName")}</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="my-azure-ai-001" type="text" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          )}

          <div className="flex justify-start gap-2">
            <Button
              type="button"
              variant="destructiveOutline"
              size="sm"
              onClick={() => setClearConfirmOpen(true)}
              disabled={isLoading || !hasConfig}
            >
              {t("llm.clearConfig")}
            </Button>
            <Button type="submit" size="sm" disabled={isLoading}>
              {isLoading ? <LoadingState inline className="mr-2 h-4 w-4" /> : null}
              {t("common:save")}
            </Button>
          </div>
        </form>
      </Form>
      <DeleteConfirmDialog
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
        onConfirm={onClear}
        deleteTitle={t("llm.clearTitle")}
        deleteConfirmMessage={t("llm.clearMessage")}
        confirmLabel={t("llm.clearConfig")}
      />
    </>
  );
}

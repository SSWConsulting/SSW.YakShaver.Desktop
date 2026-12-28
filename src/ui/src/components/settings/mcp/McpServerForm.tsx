import { zodResolver } from "@hookform/resolvers/zod";
import type { MCPServerConfig, Transport } from "@shared/types/mcp";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { type UseFormReturn, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";
import { Button } from "../../ui/button";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Form as FormProvider,
} from "../../ui/form";
import { Input } from "../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Textarea } from "../../ui/textarea";
import { McpServerImportPreview } from "./McpServerImportPreview";
import {
  formatMcpServerFormDraftJson,
  formatMcpServerJson,
  formDataToMcpServerConfig,
  type MCPServerFormData,
  mcpServerConfigToFormData,
  mcpServerSchema,
  parseMcpServersJson,
} from "./mcp-server-config";

export type { MCPServerConfig, Transport };
export { type MCPServerFormData, mcpServerSchema } from "./mcp-server-config";

const TRANSPORT_OPTIONS = [
  { value: "streamableHttp", labelKey: "mcp.form.transportHttp" },
  { value: "stdio", labelKey: "mcp.form.transportStdio" },
] as const satisfies ReadonlyArray<{ value: Transport; labelKey: string }>;

type McpServerFormProps = {
  form: UseFormReturn<MCPServerFormData>;
  allowedTransports?: Transport[];
  showAdvancedOptions?: boolean;
  advancedOpen?: boolean;
  onAdvancedOpenChange?: (isOpen: boolean) => void;
};

export function McpServerForm({
  form,
  allowedTransports,
  showAdvancedOptions = true,
  advancedOpen,
  onAdvancedOpenChange,
}: McpServerFormProps) {
  const { t } = useTranslation(["settings", "common"]);
  const transport = form.watch("transport");
  const transportOptions = allowedTransports?.length
    ? TRANSPORT_OPTIONS.filter((option) => allowedTransports?.includes(option.value))
    : TRANSPORT_OPTIONS;

  return (
    <>
      <FormField
        control={form.control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              {t("mcp.field.name")} <span className="text-red-400">*</span>
            </FormLabel>
            <FormControl>
              <Input
                {...field}
                type="text"
                placeholder={t("mcp.form.example", { example: "GitHub" })}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="description"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t("mcp.field.description")}</FormLabel>
            <FormControl>
              <Input
                {...field}
                type="text"
                placeholder={t("mcp.form.example", { example: "GitHub MCP Server" })}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="transport"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              {t("mcp.field.transport")} <span className="text-red-400">*</span>
            </FormLabel>
            <FormControl>
              <Select onValueChange={field.onChange} value={field.value}>
                <SelectTrigger>
                  <SelectValue placeholder={t("mcp.field.transport")} />
                </SelectTrigger>
                <SelectContent>
                  {transportOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      {transport === "streamableHttp" && (
        <FormField
          control={form.control}
          name="url"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                URL <span className="text-red-400">*</span>
              </FormLabel>
              <FormControl>
                <Input
                  {...field}
                  type="text"
                  placeholder={t("mcp.form.example", {
                    example: "https://api.githubcopilot.com/mcp/",
                  })}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}

      {transport === "stdio" && (
        <FormField
          control={form.control}
          name="command"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                {t("mcp.field.command")} <span className="text-red-400">*</span>
              </FormLabel>
              <FormControl>
                <Input
                  {...field}
                  type="text"
                  placeholder={t("mcp.form.example", { example: "npx" })}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}

      {showAdvancedOptions && (
        <Accordion
          type="single"
          collapsible
          value={advancedOpen === undefined ? undefined : advancedOpen ? "advanced" : ""}
          onValueChange={(value) => {
            onAdvancedOpenChange?.(value === "advanced");
          }}
        >
          <AccordionItem value="advanced">
            <AccordionTrigger className="text-base font-medium text-white/90">
              {t("mcp.form.advanced")}
            </AccordionTrigger>
            <AccordionContent className="flex flex-col gap-4 pt-4">
              {transport === "streamableHttp" && (
                <>
                  <FormField
                    control={form.control}
                    name="headers"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.field.headers")}</FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            placeholder='{"Authorization": "Bearer YOUR_TOKEN"}'
                            rows={4}
                          />
                        </FormControl>
                        <FormDescription className="text-xs">
                          {t("mcp.form.headersHelp")}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="version"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.field.version")}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="text"
                            placeholder={t("mcp.form.example", { example: "1.0.0" })}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="timeoutMs"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.form.timeoutMs")}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) =>
                              field.onChange(event.target.value ? Number(event.target.value) : "")
                            }
                            type="number"
                            placeholder="60000"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}

              {transport === "stdio" && (
                <>
                  <FormField
                    control={form.control}
                    name="args"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.field.args")}</FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            rows={4}
                            placeholder={`-y\n@modelcontextprotocol/server-filesystem\n.`}
                          />
                        </FormControl>
                        <FormDescription className="text-xs">
                          {t("mcp.form.argsHelp", { example: '["-y","package"]' })}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="env"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.form.env")}</FormLabel>
                        <FormControl>
                          <Textarea {...field} rows={4} placeholder='{"NODE_ENV": "production"}' />
                        </FormControl>
                        <FormDescription className="text-xs">
                          {t("mcp.form.envHelp")}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="cwd"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.field.cwd")}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="text"
                            placeholder={t("mcp.form.cwdPlaceholder")}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="stderr"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("mcp.form.stderr")}</FormLabel>
                        <FormControl>
                          <Select onValueChange={field.onChange} value={field.value ?? "inherit"}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="inherit">{t("mcp.form.stderrInherit")}</SelectItem>
                              <SelectItem value="ignore">ignore</SelectItem>
                              <SelectItem value="pipe">pipe</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </>
  );
}

type McpServerFormWrapperProps = {
  initialData?: MCPServerConfig;
  isEditing: boolean;
  onSubmit: (data: MCPServerConfig) => Promise<void>;
  onSubmitMany?: (data: MCPServerConfig[]) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
  hideDeleteServerButton?: boolean;
  isLoading: boolean;
};

export function McpServerFormWrapper({
  initialData,
  isEditing,
  onSubmit,
  onSubmitMany,
  onCancel,
  onDelete,
  hideDeleteServerButton,
  isLoading,
}: McpServerFormWrapperProps) {
  const { t } = useTranslation(["settings", "common"]);
  const [mode, setMode] = useState<"form" | "json">("form");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const preserveJsonDraftRef = useRef(false);
  const jsonDraftEditedRef = useRef(false);
  const [jsonText, setJsonText] = useState(() =>
    initialData
      ? formatMcpServerJson(initialData)
      : JSON.stringify(
          {
            name: "",
            description: "",
            transport: "streamableHttp",
            url: "",
          },
          null,
          2,
        ),
  );
  const form = useForm<MCPServerFormData>({
    resolver: zodResolver(mcpServerSchema),
    mode: "onChange",
    defaultValues: mcpServerConfigToFormData(initialData),
  });
  const parsedJson = useMemo(() => parseMcpServersJson(jsonText), [jsonText]);

  const handleFormSubmit = async (data: MCPServerFormData) => {
    const result = formDataToMcpServerConfig(data, initialData?.id);
    if (!result.success) {
      if (result.field) {
        form.setError(result.field, { message: result.message });
      }
      return;
    }

    await onSubmit(result.config);
  };

  const handleModeChange = (nextMode: "form" | "json") => {
    if (nextMode === mode) {
      return;
    }

    if (nextMode === "json") {
      if (!preserveJsonDraftRef.current) {
        setJsonText(formatMcpServerFormDraftJson(form.getValues()));
        jsonDraftEditedRef.current = false;
      }
      preserveJsonDraftRef.current = false;
      setJsonError(null);
      setMode("json");
      return;
    }

    if (parsedJson.success && parsedJson.configs.length === 1) {
      form.reset(mcpServerConfigToFormData(parsedJson.configs[0]));
      preserveJsonDraftRef.current = false;
      jsonDraftEditedRef.current = false;
    } else if (jsonDraftEditedRef.current) {
      preserveJsonDraftRef.current = true;
    }

    setJsonError(null);
    setMode("form");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    if (mode === "form") {
      await form.handleSubmit(handleFormSubmit)(event);
      return;
    }

    event.preventDefault();
    if (!parsedJson.success) {
      setJsonError(parsedJson.message);
      return;
    }

    setJsonError(null);
    if (parsedJson.configs.length === 1) {
      await onSubmit({ ...parsedJson.configs[0], id: initialData?.id ?? "" });
      return;
    }
    if (!onSubmitMany) {
      setJsonError(i18n.t("settings:mcp.form.manyOnlyWhenAdding"));
      return;
    }
    await onSubmitMany(parsedJson.configs);
  };

  return (
    <FormProvider {...form}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
        <h3 className="text-xl font-semibold">
          {isEditing ? t("mcp.form.editTitle") : t("mcp.form.addTitle")}
        </h3>

        {!isEditing && (
          <fieldset className="flex w-fit rounded-md border border-border p-1">
            <legend className="sr-only">{t("mcp.form.mode")}</legend>
            <Button
              type="button"
              size="sm"
              variant={mode === "form" ? "secondary" : "ghost"}
              aria-pressed={mode === "form"}
              onClick={() => handleModeChange("form")}
            >
              {t("mcp.form.modeForm")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "json" ? "secondary" : "ghost"}
              aria-pressed={mode === "json"}
              onClick={() => handleModeChange("json")}
            >
              JSON
            </Button>
          </fieldset>
        )}

        {mode === "form" ? (
          <McpServerForm form={form} />
        ) : (
          <div className="flex flex-col gap-3">
            <div>
              <label htmlFor="mcp-server-json" className="text-sm font-medium">
                {t("mcp.form.json")}
              </label>
              <Textarea
                id="mcp-server-json"
                value={jsonText}
                onChange={(event) => {
                  setJsonText(event.target.value);
                  jsonDraftEditedRef.current = true;
                  setJsonError(null);
                }}
                className="mt-2 min-h-64 font-mono text-sm"
                aria-invalid={jsonError !== null}
                aria-describedby="mcp-server-json-help mcp-server-json-error"
                spellCheck={false}
              />
              <p id="mcp-server-json-help" className="mt-1 text-xs text-muted-foreground">
                {t("mcp.form.jsonHelp")}
              </p>
              {jsonError && (
                <p
                  id="mcp-server-json-error"
                  className="mt-1 text-sm text-destructive"
                  role="alert"
                >
                  {jsonError}
                </p>
              )}
            </div>

            {parsedJson.success && <McpServerImportPreview configs={parsedJson.configs} />}
          </div>
        )}

        <div className="flex w-full items-center">
          {onDelete && !hideDeleteServerButton && (
            <div className="flex flex-1 justify-start">
              <Button variant="destructiveOutline" onClick={onDelete}>
                {t("mcp.deleteServer")}
              </Button>
            </div>
          )}
          <div className="flex grow gap-3 justify-end">
            <Button
              type="button"
              variant="outline"
              className="cursor-pointer"
              onClick={onCancel}
              disabled={isLoading}
            >
              {t("common:cancel")}
            </Button>
            <Button
              type="submit"
              className="cursor-pointer"
              disabled={isLoading || (mode === "form" && !form.formState.isValid)}
            >
              {t("mcp.form.save")}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

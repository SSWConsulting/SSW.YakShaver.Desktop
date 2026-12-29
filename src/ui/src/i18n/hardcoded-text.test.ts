import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findHardcodedText } from "./hardcoded-text";

const SOURCE_ROOT = path.resolve(__dirname, "..");

/** Everything here must be fully translated. Add a path when its text has been moved to locales. */
const TRANSLATED_PATHS: readonly string[] = [
  "components/auth",
  "components/cloud360",
  "components/common",
  "components/data-table.tsx",
  "components/dialogs",
  "components/health-status",
  "components/home",
  "components/layout",
  "components/llm",
  "components/onboarding",
  "components/projects",
  "components/recording",
  "components/settings",
  "components/shaves",
  "components/ui",
  "components/user-interaction",
  "components/video",
  "components/workflow",
  "contexts",
  "hooks",
  "lib",
  "pages",
  "types",
];

function listSourceFiles(target: string): string[] {
  if (/\.tsx?$/.test(target)) return [target];
  return readdirSync(path.join(SOURCE_ROOT, target), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => path.join(target, file));
}

function textsIn(source: string): string[] {
  return findHardcodedText("example.tsx", source).map(({ text }) => text);
}

describe("findHardcodedText", () => {
  it("reports JSX text, text attributes, text properties and toasts", () => {
    expect(
      textsIn(`
        const option = { title: "Quit application" };
        toast.error(\`Failed to save: \${error}\`);
        const view = <a aria-label="Close panel">Open settings</a>;
      `),
    ).toEqual(["Quit application", "Failed to save:", "Close panel", "Open settings"]);
  });

  it("reports component text props, parameter defaults and text state", () => {
    expect(
      textsIn(`
        function Card({ emptyMessage = "Nothing here" }) {}
        setJsonError("Not valid");
        const view = <Dialog confirmLabel="Clear config" />;
      `),
    ).toEqual(["Nothing here", "Not valid", "Clear config"]);
  });

  it("looks inside conditional text", () => {
    expect(textsIn(`const view = <p>{isSaving ? "Saving..." : label ?? "Save"}</p>;`)).toEqual([
      "Saving...",
      "Save",
    ]);
  });

  it("ignores translated text, class names and product names", () => {
    expect(
      textsIn(`const view = <p className="font-bold" title={t("a.b")}>{t("c.d")} YakShaver</p>;`),
    ).toEqual([]);
  });
});

describe("translated screens", () => {
  it.each(TRANSLATED_PATHS)("%s has no hardcoded text", (target) => {
    const problems = listSourceFiles(target).flatMap((file) =>
      findHardcodedText(file, readFileSync(path.join(SOURCE_ROOT, file), "utf8")).map(
        ({ line, text }) => `${file.split(path.sep).join("/")}:${line} ${text}`,
      ),
    );
    expect(problems).toEqual([]);
  });
});

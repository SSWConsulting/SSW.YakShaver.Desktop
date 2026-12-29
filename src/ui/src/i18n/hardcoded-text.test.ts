import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findHardcodedText } from "./hardcoded-text";

const SOURCE_ROOT = path.resolve(__dirname, "..");

/** These hold sample texts for tests and the checker, not text that users see. */
const EXCLUDED_FOLDERS: readonly string[] = ["i18n", "test"];

function listSourceFiles(): string[] {
  return readdirSync(SOURCE_ROOT, { recursive: true, encoding: "utf8" }).filter(
    (file) =>
      /\.tsx?$/.test(file) &&
      !/\.test\.tsx?$/.test(file) &&
      !EXCLUDED_FOLDERS.includes(file.split(path.sep)[0]),
  );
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

describe("source files", () => {
  it("have no hardcoded text", () => {
    const files = listSourceFiles();
    expect(files).toContain("App.tsx");

    const problems = files.flatMap((file) =>
      findHardcodedText(file, readFileSync(path.join(SOURCE_ROOT, file), "utf8")).map(
        ({ line, text }) => `${file.split(path.sep).join("/")}:${line} ${text}`,
      ),
    );
    expect(problems).toEqual([]);
  });
});

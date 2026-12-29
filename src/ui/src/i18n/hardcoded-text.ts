import ts from "typescript";

export interface HardcodedText {
  line: number;
  text: string;
}

/** Attributes and object properties whose string values are shown or read out to the user. */
const TEXT_PROPERTY = /^(alt|text|textValue)$|(label|title|message|placeholder|description)$/i;

/** State setters that hold text to show, such as `setJsonError("...")`. */
const TEXT_SETTER = /^set\w*(Error|Status|Message)$/;

/** Product names, technical terms and code samples that are the same in every language. */
const UNTRANSLATED_TEXT: ReadonlySet<string> = new Set([
  "Azure DevOps",
  "Azure OpenAI",
  "Claude Code",
  "DeepSeek",
  "English",
  "GitHub",
  "JSON",
  "Jira",
  "OpenAI",
  "PR #",
  "Shaver",
  "URL",
  "YOLO",
  "Yak",
  "YakShaver",
  "YakShaver Anywhere",
  "YouTube",
  "https://www.youtube.com/watch?v=...",
  "ignore",
  "ms",
  "my-azure-ai-001",
  "pipe",
  "sk-...",
  "stderr",
  '{"Authorization": "Bearer YOUR_TOKEN"}',
  '{"NODE_ENV": "production"}',
  "-y\n@modelcontextprotocol/server-filesystem\n.",
]);

function isUserFacingText(text: string): boolean {
  const trimmed = text.trim();
  return /\p{L}{2,}/u.test(trimmed) && !UNTRANSLATED_TEXT.has(trimmed);
}

function getPropertyName(node: ts.JsxAttribute | ts.PropertyAssignment): string {
  return ts.isStringLiteral(node.name) ? node.name.text : node.name.getText();
}

function showsFirstArgument(node: ts.CallExpression): boolean {
  const callee = node.expression.getText();
  return callee === "toast" || callee.startsWith("toast.") || TEXT_SETTER.test(callee);
}

/** Literal text an expression can evaluate to, looking through `a ? "x" : "y"`, `a ?? "x"` etc. */
function collectLiterals(node: ts.Node): ts.Node[] {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return [node];
  if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
    return node.expression ? collectLiterals(node.expression) : [];
  }
  if (ts.isConditionalExpression(node)) {
    return [...collectLiterals(node.whenTrue), ...collectLiterals(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) {
    const isLogical = [
      ts.SyntaxKind.AmpersandAmpersandToken,
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.QuestionQuestionToken,
      ts.SyntaxKind.PlusToken,
    ].includes(node.operatorToken.kind);
    return isLogical ? [...collectLiterals(node.left), ...collectLiterals(node.right)] : [];
  }
  return [];
}

function getLiteralText(node: ts.Node): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" ");
  }
  return "";
}

/** Finds text in a component or hook that users would see but that isn't translated. */
export function findHardcodedText(fileName: string, source: string): HardcodedText[] {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found: HardcodedText[] = [];

  const report = (node: ts.Node, text: string) => {
    if (!isUserFacingText(text)) return;
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    found.push({ line: line + 1, text: text.trim().replace(/\s+/g, " ") });
  };
  const reportLiterals = (node: ts.Node) => {
    for (const literal of collectLiterals(node)) report(literal, getLiteralText(literal));
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === "style") return;
    if (ts.isJsxText(node)) {
      report(node, node.text);
    } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      reportLiterals(node);
    } else if (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) {
      if (node.initializer && TEXT_PROPERTY.test(getPropertyName(node))) {
        reportLiterals(node.initializer);
      }
    } else if (ts.isBindingElement(node) || ts.isParameter(node)) {
      if (node.initializer && TEXT_PROPERTY.test(node.name.getText())) {
        reportLiterals(node.initializer);
      }
    } else if (ts.isCallExpression(node) && showsFirstArgument(node) && node.arguments[0]) {
      reportLiterals(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

import ts from "ts-parser";
import { createHash } from "node:crypto";
import { parse as html } from "parse5";
import postcss from "postcss";
import scss from "postcss-scss";
import { unique, type Meta } from "./model.ts";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const language = (path: string) => path.split(".").at(-1)!.toLowerCase();
export const code = /^(?:[cm]?[jt]sx?|html?|css|scss|json)$/i;
export function config(input: string) {
  const parsed = ts.parseConfigFileTextToJson("config.json", input);
  if (parsed.error) throw Error("JSON");
  return parsed.config;
}
export function parse(lang: string, text: string): Meta {
  const m: Meta = {
    lang,
    symbols: [],
    imports: [],
    exports: [],
    types: [],
    classes: [],
  };
  const link = (spec: string) => {
    if (spec && !/^(?:#|data:|https?:|\/\/)/i.test(spec))
      m.imports.push({ spec, bindings: [] });
  };
  try {
    if (lang === "json") config(text);
    else if (lang === "css" || lang === "scss") {
      const root = (lang === "scss" ? scss : postcss).parse(text, {
        from: undefined,
      });
      root.walkAtRules(/^(import|use|forward)$/, (n) => {
        link(n.params.match(/["']([^"']+)/)?.[1] || "");
      });
      root.walkRules((n) => {
        for (const hit of n.selector.matchAll(/\.([\w-]+)/g))
          m.classes.push(hit[1]);
      });
      root.walkDecls((n) => {
        for (const hit of n.value.matchAll(/url\(\s*["']?([^)"']+)/g))
          link(hit[1]);
      });
    } else if (lang.startsWith("htm")) {
      const root = html(text, { sourceCodeLocationInfo: true });
      function walk(n: typeof root | (typeof root.childNodes)[number]) {
        if (
          "attrs" in n &&
          n.sourceCodeLocation &&
          (m.features?.length || 0) < 5000
        ) {
          const value = (k: string) =>
            n.attrs.find((a) => a.name === k)?.value || "";
          const ancestors: string[] = [];
          for (
            let p = n.parentNode;
            p && "tagName" in p && ancestors.length < 4;
            p = p.parentNode
          )
            ancestors.push(p.tagName);
          (m.features ??= []).push({
            tag: n.tagName,
            ident: value("id"),
            role: value("role"),
            classes: value("class").split(/\s+/).filter(Boolean),
            ancestors,
            hint: "",
            source: value("data-ark-source") || value("data-source"),
            line: n.sourceCodeLocation.startLine,
            offset: n.sourceCodeLocation.startOffset,
          });
        }
        if ("attrs" in n)
          for (const a of n.attrs) {
            if (a.name === "src" || (a.name === "href" && n.tagName === "link"))
              link(a.value);
            if (a.name === "class") m.classes.push(...a.value.split(/\s+/));
          }
        if ("childNodes" in n) n.childNodes.forEach(walk);
      }
      walk(root);
    } else if (code.test(lang)) script(m, text);
  } catch {
    m.error = lang.toUpperCase();
  }
  m.classes = unique(m.classes).slice(0, 500);
  return m;
}
function script(m: Meta, text: string) {
  const f = ts.createSourceFile(
    "source." + m.lang,
    text,
    ts.ScriptTarget.Latest,
    true,
    /^[cm]?js/.test(m.lang)
      ? ts.ScriptKind.JSX
      : m.lang === "tsx"
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS,
  );
  const diag = (f as unknown as { parseDiagnostics: ts.Diagnostic[] })
    .parseDiagnostics[0];
  if (diag)
    m.error =
      "L" +
      (1 + f.getLineAndCharacterOfPosition(diag.start || 0).line) +
      " · TS" +
      diag.code;
  const lit = (n?: ts.Node) => (n && ts.isStringLiteralLike(n) ? n.text : "");
  const flags = (n: ts.Node) =>
    ts.canHaveModifiers(n)
      ? (ts.getModifiers(n)?.map((x) => x.kind) ?? [])
      : [];
  const line = (n: number) => 1 + f.getLineAndCharacterOfPosition(n).line;
  function symbol(node: ts.Node, expr: ts.Node, name: string) {
    let func = expr,
      kind = "function";
    while (
      ts.isCallExpression(func) &&
      func.arguments.length &&
      /^(?:React\.)?(memo|forwardRef)$/.test(func.expression.getText(f))
    ) {
      kind = func.expression.getText(f);
      func = func.arguments[0];
    }
    const hook = /^use[A-Z]/.test(name);
    const cls =
      ts.isClassDeclaration(func) || ts.isClassExpression(func)
        ? func
        : undefined;
    const arrow = ts.isArrowFunction(func);
    if (
      !cls &&
      !arrow &&
      !ts.isFunctionExpression(func) &&
      !ts.isFunctionDeclaration(func)
    )
      return;
    if (!name || (!hook && !/^[A-Z]/.test(name) && name !== "default")) return;
    const uses: string[] = [],
      structure: number[] = [];
    let jsx = false;
    function visit(n: ts.Node) {
      if (ts.isIdentifier(n)) uses.push(n.text);
      if (
        ts.isJsxElement(n) ||
        ts.isJsxSelfClosingElement(n) ||
        ts.isJsxFragment(n) ||
        (ts.isCallExpression(n) &&
          /^(React\.)?createElement$/.test(n.expression.getText(f)))
      )
        jsx = true;
      structure.push(n.kind);
      ts.forEachChild(n, visit);
    }
    visit(expr);
    if (
      !hook &&
      !jsx &&
      !(
        cls &&
        cls.heritageClauses?.some((h) => /Component\b/.test(h.getText(f)))
      ) &&
      kind === "function" &&
      !/\breturn\s+(?:null|React\.)/.test(func.getText(f))
    )
      return;
    const start = node.getStart(f),
      end = node.end;
    const props = cls
      ? cls.heritageClauses?.map((h) => h.getText(f)) || []
      : (func as ts.FunctionLikeDeclaration).parameters.map((p) =>
          p.getText(f),
        );
    m.symbols.push({
      name,
      kind: hook
        ? "hook"
        : cls
          ? "class"
          : arrow && kind === "function"
            ? "arrow"
            : kind,
      start,
      end,
      line: line(start),
      last: line(end),
      props,
      signature: name + "(" + props.join(", ") + ")",
      uses: unique(uses),
      hash: hash(text.slice(start, end)),
      shape: hash(structure.join(",")),
    });
  }
  for (const n of f.statements) {
    const mods = flags(n);
    const expose = (name: string) => {
      if (mods.includes(ts.SyntaxKind.ExportKeyword))
        m.exports.push([
          mods.includes(ts.SyntaxKind.DefaultKeyword) ? "default" : name,
          name,
        ]);
    };
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause,
        b = c?.namedBindings,
        bindings: [string, string][] = [];
      if (c?.name) bindings.push([c.name.text, "default"]);
      if (b && ts.isNamespaceImport(b)) bindings.push([b.name.text, "*"]);
      if (b && ts.isNamedImports(b))
        for (const x of b.elements)
          bindings.push([x.name.text, x.propertyName?.text || x.name.text]);
      m.imports.push({
        spec: lit(n.moduleSpecifier),
        bindings,
        type: c?.isTypeOnly,
      });
    } else if (ts.isExportDeclaration(n)) {
      const b = n.exportClause,
        bindings: [string, string][] = [];
      if (b && ts.isNamedExports(b))
        for (const x of b.elements)
          bindings.push([x.name.text, x.propertyName?.text || x.name.text]);
      else bindings.push(["*", "*"]);
      m.exports.push(...bindings);
      if (n.moduleSpecifier)
        m.imports.push({ spec: lit(n.moduleSpecifier), bindings, re: true });
    } else if (ts.isExportAssignment(n)) {
      const name = ts.isIdentifier(n.expression)
        ? n.expression.text
        : "default";
      m.exports.push(["default", name]);
      symbol(n, n.expression, name);
    } else if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) {
      m.types.push(n.getText(f));
      expose(n.name.text);
    } else if (ts.isVariableStatement(n)) {
      for (const d of n.declarationList.declarations) {
        const name = d.name.getText(f);
        expose(name);
        if (d.initializer)
          symbol(
            n.declarationList.declarations.length > 1 ? d : n,
            d.initializer,
            name,
          );
      }
    } else if (ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) {
      const name = n.name?.text || "default";
      expose(name);
      symbol(n, n, name);
    }
  }
  function scan(n: ts.Node) {
    if (
      ts.isCallExpression(n) &&
      (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
        n.expression.getText(f) === "require")
    )
      m.imports.push({ spec: lit(n.arguments[0]) || "?", bindings: [] });
    if (
      (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) &&
      (m.features?.length || 0) < 5000
    ) {
      const tag = n.tagName.getText(f);
      if (/^[a-z]/.test(tag)) {
        const attrs = new Map<string, string>();
        for (const a of n.attributes.properties)
          if (ts.isJsxAttribute(a)) {
            const key = a.name.getText(f);
            const init = a.initializer;
            const v = init && ts.isJsxExpression(init) ? init.expression : init;
            let value = lit(v);
            if (key === "className" && v && !value) {
              const parts: string[] = [];
              const visit = (x: ts.Node) => {
                if (ts.isPropertyAccessExpression(x)) parts.push(x.name.text);
                else if (
                  ts.isStringLiteralLike(x) ||
                  ts.isTemplateHead(x) ||
                  ts.isTemplateMiddle(x) ||
                  ts.isTemplateTail(x)
                )
                  parts.push(x.text);
                else ts.forEachChild(x, visit);
              };
              visit(v);
              value = parts.join(" ");
            }
            attrs.set(key, value);
          }
        const ancestors: string[] = [];
        for (
          let p: ts.Node | undefined = ts.isJsxOpeningElement(n)
            ? n.parent.parent
            : n.parent;
          p && ancestors.length < 4;
          p = p.parent
        ) {
          if (ts.isJsxElement(p))
            ancestors.push(p.openingElement.tagName.getText(f));
        }
        const offset = n.getStart(f);
        (m.features ??= []).push({
          tag,
          ident: attrs.get("id") || "",
          role: attrs.get("role") || "",
          classes: (attrs.get("className") || attrs.get("class") || "")
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 32),
          ancestors,
          hint: "",
          source:
            attrs.get("data-ark-source") || attrs.get("data-source") || "",
          line: line(offset),
          offset,
        });
      }
    }
    if (ts.isJsxAttribute(n)) {
      const value = lit(n.initializer);
      if (value && n.name.getText(f) === "className")
        m.classes.push(...value.split(/\s+/));
      if (
        value &&
        n.name.getText(f) === "src" &&
        !/^(https?:|data:)/.test(value)
      )
        m.imports.push({ spec: value, bindings: [] });
    }
    ts.forEachChild(n, scan);
  }
  scan(f);
}

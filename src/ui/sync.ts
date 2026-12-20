import { MarkdownView, Notice, TFile, type App } from "obsidian";
import { locateBlock, replaceBlockContent } from "../core/blocks";
import { t } from "../i18n";

/** コードブロックの位置と描画時の内容（書き戻しの照合に使う） */
export interface BlockRef {
  sourcePath: string;
  lang: string;
  source: string;
  lineStart?: number;
  lineEnd?: number;
  el?: HTMLElement;
}

export const PLOT_LANGS = ["plot-enhanced", "plotly", "functionplot"];

/** 編集中のエディタがあればそれを使う（未保存の編集内容を失わないため） */
function findEditor(app: App, path: string): MarkdownView | null {
  let found: MarkdownView | null = null;
  app.workspace.iterateAllLeaves((leaf) => {
    const v = leaf.view;
    if (!found && v instanceof MarkdownView && v.file?.path === path && v.getMode() === "source") found = v;
  });
  return found;
}

/** Live Preview 内のウィジェット要素から行番号を推定 */
function lineFromDom(view: MarkdownView, el: HTMLElement | undefined): number | undefined {
  if (!el) return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cm = (view.editor as any).cm;
    if (!cm || !cm.dom?.contains(el)) return undefined;
    const pos = cm.posAtDOM(el);
    return cm.state.doc.lineAt(pos).number - 1;
  } catch {
    return undefined;
  }
}

/**
 * コードブロックの内容を書き換える。対象ブロックが特定できない場合は何もせず false を返す。
 * 成功時は ref を更新し、以降の書き戻しでも同じブロックを追跡できるようにする。
 */
export async function writeBlock(app: App, ref: BlockRef, newContent: string, newLang?: string): Promise<boolean> {
  const file = app.vault.getAbstractFileByPath(ref.sourcePath);
  if (!(file instanceof TFile)) {
    new Notice(t("msg.noFile"));
    return false;
  }
  const langs = [ref.lang];
  const view = findEditor(app, ref.sourcePath);
  if (view) {
    const editor = view.editor;
    const text = editor.getValue();
    let hintLine = ref.lineStart;
    const domLine = lineFromDom(view, ref.el);
    if (domLine !== undefined) hintLine = domLine;
    const loc = locateBlock(text, { lineStart: hintLine, source: ref.source }, langs);
    if (!loc) {
      new Notice(t("msg.blockNotFound"));
      return false;
    }
    const replaced = replaceBlockContent(text, loc, newContent, newLang);
    const newLines = replaced.split("\n");
    const oldLineCount = loc.end - loc.start + 1;
    const newLineCount = newLines.length - (text.split("\n").length - oldLineCount);
    const fromLine = loc.start;
    const toLine = loc.end;
    const lastLineText = editor.getLine(toLine);
    const replacement = newLines.slice(fromLine, fromLine + newLineCount).join("\n");
    editor.replaceRange(replacement, { line: fromLine, ch: 0 }, { line: toLine, ch: lastLineText.length });
    ref.lineStart = loc.start;
    ref.lineEnd = loc.start + newLineCount - 1;
  } else {
    let ok = false;
    await app.vault.process(file, (data) => {
      const loc = locateBlock(data, { lineStart: ref.lineStart, source: ref.source }, langs);
      if (!loc) return data;
      ok = true;
      const out = replaceBlockContent(data, loc, newContent, newLang);
      ref.lineStart = loc.start;
      ref.lineEnd = loc.start + (out.split("\n").length - data.split("\n").length) + (loc.end - loc.start);
      return out;
    });
    if (!ok) {
      new Notice(t("msg.blockNotFound"));
      return false;
    }
  }
  ref.source = newContent.replace(/\s+$/, "");
  if (newLang) ref.lang = newLang;
  return true;
}

import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { livePreviewGuard } from "../src/ui/livePreviewGuard";

const DOC = ["# 見出し", "", "本文", "```plot-enhanced", "version: 1", "type: line", "```", "", "後ろの本文", "```js", "const a = 1;", "```", ""].join("\n");
const pos = (state: EditorState, line: number, ch = 0) => state.doc.line(line).from + ch;

function make(opts: { live?: boolean; allowed?: boolean; recent?: boolean; langs?: string[] } = {}) {
  return EditorState.create({
    doc: DOC,
    selection: { anchor: 0 },
    extensions: livePreviewGuard({
      langs: () => opts.langs ?? ["plot-enhanced"],
      isLivePreview: () => opts.live ?? true,
      pointerAllowed: () => opts.allowed ?? false,
      recentPointer: () => opts.recent ?? false,
    }),
  });
}

describe("ライブプレビューのクリックでソース表示に切り替えない", () => {
  it("ブロック外からブロック内へのクリックではカーソルを動かさない", () => {
    const s = make();
    for (const line of [4, 5, 7]) {
      const tr = s.update({ selection: { anchor: pos(s, line, 2) }, userEvent: "select.pointer" });
      expect(tr.state.selection.main.head).toBe(0);
    }
  });
  it("ブロック外へのクリックは通常どおり", () => {
    const s = make();
    const tr = s.update({ selection: { anchor: pos(s, 9, 2) }, userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 9, 2));
  });
  it("対象外の言語のブロックには入れる", () => {
    const s = make();
    const tr = s.update({ selection: { anchor: pos(s, 11, 2) }, userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 11, 2));
  });
  it("キーボードでの移動ではブロック内に入れる", () => {
    const s = make();
    const tr = s.update({ selection: { anchor: pos(s, 5, 1) }, userEvent: "select" });
    expect(tr.state.selection.main.head).toBe(pos(s, 5, 1));
  });
  it("既にブロック内にいるときのクリックは通常どおり（ソース編集中）", () => {
    let s = make();
    s = s.update({ selection: { anchor: pos(s, 5, 0) }, userEvent: "select" }).state;
    const tr = s.update({ selection: { anchor: pos(s, 6, 3) }, userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 6, 3));
  });
  it("「</>」ボタンの直後は許可", () => {
    const s = make({ allowed: true });
    const tr = s.update({ selection: { anchor: pos(s, 5, 1) }, userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 5, 1));
  });
  it("ソースモードでは何もしない", () => {
    const s = make({ live: false });
    const tr = s.update({ selection: { anchor: pos(s, 5, 1) }, userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 5, 1));
  });
  it("設定でオフ（対象言語なし）のときは何もしない", () => {
    const s = make({ langs: [] });
    const tr = s.update({ selection: { anchor: pos(s, 5, 1) }, userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 5, 1));
  });
  it("ドラッグでの範囲選択は妨げない", () => {
    const s = make();
    const tr = s.update({ selection: EditorSelection.single(pos(s, 3, 0), pos(s, 5, 2)), userEvent: "select.pointer" });
    expect(tr.state.selection.main.head).toBe(pos(s, 5, 2));
  });
  it("クリック直後の userEvent なしの選択変更も止める", () => {
    const s = make({ recent: true });
    const tr = s.update({ selection: { anchor: pos(s, 4, 0) } });
    expect(tr.annotation(Transaction.userEvent)).toBeUndefined();
    expect(tr.state.selection.main.head).toBe(0);
  });
  it("クリック直後でなければ userEvent なしの選択変更（他のプラグイン等）は妨げない", () => {
    const s = make({ recent: false });
    const tr = s.update({ selection: { anchor: pos(s, 4, 0) } });
    expect(tr.state.selection.main.head).toBe(pos(s, 4, 0));
  });
  it("文書の変更を伴う操作（GUIからの書き戻しなど）は妨げない", () => {
    const s = make({ recent: true });
    const tr = s.update({ changes: { from: pos(s, 6), to: pos(s, 6, 10), insert: "type: bar" }, selection: { anchor: pos(s, 6, 3) } });
    expect(tr.state.doc.line(6).text).toBe("type: bar");
  });
  it("引用内の閉じていないブロックの後ろの本文はクリックできる", () => {
    const s = EditorState.create({
      doc: "Before\n\n> ```plot-enhanced\n> type: line\n\nOrdinary paragraph",
      selection: { anchor: 0 },
      extensions: livePreviewGuard({ langs: () => ["plot-enhanced"], isLivePreview: () => true }),
    });
    const inBlock = s.update({ selection: { anchor: pos(s, 4, 2) }, userEvent: "select.pointer" });
    expect(inBlock.state.selection.main.head).toBe(0);
    const after = s.update({ selection: { anchor: pos(s, 6, 3) }, userEvent: "select.pointer" });
    expect(after.state.selection.main.head).toBe(pos(s, 6, 3));
  });
});

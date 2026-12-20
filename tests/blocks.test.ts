import { describe, expect, it } from "vitest";
import { blockAtLine, findCodeBlocks, locateBlock, makeCodeBlock, replaceBlockContent } from "../src/core/blocks";

const NOTE = [
  "# ノート",
  "```plot-enhanced",
  "type: line",
  "series: []",
  "```",
  "本文",
  "```js",
  "console.log(1)",
  "```",
  "```plot-enhanced",
  "type: line",
  "series: []",
  "```",
  "> [!note] コールアウト",
  "> ```plot-enhanced",
  "> type: pie",
  "> ```",
  "",
].join("\n");

describe("コードブロックの検索", () => {
  it("言語で絞り込み、コールアウト内も検出", () => {
    const b = findCodeBlocks(NOTE, ["plot-enhanced"]);
    expect(b.map((x) => x.start)).toEqual([1, 9, 14]);
    expect(b[2].content).toBe("type: pie");
    expect(b[2].prefix).toBe("> ");
  });
  it("カーソル位置のブロック", () => {
    expect(blockAtLine(NOTE, 11, ["plot-enhanced"])?.start).toBe(9);
    expect(blockAtLine(NOTE, 5, ["plot-enhanced"])).toBeNull();
  });
});

describe("同一内容の複数ブロックを誤更新しない", () => {
  it("行番号ヒントで正しいブロックを選ぶ", () => {
    const loc = locateBlock(NOTE, { lineStart: 9, source: "type: line\nseries: []" }, ["plot-enhanced"]);
    expect(loc?.start).toBe(9);
    const out = replaceBlockContent(NOTE, loc!, "type: column\nseries: []");
    const blocks = findCodeBlocks(out, ["plot-enhanced"]);
    expect(blocks[0].content).toBe("type: line\nseries: []");
    expect(blocks[1].content).toBe("type: column\nseries: []");
  });
  it("内容が変わっていれば更新しない", () => {
    expect(locateBlock(NOTE, { lineStart: 1, source: "type: bar" }, ["plot-enhanced"])).toBeNull();
  });
  it("行がずれても一意な内容なら特定できる", () => {
    const shifted = "追加行\n追加行\n" + NOTE;
    const loc = locateBlock(shifted, { lineStart: 14, source: "type: pie" }, ["plot-enhanced"]);
    expect(loc?.start).toBe(16);
  });
  it("同一内容・ヒントなしは曖昧なので null", () => {
    expect(locateBlock(NOTE, { source: "type: line\nseries: []" }, ["plot-enhanced"])).toBeNull();
  });
  it("コールアウト内のブロックを置換しても引用記号を保つ", () => {
    const loc = locateBlock(NOTE, { lineStart: 14, source: "type: pie" }, ["plot-enhanced"])!;
    const out = replaceBlockContent(NOTE, loc, "type: donut\nseries: []");
    expect(out).toContain("> ```plot-enhanced\n> type: donut\n> series: []\n> ```");
    expect(findCodeBlocks(out, ["plot-enhanced"])[2].content).toBe("type: donut\nseries: []");
  });
  it("CRLF改行を保つ", () => {
    const crlf = "a\r\n```plot-enhanced\r\ntype: line\r\n```\r\nb";
    const loc = locateBlock(crlf, { lineStart: 1, source: "type: line" }, ["plot-enhanced"])!;
    expect(replaceBlockContent(crlf, loc, "type: bar")).toBe("a\r\n```plot-enhanced\r\ntype: bar\r\n```\r\nb");
  });
  it("言語の変更（plotly → plot-enhanced）", () => {
    const src = "```plotly\ndata: []\n```";
    const loc = locateBlock(src, { lineStart: 0, source: "data: []" }, ["plotly"])!;
    expect(replaceBlockContent(src, loc, "type: line", "plot-enhanced")).toBe("```plot-enhanced\ntype: line\n```");
  });
  it("本文にバッククォート3つを含む場合はフェンスを伸ばす", () => {
    expect(makeCodeBlock("plot-enhanced", "title: '```'")).toMatch(/^````plot-enhanced/);
  });
});

describe("引用・コールアウト内の閉じていないブロック", () => {
  const text = "Before\n\n> ```plot-enhanced\n> type: line\n\nOrdinary paragraph\n\n```plot-enhanced\ntype: bar\n```";
  it("引用が終わる行でブロックが終わる", () => {
    const b = findCodeBlocks(text, ["plot-enhanced"]);
    expect(b.map((x) => [x.start, x.end, x.closed])).toEqual([
      [2, 3, false],
      [7, 9, true],
    ]);
    expect(b[0].content).toBe("type: line");
  });
  it("書き戻しで後ろの本文を消さない", () => {
    const loc = findCodeBlocks(text, ["plot-enhanced"])[0];
    const out = replaceBlockContent(text, loc, "type: scatter\n");
    expect(out).toContain("Ordinary paragraph");
    expect(out).toContain("> type: scatter");
    expect(out).toContain("type: bar");
  });
});

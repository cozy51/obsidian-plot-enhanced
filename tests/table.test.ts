import { describe, expect, it } from "vitest";
import { applyMissing, columnIndex, detectDelimiter, parseCell, parseCsv, parseDelimited, parseMarkdownTables, toDelimited, toMarkdownTable, resolveRole, looksLikeHeader } from "../src/core/table";

describe("セル値の解釈", () => {
  it("数値・欠損・文字列", () => {
    expect(parseCell("1,234.5")).toBe(1234.5);
    expect(parseCell("１２３")).toBe(123);
    expect(parseCell("-0.5")).toBe(-0.5);
    expect(parseCell("1e-3")).toBe(0.001);
    expect(parseCell("12%")).toBeCloseTo(0.12);
    expect(parseCell("")).toBeNull();
    expect(parseCell("#N/A")).toBeNull();
    expect(parseCell("NaN")).toBeNull();
    expect(parseCell("東京")).toBe("東京");
    expect(parseCell("2024-01-05")).toBe("2024-01-05");
  });
});

describe("CSV/TSV", () => {
  it("引用符・改行を含むCSV", () => {
    const rows = parseDelimited('a,b\n"x,1","he said ""hi"""\n"multi\nline",3\n');
    expect(rows).toEqual([["a", "b"], ["x,1", 'he said "hi"'], ["multi\nline", "3"]]);
  });
  it("区切り文字の自動判定", () => {
    expect(detectDelimiter("a\tb\n1\t2")).toBe("\t");
    expect(detectDelimiter("a;b\n1;2")).toBe(";");
    expect(detectDelimiter("a,b\n1,2")).toBe(",");
  });
  it("BOM付きCSVを読み込む", () => {
    const t = parseCsv("\uFEFF荷重,変位\n0,0\n100,0.48");
    expect(t.columns).toEqual(["荷重", "変位"]);
    expect(t.rows).toEqual([[0, 0], [100, 0.48]]);
  });
  it("見出し判定", () => {
    expect(looksLikeHeader([["x", "y"], ["1", "2"]])).toBe(true);
    expect(looksLikeHeader([["1", "2"], ["3", "4"]])).toBe(false);
  });
  it("CSVへ書き出し", () => {
    expect(toDelimited(["a", "b"], [[1, "x,y"], [null, 2]])).toBe('a,b\n1,"x,y"\n,2');
  });
});

describe("Markdownテーブル", () => {
  const md = `# ノート\n\n| 月 | 売上 |\n|:---|---:|\n| 1月 | 100 |\n| 2月 | 1,200 |\n\n\`\`\`\n| a | b |\n|---|---|\n| 1 | 2 |\n\`\`\`\n\n|x|y|\n|-|-|\n|1|2|\n`;
  it("複数のテーブルを抽出し、コードブロック内は無視する", () => {
    const tables = parseMarkdownTables(md);
    expect(tables.length).toBe(2);
    expect(tables[0].columns).toEqual(["月", "売上"]);
    expect(tables[0].rows).toEqual([["1月", 100], ["2月", 1200]]);
    expect(tables[1].rows).toEqual([[1, 2]]);
  });
  it("往復変換", () => {
    const s = toMarkdownTable(["a|b", "c"], [[1, "x"]]);
    const t = parseMarkdownTables(s)[0];
    expect(t.columns).toEqual(["a|b", "c"]);
    expect(t.rows).toEqual([[1, "x"]]);
  });
});

describe("列参照と欠損", () => {
  const table = { columns: ["荷重", "変位"], rows: [[0, 0], [100, 0.5]] };
  it("列名・番号・A1形式", () => {
    expect(columnIndex(table.columns, "変位")).toBe(1);
    expect(columnIndex(table.columns, 0)).toBe(0);
    expect(columnIndex(table.columns, "B")).toBe(1);
    expect(columnIndex(table.columns, "なし")).toBe(-1);
  });
  it("列割り当てが直接入力より優先", () => {
    expect(resolveRole({ columns: { y: "変位" }, y: [9, 9] }, "y", table)).toEqual([0, 0.5]);
    expect(resolveRole({ y: [9, 9] }, "y", table)).toEqual([9, 9]);
  });
  it("欠損値の処理", () => {
    expect(applyMissing([1, null, 3], "zero")).toEqual([1, 0, 3]);
    expect(applyMissing([1, null, 3], "interpolate")).toEqual([1, 2, 3]);
    expect(applyMissing([null, 1], "interpolate")).toEqual([null, 1]);
  });
});

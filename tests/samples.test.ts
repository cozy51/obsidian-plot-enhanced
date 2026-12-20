import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { findCodeBlocks } from "../src/core/blocks";
import { parseSpec } from "../src/core/spec";
import { buildFigure } from "../src/core/figure";
import { parseCsv, parseMarkdownTables, type ParsedTable } from "../src/core/table";

const dir = path.join(__dirname, "..", "samples");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "00-index.md");

/** テスト用のファイル参照解決（Obsidian の dataSource.ts と同じ規則の簡易版） */
function loadTable(source: string | undefined, tableNo = 1): ParsedTable | null {
  if (!source) return null;
  const name = source.replace(/^\[\[|\]\]$/g, "");
  const file = path.join(dir, name.includes(".") ? name : `${name}.md`);
  const text = fs.readFileSync(file, "utf8");
  if (file.endsWith(".md")) return parseMarkdownTables(text)[tableNo - 1] ?? null;
  return parseCsv(text);
}

describe("samples/ のMarkdown", () => {
  it("全グラフ種類（30）のサンプルがある", () => {
    expect(files.filter((f) => /^\d\d-/.test(f) && Number(f.slice(0, 2)) <= 30)).toHaveLength(30);
  });
  for (const f of files) {
    it(`${f} の全ブロックが警告なしで描画できる`, () => {
      const text = fs.readFileSync(path.join(dir, f), "utf8");
      const blocks = findCodeBlocks(text, ["plot-enhanced", "plotly", "functionplot"]);
      expect(blocks.length).toBeGreaterThan(0);
      for (const b of blocks) {
        const r = parseSpec(b.content);
        expect(r.warnings).toEqual([]);
        const table = loadTable(r.spec.data?.source, r.spec.data?.table);
        const fig = buildFigure(r.spec, { table });
        expect(fig.warnings).toEqual([]);
        expect(fig.data.length).toBeGreaterThan(0);
      }
    });
  }
});

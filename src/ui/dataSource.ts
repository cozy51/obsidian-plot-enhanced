import { TFile, type App } from "obsidian";
import { parseCsv, parseMarkdownTables, type ParsedTable } from "../core/table";
import type { DataTable } from "../core/types";

/** 参照先ファイルを解決（相対パス・Vaultパス・[[リンク]]に対応） */
export function resolveSourceFile(app: App, source: string, notePath: string): TFile | null {
  const raw = source.trim().replace(/^\[\[|\]\]$/g, "").split("|")[0];
  const byLink = app.metadataCache.getFirstLinkpathDest(raw, notePath);
  if (byLink) return byLink;
  const direct = app.vault.getAbstractFileByPath(raw);
  if (direct instanceof TFile) return direct;
  // ノートからの相対パス
  const dir = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/")) : "";
  const parts = (dir ? dir + "/" + raw : raw).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  const rel = app.vault.getAbstractFileByPath(out.join("/"));
  return rel instanceof TFile ? rel : null;
}

const cache = new Map<string, { mtime: number; key: string; table: ParsedTable }>();

/** データ表を解決する（外部参照があれば読み込み、なければインラインの表） */
export async function loadTable(app: App, data: DataTable | undefined, notePath: string): Promise<{ table: ParsedTable | null; file: TFile | null; error?: string }> {
  if (!data) return { table: null, file: null };
  if (!data.source) {
    if (!data.rows) return { table: null, file: null };
    const width = Math.max(data.columns?.length ?? 0, ...data.rows.map((r) => (Array.isArray(r) ? r.length : 0)));
    const columns = Array.from({ length: width }, (_, i) => data.columns?.[i] ?? String.fromCharCode(65 + (i % 26)));
    return { table: { columns, rows: data.rows }, file: null };
  }
  const file = resolveSourceFile(app, data.source, notePath);
  if (!file) return { table: null, file: null, error: `参照ファイルが見つかりません: ${data.source}` };
  const key = `${data.table ?? 1}|${data.delimiter ?? ""}|${data.header ?? true}`;
  const c = cache.get(file.path);
  if (c && c.mtime === file.stat.mtime && c.key === key) return { table: c.table, file };
  const text = await app.vault.cachedRead(file);
  let table: ParsedTable | null = null;
  const ext = file.extension.toLowerCase();
  if (ext === "md") {
    const tables = parseMarkdownTables(text);
    table = tables[(data.table ?? 1) - 1] ?? null;
    if (!table) return { table: null, file, error: `${file.path} に ${data.table ?? 1} 番目のテーブルがありません` };
  } else {
    table = parseCsv(text, data.delimiter ?? (ext === "tsv" ? "\t" : undefined), data.header ?? true);
  }
  if (cache.size > 50) cache.clear();
  cache.set(file.path, { mtime: file.stat.mtime, key, table });
  return { table, file };
}

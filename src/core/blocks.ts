/**
 * Markdown内のコードブロックの検索と置換。
 *
 * 同一ノートに複数のグラフがある場合や、分割ペインで同じノートを開いている場合でも
 * 別のブロックを誤って更新しないよう、行番号のヒントと「描画時のソース文字列」の
 * 両方が一致するブロックのみを更新対象とする。
 */

export interface BlockLocation {
  /** 開始フェンスの行番号（0始まり） */
  start: number;
  /** 終了フェンスの行番号（閉じていない場合は最終行） */
  end: number;
  lang: string;
  /** フェンス内の本文（引用プレフィックス除去済み） */
  content: string;
  /** フェンス文字列（``` や ~~~~ など） */
  fence: string;
  /** 行頭のプレフィックス（コールアウト内の "> " やインデント） */
  prefix: string;
  closed: boolean;
}

const FENCE_RE = /^((?:\s*>)*\s*)(`{3,}|~{3,})\s*([^\s`]*)(.*)$/;

export function findCodeBlocks(text: string, langs?: string[]): BlockLocation[] {
  const lines = text.split("\n");
  const out: BlockLocation[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_RE.exec(lines[i].replace(/\r$/, ""));
    if (!m) continue;
    const [, prefix, fence, lang] = m;
    let j = i + 1;
    let closed = false;
    let end = lines.length - 1;
    const body: string[] = [];
    const depth = quoteDepth(prefix);
    for (; j < lines.length; j++) {
      const raw = lines[j].replace(/\r$/, "");
      // 引用・コールアウト内のブロックは、引用が終わった行（> が足りない行）で終わる（閉じフェンスがない場合）
      if (depth > 0 && quoteDepth(raw) < depth) {
        end = j - 1;
        break;
      }
      const stripped = stripPrefix(raw, prefix);
      const fm = /^\s*(`{3,}|~{3,})\s*$/.exec(stripped);
      if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length) {
        closed = true;
        break;
      }
      body.push(stripped);
    }
    if (closed) end = j;
    const loc: BlockLocation = { start: i, end, lang: lang.toLowerCase(), content: body.join("\n"), fence, prefix, closed };
    if (!langs || langs.includes(loc.lang)) out.push(loc);
    i = end;
  }
  return out;
}

/** 行頭の引用記号（>）の数 */
function quoteDepth(line: string): number {
  const m = /^(\s*>)*/.exec(line);
  return m ? (m[0].match(/>/g) ?? []).length : 0;
}

function stripPrefix(line: string, prefix: string): string {
  if (!prefix.includes(">")) {
    // インデントのみ
    return line.startsWith(prefix) ? line.slice(prefix.length) : line.replace(/^\s+/, "");
  }
  // 引用（> の数を合わせて除去）
  const depth = (prefix.match(/>/g) ?? []).length;
  let s = line;
  for (let k = 0; k < depth; k++) s = s.replace(/^\s*>\s?/, "");
  return s;
}

function normalizeContent(s: string): string {
  return s.replace(/\r/g, "").replace(/\s+$/g, "");
}

export interface LocateHint {
  lineStart?: number;
  lineEnd?: number;
  /** 描画時のソース */
  source: string;
}

/**
 * 更新対象のブロックを特定する。特定できない（曖昧・内容不一致）場合は null。
 */
export function locateBlock(text: string, hint: LocateHint, langs: string[]): BlockLocation | null {
  const blocks = findCodeBlocks(text, langs);
  const src = normalizeContent(hint.source);
  if (hint.lineStart !== undefined) {
    const exact = blocks.find((b) => b.start === hint.lineStart);
    if (exact && normalizeContent(exact.content) === src) return exact;
  }
  const same = blocks.filter((b) => normalizeContent(b.content) === src);
  if (same.length === 1) return same[0];
  if (same.length > 1 && hint.lineStart !== undefined) {
    // 同一内容のブロックが複数ある場合は最も近いものを選ぶ（行番号のずれが小さい場合のみ）
    const sorted = [...same].sort((a, b) => Math.abs(a.start - hint.lineStart!) - Math.abs(b.start - hint.lineStart!));
    if (Math.abs(sorted[0].start - hint.lineStart) <= 3) return sorted[0];
  }
  return null;
}

/** ブロックの本文を置換したテキストを返す */
export function replaceBlockContent(text: string, loc: BlockLocation, newContent: string, newLang?: string): string {
  const lines = text.split("\n");
  const eol = lines[loc.start].endsWith("\r") ? "\r" : "";
  const quotePrefix = loc.prefix.includes(">") ? loc.prefix.replace(/\s*$/, " ") : loc.prefix;
  let fence = loc.fence;
  // 本文中にフェンスと同じ記号列が含まれる場合はフェンスを長くする
  while (newContent.includes(fence)) fence += fence[0];
  const lang = newLang ?? loc.lang;
  const body = newContent.replace(/\s+$/, "").split("\n").map((l) => quotePrefix + l + eol);
  const open = `${loc.prefix}${fence}${lang}${eol}`;
  const close = `${loc.prefix}${fence}${eol}`;
  const replacement = [open, ...body, close];
  lines.splice(loc.start, loc.end - loc.start + 1, ...replacement);
  return lines.join("\n");
}

/** カーソル行を含むブロックを探す */
export function blockAtLine(text: string, line: number, langs?: string[]): BlockLocation | null {
  return findCodeBlocks(text, langs).find((b) => line >= b.start && line <= b.end) ?? null;
}

/** 新規コードブロック文字列 */
export function makeCodeBlock(lang: string, content: string): string {
  let fence = "```";
  while (content.includes(fence)) fence += "`";
  return `${fence}${lang}\n${content.replace(/\s+$/, "")}\n${fence}\n`;
}

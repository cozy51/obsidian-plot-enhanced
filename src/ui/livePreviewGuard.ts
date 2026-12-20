/**
 * ライブプレビューで、マウスのクリックによってカーソルがグラフのコードブロック内へ移動し、
 * ソース表示（YAML）に切り替わってしまうのを防ぐ CodeMirror 拡張。
 *
 * Obsidian はブロックの描画部分の周囲（枠の余白や行の余白）がクリックされると、
 * エディタのカーソルを最寄りの位置＝ブロック内へ移動させる。DOM イベントの伝播停止だけでは
 * すべての経路を塞げないため、選択範囲の変更そのものを対象にする。
 *
 * - 対象: マウス操作による選択の変更（userEvent "select.pointer"、またはクリック直後の userEvent なしの選択変更）で、
 *   カーソルがブロックの外からブロック内（開始フェンス〜終了フェンスの行）へ入るもの
 * - 対象外: キーボードでの移動、範囲選択（ドラッグでの文字列選択）、既にブロック内にいるときのクリック、
 *   ブロック右上の「</>」ボタン、ソースモード
 */
import { EditorState, Transaction, type Extension, type TransactionSpec } from "@codemirror/state";
import { findCodeBlocks } from "../core/blocks";

export interface LivePreviewGuardOptions {
  /** 対象のコードブロックの言語名 */
  langs: () => string[];
  /** ライブプレビューかどうか（ソースモードでは何もしない） */
  isLivePreview: (state: EditorState) => boolean;
  /** 直前のマウス操作が「</>」ボタンなど、ソース表示への切り替えを許可する操作だったか */
  pointerAllowed?: () => boolean;
  /** 直前（数百ミリ秒以内）にマウス・タッチの押下があったか。Obsidian がクリックに応じて
   *  userEvent なしで選択を変更する場合も対象にするために使う */
  recentPointer?: () => boolean;
}

/** pos を含むコードブロックの範囲（文書内の位置）。含まなければ null */
export function blockRangeAt(state: EditorState, pos: number, langs: string[]): { from: number; to: number } | null {
  const line = state.doc.lineAt(pos).number - 1;
  // 長い文書でも負荷を抑えるため、ブロックの探索は pos の行を含む前後のみの文字列で十分だが、
  // フェンスの対応を正しく取るため文書全体を走査する（クリック時のみ実行されるので許容）
  for (const b of findCodeBlocks(state.doc.toString(), langs)) {
    if (line >= b.start && line <= b.end) {
      return { from: state.doc.line(b.start + 1).from, to: state.doc.line(Math.min(b.end + 1, state.doc.lines)).to };
    }
  }
  return null;
}

/** 選択の変更を止めるべきかを判定する（テスト用に公開） */
export function shouldBlock(tr: Transaction, opts: LivePreviewGuardOptions): boolean {
  if (!tr.selection || tr.docChanged) return false;
  const byPointer = tr.isUserEvent("select.pointer") || (tr.annotation(Transaction.userEvent) === undefined && !!opts.recentPointer?.());
  if (!byPointer) return false;
  const start = tr.startState;
  if (!opts.isLivePreview(start)) return false;
  if (opts.pointerAllowed?.()) return false;
  const sel = tr.selection.main;
  if (!sel.empty) return false;
  const langs = opts.langs();
  if (langs.length === 0) return false;
  const target = blockRangeAt(start, sel.head, langs);
  if (!target) return false;
  // 既に同じブロック内にカーソルがある（ソース表示中）なら、通常どおりクリックで編集できる
  const prev = start.selection.main.head;
  if (prev >= target.from && prev <= target.to) return false;
  return true;
}

export function livePreviewGuard(opts: LivePreviewGuardOptions): Extension {
  return EditorState.transactionFilter.of((tr): TransactionSpec | readonly TransactionSpec[] => {
    if (!shouldBlock(tr, opts)) return tr;
    // カーソルを元の位置のまま保つ（文書は変更しない選択変更のみなので、元の選択に置き換える）
    return { selection: tr.startState.selection, scrollIntoView: false };
  });
}

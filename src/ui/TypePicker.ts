import { Modal, type App } from "obsidian";
import { CHART_TYPES, type ChartCategory } from "../core/chartTypes";
import type { ChartType } from "../core/types";
import { t } from "../i18n";
import { chartIconEl } from "./icons";

const CATS: ChartCategory[] = ["basic", "compare", "stats", "tech", "other"];

/** グラフ種類の選択グリッド（モーダルとエディタのタブで共用） */
export function renderTypeGrid(parent: HTMLElement, current: ChartType | null, onPick: (t: ChartType) => void): void {
  const wrap = parent.createDiv({ cls: "pe-type-grid-wrap" });
  for (const cat of CATS) {
    wrap.createDiv({ cls: "pe-type-cat", text: t(`cat.${cat}`) });
    const grid = wrap.createDiv({ cls: "pe-type-grid" });
    for (const info of CHART_TYPES.filter((c) => c.category === cat)) {
      const card = grid.createEl("button", { cls: "pe-type-card", attr: { "aria-label": t(`chart.${info.id}`), "data-type": info.id } });
      if (info.id === current) card.addClass("is-active");
      card.appendChild(chartIconEl(info.id));
      card.createDiv({ cls: "pe-type-label", text: t(`chart.${info.id}`) });
      card.addEventListener("click", () => onPick(info.id));
    }
  }
}

export class TypePickerModal extends Modal {
  constructor(app: App, private current: ChartType | null, private onPick: (t: ChartType) => void, private titleText?: string) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("pe-type-modal");
    this.titleEl.setText(this.titleText ?? t("ui.chooseType"));
    renderTypeGrid(this.contentEl, this.current, (type) => {
      this.close();
      this.onPick(type);
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

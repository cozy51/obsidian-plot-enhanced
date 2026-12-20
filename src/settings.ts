import { App, PluginSettingTab, Setting } from "obsidian";
import type PlotEnhancedPlugin from "./main";
import { PALETTE_NAMES } from "./core/palette";
import { setLocale, t, type Locale } from "./i18n";

export type ToolbarMode = "hover" | "always" | "never";

export interface PlotEnhancedSettings {
  language: "auto" | Locale;
  toolbarMode: ToolbarMode;
  defaultHeight: number;
  defaultPalette: string;
  scrollZoom: boolean;
  /** 既存プラグイン形式（plotly / functionplot ブロック）も描画する */
  compatPlotly: boolean;
  compatFunctionPlot: boolean;
  exportScale: number;
  /** エクスポート先フォルダ（空ならノートと同じフォルダ） */
  exportFolder: string;
  decimateThreshold: number;
  defaultSamples: number;
  confirmConvert: boolean;
  /** ライブプレビューでクリックしてもソース表示に切り替えない */
  guardLivePreview: boolean;
}

export const DEFAULT_SETTINGS: PlotEnhancedSettings = {
  language: "auto",
  toolbarMode: "hover",
  defaultHeight: 400,
  defaultPalette: "default",
  scrollZoom: true,
  compatPlotly: false,
  compatFunctionPlot: false,
  exportScale: 2,
  exportFolder: "",
  decimateThreshold: 20000,
  defaultSamples: 600,
  confirmConvert: true,
  guardLivePreview: true,
};

export function applyLanguage(s: PlotEnhancedSettings): void {
  if (s.language === "auto") {
    const lang = (window.localStorage.getItem("language") ?? navigator.language ?? "ja").toLowerCase();
    setLocale(lang.startsWith("ja") ? "ja" : lang.startsWith("en") ? "en" : "ja");
  } else setLocale(s.language);
}

export class PlotEnhancedSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: PlotEnhancedPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
    };
    containerEl.empty();
    new Setting(containerEl).setName(t("set.language")).addDropdown((d) =>
      d.addOptions({ auto: t("set.language.auto"), ja: "日本語", en: "English" }).setValue(s.language).onChange(async (v) => {
        s.language = v as PlotEnhancedSettings["language"];
        applyLanguage(s);
        await save();
        this.display();
        this.plugin.refreshAll();
      }),
    );
    new Setting(containerEl).setName(t("set.toolbar")).setDesc(t("set.toolbar.desc")).addDropdown((d) =>
      d.addOptions({ hover: t("set.toolbar.hover"), always: t("set.toolbar.always"), never: t("set.toolbar.never") }).setValue(s.toolbarMode).onChange(async (v) => {
        s.toolbarMode = v as ToolbarMode;
        await save();
        this.plugin.refreshAll();
      }),
    );
    new Setting(containerEl).setName(t("set.height")).addText((tx) =>
      tx.setValue(String(s.defaultHeight)).onChange(async (v) => {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 100) {
          s.defaultHeight = n;
          await save();
        }
      }),
    );
    new Setting(containerEl).setName(t("set.palette")).addDropdown((d) => {
      for (const p of PALETTE_NAMES) d.addOption(p, t(`palette.${p}`));
      d.setValue(s.defaultPalette).onChange(async (v) => {
        s.defaultPalette = v;
        await save();
        this.plugin.refreshAll();
      });
    });
    new Setting(containerEl)
      .setName(t("set.guardLP"))
      .setDesc(t("set.guardLP.desc"))
      .addToggle((tg) =>
        tg.setValue(s.guardLivePreview).onChange(async (v) => {
          s.guardLivePreview = v;
          await save();
        }),
      );
    new Setting(containerEl).setName(t("set.scrollZoom")).setDesc(t("set.scrollZoom.desc")).addToggle((tg) =>
      tg.setValue(s.scrollZoom).onChange(async (v) => {
        s.scrollZoom = v;
        await save();
        this.plugin.refreshAll();
      }),
    );
    new Setting(containerEl).setName(t("set.samples")).addText((tx) =>
      tx.setValue(String(s.defaultSamples)).onChange(async (v) => {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 10 && n <= 100000) {
          s.defaultSamples = Math.floor(n);
          await save();
        }
      }),
    );
    new Setting(containerEl).setName(t("set.decimate")).setDesc(t("set.decimate.desc")).addText((tx) =>
      tx.setValue(String(s.decimateThreshold)).onChange(async (v) => {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 1000) {
          s.decimateThreshold = Math.floor(n);
          await save();
        }
      }),
    );
    new Setting(containerEl).setName(t("set.exportScale")).addDropdown((d) =>
      d.addOptions({ "1": "1x", "2": "2x", "3": "3x", "4": "4x" }).setValue(String(s.exportScale)).onChange(async (v) => {
        s.exportScale = Number(v);
        await save();
      }),
    );
    new Setting(containerEl).setName(t("set.exportFolder")).setDesc(t("set.exportFolder.desc")).addText((tx) =>
      tx.setPlaceholder("attachments/plots").setValue(s.exportFolder).onChange(async (v) => {
        s.exportFolder = v.trim();
        await save();
      }),
    );
    containerEl.createEl("h3", { text: t("set.compat") });
    containerEl.createEl("p", { text: t("set.compat.desc"), cls: "setting-item-description" });
    new Setting(containerEl).setName(t("set.compatPlotly")).addToggle((tg) =>
      tg.setValue(s.compatPlotly).onChange(async (v) => {
        s.compatPlotly = v;
        await save();
      }),
    );
    new Setting(containerEl).setName(t("set.compatFunctionPlot")).addToggle((tg) =>
      tg.setValue(s.compatFunctionPlot).onChange(async (v) => {
        s.compatFunctionPlot = v;
        await save();
      }),
    );
  }
}

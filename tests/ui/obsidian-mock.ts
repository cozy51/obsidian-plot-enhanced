/**
 * UIスモークテスト用の最小限の obsidian モジュール代替。
 * 実際の Obsidian API の一部だけを、ブラウザ上で動く形で再現する。
 */
type ElInfo = { cls?: string | string[]; text?: string; attr?: Record<string, string | number | boolean | null>; type?: string; value?: string; placeholder?: string; title?: string; href?: string };

function applyInfo(el: HTMLElement, o?: ElInfo | string): void {
  if (!o) return;
  if (typeof o === "string") {
    el.className = o;
    return;
  }
  if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
  if (o.text !== undefined) el.textContent = o.text;
  if (o.attr) for (const [k, v] of Object.entries(o.attr)) if (v !== null && v !== false) el.setAttribute(k, String(v));
  for (const k of ["type", "value", "placeholder", "title", "href"] as const) if (o[k] !== undefined) (el as unknown as Record<string, string>)[k] = o[k] as string;
}

const P = HTMLElement.prototype as unknown as Record<string, unknown>;
P.createEl = function (this: HTMLElement, tag: string, o?: ElInfo | string, cb?: (el: HTMLElement) => void) {
  const el = document.createElement(tag);
  applyInfo(el, o);
  this.appendChild(el);
  cb?.(el);
  return el;
};
P.createDiv = function (this: HTMLElement, o?: ElInfo | string, cb?: (el: HTMLElement) => void) {
  return (this as unknown as { createEl: Function }).createEl("div", o, cb);
};
P.createSpan = function (this: HTMLElement, o?: ElInfo | string, cb?: (el: HTMLElement) => void) {
  return (this as unknown as { createEl: Function }).createEl("span", o, cb);
};
P.empty = function (this: HTMLElement) {
  while (this.firstChild) this.removeChild(this.firstChild);
};
P.addClass = function (this: HTMLElement, ...c: string[]) {
  this.classList.add(...c);
};
P.removeClass = function (this: HTMLElement, ...c: string[]) {
  this.classList.remove(...c);
};
P.toggleClass = function (this: HTMLElement, c: string, v: boolean) {
  this.classList.toggle(c, v);
};
P.hasClass = function (this: HTMLElement, c: string) {
  return this.classList.contains(c);
};
P.setText = function (this: HTMLElement, s: string) {
  this.textContent = s;
};
P.appendText = function (this: HTMLElement, s: string) {
  this.appendChild(document.createTextNode(s));
};
P.setAttr = function (this: HTMLElement, k: string, v: string | number | boolean | null) {
  if (v === null) this.removeAttribute(k);
  else this.setAttribute(k, String(v));
};
P.detach = function (this: HTMLElement) {
  this.remove();
};
(DocumentFragment.prototype as unknown as Record<string, unknown>).createEl = P.createEl;
(DocumentFragment.prototype as unknown as Record<string, unknown>).createDiv = P.createDiv;
(window as unknown as Record<string, unknown>).createDiv = (o?: ElInfo) => {
  const el = document.createElement("div");
  applyInfo(el, o);
  return el;
};
(window as unknown as Record<string, unknown>).createEl = (tag: string, o?: ElInfo) => {
  const el = document.createElement(tag);
  applyInfo(el, o);
  return el;
};
(window as unknown as Record<string, unknown>).createSpan = (o?: ElInfo) => {
  const el = document.createElement("span");
  applyInfo(el, o);
  return el;
};

export const log: string[] = [];

export class Component {
  private cleanups: (() => void)[] = [];
  private children: Component[] = [];
  load(): void {
    this.onload();
  }
  onload(): void {}
  unload(): void {
    for (const c of this.children) c.unload();
    for (const f of this.cleanups.splice(0)) f();
    this.onunload();
  }
  onunload(): void {}
  addChild<T extends Component>(c: T): T {
    this.children.push(c);
    c.load();
    return c;
  }
  register(f: () => void): void {
    this.cleanups.push(f);
  }
  registerEvent(ref: { off?: () => void }): void {
    this.cleanups.push(() => ref.off?.());
  }
  registerDomEvent(el: EventTarget, type: string, cb: EventListener, opts?: AddEventListenerOptions): void {
    el.addEventListener(type, cb, opts);
    this.cleanups.push(() => el.removeEventListener(type, cb, opts));
  }
  registerInterval(id: number): number {
    this.cleanups.push(() => window.clearInterval(id));
    return id;
  }
}

export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) {
    super();
  }
}

export class Events {
  private handlers = new Map<string, Set<Function>>();
  on(name: string, cb: Function) {
    if (!this.handlers.has(name)) this.handlers.set(name, new Set());
    this.handlers.get(name)!.add(cb);
    return { off: () => this.handlers.get(name)?.delete(cb) };
  }
  trigger(name: string, ...args: unknown[]) {
    for (const h of this.handlers.get(name) ?? []) h(...args);
  }
}

export class TFile {
  constructor(public path: string, public stat = { mtime: 1, ctime: 1, size: 0 }) {}
  get name() {
    return this.path.split("/").pop()!;
  }
  get basename() {
    return this.name.replace(/\.[^.]+$/, "");
  }
  get extension() {
    return this.name.split(".").pop()!;
  }
  get parent() {
    return { path: this.path.includes("/") ? this.path.slice(0, this.path.lastIndexOf("/")) : "/" };
  }
}
export class TFolder {
  constructor(public path: string) {}
}
export class TAbstractFile {}

export class Vault extends Events {
  files = new Map<string, string>();
  getFiles() {
    return [...this.files.keys()].map((p) => new TFile(p));
  }
  getAbstractFileByPath(p: string) {
    return this.files.has(p) ? new TFile(p) : null;
  }
  getFileByPath(p: string) {
    return this.getAbstractFileByPath(p);
  }
  async cachedRead(f: TFile) {
    return this.files.get(f.path) ?? "";
  }
  async read(f: TFile) {
    return this.files.get(f.path) ?? "";
  }
  async process(f: TFile, fn: (s: string) => string) {
    const s = fn(this.files.get(f.path) ?? "");
    this.files.set(f.path, s);
    log.push(`process:${f.path}`);
    this.trigger("modify", f);
    return s;
  }
  async create(p: string, data: string) {
    this.files.set(p, data);
    log.push(`create:${p}`);
    return new TFile(p);
  }
  async createBinary(p: string, _d: ArrayBuffer) {
    this.files.set(p, "<binary>");
    log.push(`createBinary:${p}`);
    return new TFile(p);
  }
  async createFolder(p: string) {
    log.push(`createFolder:${p}`);
  }
}

export class Workspace extends Events {
  getActiveViewOfType() {
    return null;
  }
  iterateAllLeaves(_cb: unknown) {}
}

export class App {
  vault = new Vault();
  workspace = new Workspace();
  metadataCache = {
    getFirstLinkpathDest: (link: string, _from: string) => {
      const v = this.vault;
      for (const p of v.files.keys()) if (p === link || p.endsWith("/" + link) || p.replace(/\.md$/, "") === link) return new TFile(p);
      return null;
    },
  };
}

export class Scope {
  keys: { mods: string[]; key: string; fn: (e: KeyboardEvent) => unknown }[] = [];
  register(mods: string[], key: string, fn: (e: KeyboardEvent) => unknown) {
    this.keys.push({ mods, key, fn });
  }
}

export class Modal {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  contentEl: HTMLElement;
  containerEl: HTMLElement;
  scope = new Scope();
  constructor(public app: App) {
    this.containerEl = document.createElement("div");
    this.containerEl.className = "modal-container";
    this.modalEl = this.containerEl.createDiv({ cls: "modal" });
    const header = this.modalEl.createDiv({ cls: "modal-header" });
    this.titleEl = header.createDiv({ cls: "modal-title" });
    this.contentEl = this.modalEl.createDiv({ cls: "modal-content" });
  }
  open() {
    document.body.appendChild(this.containerEl);
    (window as unknown as { __modals: Modal[] }).__modals ??= [];
    (window as unknown as { __modals: Modal[] }).__modals.push(this);
    this.onOpen();
  }
  close() {
    this.onClose();
    this.containerEl.remove();
  }
  onOpen() {}
  onClose() {}
}

export abstract class FuzzySuggestModal<T> extends Modal {
  setPlaceholder(_s: string) {}
  abstract getItems(): T[];
  abstract getItemText(item: T): string;
  abstract onChooseItem(item: T, evt: Event): void;
}

export class Menu {
  items: { title: string; cb?: () => void }[] = [];
  addItem(fn: (i: MenuItem) => void) {
    const it = new MenuItem();
    fn(it);
    this.items.push(it.data);
    return this;
  }
  addSeparator() {
    return this;
  }
  showAtMouseEvent(_e: MouseEvent) {
    (window as unknown as { __lastMenu: Menu }).__lastMenu = this;
  }
  showAtPosition(_p: unknown) {
    (window as unknown as { __lastMenu: Menu }).__lastMenu = this;
  }
}
class MenuItem {
  data: { title: string; cb?: () => void } = { title: "" };
  setTitle(t: string) {
    this.data.title = t;
    return this;
  }
  setIcon(_i: string) {
    return this;
  }
  setSection(_s: string) {
    return this;
  }
  setChecked(_c: boolean) {
    return this;
  }
  setDisabled(_d: boolean) {
    return this;
  }
  onClick(cb: () => void) {
    this.data.cb = cb;
    return this;
  }
}

export class Notice {
  constructor(msg: string | DocumentFragment) {
    log.push(`notice:${typeof msg === "string" ? msg : msg.textContent}`);
  }
  hide() {}
}

export function setIcon(el: HTMLElement, name: string) {
  el.empty();
  el.dataset.icon = name;
  el.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16"><rect x="2" y="2" width="12" height="12" fill="none" stroke="currentColor"/></svg>`;
}

export function debounce<T extends unknown[]>(fn: (...a: T) => void, ms = 0, _reset = false) {
  let h: number | undefined;
  const d = (...a: T) => {
    window.clearTimeout(h);
    h = window.setTimeout(() => fn(...a), ms);
  };
  (d as unknown as { cancel: () => void }).cancel = () => window.clearTimeout(h);
  return d;
}

export function normalizePath(p: string) {
  return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export const Platform = { isMobile: false, isDesktop: true, isDesktopApp: false };

export class Plugin extends Component {
  constructor(public app: App, public manifest: unknown) {
    super();
  }
}
export class PluginSettingTab {
  containerEl = document.createElement("div");
  constructor(public app: App, public plugin: unknown) {}
}
export class Setting {
  constructor(_el: HTMLElement) {}
}
export class MarkdownView {}
export class Editor {}

import { t } from "./i18n";
import { priorityLabel, statusLabel } from "./i18n/labels";
import { Modal, type App } from "obsidian";
import { formatDate, parseDateExpression } from "./date";
import { presentAsBottomSheet, trackModalViewport } from "./mobile-layout";
import { PROJECT_COLORS, projectColorLabel, projectColorName, projectColorValue } from "./project-properties";
import { STATUS_LABELS, TASK_STATUSES } from "./task-status";
import type { Project, TaskStatus } from "./types";

export interface ProjectDraft {
  name: string;
  date: string;
  endDate: string;
  deadline: string;
  priority: string;
  parent: string;
  tags: string;
  /** A colour name or hex; "" removes the property and undefined leaves it unchanged. */
  color?: string;
  /** A task status ("doing"…); "" removes the property and undefined leaves it unchanged. */
  status?: string;
  /** The project's description; undefined (or, for a new project, empty) leaves it out. */
  description?: string;
}
interface ProjectCreatorOptions {
  projects: Project[];
  dateFormat: string;
  linkDates: boolean;
  createProject: (draft: ProjectDraft) => Promise<void>;
}

export class ProjectCreatorModal extends Modal {
  private actions?: HTMLElement;
  private focusTimer?: number;
  private focusWindow: Window | null = null;
  private stopViewportTracking?: () => void;
  private stopBottomSheet?: () => void;
  constructor(app: App, private readonly options: ProjectCreatorOptions) { super(app); }
  onOpen(): void {
    this.stopBottomSheet = presentAsBottomSheet(this.modalEl, () => this.close());
    this.modalEl.addClass("tm-editor-modal");
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: t("project.create") });
    const field = (label: string, kind: "input" | "select" | "textarea" = "input", placeholder?: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement => {
      const row = content.createDiv({ cls: "tm-editor-field" });
      const caption = row.createEl("label", { text: label });
      const input = kind === "select" ? row.createEl("select") : kind === "textarea" ? row.createEl("textarea", { attr: { placeholder: placeholder ?? "", rows: "3" } })
        : row.createEl("input", { type: "text", attr: { placeholder: placeholder ?? "" } });
      input.setAttribute("aria-label", label);
      caption.addEventListener("click", () => input.focus());
      return input;
    };
    const name = field(t("project.name"), "input", t("project.new"));
    const date = field(t("property.startDate"), "input", t("project.startPlaceholder"));
    const endDate = field(t("property.endDate"), "input", t("project.endPlaceholder"));
    const deadline = field(t("property.deadline"), "input", t("project.endPlaceholder"));
    const priority = field(t("property.priority"), "select");
    priority.createEl("option", { value: "", text: t("common.noPriority") });
    for (const level of [1, 2, 3] as const) {
      priority.createEl("option", { value: String(level), text: t("project.priorityOption", { level, priority: priorityLabel(level) }) });
    }
    const parent = field(t("property.parent"), "select");
    parent.createEl("option", { value: "", text: t("common.noParent") });
    for (const project of this.options.projects) parent.createEl("option", { value: project.path, text: project.path.replace(/\.md$/i, "") });
    const tags = field(t("property.tags"), "input", "project, work");
    tags.value = "project";
    const status = field(t("property.status"), "select");
    status.createEl("option", { value: "", text: t("common.noStatus") });
    for (const value of TASK_STATUSES) status.createEl("option", { value, text: statusLabel(value) });
    const colorRow = content.createDiv({ cls: "tm-editor-field" });
    const colorLabel = colorRow.createEl("label", { text: t("property.color") });
    let color: string | undefined;
    const colorPicker = renderProjectColorPicker(colorRow, "", value => { color = value; });
    colorLabel.addEventListener("click", () => colorPicker.focus());
    const description = field(t("property.description"), "textarea", t("project.descriptionPlaceholder"));
    const error = content.createDiv({ cls: "tm-editor-error", attr: { role: "alert" } });
    this.actions = this.modalEl.createDiv({ cls: "tm-editor-actions" });
    const cancel = this.actions.createEl("button", { text: t("common.cancel") });
    const create = this.actions.createEl("button", { text: t("project.create"), cls: "mod-cta" });
    const submit = async (): Promise<void> => {
      if (create.disabled) return;
      const draft = { name: name.value, date: date.value, endDate: endDate.value, deadline: deadline.value,
        priority: priority.value, parent: parent.value, tags: tags.value, status: status.value, color, description: description.value };
      create.disabled = cancel.disabled = true;
      try {
        projectNoteContent(draft, this.options.dateFormat, this.options.linkDates);
        await this.options.createProject(draft);
        this.close();
      } catch (cause) {
        error.setText(cause instanceof Error ? cause.message : String(cause));
        create.disabled = cancel.disabled = false;
      }
    };
    create.addEventListener("click", () => { void submit(); });
    cancel.addEventListener("click", () => this.close());
    content.onkeydown = event => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing || event.altKey) return;
      event.preventDefault();
      if (!event.repeat) void submit();
    };
    this.stopViewportTracking = trackModalViewport(this.modalEl, content);
    const window = content.ownerDocument.defaultView;
    this.focusWindow = window;
    this.focusTimer = window?.setTimeout(() => { name.focus(); }, 0);
  }
  onClose(): void {
    const window = this.focusWindow;
    window?.clearTimeout(this.focusTimer);
    this.focusWindow = null;
    this.stopViewportTracking?.();
    this.stopBottomSheet?.();
    this.actions?.remove();
    this.contentEl.onkeydown = null;
    this.contentEl.empty();
  }
}

/** Swatches with radio-group semantics, plus a hex field; reports "" for None and invalid hex text as typed. */
export function renderProjectColorPicker(parent: HTMLElement, initial: string | undefined, change: (color: string) => void): { focus: () => void } {
  const container = parent.createDiv({ cls: "tm-project-color-field" });
  const group = container.createDiv({ cls: "tm-project-color-swatches", attr: { role: "radiogroup", "aria-label": t("project.color") } });
  const swatches = ["", ...PROJECT_COLORS].map(name => {
    const label = name ? projectColorLabel(name) : t("common.none");
    const swatch = group.createEl("button", { cls: `tm-project-color-swatch${name ? "" : " is-none"}`, attr: { type: "button", role: "radio", "aria-label": label, title: label } });
    if (name) swatch.style.setProperty("--tm-project-color", projectColorValue(name)!);
    return { name, swatch };
  });
  const hex = container.createEl("input", { cls: "tm-project-color-hex", type: "text", attr: { "aria-label": t("project.customColor"), placeholder: "#rrggbb", maxlength: "7", spellcheck: "false" } });
  const paint = (selected: string | undefined): void => {
    const index = swatches.findIndex(entry => entry.name === selected);
    swatches.forEach((entry, position) => {
      entry.swatch.setAttribute("aria-checked", String(position === index));
      // One tab stop: the checked swatch, else the first.
      entry.swatch.setAttribute("tabindex", position === Math.max(0, index) ? "0" : "-1");
    });
  };
  const select = (name: string): void => { hex.value = ""; paint(name); change(name); };
  const initialName = initial === undefined ? undefined : projectColorName(initial) ?? "";
  if (initialName?.startsWith("#")) hex.value = initialName;
  paint(initialName);
  swatches.forEach(({ name, swatch }, index) => {
    swatch.addEventListener("click", () => select(name));
    swatch.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const last = swatches.length - 1;
      const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index === last ? 0 : index + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index === 0 ? last : index - 1)
        : event.key === "Home" ? 0 : event.key === "End" ? last : undefined;
      if (next === undefined) return;
      event.preventDefault();
      select(swatches[next].name);
      swatches[next].swatch.focus();
    });
  });
  hex.addEventListener("input", () => {
    const text = hex.value.trim();
    const name = projectColorName(text);
    paint(text ? (name ?? "#") : "");
    change(text ? (name ?? text) : "");
  });
  return { focus: () => (swatches.find(entry => entry.swatch.getAttribute("tabindex") === "0") ?? swatches[0]).swatch.focus() };
}

/** Every project property, in the order a new project note (or Convert to project) lists them. */
export const PROJECT_PROPERTY_NAMES = ["tags", "date", "end date", "deadline", "priority", "status", "parent", "color", "description"] as const;

/**
 * Validate everything before creating a file; JSON values are valid YAML scalars/lists. A new project has every
 * property, as Convert to project gives a note: the ones left empty, empty.
 */
export function projectNoteContent(draft: ProjectDraft, dateFormat: string, linkDates: boolean, reference = new Date()): string {
  if (draft.parent === projectNotePath(draft.name)) throw new Error(t("error.projectOwnParent"));
  const frontmatter = { ...Object.fromEntries(PROJECT_PROPERTY_NAMES.map(name => [name, null])), ...projectDraftProperties(draft, dateFormat, linkDates, reference) };
  return `---\n${Object.entries(frontmatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`;
}

export function projectDraftProperties(draft: ProjectDraft, dateFormat: string, linkDates: boolean, reference = new Date()): Record<string, unknown> {
  projectNotePath(draft.name);
  const date = (value: string, label: string): string | null => {
    if (!value.trim()) return null;
    const text = value.trim().replace(/^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/, "$1");
    const parsed = parseDateExpression(text, reference, dateFormat);
    if (!parsed) throw new Error(t("error.projectDate", { label }));
    const formatted = formatDate(parsed, dateFormat);
    return linkDates ? `[[${formatted}]]` : formatted;
  };
  if (draft.priority && !/^[123]$/.test(draft.priority)) throw new Error(t("error.invalidPriority"));
  const color = draft.color ? projectColorName(draft.color) : undefined;
  if (draft.color && !color) throw new Error(t("error.invalidColor"));
  const status = draft.status ? (TASK_STATUSES as readonly string[]).includes(draft.status) ? STATUS_LABELS[draft.status as TaskStatus] : undefined : undefined;
  if (draft.status && !status) throw new Error(t("error.invalidStatus"));
  const description = draft.description?.trim();
  const tags = [...new Set(["project", ...draft.tags.split(/[,\s]+/).map(tag => tag.replace(/^#/, "")).filter(Boolean)])];
  return {
    tags, date: date(draft.date, t("project.startDateLower")), "end date": date(draft.endDate, t("project.endDateLower")),
    deadline: date(draft.deadline, t("project.deadlineLower")), priority: draft.priority ? Number(draft.priority) : null,
    parent: draft.parent ? `[[${draft.parent.replace(/\.md$/i, "")}]]` : null,
    // No placeholder when unset: an empty colour, status or description means none.
    ...(color ? { color } : {}),
    ...(status ? { status } : {}),
    ...(description ? { description } : {})
  };
}

/** The new project location as typed, as a vault folder path: no slashes at either end, "" for the vault root. */
export function projectFolderPath(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\\/g, "/").split("/").map(part => part.trim()).filter(part => part && part !== "." && part !== "..").join("/");
}

export function projectNotePath(name: string): string {
  const title = name.trim().replace(/\.md$/i, "");
  if (!title || title === "." || title === ".." || /[\\/:*?"<>|#^[\]\r\n]/.test(title)) {
    throw new Error(t("error.invalidProjectName"));
  }
  return `${title}.md`;
}

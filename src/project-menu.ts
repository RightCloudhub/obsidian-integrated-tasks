import { statusLabel } from "./i18n/labels";
import { t } from "./i18n";
import { Notice, TFile } from "obsidian";
import type TaskManagerPlugin from "./main";
import type { Project } from "./types";
import type { ProjectDraft } from "./project-creator";
import { openDatePopover } from "./date-popover";
import { openActionMenu, openTagsPopover, priorityIcons } from "./task-menu";
import { openConfirm } from "./confirm-modal";
import { openChoicePopover, priorityChoices, type Choice } from "./choice-popover";
import { activeProjects } from "./project-progress";
import { PROJECT_COLORS, projectColorValue } from "./project-properties";
import { STATUS_ICONS, TASK_STATUSES } from "./task-status";

export interface ProjectMenuOptions {
  /** Where the menu opens (the pointer, for a right-click); else below `anchor`. */
  at?: { x: number; y: number };
  /** Adds or edits the description, on the project's own page, where it shows. */
  editDescription?: () => void;
}

/** Saves a change to a project's properties; a failure shows as a notice. */
function updateProject(plugin: TaskManagerPlugin, project: Project, change: (draft: ProjectDraft) => ProjectDraft): void {
  void plugin.updateProject(project.path, change).catch((cause: unknown) => {
    new Notice(cause instanceof Error ? cause.message : t("error.updateProject"));
  });
}

/**
 * A project's actions, like a task's: priority at once; status, dates, parent, tags, colour and name in popovers
 * beside the menu; its description (on its page); add it to the task sidebar's Favorites; open its note, or delete it.
 */
export function openProjectMenu(plugin: TaskManagerPlugin, project: Project, anchor: HTMLElement, options: ProjectMenuOptions = {}): void {
  const rect = anchor.getBoundingClientRect();
  const beside = (property: keyof ProjectDraft) => (target: HTMLElement): void => openProjectProperty(plugin, project, property, target, true, () => menu.close());
  const favorite = `project:${project.path}`;
  const favorited = plugin.isFavorite(favorite);
  // The button reads as pressed while its menu is open.
  anchor.setAttribute("aria-expanded", "true");
  const menu = openActionMenu({
    doc: anchor.ownerDocument, at: options.at ?? { x: rect.left, y: rect.bottom + 4 }, label: t("project.actions"), returnFocus: anchor,
    // Opened from its "…" button (not at the pointer), the button closes it again.
    anchor: options.at ? undefined : anchor,
    onClose: () => anchor.setAttribute("aria-expanded", "false"),
    entries: [
      { kind: "icons", label: t("property.priority"), key: "p", buttons: priorityIcons(project.priority, priority => updateProject(plugin, project, draft => ({ ...draft, priority: priority ? String(priority) : "" }))) },
      { kind: "separator" },
      { kind: "submenu", label: t("property.status"), icon: project.status ? STATUS_ICONS[project.status] : "circle-dashed", key: "s", open: beside("status") },
      { kind: "submenu", label: t("property.startDate"), icon: "calendar", key: "d", open: beside("date") },
      { kind: "submenu", label: t("property.endDate"), icon: "calendar-check", key: "e", open: beside("endDate") },
      { kind: "submenu", label: t("property.deadline"), icon: "flag", key: "D", open: beside("deadline") },
      { kind: "submenu", label: t("property.parent"), icon: "folder-tree", key: "g", open: beside("parent") },
      { kind: "submenu", label: t("property.tags"), icon: "tag", key: "t", open: beside("tags") },
      { kind: "submenu", label: t("property.color"), icon: "palette", key: "c", open: beside("color") },
      { kind: "submenu", label: t("common.rename"), icon: "pencil", key: "n", open: beside("name") },
      { kind: "separator" },
      ...options.editDescription ? [{ kind: "item" as const, label: project.description ? t("project.editDescription") : t("project.addDescription"), icon: "align-left", run: options.editDescription }] : [],
      { kind: "item", label: favorited ? t("common.removeFromFavorites") : t("common.addToFavorites"), icon: favorited ? "star-off" : "star",
        run: () => void plugin.toggleFavorite(favorite).catch((cause: unknown) => { new Notice(cause instanceof Error ? cause.message : t("error.favorites")); }) },
      { kind: "item", label: t("common.openNote"), icon: "file-text", run: () => {
        const file = plugin.app.vault.getAbstractFileByPath(project.path);
        if (file instanceof TFile) void plugin.app.workspace.getLeaf("tab").openFile(file);
      } },
      { kind: "separator" },
      { kind: "item", label: t("project.delete"), icon: "trash-2", danger: true, run: () => confirmDeleteProject(plugin, project) }
    ]
  });
}

function confirmDeleteProject(plugin: TaskManagerPlugin, project: Project): void {
  const tasks = project.openTasks + project.completedTasks;
  openConfirm(plugin.app, {
    title: t("common.confirmDelete", { name: project.name }),
    message: tasks ? t("project.deleteDetailsWithTasks", { count: tasks }) : t("project.deleteDetails"),
    confirm: t("project.delete"), danger: true,
    run: () => void plugin.deleteProject(project.path).catch((cause: unknown) => { new Notice(cause instanceof Error ? cause.message : t("error.deleteProject")); })
  });
}

/** A project property's popover beside `anchor` (the property itself, or a menu row): a date, priority, parent, tags, colour or name. */
export function openProjectProperty(plugin: TaskManagerPlugin, project: Project, property: keyof ProjectDraft, anchor: HTMLElement, beside = false, done?: () => void): void {
  openProjectDraftProperty(plugin, plugin.projectDraft(project), property, anchor, {
    beside, path: project.path, status: project.status ?? "",
    dates: { date: project.scheduledDate, endDate: project.endDate, deadline: project.deadline },
    save: change => { done?.(); updateProject(plugin, project, change); }
  });
}

export interface ProjectPropertyOptions {
  beside?: boolean;
  /** The project's own note, left out of the parents and tags offered; none for a project still to be created. */
  path?: string;
  /** Its status as read ("" for none). */
  status: string;
  /** Its dates, as ISO dates. */
  dates: { date?: string; endDate?: string; deadline?: string };
  save: (change: (draft: ProjectDraft) => ProjectDraft) => void;
}

/** A property's popover for a project's draft (`current`): a saved project's (see openProjectProperty), or a new one's. */
export function openProjectDraftProperty(plugin: TaskManagerPlugin, current: ProjectDraft, property: keyof ProjectDraft, anchor: HTMLElement, options: ProjectPropertyOptions): void {
  const { beside = false, path, save } = options;
  if (property === "date" || property === "endDate" || property === "deadline") {
    const label = property === "date" ? t("property.startDate") : property === "endDate" ? t("property.endDate") : t("property.deadline");
    openDatePopover({
      anchor, beside, kind: "date", label, dateFormat: plugin.dateFormat(), value: { date: options.dates[property] },
      // The note stores dates in the vault's format; the editor reads ISO dates too.
      save: next => save(draft => ({ ...draft, [property]: next.date ?? "" }))
    });
  } else if (property === "priority") {
    openChoicePopover({ anchor, beside, label: t("property.priority"), choices: priorityChoices(), cycleKey: "p", selected: current.priority, choose: value => save(draft => ({ ...draft, priority: value })) });
  } else if (property === "status") {
    const choices: Choice[] = TASK_STATUSES.map(status => ({ value: status, label: statusLabel(status), icon: STATUS_ICONS[status] }));
    choices.push({ value: "", label: t("common.noStatus"), separated: true });
    openChoicePopover({ anchor, beside, label: t("property.status"), choices, cycleKey: "s", selected: options.status, choose: value => save(draft => ({ ...draft, status: value })) });
  } else if (property === "parent") {
    // Not the project itself, nor one of its subprojects: a project cannot sit inside itself.
    const projects = plugin.index.projects();
    const inside = (candidate: Project): boolean => {
      for (let next: string | undefined = candidate.path, depth = 0; next && depth < 50; depth++) {
        if (next === path) return true;
        next = projects.find(item => item.path === next)?.parentPath;
      }
      return false;
    };
    const choices: Choice[] = activeProjects(projects).filter(item => !path || !inside(item)).sort((a, b) => a.name.localeCompare(b.name))
      .map(item => ({ value: item.path, label: item.name, icon: "circle", color: item.color }));
    choices.push({ value: "", label: t("common.noParent"), separated: true });
    openChoicePopover({ anchor, beside, label: t("property.parent"), choices, selected: current.parent, input: { placeholder: t("project.find"), filter: true },
      choose: value => save(draft => ({ ...draft, parent: value })) });
  } else if (property === "tags") {
    const own = current.tags.split(/[,\s]+/).filter(Boolean);
    // Other projects' tags are the ones to offer.
    const vault = [...new Set(plugin.index.projects().filter(item => item.path !== path)
      .flatMap(item => plugin.projectDraft(item).tags.split(/[,\s]+/)).filter(tag => tag && !own.includes(tag)))].sort((a, b) => a.localeCompare(b));
    let tags = own;
    const write = (): void => save(draft => ({ ...draft, tags: tags.join(", ") }));
    openTagsPopover({
      anchor, beside, tags: [...own.map(name => ({ name, state: "all" as const })), ...vault.map(name => ({ name, state: "none" as const }))],
      // Frontmatter tags have no spaces: a typed "open house" becomes "open-house".
      toggle: (tag, on) => { tags = on ? [...new Set([...tags, tag])] : tags.filter(item => item !== tag); write(); },
      add: added => { tags = [...new Set([...tags, ...added.map(tag => tag.replace(/\s+/g, "-"))])]; write(); }
    });
  } else if (property === "color") {
    const choices: Choice[] = PROJECT_COLORS.map(color => ({ value: color, label: t(`project.color.${color}`), icon: "circle", color: projectColorValue(color) }));
    choices.push({ value: "", label: t("common.noColor"), separated: true });
    openChoicePopover({
      anchor, beside, label: t("property.color"), choices, selected: current.color,
      input: { placeholder: t("project.findColor"), filter: true,
        parse: text => /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(text) ? { value: `#${text.replace(/^#/, "").toLowerCase()}`, label: t("project.useColor", { color: text.replace(/^#/, "").toLowerCase() }) } : undefined },
      choose: value => save(draft => ({ ...draft, color: value }))
    });
  } else if (property === "name") {
    openChoicePopover({
      anchor, beside, label: t("project.rename"), choices: [],
      input: { placeholder: t("project.name"), value: current.name, invalid: "", parse: text => text && text !== current.name ? { value: text, label: t("common.renameTo", { name: text }) } : undefined },
      choose: name => save(draft => ({ ...draft, name }))
    });
  }
}

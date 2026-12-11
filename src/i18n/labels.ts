import type { Priority, TaskStatus, TaskViewMode } from "../types";
import { t } from "./index";

const viewKeys = {
  inbox: "common.inbox",
  today: "common.today",
  upcoming: "common.upcoming",
  all: "view.all",
  projects: "common.projects",
  tags: "property.tags",
  smartLists: "view.smartLists"
} as const satisfies Record<TaskViewMode, string>;

export function viewLabel(mode: TaskViewMode): string {
  return t(viewKeys[mode]);
}

export function statusLabel(status: TaskStatus): string {
  return t(`status.${status}`);
}

const priorityKeys = { 1: "common.priorityHigh", 2: "common.priorityMedium", 3: "common.priorityLow" } as const;

export function priorityLabel(priority: Priority): string {
  return t(priorityKeys[priority]);
}

/** A task-change summary names a single task or counts a selection. */
export function taskSelectionLabel(tasks: readonly { title: string }[]): string {
  return tasks.length === 1 ? t("task.quotedTitle", { title: tasks[0].title }) : t("common.taskCount", { count: tasks.length });
}

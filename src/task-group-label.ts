import { t } from "./i18n";
import { statusLabel } from "./i18n/labels";
import type { ListDropGroup } from "./list-drag";
import { repeatDisplayLabel } from "./repeat-display";
import { statusFromLabel } from "./task-status";

/** Display the group without changing its key or its drop target. */
export function taskGroupLabel(title: string, group?: ListDropGroup): string {
  const property = group?.property;
  if (!group || !property) return title;
  const value = group.value;
  if (value === undefined || value === "") return t(`group.missing.${property}`);
  if (property === "status") {
    const status = statusFromLabel(String(value));
    return status ? statusLabel(status) : title;
  }
  if (property === "repeat") return repeatDisplayLabel(String(value));
  return title;
}

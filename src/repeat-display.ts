import { getLocale, t } from "./i18n";
import { repeatLabel, repeatRuleList, repeatRuleParts } from "./parser";

export function repeatDisplayLabel(repeat: string): string {
  // English preserves the original phrasing, including spellings such as "every other week".
  if (getLocale() === "en") return repeatLabel(repeat);
  return repeatRuleList(repeat).map(rule => {
    const parts = repeatRuleParts(rule);
    if (!parts) return rule;
    const { count, unit } = parts;
    const label = count === 1 ? t(`repeat.once.${unit}`) : t(`repeat.interval.${unit}`, { count });
    // A picker choice or board column can refer to a distinct spelling of the same interval.
    const standard = count === 1 ? `every ${unit}` : `every ${count} ${unit}s`;
    return rule === standard ? label : t("repeat.withSpelling", { label, rule });
  }).join(t("common.listSeparator"));
}

export function repeatTooltip(repeat: string): string {
  return t("task.repeatInfo", { rule: repeatDisplayLabel(repeat).toLocaleLowerCase(getLocale()) });
}

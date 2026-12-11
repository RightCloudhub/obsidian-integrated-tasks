import { t } from "./i18n";
import { filterOperators, filterValueLabel, PRIORITY_FILTER_VALUES, propertyValue, selectedFilterValues, statusFilterChoices, type TASK_PROPERTIES } from "./task-properties";
import type { FilterOperator, Task, TaskFilter } from "./types";

type Clause = { operator: FilterOperator | ""; values: string[]; join: "and" | "or" };
const complete = (clause: Clause): boolean => Boolean(clause.operator && (
  clause.operator === "has" || clause.operator === "missing" ||
  (clause.values[0]?.trim() && (clause.operator !== "between" || clause.values[1]?.trim()))
));

export function renderPropertyFilter(container: HTMLElement, property: typeof TASK_PROPERTIES[number], initial: TaskFilter | undefined,
  tasks: Task[] | (() => Task[]), onChange: (filter: TaskFilter | undefined) => void): void {
  const propertyLabel = t(`property.${property.key}`);
  const clauses: Clause[] = [{ operator: initial?.operator ?? "", values: [...initial?.values ?? []], join: "and" },
    ...(initial?.conditions ?? []).map(condition => ({ ...condition, values: [...condition.values] }))];
  const apply = (): void => {
    const valid: Clause[] = [];
    for (const clause of clauses) { if (!complete(clause)) break; valid.push(clause); }
    const first = valid.shift();
    onChange(first ? { property: property.key, operator: first.operator as FilterOperator, values: [...first.values],
      ...(valid.length ? { conditions: valid.map(clause => ({ join: clause.join, operator: clause.operator as FilterOperator, values: [...clause.values] })) } : {}) } : undefined);
  };
  const syncControls: Array<() => void> = [];
  const render = (): void => {
    container.empty();
    syncControls.length = 0;
    clauses.forEach((clause, index) => {
      const row = container.createDiv({ cls: "tm-filter-clause" });
      if (index) {
        const join = row.createEl("select", { cls: "tm-filter-join", attr: { "aria-label": t("filter.connector", { label: propertyLabel, number: index }) } });
        join.createEl("option", { value: "and", text: t("filter.and") });
        join.createEl("option", { value: "or", text: t("filter.or") });
        join.value = clause.join;
        join.addEventListener("change", () => { clause.join = join.value === "or" ? "or" : "and"; apply(); });
      }
      const operator = row.createEl("select", { attr: {
        "aria-label": index ? t("filter.numberedCondition", { label: propertyLabel, number: index + 1 }) : t("filter.condition", { label: propertyLabel })
      } });
      operator.createEl("option", { value: "", text: t("filter.anyValue") });
      for (const [value, text] of filterOperators(property.kind)) operator.createEl("option", { value, text });
      operator.value = clause.operator;
      const inputs = row.createDiv({ cls: "tm-filter-values" });
      if (index) {
        const remove = row.createEl("button", { text: "×", attr: { "aria-label": t("filter.removeCondition", { label: propertyLabel, number: index + 1 }) } });
        remove.addEventListener("click", () => { clauses.splice(index, 1); render(); apply(); });
      }
      const add = row.createEl("select", { cls: "tm-filter-join", attr: { "aria-label": t("filter.addCondition", { label: propertyLabel }) } });
      add.createEl("option", { value: "", text: t("filter.addConnector") });
      add.createEl("option", { value: "and", text: t("filter.and") });
      add.createEl("option", { value: "or", text: t("filter.or") });
      const sync = (): void => { add.hidden = index !== clauses.length - 1 || !clauses.every(complete); };
      syncControls.push(sync);
      add.addEventListener("change", () => {
        if (!add.value) return;
        clauses.push({ join: add.value === "or" ? "or" : "and", operator: "", values: [] });
        render();
      });
      const changed = (): void => { apply(); syncControls.forEach(update => update()); };
      const renderValues = (): void => {
        inputs.empty();
        if (!clause.operator || ["has", "missing"].includes(clause.operator)) return;
        if (property.kind === "choice") {
          const selected = selectedFilterValues(property.key, clause.values);
          const choices = property.key === "priority" ? PRIORITY_FILTER_VALUES : property.key === "status" ? statusFilterChoices(selected)
            : [...new Set((typeof tasks === "function" ? tasks() : tasks).map(task => propertyValue(task, property.key)).filter(value => value !== undefined && value !== "").map(String))].sort();
          for (const value of choices) {
            const label = inputs.createEl("label");
            const check = label.createEl("input", { type: "checkbox" });
            check.checked = selected.has(value);
            label.createSpan({ text: filterValueLabel(property.key, value) });
            check.addEventListener("change", () => {
              if (check.checked) selected.add(value); else selected.delete(value);
              clause.values = [...selected];
              changed();
            });
          }
        } else {
          for (let i = 0; i < (clause.operator === "between" ? 2 : 1); i++) {
            const input = inputs.createEl("input", { type: property.kind === "number" ? "number" : property.kind, attr: {
              "aria-label": index
                ? t(i ? "filter.numberedUpperValue" : "filter.numberedValue", { label: propertyLabel, number: index + 1 })
                : t(i ? "filter.upperValue" : "filter.firstValue", { label: propertyLabel }),
              ...(property.kind === "number" ? { min: "0", step: "1", placeholder: t("filter.minutes") } : {})
            } });
            input.value = clause.values[i] ?? "";
            input.addEventListener("input", () => { if (!input.validity.valid) return; clause.values[i] = input.value; changed(); });
          }
          if (property.kind === "number") inputs.createSpan({ text: t("filter.durationHint"), cls: "tm-filter-hint" });
        }
      };
      operator.addEventListener("change", () => { clause.operator = operator.value as Clause["operator"]; clause.values = []; renderValues(); changed(); });
      renderValues(); sync();
    });
  };
  render();
}

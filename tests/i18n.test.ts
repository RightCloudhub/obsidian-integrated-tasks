import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import { repeatChoices } from "../src/choice-popover";
import { getLocale, setLocale, t } from "../src/i18n";
import { en, type Catalog, type PluralMessage } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { kanbanColumns } from "../src/kanban";
import { draftForGroup } from "../src/list-drag";
import { scanTasks } from "../src/parser";
import { repeatDisplayLabel } from "../src/repeat-display";
import { taskGroupLabel } from "../src/task-group-label";
import { parseTaskQuery } from "../src/task-query";

afterEach(() => setLocale("en"));

describe("interface translations", () => {
  it.each([
    ["zh", "zh-CN"], ["zh_Hans_CN", "zh-CN"], ["zh-CN", "zh-CN"],
    ["en-GB", "en"], ["fr", "en"], ["zh-TW", "en"], ["!invalid", "en"], [null, "en"]
  ])("resolves %s to %s", (language, expected) => {
    setLocale(language);
    expect(getLocale()).toBe(expected);
  });

  it("selects plural forms and interpolates each named value once", () => {
    expect(t("common.taskCount", { count: 1 })).toBe("1 task");
    expect(t("common.taskCount", { count: 2 })).toBe("2 tasks");
    setLocale("zh");
    expect(t("common.taskCount", { count: 1 })).toBe("1 项任务");
    expect(t("common.taskCount", { count: 2 })).toBe("2 项任务");
    expect(t("task.subtaskName", { title: "Review {{count}}" })).toBe("子任务：Review {{count}}");
  });

  it("lets each catalog choose plural forms for any count-bearing message", () => {
    expectTypeOf<Catalog["filter.conditionCount"]>().toEqualTypeOf<string | PluralMessage>();
    expectTypeOf<Catalog["repeat.interval.week"]>().toEqualTypeOf<string | PluralMessage>();
    expectTypeOf<Catalog["common.inbox"]>().toEqualTypeOf<string>();
    expectTypeOf(t<"repeat.interval.week">).parameter(1).toEqualTypeOf<{ count: number }>();
  });

  it("keeps named placeholders consistent across catalogs", () => {
    const placeholders = (message: Catalog[keyof Catalog]): string[] => {
      const forms = typeof message === "string" ? [message] : Object.values(message);
      return [...new Set(forms.flatMap(form => [...form.matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1])))].sort();
    };
    for (const key of Object.keys(en) as Array<keyof Catalog>) {
      expect(placeholders(zhCN[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it("localizes board and repeat labels with stable task data", () => {
    setLocale("zh");
    const tasks = scanTasks("Work.md", "- [ ] File it every week\n- [x] Sent");
    const column = kanbanColumns(tasks, "status").find(column => column.target?.value === "Done")!;
    expect(taskGroupLabel(column.title, column.target)).toBe("已完成");
    expect(draftForGroup(tasks[0], column.target)).toMatchObject({ status: "done", completed: true, repeat: "every week" });
    expect(repeatDisplayLabel("every week every 2 months")).toBe("每周、每 2 个月");
  });

  it("distinguishes equivalent repeat spellings in the picker and on the board", () => {
    setLocale("zh");
    const rules = ["every 2 weeks", "every other week", "every second week"];
    const tasks = scanTasks("Work.md", rules.map((rule, i) => `- [ ] Task ${i} ${rule}`).join("\n"));
    const columns = kanbanColumns(tasks, "repeat");
    const labels = columns.map(column => taskGroupLabel(column.title, column.target));
    expect(new Set(labels).size).toBe(rules.length);
    for (const rule of rules) {
      const column = columns.find(column => column.target?.value === rule)!;
      const label = taskGroupLabel(column.title, column.target);
      const choices = repeatChoices(rule);
      expect(label).toContain("每 2 周");
      expect(choices.filter(choice => choice.label === label).map(choice => choice.value)).toEqual([rule]);
      expect(column.tasks[0].repeat).toBe(rule);
    }
  });

  it("localizes query diagnostics and accepts the documented syntax", () => {
    setLocale("zh");
    const context = { sourcePath: "Work.md", dateFormat: "YYYY-MM-DD", smartLists: [], resolveNote: () => undefined };
    const parsed = parseTaskQuery("view: today\nstatus: waiting\nno-such-option: yes", context);
    expect(parsed.query.mode).toBe("today");
    expect(parsed.query.filters).toEqual([{ property: "status", operator: "is", values: ["Waiting"] }]);
    expect(parsed.errors[0]).toContain("第 3 行：未知选项「no-such-option」");
  });
});

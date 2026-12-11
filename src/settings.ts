import { t } from "./i18n";
import { parseIgnoreList } from "./ignore";
import { DEFAULT_COMPLETED_SECTION, completedSectionName } from "./structure";
import { Notice, PluginSettingTab, Setting, type App, type SettingDefinitionRender } from "obsidian";
import type TaskManagerPlugin from "./main";
import type { SidebarSection } from "./types";

/**
 * The settings page's groups, in order: where tasks go, how they are written in notes, which are left out, how views
 * look, what the task sidebar lists, the calendar's colors, and the Tasks plugin import.
 */
const SETTING_GROUPS = {
  general: "settings.general",
  writing: "settings.writing",
  ignored: "settings.ignored",
  appearance: "settings.appearance",
  taskSidebar: "settings.taskSidebar",
  calendar: "common.calendar",
  import: "settings.import",
} as const;
type SettingGroup = keyof typeof SETTING_GROUPS;

/** Text settings apply once typing pauses, so each keystroke does not save and re-index the vault. */
export const TEXT_SETTING_DELAY_MS = 500;

/** A date format with a year, a month and a day, or empty for the Daily notes format. */
function usableDateFormat(value: string): boolean {
  const format = value.trim();
  return !format || (/Y/.test(format) && /M/.test(format) && /D/.test(format));
}

export class TaskManagerSettingTab extends PluginSettingTab {
  private readonly pendingText = new Map<string, { timer: number; apply: () => Promise<void> }>();

  constructor(app: App, private readonly plugin: TaskManagerPlugin) {
    super(app, plugin);
  }

  private applySoon(key: string, apply: () => Promise<void>): void {
    const pending = this.pendingText.get(key);
    if (pending) window.clearTimeout(pending.timer);
    const timer = window.setTimeout(() => {
      this.pendingText.delete(key);
      void apply().catch(error => new Notice(String(error)));
    }, TEXT_SETTING_DELAY_MS);
    this.pendingText.set(key, { timer, apply });
  }

  private cancelSoon(key: string): void {
    const pending = this.pendingText.get(key);
    if (pending) window.clearTimeout(pending.timer);
    this.pendingText.delete(key);
  }

  /** Apply edits still waiting when the settings page closes. */
  hide(): void {
    for (const pending of this.pendingText.values()) {
      window.clearTimeout(pending.timer);
      void pending.apply().catch(error => new Notice(String(error)));
    }
    this.pendingText.clear();
    super.hide();
  }

  getSettingDefinitions() {
    const rows = this.getSettingRows();
    return Object.entries(SETTING_GROUPS).map(([section, label]) => ({
      type: "group" as const,
      heading: t(label),
      cls: "tm-settings-section",
      items: rows.filter(row => row.section === section).map(row => ({
        name: row.name,
        desc: row.desc,
        render: (setting: Setting) => {
          setting.settingEl.addClass("tm-settings-row");
          row.render(setting);
        }
      }))
    }));
  }

  private getSettingRows() {
    return [
      {
        section: "general",
        name: t("settings.inboxNote"),
        desc: t("settings.inboxNoteDesc"),
        render: (setting: Setting) => this.renderInboxSetting(setting)
      },
      {
        section: "general",
        name: t("settings.projectFolder"),
        desc: t("settings.projectFolderDesc"),
        render: (setting: Setting) => { setting.addText(text => text
          .setPlaceholder(t("common.vaultRoot"))
          .setValue(this.plugin.settings.projectFolder)
          .onChange(value => this.applySoon("projectFolder", () => this.plugin.setProjectFolder(value)))); }
      },
      {
        section: "general",
        name: t("settings.moveProjects"),
        desc: t("settings.moveProjectsDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.moveConvertedProjects).onChange(async value => {
          this.plugin.settings.moveConvertedProjects = value;
          await this.plugin.saveSettings();
        })); }
      },
      {
        section: "general",
        name: t("settings.newTaskPosition"),
        desc: t("settings.newTaskPositionDesc"),
        render: (setting: Setting) => this.renderPositionSetting(setting)
      },
      {
        section: "general",
        name: t("settings.completedTasks"),
        desc: t("settings.completedTasksDesc"),
        render: (setting: Setting) => { setting.addDropdown(dropdown => dropdown
          .addOption("keep", t("settings.keepCompleted"))
          .addOption("bottom", t("settings.moveCompletedBottom"))
          .addOption("section", t("settings.moveCompletedSection"))
          .setValue(this.plugin.settings.completedPlacement)
          .onChange(async value => {
            this.plugin.settings.completedPlacement = value === "bottom" || value === "section" ? value : "keep";
            await this.plugin.saveSettings();
          })); }
      },
      {
        section: "general",
        name: t("settings.completedSection"),
        desc: t("settings.completedSectionDesc"),
        render: (setting: Setting) => { setting.addText(text => text
          .setPlaceholder(DEFAULT_COMPLETED_SECTION)
          .setValue(this.plugin.settings.completedSection)
          .onChange(value => this.applySoon("completedSection", async () => {
            this.plugin.settings.completedSection = completedSectionName(value);
            await this.plugin.saveSettings();
          }))); }
      },
      {
        section: "general",
        name: t("settings.sectionHeadingLevel"),
        desc: t("settings.sectionHeadingLevelDesc"),
        render: (setting: Setting) => { setting.addDropdown(dropdown => {
          for (let level = 1; level <= 6; level++) dropdown.addOption(String(level), t("settings.headingLevel", { level }));
          dropdown.setValue(String(this.plugin.settings.sectionHeadingLevel))
            .onChange(value => this.plugin.setSectionHeadingLevel(Number(value)));
        }); }
      },
      {
        section: "general",
        name: t("common.taskMode"),
        desc: t("settings.taskModeDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.taskMode).onChange(value => this.plugin.setTaskMode(value))); }
      },
      {
        section: "general",
        name: t("settings.showUndo"),
        desc: t("settings.showUndoDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.showUndoNotices).onChange(async value => {
          this.plugin.settings.showUndoNotices = value;
          await this.plugin.saveSettings();
        })); }
      },
      {
        section: "writing",
        name: t("settings.dateFormat"),
        desc: t("settings.dateFormatDesc"),
        render: (setting: Setting) => { setting.addText(text => text
          .setPlaceholder(t("settings.dailyNoteFormat"))
          .setValue(this.plugin.settings.dateFormat)
          .onChange(value => {
            // A part-typed format, such as "DD/MM", would misread every date in the vault, so it waits until whole.
            if (usableDateFormat(value)) this.applySoon("dateFormat", () => this.plugin.setDateFormat(value));
            else this.cancelSoon("dateFormat");
          })); }
      },
      {
        section: "writing",
        name: t("settings.linkDates"),
        desc: t("settings.linkDatesDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.linkDates).onChange(async value => {
          this.plugin.settings.linkDates = value;
          await this.plugin.saveSettings();
        })); }
      },
      {
        section: "writing",
        name: t("settings.updateDates"),
        desc: t("settings.updateDatesDesc"),
        render: (setting: Setting) => { setting.addButton(button => button
          .setButtonText(t("settings.updateDates"))
          .onClick(async () => {
            button.setDisabled(true);
            try { await this.plugin.updateTaskDates(); }
            catch (error) { new Notice(String(error)); }
            finally { button.setDisabled(false); }
          })); }
      },
      {
        section: "writing",
        name: t("settings.tagFormat"),
        desc: t("settings.tagFormatDesc"),
        render: (setting: Setting) => {
          setting.addDropdown(dropdown => dropdown.addOption("hash", "#tag").addOption("wikilink", "#[[tag]]")
            .setValue(this.plugin.settings.tagFormat)
            .onChange(async value => { await this.plugin.setTagFormat(value as "hash" | "wikilink"); }));
          setting.addButton(button => button.setButtonText(t("settings.convertNotes"))
            .onClick(() => void this.plugin.convertTaskTags()));
        }
      },
      {
        section: "writing",
        name: t("settings.completionDates"),
        desc: t("settings.completionDatesDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.completionDates).onChange(async value => {
          this.plugin.settings.completionDates = value;
          await this.plugin.saveSettings();
        })); }
      },
      {
        section: "ignored",
        name: t("settings.ignoredPaths"),
        desc: t("settings.ignoredPathsDesc"),
        render: (setting: Setting) => this.renderIgnoreSetting(setting, "ignoredPaths", "Templates/\nArchive/")
      },
      {
        section: "ignored",
        name: t("settings.ignoredTags"),
        desc: t("settings.ignoredTagsDesc"),
        render: (setting: Setting) => this.renderIgnoreSetting(setting, "ignoredTags", "template\nsomeday")
      },
      {
        section: "ignored",
        name: t("settings.ignoreCodeBlocks"),
        desc: t("settings.ignoreCodeBlocksDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.ignoreCodeBlockTasks)
          .onChange(value => this.plugin.setIgnoreCodeBlockTasks(value))); }
      },
      {
        section: "appearance",
        name: t("settings.style"),
        desc: t("settings.styleDesc"),
        render: (setting: Setting) => { setting.addDropdown(dropdown => dropdown
          .addOption("griply", "Griply").addOption("things", "Things")
          .setValue(this.plugin.settings.style)
          .onChange(async value => {
            this.plugin.settings.style = value === "things" ? "things" : "griply";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })); }
      },
      {
        section: "appearance",
        name: t("common.taskDetails"),
        desc: t("settings.taskDetailsDesc"),
        render: (setting: Setting) => { setting.addDropdown(dropdown => dropdown
          .addOption("view", t("settings.detailsInView")).addOption("sidebar", t("settings.detailsInSidebar"))
          .setValue(this.plugin.settings.taskDetails)
          .onChange(async value => {
            this.plugin.settings.taskDetails = value === "view" ? "view" : "sidebar";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
            // The details have nowhere else to go.
            if (value === "sidebar") await this.plugin.activateTaskSidebar(false);
          })); }
      },
      {
        section: "appearance",
        name: t("settings.density"),
        desc: t("settings.densityDesc"),
        render: (setting: Setting) => { setting.addDropdown(dropdown => dropdown
          .addOption("comfortable", t("settings.comfortable")).addOption("compact", t("settings.compact"))
          .setValue(this.plugin.settings.density)
          .onChange(async value => {
            this.plugin.settings.density = value === "comfortable" ? "comfortable" : "compact";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
            this.plugin.refreshNavigation();
          })); }
      },
      {
        section: "appearance",
        name: t("settings.noteGroupNames"),
        desc: t("settings.noteGroupNamesDesc"),
        render: (setting: Setting) => { setting.addDropdown(dropdown => dropdown
          .addOption("name", t("settings.noteNameOnly")).addOption("path", t("settings.fullPath"))
          .setValue(this.plugin.settings.noteGroupLabel)
          .onChange(async value => {
            this.plugin.settings.noteGroupLabel = value === "path" ? "path" : "name";
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
          })); }
      },
      {
        section: "appearance",
        name: t("settings.showSubtasks"),
        desc: t("settings.showSubtasksDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.showSubtasks).onChange(async value => {
          this.plugin.settings.showSubtasks = value;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })); }
      },
      // Each of the task sidebar's sections can be left out of it.
      ...([
        ["favorites", t("common.favorites"), t("settings.showFavoritesDesc")],
        ["inbox", t("common.inbox"), t("settings.showInboxDesc")],
        ["today", t("common.today"), t("settings.showTodayDesc")],
        ["upcoming", t("common.upcoming"), t("settings.showUpcomingDesc")],
        ["all", t("common.allTasks"), t("settings.showAllTasksDesc")],
        ["projects", t("common.projects"), t("settings.showProjectsDesc")],
        ["tags", t("property.tags"), t("settings.showTagsDesc")]
      ] as const satisfies ReadonlyArray<readonly [SidebarSection, string, string]>).map(([section, name, desc]) => ({
        section: "taskSidebar" as const, name, desc,
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(!this.plugin.settings.hiddenSidebarSections.includes(section)).onChange(async value => {
          const hidden = this.plugin.settings.hiddenSidebarSections.filter(item => item !== section);
          this.plugin.settings.hiddenSidebarSections = value ? hidden : [...hidden, section];
          await this.plugin.saveSettings();
          this.plugin.refreshNavigation();
        })); }
      })),
      {
        section: "taskSidebar",
        name: t("common.files"),
        desc: t("settings.showFilesDesc"),
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings.showFiles).onChange(async value => {
          this.plugin.settings.showFiles = value;
          await this.plugin.saveSettings();
          this.plugin.refreshNavigation();
        })); }
      },
      // The calendar can color its tasks.
      ...([
        ["calendarProjectColors", t("settings.calendarProjectColors"), t("settings.calendarProjectColorsDesc")],
        ["calendarPriorityColors", t("settings.calendarPriorityColors"), t("settings.calendarPriorityColorsDesc")]
      ] as const).map(([key, name, desc]) => ({
        section: "calendar" as const, name, desc,
        render: (setting: Setting) => { setting.addToggle(toggle => toggle.setValue(this.plugin.settings[key]).onChange(async value => {
          this.plugin.settings[key] = value;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        })); }
      })),
      {
        section: "import",
        name: t("settings.importTasks"),
        desc: t("settings.importTasksDesc"),
        render: (setting: Setting) => { setting.addButton(button => button.setButtonText(t("settings.importButton")).onClick(() => this.plugin.openTasksImport())); }
      },
    ] satisfies (SettingDefinitionRender & { section: SettingGroup })[];
  }

  // Obsidian versions before 1.13 use this imperative settings page.
  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("tm-settings");
    for (const group of this.getSettingDefinitions()) {
      const section = containerEl.createDiv({ cls: group.cls });
      new Setting(section).setName(group.heading).setHeading();
      for (const definition of group.items) {
        const setting = new Setting(section).setName(definition.name).setDesc(definition.desc);
        definition.render(setting);
      }
    }
  }

  private renderIgnoreSetting(setting: Setting, key: "ignoredPaths" | "ignoredTags", placeholder: string): void {
    setting.addTextArea(area => {
      area.setPlaceholder(placeholder).setValue((this.plugin.settings[key] ?? []).join("\n")).onChange(value => {
        this.applySoon(key, async () => {
          this.plugin.settings[key] = parseIgnoreList(value, key === "ignoredTags");
          await this.plugin.saveSettings();
          this.plugin.index.applyIgnoreRules();
        });
      });
      area.inputEl.rows = 3;
    });
  }

  private renderInboxSetting(setting: Setting): void {
    setting.addText((text) => text
      .setPlaceholder("Inbox.md")
      .setValue(this.plugin.settings.inboxPath)
      .onChange((value) => {
        // Applied once typing pauses, so tasks never go to a part-typed note.
        this.applySoon("inboxPath", async () => {
          const path = value.trim() || "Inbox.md";
          this.plugin.settings.inboxPath = path.endsWith(".md") ? path : `${path}.md`;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        });
      }));
  }

  private renderPositionSetting(setting: Setting): void {
    setting.addDropdown((dropdown) => dropdown
      .addOption("top", t("settings.top"))
      .addOption("bottom", t("settings.bottom"))
      .setValue(this.plugin.settings.newTaskPosition)
      .onChange(async (value) => {
        this.plugin.settings.newTaskPosition = value === "bottom" ? "bottom" : "top";
        await this.plugin.saveSettings();
      }));
  }
}

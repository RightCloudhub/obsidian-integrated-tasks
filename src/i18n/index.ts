import { en, type Catalog } from "./en";
import { zhCN } from "./zh-CN";

const catalogs: Record<string, Partial<Catalog>> = { en, "zh-CN": zhCN };
const defaultLocale = "en";
const defaultPlurals = new Intl.PluralRules(defaultLocale);
let locale = defaultLocale;
let plurals = defaultPlurals;
let dateLocale: string | undefined;

function resolveDateLocale(language: string): string {
  const regional = new Intl.DateTimeFormat().resolvedOptions().locale;
  if (!language || regional.toLowerCase().startsWith(`${language}-`)) return regional;
  try { return Intl.DateTimeFormat.supportedLocalesOf(language)[0] ?? regional; }
  catch { return regional; }
}

/** Select the UI language before registering commands or opening views. */
export function setLocale(language: string | null | undefined): void {
  const normalized = language?.trim().replace(/_/g, "-").toLowerCase() ?? "";
  dateLocale = resolveDateLocale(normalized);
  const tag = normalized === "zh" || normalized === "zh-sg" || /^zh-hans(?:-|$)/.test(normalized)
    ? "zh-cn"
    : normalized;
  const supported = Object.keys(catalogs);
  locale = supported.find(candidate => candidate.toLowerCase() === tag)
    ?? supported.find(candidate => candidate.toLowerCase() === tag.split("-")[0])
    ?? defaultLocale;
  plurals = locale === defaultLocale ? defaultPlurals : new Intl.PluralRules(locale);
}

export function getLocale(): string {
  return locale;
}

/** Keep the user's region when Obsidian supplies only a language, even without a matching catalog. */
export function getDateLocale(): string | undefined {
  return dateLocale;
}

export type MessageKey = keyof Catalog;
type PlaceholderNames<Text> = Text extends `${string}{{${infer Name}}}${infer Rest}` ? Name | PlaceholderNames<Rest> : never;
type Fields<Key extends MessageKey> = Key extends MessageKey
  ? typeof en[Key] extends string
    ? PlaceholderNames<typeof en[Key]>
    : "count" | PlaceholderNames<typeof en[Key][keyof typeof en[Key]]>
  : never;
type Values<Key extends MessageKey> = { [Field in Fields<Key>]: Field extends "count" ? number : string | number };

export function t<Key extends MessageKey>(key: Key, ...args: [Fields<Key>] extends [never] ? [] : [Values<Key>]): string;
export function t(key: MessageKey, values?: Record<string, string | number>): string {
  const translated = catalogs[locale][key];
  const message: Catalog[MessageKey] = translated ?? en[key];
  const template = typeof message === "string"
    ? message
    : message[(translated === undefined ? defaultPlurals : plurals).select(Number(values?.count))] ?? message.other;
  return values ? template.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) => String(values[name] ?? placeholder)) : template;
}

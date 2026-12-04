import en from "./en.json";
import { DEFAULT_LOCALE, locales } from "./locales";
import type { Locale, Messages, PluralKey, TranslationKey } from "./types";

export { DEFAULT_LOCALE } from "./locales";
export const LOCALE_COOKIE = "mailflare-locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function resolveLocale(value: unknown): Locale {
	return typeof value === "string" && Object.hasOwn(locales, value) ? value as Locale : DEFAULT_LOCALE;
}

export function getDirection(locale: Locale): "ltr" | "rtl" {
	return (locales[locale] as { dir?: "rtl" }).dir ?? "ltr";
}

/** Reads a static asset by path. The browser uses `fetch`; server code passes the `ASSETS` binding. */
export type AssetReader = (path: string) => Promise<Response>;

const pluralCategories = new Set(["zero", "one", "two", "few", "many", "other"]);
const english = en as Record<string, string>;
const pluralGroups = new Set(Object.keys(en).filter(key => key.endsWith(".other")).map(key => key.slice(0, -6)));
const placeholders = (value: string) => [...new Set([...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]))].sort();

/** Keep valid translated strings, reject stale/invalid keys, and explicitly fill gaps from English.
 * Locale assets can lag a code release; a missing string must never leave a broken control.
 * This does not certify the completeness of human translations.
 */
export function alignCatalog(input: unknown): Partial<Messages> {
	if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid locale catalog");
	const source = input as Record<string, unknown>;
	const result: Record<string, string> = { ...english };
	for (const [key, value] of Object.entries(source)) {
		if (typeof value !== "string" || !value.trim()) continue;
		const dot = key.lastIndexOf(".");
		const base = key.slice(0, dot);
		const plural = pluralCategories.has(key.slice(dot + 1)) && pluralGroups.has(base);
		const reference = plural ? english[base + ".other"] : Object.hasOwn(english, key) ? english[key] : undefined;
		if (!reference) continue;
		const allowed = placeholders(reference), used = placeholders(value);
		if (plural ? used.some(name => !allowed.includes(name)) : JSON.stringify(used) !== JSON.stringify(allowed)) continue;
		result[key] = value;
	}
	return result as Partial<Messages>;
}

/** Fetches the catalog for a locale; English is already bundled, others load on demand from `public/locales`. */
export async function loadMessages(locale: Locale, read: AssetReader = (path) => fetch(path)): Promise<Partial<Messages>> {
	if (locale === DEFAULT_LOCALE) return en;
	const response = await read(`/locales/${locale}.json`);
	if (!response.ok) throw new Error(`Catalog for ${locale} is unavailable (${response.status})`);
	return alignCatalog(await response.json());
}

export type TranslationVars = Record<string, string | number | null | undefined>;
export type Translator = (key: TranslationKey | PluralKey, vars?: TranslationVars) => string;

function interpolate(template: string, vars?: TranslationVars): string {
	if (!vars) return template;
	return template.replace(/\{(\w+)\}/g, (match, name: string) => (Object.hasOwn(vars, name) ? String(vars[name] ?? "") : match));
}

export function translate(messages: Partial<Messages>, key: TranslationKey, vars?: TranslationVars): string {
	return interpolate(messages[key] ?? en[key] ?? key, vars);
}

// Server-safe translator. A numeric `count` var selects a plural variant: with
// `inbox.unread.one` / `inbox.unread.other` catalog entries, `t("inbox.unread", { count })`
// uses the locale's CLDR category and falls back to the bare key when no variant exists.
export function createTranslator(locale: Locale, messages: Partial<Messages> = en): Translator {
	const rules = new Intl.PluralRules(locale);
	const known = (key: string) => key in messages || key in en;
	return (key, vars) => {
		const count = vars?.count;
		if (typeof count === "number") {
			for (const category of [rules.select(count), "other"]) {
				const variant = `${key}.${category}`;
				if (known(variant)) return translate(messages, variant as TranslationKey, vars);
			}
		}
		return translate(messages, key as TranslationKey, vars);
	};
}

export function serializeLocaleCookie(locale: Locale, secure: boolean): string {
	return `${LOCALE_COOKIE}=${resolveLocale(locale)}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Default for pure helpers that take an optional translator, so callers without one (and tests) get English. */
export const defaultTranslator: Translator = createTranslator(DEFAULT_LOCALE, en);

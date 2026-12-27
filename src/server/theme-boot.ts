/**
 * THE FIRST-PAINT THEME (theme wave, 2026-11-04): what app/layout.tsx puts
 * on <html> before any client code runs — the record's appearance, the
 * active theme (a preset or an imported file; Default when the id is gone)
 * and its color variables with every override applied. Read the record
 * and only the selected custom file (the layout calls connection()
 * first, so this never bakes into a prerender).
 */

import { effectiveColors, FACTORY_SETTINGS, isBuiltinThemeId, resolveTheme, SYSTEM_THEMES, themeVars, type AppearanceSettings, type Theme, type ThemeMode } from "../core";
import { themeStore } from "../store/themes.ts";
import { readSettings } from "../store/settings.ts";

/** Everything the layout needs for a flash-free first paint. */
export interface ThemeBoot {
	appearance: AppearanceSettings | undefined;
	theme: Theme;
	/** The CSS variables for <html style>. */
	vars: Record<string, string>;
	/** While the app follows the system: each mode's variables, for the
	 *  layout's inline script to pick from. null = the theme is fixed. */
	systemVars: Record<ThemeMode, Record<string, string>> | null;
}

/** The inline script that puts the system's theme on <html> before first
 *  paint. The server cannot know the OS setting, so only the browser can
 *  choose. Colors are sanitized hex, so the JSON cannot close the tag. */
export function systemThemeScript(systemVars: Record<ThemeMode, Record<string, string>>): string {
	return `(function(){var m=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark",v=${JSON.stringify(systemVars)}[m],r=document.documentElement;r.classList.remove("dark","light");r.classList.add(m);for(var k in v)r.style.setProperty(k,v[k])})()`;
}

/** Read the record and selected custom file; resolve the active theme and its vars. */
export function readThemeBoot(): ThemeBoot {
	const appearance = readSettings()?.appearance;
	const id = appearance?.theme;
	const custom = id && !isBuiltinThemeId(id) ? themeStore.readTheme(id) : null;
	const theme = resolveTheme(id, custom ? [custom] : []);
	const varsOf = (t: Theme) => themeVars(effectiveColors(t, appearance), t.mode);
	const matchSystem = appearance?.matchSystem ?? FACTORY_SETTINGS.appearance.matchSystem;
	return {
		appearance,
		theme,
		vars: varsOf(theme),
		systemVars: matchSystem ? { dark: varsOf(SYSTEM_THEMES.dark), light: varsOf(SYSTEM_THEMES.light) } : null,
	};
}

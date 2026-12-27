import React, { act } from "react";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { it } from "node:test";
import { parseHTML } from "linkedom";
import { BUILTIN_THEMES, resolveSettings, SYSTEM_THEMES } from "../src/core/index.ts";
import { AppearanceProvider, useAppearance } from "../components/settings/appearance.tsx";
import { parseAppearanceSettingsBody } from "../src/server/settings-body.ts";
import { systemThemeScript } from "../src/server/theme-boot.ts";

(globalThis as Record<string, unknown>).React = React;
const { readAppearance, themeSourceFor, normalizeAppearance } = createRequire(import.meta.url)("../electron/appearance-chrome.cjs");
const mocha = BUILTIN_THEMES.find((t) => t.id === "catppuccin-mocha")!;

it("the live theme follows the system, and the stored theme returns when the switch is off", async () => {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	const listeners = new Set<() => void>();
	const query = {
		matches: true,
		addEventListener: (_: string, fn: () => void) => listeners.add(fn),
		removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
	};
	const reports: unknown[] = [];
	Object.assign(dom.window, { matchMedia: () => query, lh: { setAppearance: (a: unknown) => reports.push(a) } });
	const globals = {
		window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true,
		fetch: async () => Response.json({ themes: BUILTIN_THEMES }),
	};
	const saved = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
	const { createRoot } = await import("react-dom/client");
	const root = createRoot(document.getElementById("root")!);
	let live!: ReturnType<typeof useAppearance>;
	function Probe() { live = useAppearance(); return null; }
	const html = document.documentElement;
	const flip = (light: boolean) => act(async () => { query.matches = light; for (const fn of listeners) fn(); });
	try {
		await act(async () => root.render(
			<AppearanceProvider initialAppearance={{ theme: mocha.id }} initialTheme={mocha}><Probe /></AppearanceProvider>,
		));
		assert.equal(live.activeTheme.id, "ivory");
		assert.ok(html.classList.contains("light"));
		assert.deepEqual(reports, [{ mode: "light", background: "#faf9f5", matchSystem: true }], "the stored theme never reaches the window frame");
		await flip(false);
		assert.equal(live.activeTheme.id, "default");
		assert.ok(html.classList.contains("dark") && !html.classList.contains("light"));
		assert.equal(html.style.getPropertyValue("--background"), "#141414");
		await act(async () => live.onAppearanceChange({ theme: mocha.id, matchSystem: false }));
		assert.equal(live.activeTheme.id, mocha.id);
		await flip(true);
		assert.equal(live.activeTheme.id, mocha.id, "a fixed theme ignores the system");
		await act(async () => root.unmount());
		assert.equal(listeners.size, 0);
	} finally {
		for (const [key, descriptor] of saved) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
		}
	}
});

it("the first-paint script replaces the server's class and colors", () => {
	for (const mode of ["light", "dark"] as const) {
		const { document } = parseHTML('<html class="dark font" style="--background:#1e1e2e"><body></body></html>');
		const script = systemThemeScript({ dark: { "--background": "#141414" }, light: { "--background": "#faf9f5" } });
		new Function("matchMedia", "document", script)(() => ({ matches: mode === "light" }), document);
		assert.equal(document.documentElement.classList.contains(mode), true);
		assert.equal(document.documentElement.classList.contains(mode === "light" ? "dark" : "light"), false);
		assert.ok(document.documentElement.classList.contains("font"));
		assert.equal(document.documentElement.style.getPropertyValue("--background"), SYSTEM_THEMES[mode].colors.background);
	}
});

it("the desktop frame boots on the same pair and never pins the system's setting while matching", (t) => {
	const data = fs.mkdtempSync(path.join(os.tmpdir(), "lh-match-system-"));
	t.after(() => fs.rmSync(data, { recursive: true, force: true }));
	const record = (appearance: unknown) => fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ version: 1, appearance }));
	record({ theme: mocha.id });
	for (const mode of ["light", "dark"] as const) {
		assert.deepEqual(readAppearance(data, mode === "dark"), { mode, background: SYSTEM_THEMES[mode].colors.background, matchSystem: true });
	}
	record({ theme: mocha.id, matchSystem: false });
	assert.deepEqual(readAppearance(data, false), { mode: "dark", background: mocha.colors.background });
	assert.equal(themeSourceFor("light", true), "system");
	assert.equal(normalizeAppearance({ mode: "light", background: "#fff", matchSystem: true }).matchSystem, true);
});

it("the setting defaults on, round-trips, and rejects non-booleans", () => {
	assert.equal(resolveSettings(null).appearance.matchSystem, true);
	assert.deepEqual(parseAppearanceSettingsBody({ matchSystem: false }), { ok: true, settings: { matchSystem: false } });
	assert.equal(parseAppearanceSettingsBody({ matchSystem: "yes" }).ok, false);
});

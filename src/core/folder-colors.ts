/**
 * Folder colors for the 3D graph (fork feature, see CUSTOM.md): each
 * proposition takes the color of the TOP-LEVEL folder its sources live in,
 * so material from one course or notes collection reads as one hue.
 *
 * Pure and view-only: nothing here writes the graph or the organization.
 *  - A source's folder is its placement's folder, walked up to the root
 *    (subfolders share their top-level folder's color).
 *  - A proposition with sources in several top-level folders takes the one
 *    holding most of its sources; a tie goes to the older folder.
 *  - Propositions whose sources sit in no folder get no entry (the renderer
 *    keeps the plain node color for them).
 *  - Hues step by the golden angle in folder-creation order, so neighbors
 *    in the list stay far apart on the color wheel and an existing folder
 *    keeps its hue when a newer one is added.
 */

import { placementOf, type SourceFolder, type SourceOrganization } from "./source-organization.ts";

export interface FolderColorEntry {
	folderId: string;
	name: string;
	/** Hue in degrees, 0–360. */
	hue: number;
	/** How many propositions take this folder's color. */
	count: number;
}

export interface FolderColoring {
	/** Proposition id → top-level folder id. */
	nodeFolder: Map<string, string>;
	/** The top-level folders that color at least one proposition, in hue order. */
	legend: FolderColorEntry[];
}

const GOLDEN_ANGLE = 137.508;
const HUE_START = 210;

/** The top-level folder holding a source, or null when it sits in none. */
export function rootFolderOf(organization: SourceOrganization, sourceId: string): string | null {
	const byId = new Map(organization.folders.map((f) => [f.id, f]));
	return rootFolderIn(byId, placementOf(organization, sourceId)?.folderId ?? null);
}

function rootFolderIn(byId: ReadonlyMap<string, SourceFolder>, start: string | null): string | null {
	let folder = start !== null ? byId.get(start) : undefined;
	if (!folder) return null;
	const seen = new Set<string>();
	while (folder.parentId !== null && !seen.has(folder.id)) {
		seen.add(folder.id);
		const parent = byId.get(folder.parentId);
		if (!parent) break; // a dangling parent: treat this folder as the root
		folder = parent;
	}
	return folder.id;
}

function olderFirst(a: SourceFolder, b: SourceFolder): number {
	return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/** The hue of the i-th top-level folder (creation order). */
export function folderHue(index: number): number {
	return (HUE_START + index * GOLDEN_ANGLE) % 360;
}

export function folderColoring(input: {
	organization: SourceOrganization;
	propositionIds: readonly string[];
	nodeSources: Readonly<Record<string, readonly string[]>>;
}): FolderColoring {
	const { organization } = input;
	const byId = new Map(organization.folders.map((f) => [f.id, f]));
	const roots = organization.folders.filter((f) => f.parentId === null || !byId.has(f.parentId)).sort(olderFirst);
	const rank = new Map(roots.map((f, i) => [f.id, i]));
	const hue = new Map(roots.map((f, i) => [f.id, folderHue(i)]));

	const nodeFolder = new Map<string, string>();
	const counts = new Map<string, number>();
	for (const id of input.propositionIds) {
		const votes = new Map<string, number>();
		for (const source of input.nodeSources[id] ?? []) {
			const root = rootFolderIn(byId, placementOf(organization, source)?.folderId ?? null);
			if (root !== null) votes.set(root, (votes.get(root) ?? 0) + 1);
		}
		let best: string | null = null;
		for (const [folder, n] of votes) {
			if (best === null) { best = folder; continue; }
			const bestN = votes.get(best)!;
			if (n > bestN || (n === bestN && (rank.get(folder) ?? Infinity) < (rank.get(best) ?? Infinity))) best = folder;
		}
		if (best === null) continue;
		nodeFolder.set(id, best);
		counts.set(best, (counts.get(best) ?? 0) + 1);
	}

	const legend = roots
		.filter((f) => counts.has(f.id))
		.map((f) => ({ folderId: f.id, name: f.name, hue: hue.get(f.id)!, count: counts.get(f.id)! }));
	return { nodeFolder, legend };
}

/** The folder colors' lightness per theme mode (HSL %). */
export const FOLDER_LIGHTNESS = { dark: 62, light: 46 } as const;
const FOLDER_SATURATION = 65;

/** HSL (degrees, %, %) → "#rrggbb", for canvases that take hex. */
export function hslHex(h: number, s: number, l: number): string {
	const sat = s / 100;
	const light = l / 100;
	const k = (n: number) => (n + h / 30) % 12;
	const a = sat * Math.min(light, 1 - light);
	const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
	return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

/** A folder hue as the hex the 3D canvas paints, for the given theme mode. */
export function folderHex(hue: number, mode: "dark" | "light"): string {
	return hslHex(hue, FOLDER_SATURATION, FOLDER_LIGHTNESS[mode]);
}

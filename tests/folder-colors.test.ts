/**
 * Folder colors for the 3D graph (fork feature, core/folder-colors.ts):
 * a proposition takes its top-level folder's hue; subfolders share it;
 * a split proposition follows the majority (ties to the older folder);
 * unfiled propositions stay uncolored; hues are stable as folders are added.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { folderColoring, folderHex, folderHue, hslHex, rootFolderOf } from "../src/core/folder-colors.ts";
import type { SourceOrganization } from "../src/core/source-organization.ts";

const org: SourceOrganization = {
	version: 1,
	folders: [
		{ id: "bio", name: "Biology", parentId: null, createdAt: "2026-01-01T00:00:00Z" },
		{ id: "cells", name: "Cells", parentId: "bio", createdAt: "2026-01-03T00:00:00Z" },
		{ id: "math", name: "Math", parentId: null, createdAt: "2026-01-02T00:00:00Z" },
		{ id: "empty", name: "Empty", parentId: null, createdAt: "2026-01-04T00:00:00Z" },
	],
	placements: {
		s1: { folderId: "bio" },
		s2: { folderId: "cells" },
		s3: { folderId: "math" },
		s4: { folderId: null },
	},
};

describe("folderColoring", () => {
	const { nodeFolder, legend } = folderColoring({
		organization: org,
		propositionIds: ["a", "b", "c", "d", "e", "f"],
		nodeSources: {
			a: ["s1"], // top-level folder
			b: ["s2"], // subfolder → its root
			c: ["s3"],
			d: ["s4"], // unfiled
			e: ["s3", "s2", "s3"], // majority: math
			f: ["s1", "s3"], // tie → the older folder (bio)
		},
	});

	it("colors by top-level folder, subfolders included", () => {
		assert.equal(nodeFolder.get("a"), "bio");
		assert.equal(nodeFolder.get("b"), "bio");
		assert.equal(nodeFolder.get("c"), "math");
	});

	it("leaves unfiled propositions uncolored", () => {
		assert.equal(nodeFolder.has("d"), false);
	});

	it("follows the majority, ties to the older folder", () => {
		assert.equal(nodeFolder.get("e"), "math");
		assert.equal(nodeFolder.get("f"), "bio");
	});

	it("lists only folders in use, oldest first, with counts and stable hues", () => {
		assert.deepEqual(legend.map((e) => [e.folderId, e.count]), [["bio", 3], ["math", 2]]);
		assert.equal(legend[0]!.hue, folderHue(0));
		assert.equal(legend[1]!.hue, folderHue(1));
		assert.notEqual(legend[0]!.hue, legend[1]!.hue);
	});
});

describe("helpers", () => {
	it("rootFolderOf walks to the root and survives cycles", () => {
		assert.equal(rootFolderOf(org, "s2"), "bio");
		assert.equal(rootFolderOf(org, "s4"), null);
		const cyclic: SourceOrganization = {
			version: 1,
			folders: [
				{ id: "x", name: "X", parentId: "y", createdAt: "" },
				{ id: "y", name: "Y", parentId: "x", createdAt: "" },
			],
			placements: { s: { folderId: "x" } },
		};
		assert.ok(["x", "y"].includes(rootFolderOf(cyclic, "s")!));
	});

	it("hslHex converts known colors", () => {
		assert.equal(hslHex(0, 100, 50), "#ff0000");
		assert.equal(hslHex(120, 100, 50), "#00ff00");
		assert.equal(hslHex(240, 100, 50), "#0000ff");
		assert.match(folderHex(folderHue(3), "dark"), /^#[0-9a-f]{6}$/);
	});
});

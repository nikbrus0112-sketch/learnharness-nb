/**
 * New-session placement (fork fix, 2026-12-14 — "two teach sessions pile
 * on top of each other"). A new session's first batch links only to
 * itself, so none of its nodes had a POSITIONED neighbor: the settle
 * used to treat each as an orphan, pinned at a random angle on the rim,
 * and the session ended up sprayed round the older one. Pins:
 *  - groupNewNodes finds the brand-new cluster (and, unpartitioned, the
 *    component that touches nothing positioned);
 *  - 2D and 3D: a new session lands as its OWN blob, clear of the core;
 *  - a later batch of an existing session joins that session's area;
 *  - relayoutGraph rebuilds a sprayed ledger into separate regions and
 *    clears the 3D ledger.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupNewNodes, incrementalLayout } from "../src/core/layout.ts";
import { incrementalLayout3D } from "../src/core/layout-3d.ts";
import { relayoutGraph } from "../src/core/layout-settle.ts";
import type { GraphChain, GraphNode, Position, Position3D } from "../src/core/contracts.ts";

type P = { x: number; y: number; z?: number };
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
/** A deterministic tree: node i links to node floor((i-1)/2). */
const tree = (members: string[]) => members.slice(1).map((id, i) => ({ from: members[Math.floor(i / 2)]!, to: id }));
const centroid = (pos: ReadonlyMap<string, P>, members: string[]) => {
	let x = 0;
	let y = 0;
	let z = 0;
	for (const id of members) {
		const p = pos.get(id)!;
		x += p.x;
		y += p.y;
		z += p.z ?? 0;
	}
	return { x: x / members.length, y: y / members.length, z: z / members.length };
};
const spread = (pos: ReadonlyMap<string, P>, members: string[]) => {
	const c = centroid(pos, members);
	let r = 0;
	for (const id of members) {
		const p = pos.get(id)!;
		r += Math.hypot(p.x - c.x, p.y - c.y, (p.z ?? 0) - c.z);
	}
	return r / members.length;
};
const separation = (pos: ReadonlyMap<string, P>, a: string[], b: string[]) => {
	const ca = centroid(pos, a);
	const cb = centroid(pos, b);
	return Math.hypot(ca.x - cb.x, ca.y - cb.y, ca.z - cb.z) / (spread(pos, a) + spread(pos, b));
};

const A = ids("a", 60);
const B = ids("b", 30);
const edgesA = tree(A);
const edgesB = [...tree(B), { from: A[5]!, to: B[3]! }]; // one cross-link
const clusters = [{ members: A }, { members: B }];
const nodesOf = (list: string[]) => list.map((id) => ({ id }));

describe("groupNewNodes", () => {
	it("a cluster with no positioned member is one cold group; an existing cluster's new nodes are warm", () => {
		const anchors = new Set(A.slice(0, 50));
		const adjacency = new Map<string, string[]>();
		const { cold, warm } = groupNewNodes(nodesOf([...A, ...B]), anchors, adjacency, clusters);
		assert.deepEqual(cold, [B]);
		assert.deepEqual([...warm.keys()], A.slice(50));
	});

	it("unpartitioned: a component touching nothing positioned is cold; one touching the core is not", () => {
		const adjacency = new Map<string, string[]>([
			["x", ["y"]],
			["y", ["x"]],
			["p", ["core"]],
			["core", ["p"]],
		]);
		const { cold } = groupNewNodes(nodesOf(["core", "x", "y", "p", "lone"]), new Set(["core"]), adjacency, undefined);
		assert.deepEqual(cold, [["x", "y"]]);
	});
});

describe("2D settle: a new session gets its own region", () => {
	const core = incrementalLayout(nodesOf(A), edgesA, new Map(), { clusters });
	const next = incrementalLayout(nodesOf([...A, ...B]), [...edgesA, ...edgesB], core, { clusters });

	it("the new session sits clear of the old one, as a compact blob", () => {
		assert.ok(separation(next, A, B) > 1, `separation ${separation(next, A, B).toFixed(2)} should exceed 1`);
		assert.ok(spread(next, B) < spread(next, A), "the 30-node session is tighter than the 60-node one");
	});

	it("is deterministic", () => {
		const again = incrementalLayout(nodesOf([...A, ...B]), [...edgesA, ...edgesB], core, { clusters });
		assert.deepEqual([...again.entries()], [...next.entries()]);
	});

	it("a later batch of an existing session joins that session", () => {
		const more = ids("bb", 6);
		const later = incrementalLayout(
			nodesOf([...A, ...B, ...more]),
			[...edgesA, ...edgesB, ...tree(more)],
			next,
			{ clusters: [{ members: A }, { members: [...B, ...more] }] },
		);
		const cB = centroid(later, B);
		const cA = centroid(later, A);
		const cMore = centroid(later, more);
		assert.ok(
			Math.hypot(cMore.x - cB.x, cMore.y - cB.y) < Math.hypot(cMore.x - cA.x, cMore.y - cA.y),
			"the new batch lands nearer its own session than the other one",
		);
	});
});

describe("3D settle: a new session gets its own region", () => {
	const seed2D = new Map<string, Position>();
	const core = incrementalLayout3D(nodesOf(A), edgesA, new Map(), seed2D, { clusters });
	const next = incrementalLayout3D(nodesOf([...A, ...B]), [...edgesA, ...edgesB], core, seed2D, { clusters });

	it("the new session sits clear of the old one", () => {
		assert.ok(separation(next, A, B) > 1, `separation ${separation(next, A, B).toFixed(2)} should exceed 1`);
		for (const p of next.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
	});
});

describe("relayoutGraph: repairs a sprayed layout", () => {
	const at = "2026-12-14T00:00:00.000Z";
	const node = (id: string, chatId: string): GraphNode =>
		({ id, name: id, statement: id, aliases: [], createdAt: at, provenance: [{ chatId, at }] }) as unknown as GraphNode;
	const chain = (i: number, from: string, to: string, chatId: string): GraphChain =>
		({ id: `arg_${chatId}_${i}`, premises: [from], conclusion: to, provenance: [{ chatId, at }], createdAt: at }) as unknown as GraphChain;
	const nodes = [...A.map((id) => node(id, "s1")), ...B.map((id) => node(id, "s2"))];
	const chains = [...tree(A).map((e, i) => chain(i, e.from, e.to, "s1")), ...tree(B).map((e, i) => chain(i, e.from, e.to, "s2"))];
	let written: Record<string, Position> = {};
	let written3D: Record<string, Position3D> | null = null;
	relayoutGraph({
		readNodes: () => nodes,
		readChains: () => chains,
		writePositions: (p) => {
			written = p;
		},
		writePositions3D: (p) => {
			written3D = p;
		},
	});
	const pos = new Map(Object.entries(written));

	it("positions every node and separates the sessions", () => {
		for (const id of [...A, ...B]) assert.ok(pos.has(id), `${id} positioned`);
		assert.ok(separation(pos, A, B) > 1, `separation ${separation(pos, A, B).toFixed(2)} should exceed 1`);
	});

	it("clears the 3D ledger so the 3D view re-seeds from the new layout", () => {
		assert.deepEqual(written3D, {});
	});
});

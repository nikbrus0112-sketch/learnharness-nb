/**
 * POST /api/graph/positions/relayout — the graph settings panel's
 * "Re-arrange layout" action: rebuilds the 2D resting layout one session
 * cluster at a time and clears the 3D one (src/server/commit-positions.ts
 * relayoutPositions). The client refetches the snapshot afterwards.
 *
 *   POST → 200 {ok: true}
 */
import { relayoutPositions } from "@/src/server";

export const dynamic = "force-dynamic";

export async function POST() {
	relayoutPositions();
	return Response.json({ ok: true });
}

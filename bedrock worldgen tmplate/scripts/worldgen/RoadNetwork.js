import { hash2, mulberry32 } from "./Noise.js";
import { StructurePools, resolveSpec } from "./StructureCatalog.js";

const FRONTS = ["n", "e", "s", "w"];
const ROTATIONS = ["None", "Rotate90", "Rotate180", "Rotate270"];

/**
 * @typedef {{ half: number, edge: number, style: "town" | "dirt", line: boolean, rank: number }} RoadClass
 */
 
/** @type {Record<string, RoadClass>} */
export const RoadClasses = {
	highway: { half: 5.5, edge: 2, style: "town", line: true, rank: 3 },
	road: { half: 3.5, edge: 1, style: "town", line: false, rank: 2 },
	track: { half: 1.5, edge: 0, style: "dirt", line: false, rank: 1 }
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function nodeKey(p) {
	return `${p.kind[0]}${p.i}_${p.j}`;
}

/**
 * Roads are a graph, not a noise field: every settlement links to its nearest
 * neighbours, so each road runs from one place to another and nothing dead-ends.
 */
export class RoadNetwork {
	/**
	 * @param {import("./Terrain.js").Terrain} terrain
	 */
	constructor(terrain) {
		this.terrain = terrain;
		this.cfg = terrain.cfg;
		this.seed = terrain.seed;
		this.props = new Map();
		this.keeps = new Map();
		this.cands = new Map();
		this.links = new Map();
		this.incident = new Map();
		this.geom = new Map();
		this.cells = new Map();
	}

	/**
	 * @returns {object[]} site prototypes of the given kinds within radius
	 */
	nodesNear(x, z, radius, kinds) {
		const out = [];
		for (const kind of kinds) {
			const sp = this.terrain.siteSpec(kind);
			for (let i = Math.floor((x - radius) / sp.cell); i <= Math.floor((x + radius) / sp.cell); i++) {
				for (let j = Math.floor((z - radius) / sp.cell); j <= Math.floor((z + radius) / sp.cell); j++) {
					const p = this.terrain.protoAt(kind, i, j);
					if (p && Math.hypot(p.cx - x, p.cz - z) <= radius && this.terrain.siteExists(p)) out.push(p);
				}
			}
		}
		return out;
	}

	/**
	 * A road is redundant when some other settlement sits between its ends: going
	 * through that place is barely longer, so the direct link would just run parallel
	 * to two roads that already exist. This is the relative-neighbourhood test, and it
	 * reads the same from either end so both sides agree on which edges survive.
	 */
	redundant(a, b, kinds) {
		const d = Math.hypot(b.cx - a.cx, b.cz - a.cz);
		const mid = [(a.cx + b.cx) / 2, (a.cz + b.cz) / 2];
		const ka = nodeKey(a);
		const kb = nodeKey(b);
		for (const c of this.nodesNear(mid[0], mid[1], d * 0.9, kinds)) {
			const kc = nodeKey(c);
			if (kc === ka || kc === kb) continue;
			const da = Math.hypot(c.cx - a.cx, c.cz - a.cz);
			const db = Math.hypot(c.cx - b.cx, c.cz - b.cz);
			if (Math.max(da, db) < d * this.cfg.roadDetour) return true;
		}
		return false;
	}

	/**
	 * Highways already in the area. Only city links are read, so a village asking this
	 * never loops back into its own link list.
	 *
	 * @returns {object[]}
	 */
	highwaysNear(x, z, radius) {
		const out = [];
		const seen = new Set();
		for (const city of this.nodesNear(x, z, radius + this.cfg.highwayLink, ["city"])) {
			// Proposals, not settled links: this runs inside the proposal pass itself.
			for (const link of this.proposals(city)) {
				if (link.cls !== "highway") continue;
				const e = this.edge(city, link.other, "highway");
				if (e && !seen.has(e.id)) {
					seen.add(e.id);
					out.push(e);
				}
			}
		}
		return out;
	}

	/**
	 * Distance from a point to an edge's drawn shape.
	 */
	static distanceTo(edge, x, z) {
		let best = Infinity;
		for (let i = 1; i < edge.pts.length; i++) {
			const [ax, az] = edge.pts[i - 1];
			const [bx, bz] = edge.pts[i];
			const dx = bx - ax;
			const dz = bz - az;
			const l2 = dx * dx + dz * dz;
			const t = l2 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
			best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
		}
		return best;
	}

	/**
	 * The neighbours a node reaches out to. Symmetric pairs are deduped later, so an
	 * edge exists as soon as either end picks the other.
	 *
	 * @returns {{ other: object, cls: string }[]}
	 */
	/**
	 * The links this node would like to build, judged on its own. A link only has to
	 * be wanted by one end, so these are proposals, not the final network: `linksFor`
	 * settles them against what the neighbours proposed.
	 */
	proposals(node) {
		const key = nodeKey(node);
		const cached = this.props.get(key);
		if (cached) return cached;
		const c = this.cfg;
		const out = [];
		const minAngle = (c.roadMinAngle * Math.PI) / 180;
		const take = (kinds, radius, count, cls, opt = {}) => {
			const { blockers = null, highways = null, angle = minAngle } = opt;
			const list = this.nodesNear(node.cx, node.cz, radius, kinds)
				.filter(p => nodeKey(p) !== key)
				.map(p => ({ p, d: Math.hypot(p.cx - node.cx, p.cz - node.cz), a: Math.atan2(p.cz - node.cz, p.cx - node.cx) }))
				.sort((u, v) => u.d - v.d);
			let kept = 0;
			for (const cand of list) {
				if (kept >= count) break;
				if (blockers && this.redundant(node, cand.p, blockers)) continue;
				const tight = angle > 0 && out.some(o => {
					const diff = Math.abs(Math.atan2(Math.sin(o.angle - cand.a), Math.cos(o.angle - cand.a)));
					return diff < angle;
				});
				if (tight) continue;
				if (highways && highways.some(e =>
					RoadNetwork.distanceTo(e, node.cx, node.cz) < c.roadHug
					&& RoadNetwork.distanceTo(e, cand.p.cx, cand.p.cz) < c.roadHug)) continue;
				out.push({ other: cand.p, cls, angle: cand.a });
				kept++;
			}
		};
		if (node.kind === "city") {
			take(["city"], c.highwayLink, 2, "highway", { blockers: ["city"], angle: (15 * Math.PI) / 180 });
			take(["village"], c.roadLink, 1, "road", { blockers: ["city", "village"] });
		} else if (node.kind === "village") {
			const highways = this.highwaysNear(node.cx, node.cz, c.roadLink);
			take(["village", "city"], c.roadLink, 3, "road", { blockers: ["city", "village"], highways });
		} else {
			take(["village", "city"], c.trackLink, 1, "track", { angle: 0 });
		}
		if (!out.length) {
			const kinds = node.kind === "city" ? ["city", "village"] : ["village", "city"];
			take(kinds, Math.max(c.roadLink, c.trackLink), 1, node.kind === "military" ? "track" : "road", { angle: 0 });
		}
		this.props.set(key, out);
		return out;
	}

	/**
	 * Every node that proposed a link to this one. Reads neighbours' proposals only,
	 * so it never recurses back through `linksFor`.
	 *
	 * @returns {{ other: object, cls: string, angle: number }[]}
	 */
	incoming(node) {
		const key = nodeKey(node);
		const c = this.cfg;
		const out = [];
		const reach = Math.max(c.highwayLink, c.roadLink, c.trackLink);
		for (const other of this.nodesNear(node.cx, node.cz, reach, ["city", "village", "military"])) {
			if (nodeKey(other) === key) continue;
			for (const p of this.proposals(other)) {
				if (nodeKey(p.other) !== key) continue;
				out.push({ other, cls: p.cls, angle: Math.atan2(other.cz - node.cz, other.cx - node.cx) });
			}
		}
		return out;
	}

	/**
	 * The links this node keeps once its own proposals and the ones aimed at it are
	 * judged together. Without this, two roads can leave the same place a few degrees
	 * apart — each end filtered its own list and neither saw the other's.
	 *
	 * @returns {{ other: object, cls: string, angle: number }[]}
	 */
	kept(node) {
		const key = nodeKey(node);
		const cached = this.keeps.get(key);
		if (cached) return cached;
		const c = this.cfg;
		/** @type {Map<string, { other: object, cls: string, angle: number, d: number, rank: number }>} */
		const merged = new Map();
		const offer = link => {
			const k = nodeKey(link.other);
			const rank = RoadClasses[link.cls].rank;
			const prev = merged.get(k);
			if (prev && prev.rank >= rank) return;
			merged.set(k, {
				other: link.other,
				cls: link.cls,
				angle: link.angle,
				d: Math.hypot(link.other.cx - node.cx, link.other.cz - node.cz),
				rank
			});
		};
		for (const link of this.proposals(node)) offer(link);
		for (const link of this.incoming(node)) offer(link);

		// Highest class first, then shortest: when two roads leave at the same angle the
		// bigger, more direct one is the one worth keeping.
		const list = [...merged.entries()]
			.sort((u, v) => v[1].rank - u[1].rank || u[1].d - v[1].d || (u[0] < v[0] ? -1 : 1))
			.map(e => e[1]);
		this.cands.set(key, list.map(cand => ({ other: cand.other, cls: cand.cls, angle: cand.angle })));
		// A base's track has no angle rule of its own when it picks a neighbour, but it
		// still must not run alongside a road already leaving this place.
		const limitOf = cls => ((cls === "highway" ? 15 : cls === "track" ? 18 : c.roadMinAngle) * Math.PI) / 180;
		const out = [];
		for (const cand of list) {
			const limit = limitOf(cand.cls);
			const tight = out.some(o => {
				const diff = Math.abs(Math.atan2(Math.sin(o.angle - cand.angle), Math.cos(o.angle - cand.angle)));
				return diff < Math.max(limit, limitOf(o.cls));
			});
			if (tight && out.length) continue;
			out.push({ other: cand.other, cls: cand.cls, angle: cand.angle });
		}
		this.keeps.set(key, out);
		return out;
	}

	/**
	 * The network as built. An edge survives only when both of its ends keep it, so
	 * the two nodes never disagree about whether the road is there.
	 *
	 * @returns {{ other: object, cls: string, angle: number }[]}
	 */
	linksFor(node) {
		const key = nodeKey(node);
		const cached = this.links.get(key);
		if (cached) return cached;
		const out = [];
		for (const link of this.kept(node)) {
			const back = this.kept(link.other);
			if (back.some(o => nodeKey(o.other) === key)) out.push(link);
		}
		// Never strand a place. Prefer a neighbour that is willing to keep the road;
		// only if none will does the node build one on its own.
		if (!out.length) {
			const cands = this.cands.get(key) ?? [];
			const mutual = cands.find(cand => this.kept(cand.other).some(o => nodeKey(o.other) === key));
			if (mutual) out.push(mutual);
			else if (cands.length) out.push(cands[0]);
		}
		this.links.set(key, out);
		return out;
	}

	/**
	 * Every road that touches this node, including the ones its neighbours chose to
	 * build. A link only has to be picked by one of its two ends, so a node that reads
	 * only its own list would miss roads arriving on it.
	 *
	 * @returns {{ other: object, cls: string, edge: object }[]}
	 */
	edgesAt(node) {
		const key = nodeKey(node);
		const cached = this.incident.get(key);
		if (cached) return cached;
		const c = this.cfg;
		const out = [];
		const seen = new Set();
		const add = (other, cls) => {
			const e = this.edge(node, other, cls);
			if (!e || seen.has(e.id)) return;
			seen.add(e.id);
			out.push({ other, cls, edge: e });
		};
		for (const link of this.linksFor(node)) add(link.other, link.cls);
		const probes = [
			["city", node.kind === "city" ? c.highwayLink : c.roadLink],
			["village", c.roadLink],
			["military", c.trackLink]
		];
		for (const [kind, reach] of probes) {
			for (const other of this.nodesNear(node.cx, node.cz, reach, [kind])) {
				if (nodeKey(other) === key) continue;
				for (const link of this.linksFor(other)) {
					if (nodeKey(link.other) === key) add(other, link.cls);
				}
			}
		}
		this.incident.set(key, out);
		return out;
	}

	/**
	 * @returns {{ id: string, cls: string, pts: number[][], minX: number, maxX: number, minZ: number, maxZ: number, len: number } | null}
	 */
	edge(a, b, cls) {
		const ka = nodeKey(a);
		const kb = nodeKey(b);
		const [p, q] = ka < kb ? [a, b] : [b, a];
		const id = `${ka < kb ? ka : kb}|${ka < kb ? kb : ka}`;
		const cached = this.geom.get(id);
		if (cached !== undefined) return cached;
		const built = this.route(p, q, cls, id);
		this.geom.set(id, built);
		return built;
	}

	route(a, b, cls, id) {
		const { seaLevel: sea } = this.cfg;
		const ax = a.linkX ?? a.cx;
		const az = a.linkZ ?? a.cz;
		const bx = b.linkX ?? b.cx;
		const bz = b.linkZ ?? b.cz;
		const dx = bx - ax;
		const dz = bz - az;
		const len = Math.hypot(dx, dz);
		if (len < 18) return null;
		const nx = -dz / len;
		const nz = dx / len;
		const steps = clamp(Math.round(len / 90), 2, 12);
		const rand = mulberry32(Math.floor(hash2(a.i * 31 + b.i, a.j * 17 + b.j, this.seed + 901) * 4294967295));
		const ctrl = [[ax, az]];
		for (let i = 1; i < steps; i++) {
			const t = i / steps;
			const sway = (rand() - 0.5) * len * 0.12 * Math.sin(t * Math.PI);
			let x = lerp(ax, bx, t) + nx * sway;
			let z = lerp(az, bz, t) + nz * sway;
			let best = null;
			for (let k = -4; k <= 4; k++) {
				const px = x + nx * k * 22;
				const pz = z + nz * k * 22;
				const base = this.terrain.base(px, pz);
				const score = (base.land < 0.985 ? 400 : 0) + Math.max(0, sea + 4 - base.low) * 30 + Math.abs(k) * 3;
				if (!best || score < best.score) best = { px, pz, score };
			}
			ctrl.push([best.px, best.pz]);
		}
		ctrl.push([bx, bz]);
		const pts = smoothPath(ctrl, 10);
		let minX = Infinity;
		let maxX = -Infinity;
		let minZ = Infinity;
		let maxZ = -Infinity;
		for (const [x, z] of pts) {
			minX = Math.min(minX, x);
			maxX = Math.max(maxX, x);
			minZ = Math.min(minZ, z);
			maxZ = Math.max(maxZ, z);
		}
		return { id, cls, pts, len, minX, maxX, minZ, maxZ };
	}

	/**
	 * Every edge whose shape touches this region cell, plus the wrecks and checkpoints
	 * sitting on them.
	 *
	 * @returns {{ segments: object[], site: object }}
	 */
	cell(ci, cj) {
		const key = ci * 65536 + cj;
		const hit = this.cells.get(key);
		if (hit) return hit;
		const c = this.cfg;
		const R = c.regionCell;
		const x1 = ci * R;
		const z1 = cj * R;
		const x2 = x1 + R - 1;
		const z2 = z1 + R - 1;
		const cx = x1 + R / 2;
		const cz = z1 + R / 2;
		const reach = R * 0.75 + Math.max(c.highwayLink, c.roadLink, c.trackLink);
		const seen = new Set();
		const edges = [];
		for (const node of this.nodesNear(cx, cz, reach, ["city", "village", "military"])) {
			for (const link of this.linksFor(node)) {
				const e = this.edge(node, link.other, link.cls);
				if (!e || seen.has(e.id)) continue;
				seen.add(e.id);
				if (e.minX > x2 + 20 || e.maxX < x1 - 20 || e.minZ > z2 + 20 || e.maxZ < z1 - 20) continue;
				edges.push(e);
			}
		}
		const segments = [];
		for (const e of edges) {
			const spec = RoadClasses[e.cls];
			const pad = spec.half + spec.edge + 8;
			for (let i = 1; i < e.pts.length; i++) {
				const [sax, saz] = e.pts[i - 1];
				const [sbx, sbz] = e.pts[i];
				const ax = sax;
				const az = saz;
				const bx = sbx;
				const bz = sbz;
				if (Math.min(ax, bx) - pad > x2 || Math.max(ax, bx) + pad < x1) continue;
				if (Math.min(az, bz) - pad > z2 || Math.max(az, bz) + pad < z1) continue;
				segments.push({
					id: e.id,
					ax, az, bx, bz,
					half: spec.half,
					edge: spec.edge,
					style: spec.style,
					line: spec.line,
					cls: e.cls,
					role: "network",
					minX: Math.min(ax, bx) - pad,
					maxX: Math.max(ax, bx) + pad,
					minZ: Math.min(az, bz) - pad,
					maxZ: Math.max(az, bz) + pad
				});
			}
		}
		const site = this.roadside(ci, cj, edges, x1, z1, x2, z2);
		const out = { segments, site };
		this.cells.set(key, out);
		return out;
	}

	/**
	 * Wrecked vehicles and the odd army checkpoint, dropped along the edges and kept
	 * only where they land inside this cell.
	 */
	roadside(ci, cj, edges, x1, z1, x2, z2) {
		const c = this.cfg;
		const site = { key: `n${ci}_${cj}`, kind: "road", cx: x1, cz: z1, radius: 0, baseY: 0, city: false, streets: [], segments: [], lots: [], props: [], minX: x1, maxX: x2, minZ: z1, maxZ: z2 };
		for (const e of edges) {
			if (e.cls === "track") continue;
			const rand = mulberry32(Math.floor(hash2(e.pts.length, e.len | 0, this.seed + 902) * 4294967295));
			const spec = RoadClasses[e.cls];
			let travelled = 0;
			for (let i = 1; i < e.pts.length; i++) {
				const [ax, az] = e.pts[i - 1];
				const [bx, bz] = e.pts[i];
				const segLen = Math.hypot(bx - ax, bz - az) || 1;
				const tx = (bx - ax) / segLen;
				const tz = (bz - az) / segLen;
				for (let s = 0; s < segLen; s += c.roadsideStep) {
					travelled += c.roadsideStep;
					const x = Math.round(ax + tx * s);
					const z = Math.round(az + tz * s);
					const roll = rand();
					if (x < x1 || x > x2 || z < z1 || z > z2) continue;
					if (e.cls === "highway" && travelled % c.railStep < c.roadsideStep && rand() < c.railChance) {
						this.rail(site, edges, x, z, tx, tz, spec, rand, e.id);
					}
					if (roll < c.campChance && e.cls === "highway") {
						this.checkpoint(site, x, z, tx, tz, spec, rand);
					} else if (roll < c.campChance + c.wreckChance) {
						const lane = (rand() < 0.5 ? -1 : 1) * Math.max(1, Math.floor(spec.half * 0.5));
						const alongX = Math.abs(tx) >= Math.abs(tz);
						this.prop(site, StructurePools.car, rand, x - tz * lane, z + tx * lane, alongX ? 6 : 3, alongX ? 3 : 6, alongX ? "None" : "Rotate90");
					}
				}
			}
		}
		return site;
	}

	/**
	 * Crash barrier along the shoulder. Only laid where the road runs close to an axis,
	 * since a 15-long rail cannot follow a curve without stepping.
	 */
	rail(site, edges, x, z, tx, tz, spec, rand, id) {
		const alongX = Math.abs(tx) > 0.94;
		const alongZ = Math.abs(tz) > 0.94;
		if (!alongX && !alongZ) return;
		const off = Math.ceil(spec.half + spec.edge);
		const side = rand() < 0.5 ? 1 : -1;
		const px = alongX ? x : x + side * off;
		const pz = alongX ? z + side * off : z;
		// A barrier is 15 long, so a junction anywhere under it would be walled off.
		// Both ends and the middle have to be clear of every road but this one.
		const hx = alongX ? 7 : 0;
		const hz = alongX ? 0 : 7;
		// Town streets are not in this list, so settlements are excluded outright.
		if (this.terrain.nearSite(px, pz, this.cfg.railTownGap)) return;
		const own = edges.find(e => e.id === id);
		for (const k of [-1, 0, 1]) {
			const qx = px + hx * k;
			const qz = pz + hz * k;
			if (!this.clearOfOtherRoads(edges, qx, qz, id)) return;
			// The barrier is straight and the road is not: on a bend its far end would
			// swing back over the carriageway it is meant to line.
			if (own && RoadNetwork.distanceTo(own, qx, qz) < spec.half + 1) return;
		}
		this.prop(site, StructurePools.guardrail, rand, px, pz, alongX ? 15 : 1, alongX ? 1 : 15, alongX ? "None" : "Rotate90");
	}

	/**
	 * Whether the only carriageway near this point belongs to the given edge. Used to
	 * keep roadside furniture out of junctions, where a second road crosses.
	 */
	clearOfOtherRoads(edges, x, z, id) {
		for (const e of edges) {
			if (e.id === id) continue;
			const spec = RoadClasses[e.cls];
			if (RoadNetwork.distanceTo(e, x, z) < spec.half + spec.edge + 5) return false;
		}
		return true;
	}

	checkpoint(site, x, z, tx, tz, spec, rand) {
		const alongX = Math.abs(tx) >= Math.abs(tz);
		const nx = -tz;
		const nz = tx;
		const off = Math.ceil(spec.half) + 3;
		const variant = this.terrain.militaryVariant(x, z);
		this.prop(site, StructurePools.militaryTower[variant], rand, x + nx * off, z + nz * off, 5, 6, alongX ? "None" : "Rotate90");
		for (const side of [-1, 1]) {
			this.prop(site, StructurePools.barricade, rand, x + tx * 6 * side + nx * 2, z + tz * 6 * side + nz * 2, 3, 3, alongX ? "None" : "Rotate90");
			this.prop(site, StructurePools.barricade, rand, x + tx * 6 * side - nx * 2, z + tz * 6 * side - nz * 2, 3, 3, alongX ? "None" : "Rotate90");
		}
		this.prop(site, StructurePools.car, rand, x + tx * 12, z + tz * 12, alongX ? 6 : 3, alongX ? 3 : 6, alongX ? "None" : "Rotate90");
	}

	prop(site, pool, rand, cx, cz, sx, sz, rotation) {
		if (!pool || !pool.length) return;
		const spec = pool[Math.floor(rand() * pool.length)];
		const r = resolveSpec(spec);
		const x1 = Math.round(cx - sx / 2);
		const z1 = Math.round(cz - sz / 2);
		const rect = { x1, z1, x2: x1 + sx - 1, z2: z1 + sz - 1 };
		if (site.props.some(p => p.x1 - 2 <= rect.x2 && p.x2 + 2 >= rect.x1 && p.z1 - 2 <= rect.z2 && p.z2 + 2 >= rect.z1)) return;
		site.props.push({ ...rect, key: `${site.key}_${site.props.length}`, id: r.id, rotation, yOffset: r.yOffset });
	}
}

/**
 * Catmull-Rom through the control points, resampled at a fixed spacing.
 *
 * @param {number[][]} ctrl
 * @param {number} spacing
 * @returns {number[][]}
 */
function smoothPath(ctrl, spacing) {
	if (ctrl.length < 3) return ctrl.map(p => [Math.round(p[0] * 2) / 2, Math.round(p[1] * 2) / 2]);
	const pts = [];
	const at = i => ctrl[clamp(i, 0, ctrl.length - 1)];
	for (let i = 0; i < ctrl.length - 1; i++) {
		const p0 = at(i - 1);
		const p1 = at(i);
		const p2 = at(i + 1);
		const p3 = at(i + 2);
		const span = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
		const n = Math.max(2, Math.round(span / spacing));
		for (let k = 0; k < n; k++) {
			const t = k / n;
			const t2 = t * t;
			const t3 = t2 * t;
			const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
			const z = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
			pts.push([Math.round(x * 2) / 2, Math.round(z * 2) / 2]);
		}
	}
	const last = ctrl[ctrl.length - 1];
	pts.push([Math.round(last[0] * 2) / 2, Math.round(last[1] * 2) / 2]);
	return pts;
}
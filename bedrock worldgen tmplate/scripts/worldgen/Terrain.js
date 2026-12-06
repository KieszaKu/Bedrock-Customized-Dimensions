import { Simplex, biomeNoise, caveDensityAt, hash2, mulberry32 } from "./Noise.js";
import { RoadClasses, RoadNetwork } from "./RoadNetwork.js";
import { StructurePools, resolveSpec } from "./StructureCatalog.js";

const FIELD_BLEND = 4;

function onMilitaryPad(town, x, z) {
	const pad = town && town.pad;
	return !!pad && x >= pad.x1 - 6 && x <= pad.x2 + 6 && z >= pad.z1 - 6 && z <= pad.z2 + 6;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
	const t = clamp((x - e0) / (e1 - e0), 0, 1);
	return t * t * (3 - 2 * t);
};
const FRONTS = ["n", "e", "s", "w"];
const ROTATIONS = ["None", "Rotate90", "Rotate180", "Rotate270"];

function segmentDistance(x, z, s) {
	const dx = s.bx - s.ax;
	const dz = s.bz - s.az;
	const len2 = dx * dx + dz * dz;
	const t = len2 ? clamp(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1) : 0;
	return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
}

function rectDistance(r, x, z) {
	return Math.hypot(Math.max(r.x1 - x, 0, x - r.x2), Math.max(r.z1 - z, 0, z - r.z2));
}

function rectsOverlap(a, b, pad) {
	return a.x1 - pad <= b.x2 && a.x2 + pad >= b.x1 && a.z1 - pad <= b.z2 && a.z2 + pad >= b.z1;
}

function pickFrom(list, rand) {
	return list[Math.floor(rand() * list.length)];
}

function polyLength(pts) {
	let l = 0;
	for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
	return l;
}

function polyAt(pts, t) {
	let acc = 0;
	for (let i = 1; i < pts.length; i++) {
		const [ax, az] = pts[i - 1];
		const [bx, bz] = pts[i];
		const l = Math.hypot(bx - ax, bz - az);
		if (acc + l >= t || i === pts.length - 1) {
			const u = l ? clamp((t - acc) / l, 0, 1) : 0;
			return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, tx: l ? (bx - ax) / l : 1, tz: l ? (bz - az) / l : 0 };
		}
		acc += l;
	}
	return { x: pts[0][0], z: pts[0][1], tx: 1, tz: 0 };
}

/**
 * @typedef {{ x1: number, z1: number, x2: number, z2: number }} Rect
 * @typedef {Rect & { key: string, id: string, name: string, rotation: string, yOffset: number, y: number, margin: number, front: string, rare: boolean, drive: (Rect & { y: number }) | null }} Lot
 * @typedef {Rect & { key: string, id: string, rotation: string, yOffset: number }} Prop
 * @typedef {{ ax: number, az: number, bx: number, bz: number, half: number, edge: number, style: "city" | "town" | "dirt", role: string, len: number, minX: number, maxX: number, minZ: number, maxZ: number }} Segment
 * @typedef {{ pts: number[][], half: number, edge: number, style: string, role: string, closed: boolean, length: number }} Street
 * @typedef {{ key: string, kind: "village" | "city" | "farm" | "military", farm?: boolean, variant?: string, airport?: boolean, pad?: Rect, runway?: Rect, layout?: string, streets?: Street[], cx: number, cz: number, radius: number, baseY: number, city: boolean, segments: Segment[], lots: Lot[], props: Prop[], minX: number, maxX: number, minZ: number, maxZ: number }} Town
 */

export class Terrain {
	/**
	 * @param {typeof import("./WorldConfig.js").WorldConfig} cfg
	 * @param {number} seed
	 */
	constructor(cfg, seed) {
		this.cfg = cfg;
		this.seed = seed;
		this.flipX = (seed & 1) !== 0;
		this.flipZ = (seed & 2) !== 0;
		this.swap = (seed & 4) !== 0;
		this.hills = new Simplex(seed, cfg);
		this.detail = new Simplex(seed + 1, cfg);
		this.coast = new Simplex(seed + 2, cfg);
		this.forest = new Simplex(seed + 6, cfg);
		this.climate = new Simplex(seed + 7, cfg);
		this.scree = new Simplex(seed + 8, cfg);
		this.archipelago = new Simplex(seed + 9, cfg); // รูปทรงเกาะ (island mask)
		this.warp = new Simplex(seed + 10, cfg); // บิดเบือนรูปทรงเกาะให้ดูเป็นธรรมชาติ
		this.snowClimate = new Simplex(seed + 11, cfg); // โซนหนาว/หิมะ ระดับภูมิภาคใหญ่
		this.desertClimate = new Simplex(seed + 12, cfg); // โซนแล้ง/ทะเลทราย ระดับภูมิภาคใหญ่
		this.grandBridges = new Map(); // cache จุดข้ามสะพานใหญ่ ตาม cell
		this.sites = { village: new Map(), city: new Map(), military: new Map() };
		this.farms = new Map();
		this.protos = { village: new Map(), city: new Map(), military: new Map() };
		this.cleared = new Map();
		this.ponds = new Map();
		this.pondBusy = false;
		this.farmAnchors = new Map();
		this.cellTowns = new Map();
		this.cellRoads = new Map();
		this.roads = new RoadNetwork(this);
	}

	toMap(x, z) {
		const size = this.cfg.mapSize;
		const u = this.flipX ? size - x : x;
		const v = this.flipZ ? size - z : z;
		return this.swap ? [v, u] : [u, v];
	}

	toWorld(u, v) {
		const size = this.cfg.mapSize;
		const [a, b] = this.swap ? [v, u] : [u, v];
		return [this.flipX ? size - a : a, this.flipZ ? size - b : b];
	}

	/**
	 * The bare landscape, with no water cut into it. Pond siting reads this rather than
	 * `base`, so choosing where a pond goes never depends on the ponds themselves.
	 *
	 * @returns {{ coastDist: number, land: number, inland: number, bankY: number }}
	 */
	landAt(x, z) {
		const { mapSize: size, seaLevel: sea } = this.cfg;
		const c = this.cfg;
		const [u, v] = this.toMap(x, z);

		let coastDist, inland;

		if (c.islandMode) {
			const wx = c.domainWarp === false ? x : x + this.warp.fbm(x * c.islandWarpFreq, z * c.islandWarpFreq, 2) * c.islandWarpAmount;
			const wz = c.domainWarp === false ? z : z + this.warp.fbm(x * c.islandWarpFreq + 900, z * c.islandWarpFreq - 900, 2) * c.islandWarpAmount;
			const field = this.archipelago.fbm(wx * c.islandFreq, wz * c.islandFreq, 4)
				+ this.archipelago.fbm(wx * c.islandDetailFreq, wz * c.islandDetailFreq, 3) * 0.3;

			const edgeDist = Math.min(u, v, size - u, size - v);
			const edgeFade = smooth(220, -60, edgeDist);

			coastDist = (field - c.islandThreshold) * c.islandScale - edgeFade * 400;
			inland = smooth(0, c.islandInlandScale, coastDist);
		} else {
			coastDist = Math.min(size - u, size - v) + this.coast.fbm(x * 0.0025, z * 0.0025, 3) * 140;
			inland = smooth(0, size * 0.6, coastDist);
		}

		const land = smooth(-30, 90, coastDist);
		const hills = this.hills.fbm(x * 0.0016, z * 0.0016, 4);
		const ridge = c.ridgedPeaks === false ? 0 : 1 - Math.abs(this.hills.noise(x * 0.0009 + 300, z * 0.0009 - 200));
		const wall = c.islandMode ? 0 : smooth(160, -40, Math.min(u, v));
		let landH = sea + 3 + (hills * 0.5 + 0.5) * (10 + inland * c.hillHeight) + ridge * ridge * ridge * inland * c.peakHeight + inland * c.inlandLift + wall * c.wallHeight;
		const mountainBaseY = Number.isFinite(c.mountainBaseY) ? c.mountainBaseY : 80;
		if (c.mountainsEnabled) {
			const mountainSmoothing = clamp(c.mountainSmoothing ?? 0.5, 0, 1);
			const mountainBroad = this.hills.fbm(x * 0.00042, z * 0.00042, 2);
			const mountainDetail = this.hills.fbm(x * 0.00105, z * 0.00105, 4);
			const mountainField = lerp(mountainDetail, mountainBroad, mountainSmoothing);
			const mountainGate = smooth(mountainBaseY - 18, mountainBaseY + 18, landH);
			landH += Math.max(0, mountainField) * 2 * (c.mountainMaxHeight ?? 72) * mountainGate * inland;
		}
		const cliff = Boolean(c.randomCliffsEnabled && inland > 0.12 && this.archipelago.noise(x * 0.0031 + 607, z * 0.0031 - 911) > 0.58);
		if (cliff) landH += Math.min(36, 12 + inland * 20);
		if (c.shoreRidgesEnabled) {
			landH += (1 - smooth(8, 92, Math.abs(coastDist))) * inland * 22;
		}
		const minimumHeight = c.minimumHeight ?? c.bottomY + 1;
		const maximumHeight = c.maximumHeight ?? 319;
		const bankY = lerp(minimumHeight, landH, land);
		return { coastDist, land, inland, cliff, bankY: Math.max(minimumHeight, Math.min(maximumHeight, bankY)) };
	}

	riverAt(x, z, bankY, land) {
		const c = this.cfg;
		if (c.decorations?.features?.rivers !== true || land < 0.92) return null;
		if (c.riverBiome && c.riverBiome !== "*") {
			const biome = this.customBiomeAt(x, z, bankY);
			if (!biome || biome.name !== c.riverBiome) return null;
		}
		const scale = (c.noiseScale ?? 0.012) / 0.012;
		const field = this.detail.noise((x * 0.0031 + 1400) * scale, (z * 0.0031 - 2300) * scale);
		const width = Math.max(4, Math.min(48, c.riverWidth ?? 14));
		const smoothing = clamp(c.riverSmoothing ?? 0.6, 0, 1);
		const halfWidth = width * 0.0031;
		const feather = Math.max(0.001, halfWidth * (0.12 + smoothing * 0.88));
		const channel = 1 - smooth(halfWidth - feather, halfWidth + feather, Math.abs(field));
		const volume = 1 - smooth(0.15, 0.7, Math.abs(caveDensityAt(this.seed + 0x726976, x, bankY - (c.riverDepth ?? 10) * 0.5, z, c)));
		const strength = channel * (0.8 + volume * 0.2);
		if (strength <= 0.001) return null;
		const depth = Math.max(2, Math.min(40, c.riverDepth ?? 10)) * strength;
		const waterY = Math.max(c.seaLevel + 1, Math.round(bankY - depth * 0.28));
		return { strength, bedY: bankY - depth, waterY };
	}

	base(x, z) {
		const { coastDist, land, inland, cliff, bankY } = this.landAt(x, z);
		const river = this.riverAt(x, z, bankY, land);
		const pond = this.pondNear(x, z);
		if (!pond) return {
			coastDist, land, inland, cliff, bankY,
			low: river ? river.bedY : bankY, pond: null, river, shore: 0,
			waterY: river ? river.waterY : -9999
		};
		// A pond is a still, level body: one fixed surface height, a bowl dug under it
		// and a rim held above it. Nothing about it follows the slope of the land, so there is
		// no way for it to run anywhere.
		const d = Math.hypot(x - pond.cx, z - pond.cz);
		// The outline is nudged in and out so a pond reads as a natural pool rather than
		// a drawn circle. The rim was measured past the widest this can push, so the
		// water still cannot reach ground that is lower than its own surface.
		const rEff = pond.r * (1 + this.detail.noise((x - pond.cx) * 0.055 + pond.cx * 0.01, (z - pond.cz) * 0.055 + pond.cz * 0.01) * this.cfg.pondWobble);
		const t = 1 - d / rEff;
		if (t <= 0) {
			const shore = d < rEff + this.cfg.pondShore ? 1 : 0;
			return { coastDist, land, inland, cliff, bankY, low: river ? river.bedY : bankY, pond, river, shore, waterY: river ? river.waterY : -9999 };
		}
		const dig = Math.sin((t * Math.PI) / 2) * pond.depth;
		const low = Math.min(bankY - dig, pond.y - 1, river ? river.bedY : bankY);
		const waterLevel = Math.max(pond.y, river ? river.waterY : -9999);
		return { coastDist, land, inland, cliff, bankY, low, pond, river, shore: 2, waterY: waterLevel };
	}

	/**
	 * The pond whose water could reach this column, or null. Only the nine cells around
	 * the point are consulted, so this stays a local lookup.
	 *
	 * @returns {{ cx: number, cz: number, r: number, y: number, depth: number } | null}
	 */
	pondNear(x, z) {
		const cell = this.cfg.pondCell;
		// Choosing a pond site reads roads and settlements, which read the terrain back.
		// While that is in flight the land is reported bare, so siting never depends on
		// the ponds it is in the middle of deciding.
		if (!cell || this.pondBusy) return null;
		const reach = this.cfg.pondMax * (1 + this.cfg.pondWobble) + this.cfg.pondShore;
		const i0 = Math.floor((x - reach) / cell);
		const i1 = Math.floor((x + reach) / cell);
		const j0 = Math.floor((z - reach) / cell);
		const j1 = Math.floor((z + reach) / cell);
		let best = null;
		let bestD = Infinity;
		for (let i = i0; i <= i1; i++) {
			for (let j = j0; j <= j1; j++) {
				const p = this.pondAt(i, j);
				if (!p) continue;
				const d = Math.hypot(p.cx - x, p.cz - z);
				if (d < p.r * (1 + this.cfg.pondWobble) + this.cfg.pondShore && d < bestD) {
					bestD = d;
					best = p;
				}
			}
		}
		return best;
	}

	pondAt(i, j) {
		if (this.cfg.decorations?.features?.ponds === false) return null;
		const key = i * 65536 + j;
		let pond = this.ponds.get(key);
		if (pond === undefined) {
			pond = this.makePond(i, j);
			this.ponds.set(key, pond);
		}
		return pond;
	}

	/**
	 * Ponds sit out in open country on ground flat enough to hold level water, clear of
	 * any settlement and clear of the roads.
	 */
	makePond(i, j) {
		this.pondBusy = true;
		try {
			return this.sitePond(i, j);
		} finally {
			this.pondBusy = false;
		}
	}

	sitePond(i, j) {
		const c = this.cfg;
		const seed = this.seed + 800;
		if (hash2(i, j, seed + 1) > c.pondChance) return null;
		const cx = Math.round((i + 0.2 + hash2(i, j, seed + 2) * 0.6) * c.pondCell);
		const cz = Math.round((j + 0.2 + hash2(i, j, seed + 3) * 0.6) * c.pondCell);
		const [u, v] = this.toMap(cx, cz);
		if (u < 220 || v < 220 || u > c.mapSize - 220 || v > c.mapSize - 220) return null;
		const r = Math.round(c.pondMin + hash2(i, j, seed + 4) * (c.pondMax - c.pondMin));

		// Level water needs level ground: the rim is measured all the way round and a
		// site that is not flat enough is simply dropped.
		let lo = Infinity;
		let hi = -Infinity;
		for (let k = 0; k < 16; k++) {
			const a = (k / 16) * Math.PI * 2;
			const rim = r * (1 + c.pondWobble) + 2;
			const px = cx + Math.cos(a) * rim;
			const pz = cz + Math.sin(a) * rim;
			const b = this.landAt(px, pz);
			if (b.land < 0.995) return null;
			if (b.bankY < lo) lo = b.bankY;
			if (b.bankY > hi) hi = b.bankY;
		}
		const mid = this.landAt(cx, cz);
		if (mid.land < 0.995) return null;
		if (hi - lo > c.pondSlope) return null;
		if (lo < this.cfg.seaLevel + 4) return null;
		if (this.nearSite(cx, cz, c.pondGap)) return null;

		const y = Math.round(lo) - 1;
		const reach = Math.ceil(r * (1 + c.pondWobble)) + 4;
		const rect = { x1: cx - reach, z1: cz - reach, x2: cx + reach, z2: cz + reach };
		if (!this.rectRoadFree(rect, 2, null)) return null;
		return { cx, cz, r, y, depth: c.pondDepth };
	}

	/**
	 * @returns {object[]} network segments that could touch this region cell
	 */
	roadsForCell(ci, cj) {
		if (this.cfg.decorations?.features?.roads === false) return [];
		const key = ci * 65536 + cj;
		let list = this.cellRoads.get(key);
		if (!list) {
			list = this.roads.cell(ci, cj).segments;
			this.cellRoads.set(key, list);
		}
		return list;
	}

	/**
	 * Nearest road at a point: distance, its class and its shape.
	 *
	 * @returns {{ d: number, half: number, edge: number, style: string, cls: string, seg: object | null }}
	 */
	roadAt(x, z) {
		if (this.cfg.decorations?.features?.roads === false) {
			return { d: Infinity, half: 0, edge: 0, style: "none", cls: "none", seg: null };
		}
		const R = this.cfg.regionCell;
		const segs = this.roadsForCell(Math.floor(x / R), Math.floor(z / R));
		let best = null;
		let bestRel = Infinity;
		for (const sg of segs) {
			if (x < sg.minX || x > sg.maxX || z < sg.minZ || z > sg.maxZ) continue;
			const d = segmentDistance(x, z, sg);
			if (d - sg.half < bestRel) {
				bestRel = d - sg.half;
				best = { d, half: sg.half, edge: sg.edge, style: sg.style, cls: sg.cls, seg: sg };
			}
		}
		return best ?? { d: Infinity, half: 0, edge: 0, style: "none", cls: "none", seg: null };
	}

	/**
	 * Closest point on any road, measured against the real segments rather than by
	 * sampling rings, so a farm can always find the lane it sits on.
	 *
	 * @returns {{ x: number, z: number, d: number, seg: object, road: object } | null}
	 */
	nearestRoadPoint(x, z, maxR) {
		const R = this.cfg.regionCell;
		let best = null;
		for (let ci = Math.floor((x - maxR) / R); ci <= Math.floor((x + maxR) / R); ci++) {
			for (let cj = Math.floor((z - maxR) / R); cj <= Math.floor((z + maxR) / R); cj++) {
				for (const sg of this.roadsForCell(ci, cj)) {
					const dx = sg.bx - sg.ax;
					const dz = sg.bz - sg.az;
					const len2 = dx * dx + dz * dz;
					const t = len2 ? clamp(((x - sg.ax) * dx + (z - sg.az) * dz) / len2, 0, 1) : 0;
					const px = sg.ax + dx * t;
					const pz = sg.az + dz * t;
					const d = Math.hypot(x - px, z - pz);
					if (d <= maxR && (!best || d < best.d)) {
						best = { x: Math.round(px), z: Math.round(pz), d, seg: sg, road: { half: sg.half, edge: sg.edge, style: sg.style } };
					}
				}
			}
		}
		return best;
	}

	nearestRoad(x, z, maxR, style) {
		for (let r = 0; r <= maxR; r += 6) {
			const n = Math.max(1, Math.round((Math.PI * 2 * r) / 6));
			let best = null;
			for (let i = 0; i < n; i++) {
				const a = (i / n) * Math.PI * 2;
				const px = Math.round(x + Math.cos(a) * r);
				const pz = Math.round(z + Math.sin(a) * r);
				const b = this.base(px, pz);
				if (b.land < 0.97 || b.low <= this.cfg.seaLevel + 2) continue;
				const nr = this.roadAt(px, pz);
				if ((style && nr.style !== style) || nr.d > nr.half) continue;
				if (!best || nr.d < best.d) best = { x: px, z: pz, d: nr.d, road: nr };
			}
			if (best) return best;
		}
		return null;
	}

	roadRunsAlongZ(x, z) {
		const seg = this.roadAt(x, z).seg;
		if (!seg) return false;
		return Math.abs(seg.bz - seg.az) >= Math.abs(seg.bx - seg.ax);
	}

	rectRoadFree(r, pad, town) {
		const zone = town && town.kind !== "farm" ? town.radius + 30 : 0;
		const cx = (r.x1 + r.x2) / 2;
		const cz = (r.z1 + r.z2) / 2;
		const reach = Math.hypot(r.x2 - r.x1, r.z2 - r.z1) / 2 + pad + 6;
		if (zone && Math.hypot(cx - town.cx, cz - town.cz) + reach < zone) return true;
		if (this.roadAt(cx, cz).d > reach) return true;
		const xs = [];
		const zs = [];
		for (let x = r.x1 - pad; x < r.x2 + pad; x += 2) xs.push(x);
		for (let z = r.z1 - pad; z < r.z2 + pad; z += 2) zs.push(z);
		xs.push(r.x2 + pad);
		zs.push(r.z2 + pad);
		for (const x of xs) {
			for (const z of zs) {
				if (zone && Math.hypot(x - town.cx, z - town.cz) < zone) continue;
				const nr = this.roadAt(x, z);
				if (nr.d < nr.half + nr.edge + 1) return false;
			}
		}
		return true;
	}

	forestValue(x, z, inland) {
		return this.forest.fbm(x * 0.0032, z * 0.0032, 3) + inland * 0.2 - 0.02 + this.cfg.forestDensity;
	}

	/**
	 * Cold regions grow spruce, temperate ones oak and birch. Driven by its own noise
	 * field plus altitude and distance from the coast.
	 *
	 * @returns {"taiga" | "forest"}
	 */
	woodAt(x, z, inland, h) {
		const cold = this.climate.fbm(x * 0.0011, z * 0.0011, 2) + inland * 0.3 + (h - this.cfg.seaLevel) * 0.006 + this.cfg.taigaBias;
		return cold > 0.34 ? "taiga" : "forest";
	}

	/**
	 * โซนภูมิอากาศระดับภูมิภาคใหญ่: "snow" บนที่สูง/โซนหนาว, "desert" ในโซนแล้ง, ไม่งั้น "temperate"
	 * @returns {"snow" | "desert" | "temperate"}
	 */
	biomeAt(x, z, inland, h) {
		const c = this.cfg;
		if (!c.climateBiomes) return "temperate";
		const cold = this.snowClimate.fbm(x * 0.00035, z * 0.00035, 2) + inland * 0.2 + (h - c.seaLevel) * 0.012 + c.taigaBias;
		if (cold > c.snowLine) return "snow";
		const dry = this.desertClimate.fbm(x * 0.00035 + 4000, z * 0.00035 - 4000, 2);
		if (dry > c.desertDryness && cold < 0.1) return "desert";
		return "temperate";
	}

	customBiomeAt(x, z, surfaceY) {
		const biomes = this.cfg.biomes;
		if (!Array.isArray(biomes) || !biomes.length) return null;
		const eligible = biomes.filter(biome => Number.isFinite(biome.y) && surfaceY >= biome.y);
		if (!eligible.length) return null;
		if (eligible.length === 1) return eligible[0];
		const scale = 5 / Math.max(1, this.cfg.mapSize);
		const defaultNoiseBiomes = [];
		let winner = null;
		let winnerPriority = -Infinity;
		let winnerIndex = Infinity;
		const consider = (biome, index) => {
			const priority = Number.isFinite(biome.priority) ? biome.priority : 0;
			if (priority > winnerPriority || (priority === winnerPriority && index < winnerIndex)) {
				winner = biome;
				winnerPriority = priority;
				winnerIndex = index;
			}
		};
		for (const biome of eligible) {
			if (!biome.customNoise) {
				defaultNoiseBiomes.push(biome);
				continue;
			}
			const biomeIndex = biomes.indexOf(biome);
			const region = biomeNoise(this.seed + 0x51a7 + biomeIndex * 7919, x * scale, z * scale, biome);
			const regionSize = Math.max(0.25, Math.min(4, Number.isFinite(biome.regionSize) ? biome.regionSize : 1));
			if (region >= 1 / (1 + regionSize)) consider(biome, biomeIndex);
		}
		if (defaultNoiseBiomes.length) {
			const region = Math.min(0.999999, biomeNoise(this.seed + 0x51a7, x * scale, z * scale));
			const weights = defaultNoiseBiomes.map(biome => Math.max(0.25, Math.min(4, Number.isFinite(biome.regionSize) ? biome.regionSize : 1)));
			const total = weights.reduce((sum, weight) => sum + weight, 1);
			let slice = region * total;
			let biome = null;
			for (let index = 0; index < defaultNoiseBiomes.length; index++) {
				slice -= weights[index];
				if (slice < 0) {
					biome = defaultNoiseBiomes[index];
					break;
				}
			}
			if (biome) consider(biome, biomes.indexOf(biome));
		}
		return winner;
	}

	customBiomeClass(name) {
		const normalized = name.toLowerCase();
		if (/(snow|ice|tundra|arctic|frost)/.test(normalized)) return "snow";
		if (/(desert|arid|badlands)/.test(normalized)) return "desert";
		return "temperate";
	}

	/**
	 * หาจุดข้ามสะพานใหญ่ในเซลล์ (i,j): เดินสำรวจจากกึ่งกลางทะเลไปในทิศสุ่มทิศหนึ่ง
	 * หาฝั่งทั้งสองด้าน ถ้าทั้งคู่อยู่ในระยะที่กำหนด และตรงกลางเป็นทะเลล้วนไม่ตัดผ่านเกาะเล็ก
	 * ถือว่าเป็นจุดข้ามที่ใช้ได้
	 */
	grandBridgeAt(i, j) {
		const key = i * 65536 + j;
		let bridge = this.grandBridges.get(key);
		if (bridge === undefined) {
			bridge = this.siteGrandBridge(i, j);
			this.grandBridges.set(key, bridge);
		}
		return bridge;
	}

	siteGrandBridge(i, j) {
		const c = this.cfg;
		if (!c.islandMode || !c.grandBridgeCell) return null;
		const seed = this.seed + 900;
		if (hash2(i, j, seed + 1) > c.grandBridgeChance) return null;

		const cell = c.grandBridgeCell;
		const cx = Math.round((i + 0.5) * cell + (hash2(i, j, seed + 2) - 0.5) * cell * 0.4);
		const cz = Math.round((j + 0.5) * cell + (hash2(i, j, seed + 3) - 0.5) * cell * 0.4);

		const sea = c.seaLevel;
		const dryAt = (x, z) => this.landAt(x, z).bankY >= sea + 3; // พื้นแห้งจริง ไม่ใช่แค่ "ใกล้เกาะ"
		if (this.landAt(cx, cz).bankY >= sea) return null; // ต้องอยู่กลางทะเลจริง ๆ

		const maxSpan = c.grandBridgeMaxSpan;
		const minSpan = c.grandBridgeMinSpan;
		const TRIES = 8;
		const phase = hash2(i, j, seed + 4);

		// ลองหลายทิศจากจุดกลางทะเล แล้วเลือกทิศที่ข้ามแคบที่สุด
		let best = null;
		for (let k = 0; k < TRIES; k++) {
			const angle = ((k + phase) / TRIES) * Math.PI;
			const dx = Math.cos(angle);
			const dz = Math.sin(angle);
			let d1 = null, d2 = null;
			for (let r = 8; r <= maxSpan / 2; r += 8) {
				if (!d1 && dryAt(cx + dx * r, cz + dz * r)) d1 = r;
				if (!d2 && dryAt(cx - dx * r, cz - dz * r)) d2 = r;
				if (d1 && d2) break;
			}
			if (!d1 || !d2) continue;
			const span = d1 + d2;
			if (span < minSpan || span > maxSpan) continue;
			if (!best || span < best.span) best = { span, d1, d2, dx, dz };
		}
		if (!best) return null;

		const { d1, d2, dx, dz } = best;
		const ax = Math.round(cx + dx * d1);
		const az = Math.round(cz + dz * d1);
		const bx = Math.round(cx - dx * d2);
		const bz = Math.round(cz - dz * d2);
		const length = Math.hypot(bx - ax, bz - az) || 1;

		return {
			key: `gb_${i}_${j}`,
			ax, az, bx, bz, length,
			width: c.grandBridgeWidth,
			broken: hash2(i, j, seed + 5) < c.grandBridgeBrokenChance,
			brokenT: 0.35 + hash2(i, j, seed + 6) * 0.3
		};
	}

	/**
	 * @returns {{ bridge: object, t: number, perp: number } | null}
	 */
	grandBridgeNear(x, z) {
		const c = this.cfg;
		if (!c.islandMode || !c.grandBridgeCell) return null;
		const cell = c.grandBridgeCell;
		const reach = c.grandBridgeMaxSpan * 0.6 + c.grandBridgeWidth + 40;
		const i0 = Math.floor((x - reach) / cell), i1 = Math.floor((x + reach) / cell);
		const j0 = Math.floor((z - reach) / cell), j1 = Math.floor((z + reach) / cell);

		for (let i = i0; i <= i1; i++) {
			for (let j = j0; j <= j1; j++) {
				const g = this.grandBridgeAt(i, j);
				if (!g) continue;

				const dx = g.bx - g.ax, dz = g.bz - g.az;
				const len2 = dx * dx + dz * dz;
				const t = len2 ? clamp(((x - g.ax) * dx + (z - g.az) * dz) / len2, 0, 1) : 0;
				const px = g.ax + dx * t, pz = g.az + dz * t;
				const dist = Math.hypot(x - px, z - pz);
				if (dist > g.width / 2 + 4) continue;

				const cross = (x - g.ax) * dz - (z - g.az) * dx;
				const perp = dist * (cross < 0 ? -1 : 1);
				return { bridge: g, t, perp };
			}
		}
		return null;
	}

	/**
	 * ผลลัพธ์สะพานใหญ่ที่คอลัมน์ (x,z) นี้ ถ้ามี — ใช้แทนที่ตัวแปร bridge จากระบบถนน/ลำธารเดิม
	 */
	grandBridgeColumn(x, z) {
		const near = this.grandBridgeNear(x, z);
		if (!near) return null;
		const { bridge: g, t, perp } = near;
		const half = g.width / 2;
		if (Math.abs(perp) > half) return null;

		const c = this.cfg;
		const seaLevel = c.seaLevel;
		const midY = seaLevel + c.grandBridgeClearance;
		const rampT = clamp((Math.min(t, 1 - t) * g.length) / c.grandBridgeRampLength, 0, 1);
		const shoreY = t < 0.5 ? this.landAt(g.ax, g.az).bankY : this.landAt(g.bx, g.bz).bankY;
		const y = Math.round(lerp(shoreY, midY, rampT));

		if (g.broken) {
			const distToBreak = Math.abs(t - g.brokenT) * g.length;
			const zoneHalf = c.grandBridgeBrokenWidth / 2;
			if (distToBreak < zoneHalf) {
				if (distToBreak < zoneHalf * 0.45) return null; // ช่องโหว่กลางจุดพัง
				// ขอบโซนพัง: เศษสะพานยุบ/เอียง แทนพื้นเรียบปกติ
				const sag = (1 - (distToBreak - zoneHalf * 0.45) / (zoneHalf * 0.55)) * 4;
				return {
					y: Math.round(y - sag),
					surface: null,
					deckOverride: "minecraft:cobblestone",
					rail: false,
					pier: false,
					stumpPier: hash2(x, z, this.seed + 700) < 0.15,
					stumpHeight: Math.round(y - sag - 6 - hash2(x, z, this.seed + 701) * 10)
				};
			}
		}

		const edgeDist = half - Math.abs(perp);
		const rail = edgeDist < 1.2;
		const alongIndex = Math.round(t * g.length);
		const pier = edgeDist < 1.2 && alongIndex % c.grandBridgePierGap === 0
			&& (!g.broken || Math.abs(t - g.brokenT) * g.length > c.grandBridgeBrokenWidth);

		return { y, surface: null, deckOverride: c.bridgeDeck, rail, pier, stumpPier: false };
	}

	/**
	 * Loose stone fields. Follows its own patch noise so pebbles gather in drifts
	 * instead of speckling the whole map.
	 */
	screeValue(x, z) {
		return this.scree.fbm(x * 0.006, z * 0.006, 2);
	}

	siteSpec(kind) {
		const c = this.cfg;
		if (kind === "city") return { cell: c.cityCell, chance: c.cityChance, salt: 200, rmin: 100, rvar: 40, gap: 170, snap: 150 };
		if (kind === "military") return { cell: c.militaryCell, chance: c.militaryChance, salt: 600, rmin: 82, rvar: 0, gap: 120, snap: 0 };
		return { cell: c.villageCell, chance: c.villageChance, salt: 100, rmin: 46, rvar: 22, gap: 72, snap: 110 };
	}

	protoAt(kind, i, j) {
		const store = this.protos[kind];
		const key = i * 65536 + j;
		if (store.has(key)) return store.get(key);
		const proto = this.makeProto(kind, i, j);
		store.set(key, proto);
		return proto;
	}

	makeProto(kind, i, j) {
		const { mapSize, seaLevel } = this.cfg;
		const structures = this.cfg.decorations?.structures;
		if (kind === "village" && structures?.village === false) return null;
		if (kind === "city" && structures?.city === false) return null;
		if (kind === "military" && structures?.military === false) return null;
		const sp = this.siteSpec(kind);
		const seed = this.seed + sp.salt;
		const pick = hash2(i, j, seed + 1);
		if (pick > sp.chance) return null;
		if (kind === "military") return this.makeMilitaryProto(i, j, sp, seed, pick);
		const cx = Math.floor((i + 0.32 + hash2(i, j, seed + 2) * 0.36) * sp.cell);
		const cz = Math.floor((j + 0.32 + hash2(i, j, seed + 3) * 0.36) * sp.cell);
		const alongX = hash2(i, j, seed + 6) < 0.5;
		const [u, v] = this.toMap(cx, cz);
		if (u < 300 || v < 300 || u > mapSize - 150 || v > mapSize - 150) return null;
		const b = this.base(cx, cz);
		if (b.land < 0.99 || b.low > seaLevel + 55) return null;
		if (kind === "city" && b.coastDist > 1500) return null;
		// The centre must be out of the water. A stream crossing the town is fine: it is
		// cut back in after levelling, and the lots keep clear of it themselves.
		if (this.wet(cx, cz)) return null;
		const rand = mulberry32(Math.floor(hash2(i, j, seed + 4) * 4294967295));
		const radius = Math.round(sp.rmin + rand() * sp.rvar);
		return { kind, i, j, cx, cz, city: kind === "city", radius, pick, alongX, gap: sp.gap, baseY: Math.round(b.low) };
	}

	makeMilitaryProto(i, j, sp, seed, pick) {
		const { mapSize, seaLevel } = this.cfg;
		const rand = mulberry32(Math.floor(hash2(i, j, seed + 4) * 4294967295));
		const airport = this.cfg.decorations?.structures?.airport !== false
			&& rand() < this.cfg.militaryAirportChance;
		const band = 12;
		const wide = rand() < 0.5;
		const nx = wide ? 7 : 6;
		const nz = wide ? 4 : 5;
		const W = airport ? 190 : nx * 17;
		const D = airport ? 130 : nz * 17 + band * 2;
		for (let a = 0; a < 70; a++) {
			const cx = Math.round((i + 0.12 + rand() * 0.76) * sp.cell);
			const cz = Math.round((j + 0.12 + rand() * 0.76) * sp.cell);
			const [u, v] = this.toMap(cx, cz);
			if (u < 320 || v < 320 || u > mapSize - 320 || v > mapSize - 320) continue;
			const pad = { x1: cx - (W >> 1), z1: cz - (D >> 1), x2: 0, z2: 0 };
			pad.x2 = pad.x1 + W - 1;
			pad.z2 = pad.z1 + D - 1;
			let lo = Infinity;
			let hi = -Infinity;
			let ok = true;
			for (const [sx, sz] of [[pad.x1, pad.z1], [pad.x2, pad.z1], [pad.x1, pad.z2], [pad.x2, pad.z2], [cx, cz]]) {
				const b = this.base(sx, sz);
				if (b.land < 0.99 || b.low > seaLevel + 70) {
					ok = false;
					break;
				}
				lo = Math.min(lo, b.low);
				hi = Math.max(hi, b.low);
			}
			if (!ok || hi - lo > 18) continue;
			// A base is one flat slab of walls; a stream crossing it would be buried whole.
			if (!this.rectDry(pad, 2)) continue;
			const near = this.nodesForGate(cx, cz);
			const gateSide = near
				? (Math.abs(near.cx - cx) > Math.abs(near.cz - cz) ? (near.cx > cx ? "e" : "w") : (near.cz > cz ? "s" : "n"))
				: "n";
			const step = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[gateSide];
			const reach = (step[0] !== 0 ? W : D) / 2 + 16;
			return {
				kind: "military", i, j, cx, cz, city: false,
				radius: Math.max(W, D) / 2 + (airport ? 42 : 26),
				pick, alongX: false, gap: sp.gap,
				baseY: Math.round((lo + hi) / 2),
				pad, nx, nz, band, gateSide, airport,
				linkX: cx + step[0] * reach,
				linkZ: cz + step[1] * reach
			};
		}
		return null;
	}

	/**
	 * Nearest settlement a base would run its track to. Only reads settlement
	 * prototypes, so it never loops back into the road graph.
	 */
	nodesForGate(x, z) {
		let best = null;
		for (const kind of ["village", "city"]) {
			const sp = this.siteSpec(kind);
			const reach = this.cfg.trackLink;
			for (let i = Math.floor((x - reach) / sp.cell); i <= Math.floor((x + reach) / sp.cell); i++) {
				for (let j = Math.floor((z - reach) / sp.cell); j <= Math.floor((z + reach) / sp.cell); j++) {
					const o = this.protoAt(kind, i, j);
					if (!o) continue;
					const d = Math.hypot(o.cx - x, o.cz - z);
					if (d <= reach && (!best || d < best.d)) best = { cx: o.cx, cz: o.cz, d };
				}
			}
		}
		return best;
	}

	/**
	 * Whether this prototype survives into a real settlement. Roads must only link
	 * places that get built, or a road runs out into an empty field.
	 */
	siteExists(p) {
		if (!p) return false;
		const key = `${p.kind[0]}${p.i}_${p.j}`;
		let ok = this.cleared.get(key);
		if (ok === undefined) {
			ok = this.protoClear(p);
			this.cleared.set(key, ok);
		}
		return ok;
	}

	protoClear(p) {
		const order = ["military", "city", "village"];
		const rank = order.indexOf(p.kind);
		for (let k = 0; k <= rank; k++) {
			const kind = order[k];
			const sp = this.siteSpec(kind);
			const reach = sp.rmin + sp.rvar + p.radius + Math.max(sp.gap, p.gap);
			for (let i = Math.floor((p.cx - reach) / sp.cell); i <= Math.floor((p.cx + reach) / sp.cell); i++) {
				for (let j = Math.floor((p.cz - reach) / sp.cell); j <= Math.floor((p.cz + reach) / sp.cell); j++) {
					const o = this.protoAt(kind, i, j);
					if (!o || (o.kind === p.kind && o.i === p.i && o.j === p.j)) continue;
					if (k === rank && o.pick >= p.pick) continue;
					if (Math.hypot(o.cx - p.cx, o.cz - p.cz) < o.radius + p.radius + Math.max(o.gap, p.gap)) return false;
				}
			}
		}
		return true;
	}

	nearSite(x, z, extra) {
		for (const kind of ["village", "city", "military"]) {
			const sp = this.siteSpec(kind);
			const reach = sp.rmin + sp.rvar + extra;
			for (let i = Math.floor((x - reach) / sp.cell); i <= Math.floor((x + reach) / sp.cell); i++) {
				for (let j = Math.floor((z - reach) / sp.cell); j <= Math.floor((z + reach) / sp.cell); j++) {
					const o = this.protoAt(kind, i, j);
					if (o && Math.hypot(o.cx - x, o.cz - z) < o.radius + extra) return true;
				}
			}
		}
		return false;
	}

	/**
	 * @param {"village" | "city" | "military"} kind
	 * @returns {Town | null}
	 */
	siteAt(kind, i, j) {
		const store = this.sites[kind];
		const key = i * 65536 + j;
		let site = store.get(key);
		if (site === undefined) {
			site = kind === "military" ? this.buildMilitary(i, j) : this.buildTown(kind, i, j);
			store.set(key, site);
		}
		return site;
	}

	/**
	 * @returns {Town[]}
	 */
	townsForCell(ci, cj) {
		const key = ci * 65536 + cj;
		let list = this.cellTowns.get(key);
		if (list) return list;
		const c = this.cfg;
		const R = c.regionCell;
		const x1 = ci * R;
		const z1 = cj * R;
		const x2 = x1 + R - 1;
		const z2 = z1 + R - 1;
		list = [];
		const gather = (cell, reach, get) => {
			for (let i = Math.floor((x1 - reach) / cell); i <= Math.floor((x2 + reach) / cell); i++) {
				for (let j = Math.floor((z1 - reach) / cell); j <= Math.floor((z2 + reach) / cell); j++) {
					const s = get(i, j);
					if (s && s.minX <= x2 && s.maxX >= x1 && s.minZ <= z2 && s.maxZ >= z1) list.push(s);
				}
			}
		};
		if (c.decorations?.structures?.village !== false) gather(c.villageCell, 340, (i, j) => this.siteAt("village", i, j));
		if (c.decorations?.structures?.city !== false) gather(c.cityCell, 440, (i, j) => this.siteAt("city", i, j));
		if (c.decorations?.structures?.military !== false) gather(c.militaryCell, 460, (i, j) => this.siteAt("military", i, j));
		if (c.decorations?.features?.farms !== false) gather(c.farmCell, 200, (i, j) => this.farmAt(i, j));
		if (c.decorations?.features?.roads !== false) list.push(this.roads.cell(ci, cj).site);
		this.cellTowns.set(key, list);
		return list;
	}

	buildTown(kind, i, j) {
		const p = this.protoAt(kind, i, j);
		if (!p || !this.protoClear(p)) return null;
		const rand = mulberry32(Math.floor(hash2(i, j, this.seed + this.siteSpec(kind).salt + 5) * 4294967295));
		const { cx, cz, radius, city } = p;
		/** @type {Town} */
		const town = { key: `${kind[0]}${i}_${j}`, kind, cx, cz, radius, city, baseY: p.baseY, layout: "", streets: [], segments: [], lots: [], props: [], minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
		this.layoutTown(town, rand, this.arrivals(town, p), this.mainAxis(p));
		if (this.cfg.decorations?.structures?.settlementLots !== false) {
			this.placeLots(town, rand);
			this.placeProps(town, rand);
		}
		this.finalizeBounds(town);
		return town;
	}

	/**
	 * Street widths that match the road arriving on them, so there is no step in width
	 * where the countryside stops and the town begins.
	 */
	arrivalStyle(cls, city) {
		if (cls === "track") return { half: 1.5, edge: 0, style: "dirt", line: false };
		const spec = RoadClasses[cls];
		return { half: spec.half, edge: city ? 4 : spec.edge, style: city ? "city" : "town", line: spec.line };
	}

	/**
	 * Streets are grown, not stamped from a template. A trunk road crosses the place
	 * along the axis its main road arrives on, then branches sprout off existing
	 * streets, wander a little, and either run out at the edge of town or tie back
	 * into another street as a junction. `grid` decides how orthogonal and how straight
	 * this particular place turns out, so no two settlements share a shape.
	 */
	/**
	 * The stretch of each incoming road that lies inside town, taken from the road's own
	 * shape rather than redrawn. Street layout is built on these, so a road and the
	 * street it becomes occupy exactly the same ground and can never leave a gap.
	 *
	 * @returns {{ spur: number[][], x: number, z: number, angle: number, cls: string }[]}
	 */
	arrivals(town, p) {
		const ring = town.radius + 36;
		const out = [];
		for (const link of this.roads.edgesAt(p)) {
			const e = link.edge;
			if (!e || e.pts.length < 2) continue;
			const head = e.pts[0];
			const tail = e.pts[e.pts.length - 1];
			const fromHead = Math.hypot(head[0] - town.cx, head[1] - town.cz) <= Math.hypot(tail[0] - town.cx, tail[1] - town.cz);
			const pts = fromHead ? e.pts : e.pts.slice().reverse();
			const spur = [];
			for (const pt of pts) {
				spur.push(pt);
				if (Math.hypot(pt[0] - town.cx, pt[1] - town.cz) >= ring) break;
			}
			if (spur.length < 2) continue;
			const last = spur[spur.length - 1];
			const prev = spur[spur.length - 2];
			out.push({ spur, cls: link.cls, x: last[0], z: last[1], angle: Math.atan2(prev[1] - last[1], prev[0] - last[0]) });
		}
		return out;
	}

	/**
	 * @returns {boolean} whether any street already covers this spot
	 */
	onStreet(town, x, z, extra) {
		for (const st of town.streets) {
			for (let i = 1; i < st.pts.length; i++) {
				const [ax, az] = st.pts[i - 1];
				const [bx, bz] = st.pts[i];
				const dx = bx - ax;
				const dz = bz - az;
				const l2 = dx * dx + dz * dz;
				if (!l2) continue;
				const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
				if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < st.half + st.edge + extra) return true;
			}
		}
		return false;
	}

	/**
	 * Streets are grown, not stamped from a template. The roads that reach town are laid
	 * as its main streets along their real course, then branches sprout off, wander a
	 * little, and either run out at the edge or tie into another street as a junction.
	 * `grid` decides how orthogonal and how straight this particular place turns out.
	 */
	layoutTown(town, rand, arrivals, fallbackAxis) {
		const { cx, cz, radius, city } = town;
		town.layout = city ? "orderly" : "mixed";

		const side = city ? { half: 4.5, edge: 3, style: "city" } : { half: 2.5, edge: 0, style: "dirt" };
		const lane = city ? { half: 3.5, edge: 2, style: "city" } : { half: 2, edge: 0, style: "dirt" };
		
		const mainAngle = fallbackAxis ? 0 : Math.PI / 2;
		this.grow(town, rand, cx, cz, mainAngle, radius * 0.95, radius + 10, this.arrivalStyle("highway", city), "main", 1.0, true);
		this.grow(town, rand, cx, cz, mainAngle + Math.PI / 2, radius * 0.95, radius + 10, this.arrivalStyle("road", city), "main", 1.0, true);
		
		for (const a of arrivals) {
			let start = 0;
			for (let i = 0; i < a.spur.length - 2; i++) {
				if (!this.onStreet(town, a.spur[i][0], a.spur[i][1], 4)) break;
				start = i;
			}
			this.addStreet(town, a.spur.slice(start), this.arrivalStyle(a.cls, city), "street");
		}
		
		const stepSize = city ? 32 : 40;
		const count = Math.floor((radius * 0.8) / stepSize);

		for (let i = -count; i <= count; i++) {
			if (i === 0) continue;
			const offset = i * stepSize;
			
			this.grow(town, rand, cx + offset, cz, mainAngle + Math.PI / 2, radius * 0.6, radius, side, "street", 1.0, true);
			this.grow(town, rand, cx, cz + offset, mainAngle, radius * 0.6, radius, side, "street", 1.0, true);
		}
	}


	/**
	 * Walks a street outward one short step at a time. It stops at the town boundary,
	 * at water, or by joining whatever street it runs into; if it finds itself running
	 * alongside an existing street it gives up and nothing is added.
	 *
	 * @returns {boolean} whether a street was laid
	 */
	grow(town, rand, x0, z0, angle, maxLen, bound, style, role, grid, both) {
		const step = 9;
		const wobble = (1 - grid) * 0.07;
		const walk = dir => {
			const pts = [];
			let a = angle + (dir < 0 ? Math.PI : 0);
			let x = x0;
			let z = z0;
			let len = 0;
			while (len < maxLen) {
				a += (rand() - 0.5) * wobble;
				const nx = x + Math.cos(a) * step;
				const nz = z + Math.sin(a) * step;
				if (Math.hypot(nx - town.cx, nz - town.cz) > bound) break;
				if (this.base(nx, nz).land < 0.97) break;
				const meet = len > 20 ? this.meetsStreet(town, nx, nz, a, style) : null;
				if (meet) {
					if (meet.parallel) return null;
					pts.push([meet.x, meet.z]);
					return pts;
				}
				pts.push([nx, nz]);
				x = nx;
				z = nz;
				len += step;
			}
			return pts;
		};
		const forward = walk(1);
		if (forward === null) return false;
		let pts = forward;
		if (both) {
			const back = walk(-1);
			if (back === null) return false;
			pts = back.reverse().concat([[x0, z0]], forward);
		} else {
			pts = [[x0, z0]].concat(forward);
		}
		if (pts.length < 4) return false;
		this.addStreet(town, pts, style, role);
		return true;
	}

	/**
	 * @returns {{ parallel: boolean, x: number, z: number } | null}
	 */
	meetsStreet(town, x, z, heading, style) {
		const gap = style.half + style.edge + this.cfg.streetGap + 4;
		
		const mainRoad = this.roadAt(x, z);
		if (mainRoad && mainRoad.d < mainRoad.half + mainRoad.edge + gap) {
			return { parallel: true, x, z };
		}
		
		for (const st of town.streets) {
			if (st.role === "link") continue;
			for (let i = 1; i < st.pts.length; i++) {
				const [ax, az] = st.pts[i - 1];
				const [bx, bz] = st.pts[i];
				const dx = bx - ax;
				const dz = bz - az;
				const l2 = dx * dx + dz * dz;
				if (!l2) continue;
				const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
				const px = ax + dx * t;
				const pz = az + dz * t;
				const d = Math.hypot(x - px, z - pz);
				if (d > gap + st.half + st.edge) continue;
				
				const diff = Math.abs(Math.atan2(Math.sin(heading - Math.atan2(dz, dx)), Math.cos(heading - Math.atan2(dz, dx))));
				const fold = Math.min(diff, Math.PI - diff);
				
				if (fold < 0.8) return { parallel: true, x: px, z: pz };
				return { parallel: false, x: px, z: pz };
			}
		}
		return null;
	}

	/**
	 * Point the main street at whichever neighbour this place links to first, so the
	 * arriving road meets the town square-on instead of at an angle.
	 */
	mainAxis(p) {
		const links = this.roads.linksFor(p);
		if (!links.length) return p.alongX;
		const o = links[0].other;
		return Math.abs(o.cx - p.cx) >= Math.abs(o.cz - p.cz);
	}

	finalizeBounds(town) {
		let minX = Infinity;
		let maxX = -Infinity;
		let minZ = Infinity;
		let maxZ = -Infinity;
		const grow = (x1, z1, x2, z2) => {
			minX = Math.min(minX, x1);
			maxX = Math.max(maxX, x2);
			minZ = Math.min(minZ, z1);
			maxZ = Math.max(maxZ, z2);
		};
		for (const s of town.segments) grow(s.minX, s.minZ, s.maxX, s.maxZ);
		for (const l of town.lots) {
			grow(l.x1 - l.margin - 2, l.z1 - l.margin - 2, l.x2 + l.margin + 2, l.z2 + l.margin + 2);
			if (l.drive) grow(l.drive.x1, l.drive.z1, l.drive.x2, l.drive.z2);
		}
		for (const pr of town.props) grow(pr.x1, pr.z1, pr.x2, pr.z2);
		grow(town.cx - town.radius - 60, town.cz - town.radius - 60, town.cx + town.radius + 60, town.cz + town.radius + 60);
		Object.assign(town, { minX, maxX, minZ, maxZ });
	}

	farmAt(fi, fj) {
		if (this.cfg.decorations?.features?.farms === false) return null;
		const key = fi * 65536 + fj;
		let farm = this.farms.get(key);
		if (farm === undefined) {
			farm = this.buildFarm(fi, fj);
			this.farms.set(key, farm);
		}
		return farm;
	}

	/**
	 * Where a farm cell would put its yard, without building anything. Reads roads and
	 * settlement prototypes only, so neighbouring cells can check each other without
	 * `farmAt` calling back into itself.
	 *
	 * @returns {{ cx: number, cz: number, pick: number, road: object } | null}
	 */
	farmAnchor(fi, fj) {
		const key = fi * 65536 + fj;
		let hit = this.farmAnchors.get(key);
		if (hit !== undefined) return hit;
		hit = this.makeFarmAnchor(fi, fj);
		this.farmAnchors.set(key, hit);
		return hit;
	}

	makeFarmAnchor(fi, fj) {
		if (this.cfg.decorations?.features?.farms === false) return null;
		const { farmCell: F, mapSize, seaLevel } = this.cfg;
		const seed = this.seed;
		const pick = hash2(fi, fj, seed + 501);
		if (pick > this.cfg.farmChance) return null;
		const px = Math.floor((fi + 0.25 + hash2(fi, fj, seed + 502) * 0.5) * F);
		const pz = Math.floor((fj + 0.25 + hash2(fi, fj, seed + 503) * 0.5) * F);
		const [u, v] = this.toMap(px, pz);
		if (u < 250 || v < 250 || u > mapSize - 200 || v > mapSize - 200) return null;
		if (this.nearSite(px, pz, 40)) return null;
		const road = this.nearestRoadPoint(px, pz, this.cfg.farmReach);
		if (!road || road.d < road.road.half + 6) return null;
		if (this.nearSite(road.x, road.z, this.cfg.farmGap)) return null;
		const rb = this.base(road.x, road.z);
		if (rb.low > seaLevel + 60 || this.forestValue(road.x, road.z, rb.inland) > 0.08) return null;
		if (this.wet(road.x, road.z)) return null;
		return { cx: road.x, cz: road.z, pick, road };
	}

	/**
	 * Two farm cells can snap onto the same stretch of road and land on top of each
	 * other, so the lower-numbered draw wins and the other cell stays empty.
	 */
	farmClear(fi, fj, anchor) {
		const reach = Math.ceil((this.cfg.farmReach + this.cfg.farmSpace) / this.cfg.farmCell) + 1;
		for (let i = fi - reach; i <= fi + reach; i++) {
			for (let j = fj - reach; j <= fj + reach; j++) {
				if (i === fi && j === fj) continue;
				const o = this.farmAnchor(i, j);
				if (!o || o.pick >= anchor.pick) continue;
				if (Math.hypot(o.cx - anchor.cx, o.cz - anchor.cz) < this.cfg.farmSpace) return false;
			}
		}
		return true;
	}

	buildFarm(fi, fj) {
		const seed = this.seed;
		const anchor = this.farmAnchor(fi, fj);
		if (!anchor || !this.farmClear(fi, fj, anchor)) return null;
		const road = anchor.road;
		const rb = this.base(road.x, road.z);

		const rand = mulberry32(Math.floor(hash2(fi, fj, seed + 504) * 4294967295));
		const axisX = Math.abs(road.seg.bz - road.seg.az) >= Math.abs(road.seg.bx - road.seg.ax);
		const side = rand() < 0.5 ? -1 : 1;
		const front = axisX ? (side > 0 ? "w" : "e") : (side > 0 ? "n" : "s");
		/** @type {Town} */
		const farm = { key: `f${fi}_${fj}`, kind: "farm", farm: true, city: false, fields: [], cx: road.x, cz: road.z, radius: 60, baseY: Math.round(rb.low), streets: [], segments: [], lots: [], props: [], minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
		const specs = [pickFrom(StructurePools.villageBarn, rand)];
		if (rand() < 0.6) specs.push(pickFrom(StructurePools.villageCommon, rand));
		if (rand() < 0.3) specs.push(pickFrom(StructurePools.villageBarn, rand));
		const near = Math.ceil(road.road.half + road.road.edge) + 5 + Math.floor(rand() * 6);
		let cursor = 0;
		for (let idx = 0; idx < specs.length; idx++) {
			const r = resolveSpec(specs[idx]);
			const steps = (FRONTS.indexOf(front) - FRONTS.indexOf(r.front) + 4) % 4;
			const fx = steps % 2 ? r.size[2] : r.size[0];
			const fz = steps % 2 ? r.size[0] : r.size[2];
			const depth = axisX ? fx : fz;
			const width = axisX ? fz : fx;
			if (idx === 0) cursor = -Math.floor(width / 2);
			/** @type {Lot} */
			const lot = { id: r.id, name: specs[idx].name, rotation: ROTATIONS[steps], yOffset: r.yOffset, margin: 2, front, rare: false, drive: null };
			if (axisX) {
				lot.x1 = side > 0 ? road.x + near : road.x - near - depth + 1;
				lot.x2 = lot.x1 + depth - 1;
				lot.z1 = road.z + cursor;
				lot.z2 = lot.z1 + width - 1;
			} else {
				lot.z1 = side > 0 ? road.z + near : road.z - near - depth + 1;
				lot.z2 = lot.z1 + depth - 1;
				lot.x1 = road.x + cursor;
				lot.x2 = lot.x1 + width - 1;
			}
			cursor += width + 6 + Math.floor(rand() * 5);
			const mx = (lot.x1 + lot.x2) >> 1;
			const mz = (lot.z1 + lot.z2) >> 1;
			lot.y = Math.round(this.roadHeight(farm, mx, mz));
			lot.drive = this.driveToRoad(lot, front, mx, mz);
			if (this.lotOk(farm, lot)) {
				lot.key = `${farm.key}_${farm.lots.length}`;
				farm.lots.push(lot);
			}
		}
		if (!farm.lots.length) return null;
		this.plough(farm, rand, axisX, side, near);
		this.finalizeBounds(farm);
		return farm;
	}

	militaryVariant(x, z) {
		const b = this.base(x, z);
		if (b.low > this.cfg.seaLevel + 68) return "tundra";
		if (b.coastDist < 300) return "desert";
		return "woodland";
	}

	footprint(spec, front) {
		const r = resolveSpec(spec);
		const steps = (FRONTS.indexOf(front) - FRONTS.indexOf(r.front) + 4) % 4;
		return { r, steps, fx: steps % 2 ? r.size[2] : r.size[0], fz: steps % 2 ? r.size[0] : r.size[2] };
	}

	pushLot(site, spec, rect, front) {
		if (this.cfg.decorations?.structures?.settlementLots === false) return;
		const { r, steps } = this.footprint(spec, front);
		site.lots.push({
			x1: rect.x1, x2: rect.x2, z1: rect.z1, z2: rect.z2,
			key: `${site.key}_${site.lots.length}`,
			id: r.id,
			name: spec.name,
			rotation: ROTATIONS[steps],
			yOffset: r.yOffset,
			y: site.baseY,
			margin: 0,
			front,
			rare: false,
			drive: null
		});
	}

	buildMilitary(mi, mj) {
		const p = this.protoAt("military", mi, mj);
		if (!p || !this.protoClear(p)) return null;
		if (p.airport) return this.buildAirport(mi, mj, p);
		const { cx, cz, baseY, pad, nx, nz, band } = p;
		const rand = mulberry32(Math.floor(hash2(mi, mj, this.seed + 605) * 4294967295));
		const variant = this.militaryVariant(cx, cz);
		/** @type {Town} */
		const site = { key: `m${mi}_${mj}`, kind: "military", variant, city: false, cx, cz, radius: p.radius, baseY, pad, streets: [], segments: [], lots: [], props: [], minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
		const wallPool = StructurePools.militaryWall[variant];
		const towerPool = StructurePools.militaryTower[variant];
		const gateSide = p.gateSide ?? "n";
		const gateAxisZ = gateSide === "n" || gateSide === "s";
		const gateIndex = (gateAxisZ ? nx : nz) >> 1;

		for (let k = 0; k < nx; k++) {
			const x1 = pad.x1 + k * 17;
			if (!(gateSide === "n" && k === gateIndex)) this.pushLot(site, pickFrom(wallPool, rand), { x1, x2: x1 + 16, z1: pad.z1, z2: pad.z1 + band - 1 }, "n");
			if (!(gateSide === "s" && k === gateIndex)) this.pushLot(site, pickFrom(wallPool, rand), { x1, x2: x1 + 16, z1: pad.z2 - band + 1, z2: pad.z2 }, "s");
		}
		for (let k = 0; k < nz; k++) {
			const z1 = pad.z1 + band + k * 17;
			if (!(gateSide === "w" && k === gateIndex)) this.pushLot(site, pickFrom(wallPool, rand), { x1: pad.x1, x2: pad.x1 + band - 1, z1, z2: z1 + 16 }, "w");
			if (!(gateSide === "e" && k === gateIndex)) this.pushLot(site, pickFrom(wallPool, rand), { x1: pad.x2 - band + 1, x2: pad.x2, z1, z2: z1 + 16 }, "e");
		}

		const inner = { x1: pad.x1 + band, x2: pad.x2 - band, z1: pad.z1 + band, z2: pad.z2 - band };
		for (const corner of [[1, 1, "n"], [-1, 1, "n"], [1, -1, "s"], [-1, -1, "s"]]) {
			const spec = pickFrom(towerPool, rand);
			const { fx, fz } = this.footprint(spec, corner[2]);
			const x1 = corner[0] > 0 ? inner.x1 : inner.x2 - fx + 1;
			const z1 = corner[1] > 0 ? inner.z1 : inner.z2 - fz + 1;
			this.pushLot(site, spec, { x1, x2: x1 + fx - 1, z1, z2: z1 + fz - 1 }, corner[2]);
		}

		const gx = gateAxisZ ? pad.x1 + gateIndex * 17 + 8 : (gateSide === "w" ? inner.x1 : inner.x2);
		const gz = gateAxisZ ? (gateSide === "n" ? inner.z1 : inner.z2) : pad.z1 + band + gateIndex * 17 + 8;
		const dirt = { half: 2.5, edge: 0, style: "dirt" };
		const step = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[gateSide];
		if (p.linkX !== undefined) this.addStreet(site, [[gx, gz], [p.linkX, p.linkZ]], dirt, "link");
		if (gateAxisZ) this.addStreet(site, [[gx, inner.z1 + 3], [gx, inner.z2 - 3]], dirt, "street");
		else this.addStreet(site, [[inner.x1 + 3, gz], [inner.x2 - 3, gz]], dirt, "street");

		this.placeLots(site, rand);
		for (const s of [-5, 5]) {
			const bx = gateAxisZ ? gx + s : gx + step[0] * 5;
			const bz = gateAxisZ ? gz + step[1] * 5 : gz + s;
			this.addProp(site, pickFrom(StructurePools.barricade, rand), bx, bz, 3, 3, gateAxisZ ? "None" : "Rotate90", false);
		}
		this.finalizeBounds(site);
		return site;
	}


	buildAirport(mi, mj, p) {
		const { cx, cz, baseY, pad, gateSide } = p;
		const rand = mulberry32(Math.floor(hash2(mi, mj, this.seed + 625) * 4294967295));
		const variant = this.militaryVariant(cx, cz);
		const gateAxisZ = gateSide === "n" || gateSide === "s";
		const runway = gateAxisZ
			? { x1: cx - 80, x2: cx + 79, z1: cz - 8, z2: cz + 8 }
			: { x1: cx - 8, x2: cx + 8, z1: cz - 80, z2: cz + 79 };
		const site = {
			key: `m${mi}_${mj}`, kind: "military", variant, airport: true, city: false,
			cx, cz, radius: p.radius, baseY, pad, runway, streets: [], segments: [], lots: [], props: [],
			minX: 0, maxX: 0, minZ: 0, maxZ: 0
		};
		const front = gateSide;
		const hangar = StructurePools.airportHangar[variant] ?? StructurePools.airportHangar.plain;
		const heli = StructurePools.airportHeli[variant] ?? StructurePools.airportHeli.plain;
		const hr = this.footprint(hangar, front);
		const hx = gateSide === "w" ? cx + 22 : gateSide === "e" ? cx - 22 - hr.fx + 1 : cx - Math.floor(hr.fx / 2);
		const hz = gateSide === "n" || gateSide === "s" ? (gateSide === "n" ? cz + 22 : cz - 22 - hr.fz + 1) : cz - Math.floor(hr.fz / 2);
		this.pushLot(site, hangar, { x1: hx, x2: hx + hr.fx - 1, z1: hz, z2: hz + hr.fz - 1 }, front);

		const heliZ = gateSide === "n" ? cz - 35 : gateSide === "s" ? cz + 35 : cz;
		const heliSpots = gateAxisZ
			? [[cx - 55, heliZ], [cx + 26, heliZ]]
			: [[cx - 35, cz - 55], [cx - 35, cz + 26]];
		for (const [px, pz] of heliSpots) {
			const spec = pickFrom(heli, rand);
			const r = this.footprint(spec, "s");
			this.pushLot(site, spec, { x1: Math.round(px - r.fx / 2), x2: Math.round(px - r.fx / 2) + r.fx - 1, z1: Math.round(pz - r.fz / 2), z2: Math.round(pz - r.fz / 2) + r.fz - 1 }, "s");
		}

		const dirt = { half: 2.5, edge: 0, style: "dirt", line: false };
		const gx = gateSide === "w" ? pad.x1 : gateSide === "e" ? pad.x2 : cx;
		const gz = gateSide === "n" ? pad.z1 : gateSide === "s" ? pad.z2 : cz;
		const linkX = p.linkX ?? gx;
		const linkZ = p.linkZ ?? gz;
		this.addStreet(site, [[gx, gz], [linkX, linkZ]], dirt, "link");
		this.addStreet(site, gateAxisZ ? [[cx - 55, cz], [cx + 55, cz]] : [[cx, cz - 55], [cx, cz + 55]], dirt, "street");
		this.finalizeBounds(site);
		return site;
	}

	/**
	 * Crop fields behind the farmhouse, set back from the road and clear of the yard.
	 */
	plough(farm, rand, axisX, side, near) {
		const c = this.cfg;
		const count = 1 + Math.floor(rand() * 2.4);
		let cursor = -20 - Math.floor(rand() * 30);
		// More attempts than fields wanted: ponds, roads and slope reject a lot of spots,
		// and a farm with no field at all is worse than one placed a little further along.
		for (let n = 0; n < count * 3 && farm.fields.length < count; n++) {
			const long = 14 + Math.floor(rand() * 14);
			const wide = 10 + Math.floor(rand() * 10);
			const depth = near + 14 + Math.floor(rand() * 16);
			const field = axisX
				? { x1: side > 0 ? farm.cx + depth : farm.cx - depth - wide + 1, z1: farm.cz + cursor, x2: 0, z2: 0 }
				: { x1: farm.cx + cursor, z1: side > 0 ? farm.cz + depth : farm.cz - depth - wide + 1, x2: 0, z2: 0 };
			field.x2 = field.x1 + (axisX ? wide : long) - 1;
			field.z2 = field.z1 + (axisX ? long : wide) - 1;
			cursor += (axisX ? long : long) + 6 + Math.floor(rand() * 8);
			// A field is flat, so it only works on ground that is already flat: measured
			// across the whole rect, not just the corners, or it ends up a sunken pit.
			let lo = Infinity;
			let hi = -Infinity;
			let sum = 0;
			let n = 0;
			let dry = true;
			for (let gx = 0; gx <= 4; gx++) {
				for (let gz = 0; gz <= 4; gz++) {
					const b = this.base(lerp(field.x1, field.x2, gx / 4), lerp(field.z1, field.z2, gz / 4));
					if (b.land <= 0.985) dry = false;
					if (b.low < lo) lo = b.low;
					if (b.low > hi) hi = b.low;
					sum += b.low;
					n++;
				}
			}
			if (!dry || hi - lo > c.fieldSlope) continue;
			if (farm.lots.some(l => rectsOverlap(field, l, l.margin + 2) || (l.drive && rectsOverlap(field, l.drive, 2)))) continue;
			if (farm.fields.some(f => rectsOverlap(field, f, 4))) continue;
			if (!this.rectRoadFree(field, 3, null)) continue;
			if (this.nearSite((field.x1 + field.x2) / 2, (field.z1 + field.z2) / 2, c.farmGap)) continue;
			field.y = Math.round(sum / n);
			field.crop = Math.floor(hash2(field.x1, field.z1, this.seed + 701) * 4);
			field.rows = axisX;
			farm.fields.push(field);
		}
	}

	driveToRoad(lot, front, mx, mz) {
		const step = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[front];
		const sx = front === "w" ? lot.x1 - 1 : front === "e" ? lot.x2 + 1 : mx;
		const sz = front === "n" ? lot.z1 - 1 : front === "s" ? lot.z2 + 1 : mz;
		let len = 0;
		for (; len < 30; len++) {
			const nr = this.roadAt(sx + step[0] * len, sz + step[1] * len);
			if (nr.d < nr.half) break;
		}
		if (len === 0) return null;
		const ex = sx + step[0] * (len - 1);
		const ez = sz + step[1] * (len - 1);
		return { x1: Math.min(sx, ex), x2: Math.max(sx, ex), z1: Math.min(sz, ez), z2: Math.max(sz, ez), y: lot.y };
	}

	addStreet(town, pts, style, role, closed = false) {
		const clean = pts.map(([x, z]) => [Math.round(x * 2) / 2, Math.round(z * 2) / 2]);
		const street = { pts: clean, half: style.half, edge: style.edge, style: style.style, role, closed, length: polyLength(clean) };
		town.streets.push(street);
		for (let i = 1; i < clean.length; i++) {
			this.addSegment(town, [clean[i - 1][0], clean[i - 1][1], clean[i][0], clean[i][1]], style, role);
			const sg = town.segments[town.segments.length - 1];
			sg.capA = !closed && i === 1;
			sg.capB = !closed && i === clean.length - 1;
		}
		return street;
	}

	addSegment(town, [ax, az, bx, bz], style, role) {
		const pad = style.half + style.edge + 8;
		town.segments.push({
			ax, az, bx, bz, role,
			half: style.half,
			edge: style.edge,
			style: style.style,
			line: style.line ?? false,
			len: Math.hypot(bx - ax, bz - az),
			minX: Math.min(ax, bx) - pad,
			maxX: Math.max(ax, bx) + pad,
			minZ: Math.min(az, bz) - pad,
			maxZ: Math.max(az, bz) + pad
		});
	}

	roadTangent(x, z) {
		const seg = this.roadAt(x, z).seg;
		if (!seg) return [1, 0];
		const dx = seg.bx - seg.ax;
		const dz = seg.bz - seg.az;
		const l = Math.hypot(dx, dz) || 1;
		return [dx / l, dz / l];
	}

	addCurve(town, p0, t0, p3, n3, style, role = "link") {
		const d = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
		const k = Math.max(8, Math.min(d * 0.5, 60));
		const p1 = [p0[0] + t0[0] * k, p0[1] + t0[1] * k];
		const p2 = [p3[0] + n3[0] * k, p3[1] + n3[1] * k];
		const steps = Math.max(2, Math.ceil(d / 4));
		const pts = [];
		for (let i = 0; i <= steps; i++) {
			const t = i / steps;
			const u = 1 - t;
			pts.push([
				u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
				u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
			]);
		}
		this.addStreet(town, pts, style, role);
	}

	roadHeight(town, x, z) {
		const d = Math.hypot(x - town.cx, z - town.cz);
		return lerp(this.base(x, z).low, town.baseY, 1 - smooth(town.radius * 0.8, town.radius + 60, d));
	}

	segmentRectDistance(s, r) {
		if (s.az === s.bz) return Math.hypot(Math.max(r.x1 - Math.max(s.ax, s.bx), 0, Math.min(s.ax, s.bx) - r.x2), Math.max(r.z1 - s.az, 0, s.az - r.z2));
		if (s.ax === s.bx) return Math.hypot(Math.max(r.x1 - s.ax, 0, s.ax - r.x2), Math.max(r.z1 - Math.max(s.az, s.bz), 0, Math.min(s.az, s.bz) - r.z2));
		let best = Infinity;
		const steps = Math.max(1, Math.ceil(s.len / 1.5));
		for (let i = 0; i <= steps; i++) best = Math.min(best, rectDistance(r, lerp(s.ax, s.bx, i / steps), lerp(s.az, s.bz, i / steps)));
		return best;
	}

	pickSpec(town, rand, usedRare, allowRare) {
		if (town.kind === "military") {
			const rare = StructurePools.militaryRare[town.variant];
			if (allowRare && rand() < 0.4) {
				const spec = pickFrom(rare, rand);
				if (!usedRare.has(spec.name)) return { spec, rare: true };
			}
			return { spec: pickFrom(StructurePools.militaryBuilding[town.variant], rand), rare: false };
		}
		if (allowRare && rand() < (town.city ? 0.18 : 0.12)) {
			const spec = pickFrom(town.city ? StructurePools.cityRare : StructurePools.villageRare, rand);
			if (!usedRare.has(spec.name.replace(/r$/, ""))) return { spec, rare: true };
		}
		if (!town.city && rand() < 0.15) return { spec: pickFrom(StructurePools.villageBarn, rand), rare: false };
		return { spec: pickFrom(town.city ? StructurePools.cityCommon : StructurePools.villageCommon, rand), rare: false };
	}

	placeLots(town, rand) {
		if (this.cfg.decorations?.structures?.settlementLots === false) return;
		const usedRare = new Set();
		const budget = { left: 4000 };
		const tight = town.city || town.kind === "military";
		const maxRare = town.kind === "military" ? 2 : town.city ? 5 : 2;
		for (const st of town.streets) {
			if (st.role === "link") continue;
			const clear = Math.ceil(st.half + st.edge);
			for (const sideSign of [-1, 1]) {
				let t = clear + 3 + rand() * 6;
				while (t < st.length - 8 && budget.left-- > 0) {
					const here = polyAt(st.pts, t);
					const nx = -here.tz * sideSign;
					const nz = here.tx * sideSign;
					const front = Math.abs(nx) >= Math.abs(nz) ? (nx > 0 ? "w" : "e") : (nz > 0 ? "n" : "s");
					const { spec, rare } = this.pickSpec(town, rand, usedRare, usedRare.size < maxRare);
					const r = resolveSpec(spec);
					const steps = (FRONTS.indexOf(front) - FRONTS.indexOf(r.front) + 4) % 4;
					const fx = steps % 2 ? r.size[2] : r.size[0];
					const fz = steps % 2 ? r.size[0] : r.size[2];
					const along = Math.abs(here.tx) * fx + Math.abs(here.tz) * fz;
					const depth = Math.abs(nx) * fx + Math.abs(nz) * fz;
					const mid = polyAt(st.pts, Math.min(st.length, t + along / 2));
					const mnx = -mid.tz * sideSign;
					const mnz = mid.tx * sideSign;
					const fo = clear + (tight ? 0 : 2 + Math.floor(rand() * 4));
					const ccx = mid.x + mnx * (fo + depth / 2);
					const ccz = mid.z + mnz * (fo + depth / 2);
					/** @type {Lot} */
					const lot = { id: r.id, name: spec.name, rotation: ROTATIONS[steps], yOffset: r.yOffset, margin: tight ? 1 : 2, front, rare, drive: null };
					lot.x1 = Math.round(ccx - fx / 2);
					lot.z1 = Math.round(ccz - fz / 2);
					lot.x2 = lot.x1 + fx - 1;
					lot.z2 = lot.z1 + fz - 1;
					lot.y = Math.round(this.roadHeight(town, mid.x, mid.z));
					if (!tight && fo > clear) lot.drive = this.driveToStreet(lot, st);
					if (this.lotOk(town, lot)) {
						lot.key = `${town.key}_${town.lots.length}`;
						town.lots.push(lot);
						if (rare) usedRare.add(spec.name.replace(/r$/, ""));
						t += along + (tight ? 1 + Math.floor(rand() * 3) : 4 + Math.floor(rand() * 8));
					} else {
						t += 4;
					}
				}
			}
		}
	}

	driveToStreet(lot, st) {
		const step = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[lot.front];
		const mx = (lot.x1 + lot.x2) >> 1;
		const mz = (lot.z1 + lot.z2) >> 1;
		const sx = lot.front === "w" ? lot.x1 - 1 : lot.front === "e" ? lot.x2 + 1 : mx;
		const sz = lot.front === "n" ? lot.z1 - 1 : lot.front === "s" ? lot.z2 + 1 : mz;
		const segs = [];
		for (let i = 1; i < st.pts.length; i++) {
			const [ax, az] = st.pts[i - 1];
			const [bx, bz] = st.pts[i];
			segs.push({ ax, az, bx, bz, len: Math.hypot(bx - ax, bz - az) });
		}
		let len = 0;
		for (; len < 24; len++) {
			const x = sx + step[0] * len;
			const z = sz + step[1] * len;
			if (segs.some(sg => segmentDistance(x, z, sg) < st.half + st.edge)) break;
		}
		if (len === 0 || len === 24) return null;
		const ex = sx + step[0] * (len - 1);
		const ez = sz + step[1] * (len - 1);
		return { x1: Math.min(sx, ex), x2: Math.max(sx, ex), z1: Math.min(sz, ez), z2: Math.max(sz, ez), y: lot.y };
	}

	/**
	 * Whether a rectangle is clear of standing water, swept rather than sampled at
	 * the corners so a channel cutting across the middle is caught.
	 */
	wet(x, z) {
		const b = this.base(x, z);
		return b.shore > 0;
	}

	rectDry(r, pad) {
		for (let x = r.x1 - pad; x <= r.x2 + pad; x += 3) {
			for (let z = r.z1 - pad; z <= r.z2 + pad; z += 3) {
				if (this.wet(x, z)) return false;
			}
			if (this.wet(x, r.z2 + pad)) return false;
		}
		for (let z = r.z1 - pad; z <= r.z2 + pad; z += 3) {
			if (this.wet(r.x2 + pad, z)) return false;
		}
		return true;
	}

	lotOk(town, lot) {
		if (Math.hypot((lot.x1 + lot.x2) / 2 - town.cx, (lot.z1 + lot.z2) / 2 - town.cz) > town.radius * 1.1) return false;
		const m = lot.margin + 2;

		for (const [x, z] of [[lot.x1 - m, lot.z1 - m], [lot.x2 + m, lot.z1 - m], [lot.x1 - m, lot.z2 + m], [lot.x2 + m, lot.z2 + m]]) {
			if (this.base(x, z).land < 0.97) return false;
		}

		if (!this.rectDry(lot, m)) return false;
		
		for (const o of town.lots) {
			if (rectsOverlap(lot, o, Math.max(lot.margin, o.margin) + 2)) return false;
			if (lot.drive && rectsOverlap(lot.drive, o, o.margin)) return false;
			if (o.drive && rectsOverlap(lot, o.drive, lot.margin)) return false;
		}
		
		for (const s of town.segments) {
			if (lot.x1 > s.maxX || lot.x2 < s.minX || lot.z1 > s.maxZ || lot.z2 < s.minZ) continue;
			if (this.segmentRectDistance(s, lot) < s.half + s.edge + 2.0) return false;
		}
		
		const mainRoad = this.nearestRoadPoint((lot.x1 + lot.x2) / 2, (lot.z1 + lot.z2) / 2, 20);
		if (mainRoad && mainRoad.d < mainRoad.road.half + mainRoad.road.edge + 3) {
			return false;
		}

		return this.rectRoadFree(lot, lot.margin + 2, town);
	}

	propOk(town, rect, avoidRoad) {
		if (avoidRoad && !this.rectRoadFree(rect, 0, town)) return false;
		if (town.lots.some(l => rectsOverlap(rect, l, 1) || (l.drive && rectsOverlap(rect, l.drive, 1)))) return false;
		if (town.props.some(p => rectsOverlap(rect, p, 1))) return false;
		return true;
	}

	addProp(town, spec, cx, cz, sx, sz, rotation, avoidRoad = true) {
		if (this.cfg.decorations?.structures?.settlementLots === false) return;
		const x1 = Math.round(cx - sx / 2);
		const z1 = Math.round(cz - sz / 2);
		const rect = { x1, z1, x2: x1 + sx - 1, z2: z1 + sz - 1 };
		if (!this.propOk(town, rect, avoidRoad)) return;
		const r = resolveSpec(spec);
		town.props.push({ ...rect, key: `${town.key}_p${town.props.length}`, id: r.id, rotation, yOffset: r.yOffset });
	}

	placeProps(town, rand) {
		if (this.cfg.decorations?.structures?.settlementLots === false) return;
		const P = StructurePools;
		const inTown = (x, z) => Math.hypot(x - town.cx, z - town.cz) < town.radius + 30;
		for (const st of town.streets) {
			const edgeOff = Math.ceil(st.half + st.edge) - 1;
			let flip = 1;
			for (let t = 10; t < st.length - 6; t += 2) {
				const a = polyAt(st.pts, t);
				const nx = -a.tz;
				const nz = a.tx;
				const off = o => [a.x + nx * o, a.z + nz * o];
				const alongX = Math.abs(a.tx) >= Math.abs(a.tz);
				if (st.style === "city" && t % 22 === 0) {
					flip = -flip;
					const [x, z] = off(flip * edgeOff);
					if (inTown(x, z)) this.addProp(town, pickFrom(P.streetLight, rand), x, z, 3, 3, "None");
				}
				if (st.style === "city" && t % 34 === 18 && rand() < 0.35) {
					const [x, z] = off(-flip * (Math.ceil(st.half) + 1));
					if (inTown(x, z)) this.addProp(town, pickFrom(P.bench, rand), x, z, alongX ? 2 : 3, alongX ? 3 : 2, alongX ? "None" : "Rotate90");
				}
				if (st.style !== "city" && (st.role === "main" || st.role === "link") && t % 26 === 0) {
					const [x, z] = off(Math.ceil(st.half + st.edge) + 1);
					if (st.role === "link" || inTown(x, z)) this.addProp(town, pickFrom(P.pole, rand), x, z, 1, 1, "None");
				}
				if (st.style !== "dirt" && t % 16 === 8 && rand() < 0.22) {
					const [x, z] = off((rand() < 0.5 ? -1 : 1) * Math.max(1, Math.floor(st.half / 2)));
					this.addProp(town, pickFrom(P.car, rand), x, z, alongX ? 6 : 3, alongX ? 3 : 6, alongX ? "None" : "Rotate90", false);
				}
			}
		}
	}

	/**
	 * Whether the water under this road is a real crossing rather than a ditch. Sampled
	 * along the road, since that is the direction the span has to cover: a one-block
	 * culvert gets no deck, parapet or piers.
	 */
	/**
	 * Whether the road really crosses this water rather than stopping at it. Walks the
	 * road both ways to the far side of the channel and checks the carriageway carries
	 * on there; a lane that dead-ends at the water gets no deck, parapet or pier.
	 *
	 * @returns {number} width of the water along the road, or 0 if it is not a crossing
	 */
	crossingSpan(seg, x, z) {
		const limit = this.cfg.bridgeReach;
		const dx = seg.bx - seg.ax;
		const dz = seg.bz - seg.az;
		const len = Math.hypot(dx, dz) || 1;
		const tx = dx / len;
		const tz = dz / len;
		let run = 1;
		for (const dir of [1, -1]) {
			let k = 1;
			for (; k <= limit; k++) {
				if (this.base(x + tx * k * dir, z + tz * k * dir).waterY <= -9000) break;
				run++;
			}
			if (k > limit) return 0;
			const bx = x + tx * k * dir;
			const bz = z + tz * k * dir;
			const nr = this.roadAt(bx, bz);
			if (nr.d > nr.half + nr.edge) return 0;
		}
		return run;
	}

	column(x, z) {
		const { seaLevel: sea, regionCell } = this.cfg;
		const seed = this.seed;
		const { coastDist, land, inland, cliff, low, bankY, pond, river, shore, waterY } = this.base(x, z);
		// Everything up to the surface pass works on the uncarved land. The channel is
		// cut back in at the end, and only where nothing was built: levelling a town on
		// the carved height would fill its stream in instead of letting it run through.
		const cut = bankY - low;
		let h = bankY + this.detail.fbm(x * 0.012, z * 0.012, 3) * (2 + inland * 4) * land * (shore === 2 ? 0 : 1);
		const towns = this.townsForCell(Math.floor(x / regionCell), Math.floor(z / regionCell));

		let town = null;
		let townDist = Infinity;
		for (const t of towns) {
			if (t.radius <= 0) continue;
			const d = Math.hypot(x - t.cx, z - t.cz);
			if (d < t.radius + 80 && (!town || d / t.radius < townDist / town.radius)) {
				town = t;
				townDist = d;
			}
		}
		// A road crossing water rides the bank height across, so the crossing reads as a
		// causeway instead of the lane diving into the channel.
		let target = bankY;
		if (town) {
			const f = 1 - smooth(town.radius * 0.8, town.radius + 60, townDist);
			target = lerp(bankY, town.baseY, f);
			h = lerp(h, target + (h - bankY) * 0.15, f);
			const pad = town.pad;
			if (pad && x >= pad.x1 - 6 && x <= pad.x2 + 6 && z >= pad.z1 - 6 && z <= pad.z2 + 6) {
				target = town.baseY;
				h = town.baseY;
			}
		}

		let best = null;
		let bestRel = Infinity;
		let bestD = 0;
		const consider = s => {
			if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) return;
			const d = segmentDistance(x, z, s);
			if (d - s.half < bestRel) {
				bestRel = d - s.half;
				bestD = d;
				best = s;
			}
		};
		if (this.cfg.decorations?.features?.roads !== false) {
			for (const t of towns) {
				for (const s of t.segments) consider(s);
			}
		}
		if (this.cfg.decorations?.features?.roads !== false && land > 0.97 && bankY > sea + 2) {
			for (const s of this.roadsForCell(Math.floor(x / regionCell), Math.floor(z / regionCell))) consider(s);
		}

		const hOpen = h;
		let roadSurface = null;
		let roadClass = null;
		if (best && bestRel < best.edge + 5) {
			h = bestRel < best.edge + 0.5 ? target : lerp(h, target, 1 - smooth(best.edge + 0.5, best.edge + 5, bestRel));
			if (bestRel < 0) {
				roadClass = best.cls;
				if (best.style === "dirt") roadSurface = hash2(x, z, seed + 9) < 0.9 ? "dirt_road" : null;
				else if (best.line && bestD > best.half - 1.4) roadSurface = "line";
				else if (best.line && bestD < 0.9 && Math.floor((x + z) / 4) % 2 === 0) roadSurface = "line";
				else roadSurface = "asphalt";
			}
			else if (bestRel < best.edge) roadSurface = best.style === "city" ? (bestRel < 1 ? "curb" : "sidewalk") : "shoulder";
		}

		// A road meeting a channel is carried over it on a deck, so the water keeps
		// running underneath instead of being dammed by the embankment. Village streets
		// bridge their stream the same way; only a base's walled slab is exempt.
		let bridge = null;
		// The deck follows the road's shape, not its surface: a dirt lane has gaps in
		// its surface blocks, and reading those would break the span into fragments.
		const onCarriageway = best !== null && bestRel < best.edge;
		const span = onCarriageway && waterY > -9000 && !onMilitaryPad(town, x, z)
			? this.crossingSpan(best, x, z)
			: 0;
		if (this.cfg.decorations?.features?.roads !== false && span >= this.cfg.bridgeMinSpan) {
			const deck = Math.round(h);
			let ground = Math.round(hOpen - cut);
			if (waterY > -9000) ground = Math.min(ground, waterY - 1);
			// The abutments carry on past the water, so the deck runs bank to bank
			// instead of stopping wherever the channel happens to hold water.
			const clear = (waterY > -9000 ? waterY : ground) + this.cfg.bridgeClearance;
			if (deck >= clear) {
				// Only a proper span is dressed with a parapet and piers. Where a lane
				// just clips the edge of the water the deck is left plain, so the
				// crossing never reads as a scatter of loose stone.
				const parapet = bestRel > -1.2 && span >= this.cfg.bridgeRailSpan;
				const P = this.cfg.bridgePier;
				bridge = {
					y: deck,
					surface: roadSurface ?? (best.style === "dirt" ? "dirt_road" : "asphalt"),
					rail: parapet,
					// Piers stand under the parapet at a fixed spacing. Testing both axes
					// catches the span whichever way it runs, without needing to know how
					// far along the crossing this column sits.
					pier: parapet && (((x % P) + P) % P === 0 || ((z % P) + P) % P === 0)
				};
				h = ground;
				roadSurface = null;
			}
		}

		let lot = null;
		let yard = false;
		let drive = false;
		let field = null;
		for (const t of towns) {
			for (const l of t.lots) {
				const m = l.margin;
				if (x < l.x1 - m || x > l.x2 + m || z < l.z1 - m || z > l.z2 + m) continue;
				h = l.y;
				if (x >= l.x1 && x <= l.x2 && z >= l.z1 && z <= l.z2) lot = l;
				else yard = true;
				break;
			}
			for (const l of t.lots) {
				const d = l.drive;
				if (d && x >= d.x1 && x <= d.x2 && z >= d.z1 && z <= d.z2) {
					h = d.y;
					drive = true;
					break;
				}
			}
		}

		let fieldRing = null;
		let ringOut = 0;
		for (const t of towns) {
			if (!t.fields) continue;
			for (const f of t.fields) {
				if (x < f.x1 - FIELD_BLEND || x > f.x2 + FIELD_BLEND || z < f.z1 - FIELD_BLEND || z > f.z2 + FIELD_BLEND) continue;
				const out = Math.max(f.x1 - x, x - f.x2, f.z1 - z, z - f.z2, 0);
				if (out === 0) {
					field = f;
					break;
				}
				if (!fieldRing || out < ringOut) {
					fieldRing = f;
					ringOut = out;
				}
			}
			if (field) break;
		}
		// Outside the rect the ground eases up to the field over a few blocks, so a field
		// on slightly uneven land reads as a bank rather than a hole cut into the hill.
		if (field) h = field.y;
		else if (fieldRing && !roadSurface && !drive && !lot && !yard) h = lerp(fieldRing.y, h, ringOut / (FIELD_BLEND + 1));

		const onPad = !!(town && town.pad && x >= town.pad.x1 - 6 && x <= town.pad.x2 + 6 && z >= town.pad.z1 - 6 && z <= town.pad.z2 + 6);
		const airportRunway = !!(town && town.airport && town.runway && x >= town.runway.x1 && x <= town.runway.x2 && z >= town.runway.z1 && z <= town.runway.z2);
		const built = roadSurface !== null || drive || lot || yard || field !== null || onPad || airportRunway;
		// Cut the channel back in wherever nothing was built, so a stream still runs
		// through a village instead of being levelled away with the rest of the ground.
		// A bridge column already sits on the carved bed, so it is left alone.
		if (!built && !bridge && cut > 0) h -= cut;
		h = Math.round(h);
		// Hold the banks above the pool and keep the bed below it. Without this the
		// surface noise alone is enough to open a gap and drain the whole channel.
		// Bed below the water, rim above it. Without this the surface detail alone can
		// notch the rim and let the pond drain across the countryside.
		if ((pond || river) && !bridge) {
			if (!built && waterY > -9000) h = Math.min(h, waterY - 1);
			else if (pond && h <= pond.y) h = pond.y + 1;
		}
		h = Math.max(this.cfg.minimumHeight, Math.min(this.cfg.maximumHeight, h));
		// Sea fills to the shoreline; a pond fills to its own level surface.
		let water = h < sea ? sea : -9999;
		if ((!built || bridge) && waterY > -9000 && h < waterY) water = Math.max(water, waterY);
		if (water > -9000) water = Math.min(this.cfg.maximumHeight, water);
		// สะพานใหญ่ข้ามเกาะ: คนละระบบกับสะพานถนน/ลำธารด้านบน ถ้าคอลัมน์นี้อยู่ในแนวสะพานใหญ่ ให้ทับ bridge เดิม
		if (!bridge && this.cfg.decorations?.features?.roads !== false) {
			const grand = this.grandBridgeColumn(x, z);
			if (grand) bridge = grand;
		}

		const r = hash2(x, z, seed + 7);
		const wooded = this.forestValue(x, z, inland) > 0.12;
		const wood = this.woodAt(x, z, inland, h);
		const customBiome = this.customBiomeAt(x, z, h);
		const biome = customBiome ? this.customBiomeClass(customBiome.name) : this.biomeAt(x, z, inland, h);
		let surface;
		if (h < water) surface = h < water - 5 ? "gravel" : "sand";
		else if (field) surface = ((field.rows ? z - field.z1 : x - field.x1) % 9) === 4 ? "farm_water" : "farmland";
		else if (drive) surface = "path";
		else if (roadSurface) surface = roadSurface;
		else if (airportRunway) {
			const alongX = town.runway.x2 - town.runway.x1 > town.runway.z2 - town.runway.z1;
			const center = alongX ? (town.runway.z1 + town.runway.z2) / 2 : (town.runway.x1 + town.runway.x2) / 2;
			const onCenter = alongX ? Math.abs(z - center) <= 1 : Math.abs(x - center) <= 1;
			const pos = alongX ? x : z;
			surface = onCenter && (((pos % 16) + 16) % 16 < 3) ? "airport_runway_line" : "airport_runway";
		}
		else if (town && town.pad && x >= town.pad.x1 && x <= town.pad.x2 && z >= town.pad.z1 && z <= town.pad.z2) surface = r < 0.22 ? "coarse" : "gravel";
		else if (lot || yard) surface = r < 0.1 ? "coarse" : "grass";
		else if (h <= sea + 2 && coastDist < 160) surface = "sand";
		else if ((pond && h <= pond.y + 2) || (river && h <= river.waterY + 2)) surface = r < 0.45 ? "gravel" : "sand";
		else if (h > sea + this.cfg.rockLine + r * 8) surface = biome === "snow" ? "snow" : (r < 0.5 ? "stone" : "gravel");
		else if (town && townDist < town.radius) surface = r < 0.08 ? "coarse" : "grass";
		else if (biome === "snow") surface = r < 0.2 ? "gravel" : "snow";
		else if (biome === "desert") surface = "sand";
		else if (wooded) surface = wood === "taiga" ? (r < 0.45 ? "podzol" : r < 0.6 ? "coarse" : "grass") : (r < 0.14 ? "coarse" : "grass");
		else surface = "grass";

		return { h, surface, water, pond, river, cliff, bridge, road: drive || roadSurface !== null || bridge !== null, roadClass, town, townDist, lot, yard, field, coastDist, inland, land, wood, wooded, biome, customBiome };
	}
}
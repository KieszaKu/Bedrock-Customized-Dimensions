import { Dimension, Player, system, world } from "@minecraft/server";
import { InfectedConfig } from "./InfectedConfig.js";
import { Terrain } from "./Terrain.js";

const TAG = "dayz_infected";

export class InfectedSpawner {
	/**
	 * @param {Terrain} terrain
	 * @param {Set<string>} done
	 */
	constructor(terrain, done) {
		this.terrain = terrain;
		this.done = done;
		this.cfg = terrain.cfg;
		/** @type {Map<string, { next: number, filled: boolean }>} */
		this.zones = new Map();
	}

	/**
	 * @param {() => Dimension | null} getDim
	 */
	start(getDim) {
		system.runInterval(() => {
			const dim = getDim();
			if (dim) this.tick(dim);
		}, InfectedConfig.interval);
		system.runInterval(() => {
			const dim = getDim();
			if (dim) this.cleanup(dim);
		}, InfectedConfig.cleanupInterval);
	}

	state(key) {
		let st = this.zones.get(key);
		if (!st) {
			st = { next: 0, filled: false };
			this.zones.set(key, st);
		}
		return st;
	}

	/**
	 * @param {Dimension} dim
	 */
	tick(dim) {
		const players = dim.getPlayers();
		if (!players.length) return;
		const time = world.getTimeOfDay();
		const night = time > 13000 && time < 23000;
		const living = dim.getEntities({ tags: [TAG] });
		if (living.length >= InfectedConfig.globalCap) return;

		const sites = this.activeSites(players);
		const tick = system.currentTick;
		let budget = InfectedConfig.maxPerPass;

		for (const site of sites) {
			if (budget <= 0) return;
			const rule = InfectedConfig.zones[site.kind];
			if (!rule) continue;
			const st = this.state(site.key);
			if (tick < st.next) continue;
			const quota = Math.max(1, Math.round(Math.min(rule.max, site.lots.length * rule.perLot) * (night ? InfectedConfig.nightBonus : 1)));
			const reach = site.radius * rule.reach;
			let alive = 0;
			for (const e of living) {
				const l = e.location;
				if (Math.hypot(l.x - site.cx, l.z - site.cz) <= reach) alive++;
			}
			if (alive >= quota) {
				st.filled = true;
				continue;
			}
			if (this.spawnInSite(dim, site, rule, players, night)) {
				budget--;
				st.next = st.filled ? tick + InfectedConfig.respawnDelay : tick;
			} else {
				st.next = tick + InfectedConfig.interval * 4;
			}
		}

		if (budget > 0) this.spawnWild(dim, players, night);
	}

	/**
	 * @param {Player[]} players
	 * @returns {import("./Terrain.js").Town[]}
	 */
	activeSites(players) {
		const R = this.cfg.regionCell;
		const seen = new Set();
		const out = [];
		for (const p of players) {
			const ci = Math.floor(p.location.x / R);
			const cj = Math.floor(p.location.z / R);
			for (let i = -1; i <= 1; i++) {
				for (let j = -1; j <= 1; j++) {
					for (const site of this.terrain.townsForCell(ci + i, cj + j)) {
						if (seen.has(site.key)) continue;
						if (Math.hypot(site.cx - p.location.x, site.cz - p.location.z) > site.radius + InfectedConfig.activeRadius) continue;
						seen.add(site.key);
						out.push(site);
					}
				}
			}
		}
		return out;
	}

	/**
	 * @param {Dimension} dim
	 * @param {import("./Terrain.js").Town} site
	 * @param {import("./InfectedConfig.js").ZoneRule} rule
	 * @param {Player[]} players
	 * @param {boolean} night
	 */
	spawnInSite(dim, site, rule, players, night) {
		const reach = site.radius * rule.reach;
		for (let attempt = 0; attempt < 12; attempt++) {
			let x;
			let z;
			const indoor = site.lots.length > 0 && Math.random() < rule.indoor;
			if (indoor) {
				const lot = site.lots[Math.floor(Math.random() * site.lots.length)];
				x = Math.floor(lot.x1 + 1 + Math.random() * Math.max(1, lot.x2 - lot.x1 - 1));
				z = Math.floor(lot.z1 + 1 + Math.random() * Math.max(1, lot.z2 - lot.z1 - 1));
			} else {
				const a = Math.random() * Math.PI * 2;
				const d = Math.sqrt(Math.random()) * reach;
				x = Math.round(site.cx + Math.cos(a) * d);
				z = Math.round(site.cz + Math.sin(a) * d);
			}
			const loc = this.groundSpot(dim, x, z, players, !indoor);
			if (!loc) continue;
			if (this.spawnOne(dim, site.kind, loc, night)) return true;
		}
		return false;
	}

	/**
	 * @param {Dimension} dim
	 * @param {Player[]} players
	 * @param {boolean} night
	 */
	spawnWild(dim, players, night) {
		const chance = night ? InfectedConfig.wildNightChance : InfectedConfig.wildChance;
		if (Math.random() > chance) return;
		const p = players[Math.floor(Math.random() * players.length)];
		const a = Math.random() * Math.PI * 2;
		const d = InfectedConfig.minDistance + Math.random() * (InfectedConfig.maxDistance - InfectedConfig.minDistance);
		const x = Math.round(p.location.x + Math.cos(a) * d);
		const z = Math.round(p.location.z + Math.sin(a) * d);
		const c = this.terrain.column(x, z);
		if (c.town || c.lot) return;
		const loc = this.groundSpot(dim, x, z, players, true);
		if (loc) this.spawnOne(dim, "wild", loc, night);
	}

	/**
	 * @param {Dimension} dim
	 * @param {string} kind
	 * @param {{ x: number, y: number, z: number }} loc
	 * @param {boolean} night
	 */
	spawnOne(dim, kind, loc, night) {
		const list = InfectedConfig.types[kind] ?? InfectedConfig.types.default;
		if (!list || !list.length) return false;
		let total = 0;
		for (const t of list) total += t.weight;
		let roll = Math.random() * total;
		let pick = list[0];
		for (const t of list) {
			roll -= t.weight;
			if (roll < 0) {
				pick = t;
				break;
			}
		}
		try {
			const entity = dim.spawnEntity(pick.id, loc);
			entity.addTag(TAG);
			if (night) entity.addTag("dayz_night_spawn");
			return true;
		} catch (e) {
			if (!String(e).includes("Unloaded")) console.warn(`[DayZWorld] infected ${pick.id} failed: ${e}`);
			return false;
		}
	}

	/**
	 * @param {Dimension} dim
	 * @param {Player[]} players
	 * @param {boolean} avoidLot
	 */
	groundSpot(dim, x, z, players, avoidLot) {
		if (!this.done.has(`${Math.floor(x / 16)},${Math.floor(z / 16)}`)) return null;
		const c = this.terrain.column(x, z);
		if (c.h < this.cfg.seaLevel + 1) return null;
		if (avoidLot && c.lot) return null;
		for (const p of players) {
			if (Math.hypot(p.location.x - x, p.location.z - z) < InfectedConfig.minDistance) return null;
		}
		try {
			for (let dy = 0; dy <= 6; dy++) {
				const y = c.h + dy;
				const ground = dim.getBlock({ x, y, z });
				const feet = dim.getBlock({ x, y: y + 1, z });
				const head = dim.getBlock({ x, y: y + 2, z });
				if (!ground || !feet || !head) return null;
				if (ground.isAir || ground.isLiquid || !feet.isAir || !head.isAir) continue;
				return { x: x + 0.5, y: y + 1, z: z + 0.5 };
			}
		} catch {
			return null;
		}
		return null;
	}

	/**
	 * @param {Dimension} dim
	 */
	cleanup(dim) {
		const players = dim.getPlayers();
		if (!players.length) return;
		const far = InfectedConfig.despawnDistance;
		for (const e of dim.getEntities({ tags: [TAG] })) {
			const l = e.location;
			let keep = false;
			for (const p of players) {
				if (Math.hypot(p.location.x - l.x, p.location.z - l.z) < far) {
					keep = true;
					break;
				}
			}
			if (!keep) e.remove();
		}
	}
}

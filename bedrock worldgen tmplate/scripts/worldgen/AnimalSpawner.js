import { Dimension, Player, system, world } from "@minecraft/server";
import { AnimalConfig } from "./AnimalConfig.js";
import { Terrain } from "./Terrain.js";

const TAG = "dayz_animal";

export class AnimalSpawner {
	/**
	 * @param {Terrain} terrain
	 * @param {Set<string>} done
	 */
	constructor(terrain, done) {
		this.terrain = terrain;
		this.done = done;
		this.cfg = terrain.cfg;
	}

	/**
	 * @param {() => Dimension | null} getDim
	 */
	start(getDim) {
		system.runInterval(() => {
			const dim = getDim();
			if (dim) this.tick(dim);
		}, AnimalConfig.interval);
		system.runInterval(() => {
			const dim = getDim();
			if (dim) this.cleanup(dim);
		}, AnimalConfig.cleanupInterval);
	}

	/**
	 * @param {Dimension} dim
	 */
	tick(dim) {
		const players = dim.getPlayers();
		if (!players.length) return;
		const time = world.getTimeOfDay();
		const night = time > 13000 && time < 23000;
		for (const p of players) {
			const near = dim.getEntities({ location: p.location, maxDistance: AnimalConfig.capRadius, tags: [TAG] }).length;
			if (near >= AnimalConfig.capPerPlayer) continue;
			for (let i = 0; i < AnimalConfig.attemptsPerPlayer; i++) {
				if (this.trySpawn(dim, p, players, night)) break;
			}
		}
	}

	/**
	 * @param {Dimension} dim
	 * @param {Player} player
	 * @param {Player[]} players
	 * @param {boolean} night
	 * @returns {boolean}
	 */
	trySpawn(dim, player, players, night) {
		const { minDistance, maxDistance } = AnimalConfig;
		const ang = Math.random() * Math.PI * 2;
		const dist = minDistance + Math.random() * (maxDistance - minDistance);
		const x = Math.floor(player.location.x + Math.cos(ang) * dist);
		const z = Math.floor(player.location.z + Math.sin(ang) * dist);
		if (!this.done.has(`${Math.floor(x / 16)},${Math.floor(z / 16)}`)) return false;
		if (players.some(o => Math.hypot(o.location.x - x, o.location.z - z) < minDistance)) return false;
		const biome = this.biomeOf(this.terrain.column(x, z), x, z);
		if (!biome) return false;
		const entry = this.pick(biome, night);
		if (!entry) return false;
		const count = entry.group[0] + Math.floor(Math.random() * (entry.group[1] - entry.group[0] + 1));
		let spawned = 0;
		for (let i = 0; i < count * 3 && spawned < count; i++) {
			const sx = x + (i ? Math.floor(Math.random() * 9) - 4 : 0);
			const sz = z + (i ? Math.floor(Math.random() * 9) - 4 : 0);
			const loc = biome === "ocean" ? this.waterSpot(dim, sx, sz) : this.groundSpot(dim, sx, sz);
			if (!loc) continue;
			try {
				dim.spawnEntity(entry.id, loc).addTag(TAG);
				spawned++;
			} catch (e) {
				if (!String(e).includes("Unloaded")) console.warn(`[DayZWorld] spawn ${entry.id} failed: ${e}`);
				break;
			}
		}
		return spawned > 0;
	}

	biomeOf(c, x, z) {
		const sea = this.cfg.seaLevel;
		if (c.h < sea - 3) return "ocean";
		if (c.h < sea + 1 || c.road || c.lot || c.yard || c.surface === "sand") return null;
		if (c.town) {
			if (c.town.kind === "military") return null;
			if (c.townDist < c.town.radius * 0.7) return null;
			if (c.town.city && c.townDist < c.town.radius + 30) return null;
			if (c.town.kind !== "city" && c.townDist < c.town.radius + 60) return "farm";
		}
		if (c.surface === "stone" || c.surface === "gravel" || c.h > sea + 70) return "mountain";
		if (this.terrain.forestValue(x, z, c.inland) > 0.12) return "forest";
		return "field";
	}

	pick(biome, night) {
		const list = [];
		let total = 0;
		for (const g of AnimalConfig.groups) {
			if (!g.biomes.includes(biome)) continue;
			const w = g.weight * (night ? g.night ?? 1 : g.day ?? 1);
			if (w <= 0) continue;
			list.push([g, w]);
			total += w;
		}
		let r = Math.random() * total;
		for (const [g, w] of list) {
			r -= w;
			if (r < 0) return g;
		}
		return null;
	}

	groundSpot(dim, x, z) {
		const c = this.terrain.column(x, z);
		if (c.h < this.cfg.seaLevel + 1 || c.road || c.lot || c.yard) return null;
		try {
			const ground = dim.getBlock({ x, y: c.h, z });
			const feet = dim.getBlock({ x, y: c.h + 1, z });
			const head = dim.getBlock({ x, y: c.h + 2, z });
			if (!ground || ground.isAir || ground.isLiquid || !feet?.isAir || !head?.isAir) return null;
			return { x: x + 0.5, y: c.h + 1, z: z + 0.5 };
		} catch {
			return null;
		}
	}

	waterSpot(dim, x, z) {
		const sea = this.cfg.seaLevel;
		const c = this.terrain.column(x, z);
		if (c.h > sea - 3) return null;
		const y = c.h + 1 + Math.floor(Math.random() * (sea - c.h - 2));
		try {
			if (dim.getBlock({ x, y, z })?.typeId !== "minecraft:water") return null;
			return { x: x + 0.5, y, z: z + 0.5 };
		} catch {
			return null;
		}
	}

	/**
	 * @param {Dimension} dim
	 */
	cleanup(dim) {
		const players = dim.getPlayers();
		if (!players.length) return;
		const far = AnimalConfig.despawnDistance;
		for (const e of dim.getEntities({ tags: [TAG] })) {
			if (e.nameTag || e.getComponent("minecraft:is_tamed")) continue;
			if (e.getComponent("minecraft:rideable")?.getRiders().length) continue;
			const l = e.location;
			if (players.some(p => Math.hypot(p.location.x - l.x, p.location.z - l.z) < far)) continue;
			e.remove();
		}
	}
}

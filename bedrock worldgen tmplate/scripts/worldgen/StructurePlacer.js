import { Dimension, StructureRotation, world } from "@minecraft/server";
import { Blocks } from "./Blocks.js";
import { hash2 } from "./Noise.js";
import { Terrain } from "./Terrain.js";

/**
 * @typedef {import("./Terrain.js").Lot | import("./Terrain.js").Prop} Placement
 */

export class StructurePlacer {
	/**
	 * @param {Terrain} terrain
	 */
	constructor(terrain) {
		this.terrain = terrain;
		this.cfg = terrain.cfg;
		this.placed = new Set();
		this.pending = new Map();
		this.badIds = new Set();
		this.listeners = [];
	}

	/**
	 * @param {number} cx
	 * @param {number} cz
	 */
	enqueueChunk(cx, cz) {
		const x1 = cx * 16;
		const z1 = cz * 16;
		if (this.cfg.decorations?.structures?.catalog !== false
			&& this.cfg.decorations?.structures?.settlementLots !== false) {
			const S = this.cfg.regionCell;
			const seen = new Set();
			for (const [x, z] of [[x1, z1], [x1 + 15, z1], [x1, z1 + 15], [x1 + 15, z1 + 15]]) {
				for (const town of this.terrain.townsForCell(Math.floor(x / S), Math.floor(z / S))) {
					if (seen.has(town)) continue;
					seen.add(town);
					for (const item of [...town.lots, ...town.props]) {
						if (this.placed.has(item.key) || this.pending.has(item.key)) continue;
						if (item.x2 < x1 || item.x1 > x1 + 15 || item.z2 < z1 || item.z1 > z1 + 15) continue;
						this.pending.set(item.key, item);
					}
				}
			}
		}
		this.enqueueCustomStructures(cx, cz);
	}

	enqueueCustomStructures(cx, cz) {
		const entries = this.cfg.decorations?.structures?.customPlacements;
		if (!Array.isArray(entries) || !entries.length) return;
		const x1 = cx * 16;
		const z1 = cz * 16;
		for (let index = 0; index < entries.length; index++) {
			const entry = entries[index];
			if (!entry || typeof entry.id !== "string") continue;
			const spacing = Math.max(32, Math.min(1024, Math.trunc(entry.spacing || 128)));
			const seed = this.terrain.seed + 50021 + index * 2029;
			for (let gx = Math.floor(x1 / spacing) - 1; gx <= Math.floor((x1 + 15) / spacing) + 1; gx++) {
				for (let gz = Math.floor(z1 / spacing) - 1; gz <= Math.floor((z1 + 15) / spacing) + 1; gz++) {
					const x = gx * spacing + Math.floor(hash2(gx, gz, seed + 1) * spacing);
					const z = gz * spacing + Math.floor(hash2(gx, gz, seed + 2) * spacing);
					if (x < x1 || x > x1 + 15 || z < z1 || z > z1 + 15) continue;
					const key = `custom:${index}:${gx}:${gz}`;
					if (this.placed.has(key) || this.pending.has(key)) continue;
					this.pending.set(key, {
						key,
						id: entry.id,
						x1: x,
						z1: z,
						x2: x,
						z2: z,
						yOffset: 0,
						rotation: "None",
						customBiome: typeof entry.biome === "string" ? entry.biome : "*",
						custom: true
					});
				}
			}
		}
	}

	/**
	 * @param {Placement} item
	 * @param {Set<string>} done
	 */
	footprintReady(item, done) {
		for (let cx = Math.floor(item.x1 / 16); cx <= Math.floor(item.x2 / 16); cx++) {
			for (let cz = Math.floor(item.z1 / 16); cz <= Math.floor(item.z2 / 16); cz++) {
				if (!done.has(`${cx},${cz}`)) return false;
			}
		}
		return true;
	}

	/**
	 * @param {Dimension} dim
	 * @param {Set<string>} done
	 * @param {number} budget
	 */
	pump(dim, done, budget) {
		for (const [key, item] of [...this.pending]) {
			if (budget <= 0) return;
			if (!this.footprintReady(item, done)) continue;
			this.pending.delete(key);
			if (this.place(dim, item)) budget--;
		}
	}

	/**
	 * @param {Dimension} dim
	 * @param {Placement} item
	 * @returns {boolean}
	 */
	place(dim, item) {
		if (!item.custom && (this.cfg.decorations?.structures?.catalog === false
			|| this.cfg.decorations?.structures?.settlementLots === false)) return false;
		if (item.custom && item.customBiome !== "*") {
			const column = this.terrain.column(item.x1, item.z1);
			if (column.customBiome?.name !== item.customBiome) {
				this.placed.add(item.key);
				return false;
			}
		}
		const marker = { x: item.x1, y: this.cfg.bottomY + 1, z: item.z1 };
		try {
			if (dim.getBlock(marker)?.typeId === "minecraft:bedrock") {
				this.placed.add(item.key);
				return false;
			}
			if (this.badIds.has(item.id)) return false;
			const isLot = "margin" in item;
			const ground = isLot ? item.y : this.terrain.column((item.x1 + item.x2) >> 1, (item.z1 + item.z2) >> 1).h;
			const location = { x: item.x1, y: ground + 1 + item.yOffset, z: item.z1 };
			world.structureManager.place(item.id, dim, location, { rotation: StructureRotation[item.rotation] });
			dim.getBlock(marker)?.setPermutation(Blocks.get("minecraft:bedrock"));
			this.placed.add(item.key);
			if (isLot) {
				for (const fn of this.listeners) {
					try {
						fn({ dimension: dim, lot: item });
					} catch (e) {
						console.warn(`[DayZWorld] lot listener error: ${e}`);
					}
				}
			}
			return true;
		} catch (e) {
			if (String(e).includes("Unloaded")) {
				this.pending.set(item.key, item);
				return false;
			}
			this.badIds.add(item.id);
			console.warn(`[DayZWorld] cannot place ${item.id}: ${e}`);
			return false;
		}
	}
}

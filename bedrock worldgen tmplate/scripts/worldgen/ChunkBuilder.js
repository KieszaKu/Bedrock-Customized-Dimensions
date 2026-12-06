import { Dimension } from "@minecraft/server";
import { Blocks } from "./Blocks.js";
import { ChunkWriter } from "./ChunkWriter.js";
import { FloraConfig } from "./FloraConfig.js";
import { biomeNoise, caveCarvesAt, hash2 } from "./Noise.js";
import { Terrain } from "./Terrain.js";

export class ChunkBuilder {
	/**
	 * @param {Terrain} terrain
	 */
	constructor(terrain) {
		this.terrain = terrain;
		this.cfg = terrain.cfg;
	}

	/**
	 * Flora of the active world type (WorldTypes applies it to cfg.flora at startup);
	 * falls back to the base defaults if no world type has been applied.
	 */
	get floraCfg() {
		return this.cfg.flora ?? FloraConfig;
	}

	/**
	 * @param {Dimension} dim
	 * @returns {"unloaded" | "generated" | "empty"}
	 */
	state(dim, cx, cz) {
		try {
			const block = dim.getBlock({ x: cx * 16, y: this.cfg.bottomY, z: cz * 16 });
			if (!block) return "unloaded";
			return block.typeId === "minecraft:bedrock" ? "generated" : "empty";
		} catch {
			return "unloaded";
		}
	}

	/**
	 * @param {Dimension} dim
	 */
	*build(dim, cx, cz) {
		const { bottomY, seaLevel, shellDepth } = this.cfg;
		const seed = this.terrain.seed;
		const x0 = cx * 16;
		const z0 = cz * 16;
		const w = new ChunkWriter(dim, x0, z0);
		const cache = new Map();
		const col = (x, z) => {
			const k = (x + 1048576) * 2097152 + (z + 1048576);
			let c = cache.get(k);
			if (!c) {
				c = this.terrain.column(x, z);
				cache.set(k, c);
			}
			return c;
		};
		let minH = Infinity;
		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) minH = Math.min(minH, col(x0 + i, z0 + k).h);
			yield;
		}

		const stone = Blocks.get("minecraft:stone");
		let water = Blocks.get("minecraft:water");
		const configuredBlocks = Array.isArray(this.cfg.blockLayers) ? this.cfg.blockLayers : [];
		const hasTag = (entry, tag) => {
			const tags = Array.isArray(entry.tags) ? entry.tags : [entry.tag];
			return tags.includes(tag) || (tag === "coast" && tags.includes("island_coast"));
		};
		const terrainLayers = configuredBlocks
			.map((entry, index) => typeof entry === "string"
				? { id: entry, tag: "terrain", layer: index }
				: entry)
			.filter(entry => entry && hasTag(entry, "terrain") && typeof entry.id === "string")
			.sort((a, b) => a.layer - b.layer);
		const noiseMaterials = configuredBlocks
			.map((entry, index) => {
				if (!entry || typeof entry === "string" || !hasTag(entry, "noise") || typeof entry.id !== "string") return null;
				const source = entry.noise && typeof entry.noise === "object" ? entry.noise : {};
				const noiseType = ["value", "simplex", "perlin", "cellular"].includes(source.type) ? source.type : "perlin";
				const noiseScale = Math.max(0.003, Math.min(0.04, Number.isFinite(source.scale) ? source.scale : 0.012));
				const noiseOctaves = Math.max(1, Math.min(8, Math.trunc(source.octaves || 4)));
				const noisePersistence = Math.max(0.2, Math.min(0.8, Number.isFinite(source.persistence) ? source.persistence : 0.5));
				const priority = Math.max(-1000, Math.min(1000, Math.trunc(Number.isFinite(source.priority) ? source.priority : 0)));
				const materialSeed = entry.id.split("").reduce(
					(value, character) => Math.imul(value ^ character.charCodeAt(0), 16777619),
					seed | 0
				);
				return {
					priority,
					seed: materialSeed,
					settings: { noiseType, noiseScale, noiseOctaves, noisePersistence },
					block: Blocks.get(entry.id, undefined, "minecraft:stone")
				};
			})
			.filter(Boolean);
		const materialRegionScale = 5 / Math.max(1, Number.isFinite(this.cfg.mapSize) ? this.cfg.mapSize : 3072);
		const noiseMaterialAt = (x, z) => {
			let winner = null;
			let priority = -Infinity;
			for (const material of noiseMaterials) {
				if (material.priority <= priority) continue;
				if (biomeNoise(material.seed, x * materialRegionScale, z * materialRegionScale, material.settings) < 0.5) continue;
				winner = material;
				priority = material.priority;
			}
			return winner;
		};
		const layerBlocks = new Map();
		for (const entry of terrainLayers) {
			const layer = entry.layer;
			if (!Number.isInteger(layer) || layer < 0 || layer > 64) {
				throw new RangeError(`Terrain layer number must be from 0 to 64; got ${entry.layer}.`);
			}
			if (layerBlocks.has(layer)) throw new Error(`Duplicate terrain layer number ${layer}.`);
			layerBlocks.set(layer, Blocks.get(entry.id, undefined, "minecraft:stone"));
		}
		const highestLayer = terrainLayers.length ? Math.max(...layerBlocks.keys()) : -1;
		const layerThickness = Math.max(1, Math.trunc(this.cfg.layerThickness || 8));
		const layerAt = y => Math.floor((y - bottomY - 1) / layerThickness);
		const paletteBlockAt = layer => layerBlocks.get(layer)
			?? (layer > highestLayer ? layerBlocks.get(highestLayer) : stone);
		const fillPaletteRange = (x, z, fromY, toY) => {
			let y = fromY;
			while (layerBlocks.size && y <= toY) {
				const index = layerAt(y);
				const bandEnd = index > highestLayer ? toY : bottomY + (index + 1) * layerThickness;
				const end = Math.min(toY, bandEnd);
				w.run(x, y, end, z, paletteBlockAt(index));
				y = end + 1;
			}
		};
		const storedBiomeSurfaces = new Map();
		const customFlora = [];
		let coastEdgeBlock = null;
		let coastUnderwaterBlock = null;
		let hasCustomWaterBlock = false;
		for (const entry of configuredBlocks) {
			if (!entry || typeof entry === "string" || typeof entry.id !== "string") continue;
			if (hasTag(entry, "coast")) {
				const legacyCoast = (Array.isArray(entry.tags) ? entry.tags : [entry.tag]).includes("island_coast");
				const modes = entry.coastModes || { water: false, edge: true, underwater: true };
				if (modes.water && !hasCustomWaterBlock) {
					water = Blocks.get(entry.id, undefined, "minecraft:water");
					hasCustomWaterBlock = true;
				}
				if ((modes.edge || legacyCoast) && !coastEdgeBlock) {
					coastEdgeBlock = Blocks.get(entry.id, undefined, "minecraft:stone");
				}
				if ((modes.underwater || legacyCoast) && !coastUnderwaterBlock) {
					coastUnderwaterBlock = Blocks.get(entry.id, undefined, "minecraft:stone");
				}
			}
			if (hasTag(entry, "stored_biome") && typeof entry.biome === "string" && entry.biome) {
				if (storedBiomeSurfaces.has(entry.biome)) throw new Error(`Duplicate stored surface block for biome "${entry.biome}".`);
				storedBiomeSurfaces.set(entry.biome, Blocks.get(entry.id, undefined, "minecraft:stone"));
			}
			if (hasTag(entry, "flora")) {
				customFlora.push({
					biome: typeof entry.biome === "string" ? entry.biome : "*",
					permutation: Blocks.get(entry.id, undefined, "minecraft:air")
				});
			}
		}
		const hollow = shellDepth > 0;
		const stoneTop = minH - 4;
		const slabTop = hollow ? Math.min(stoneTop, minH - shellDepth - 1) : stoneTop;
		if (!hollow) {
			if (layerBlocks.size) {
				for (let y = bottomY + 1; y <= slabTop;) {
					const index = layerAt(y);
					const end = Math.min(slabTop, index > highestLayer ? slabTop : bottomY + (index + 1) * layerThickness);
					w.volume(x0, y, z0, x0 + 15, end, z0 + 15, paletteBlockAt(index));
					y = end + 1;
				}
			} else {
				for (let y = bottomY + 1; y <= slabTop; y += 64) w.volume(x0, y, z0, x0 + 15, Math.min(y + 63, slabTop), z0 + 15, stone);
			}
			yield;
		}

		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const c = col(x, z);
				const deep = hollow ? Math.max(bottomY + 1, c.h - shellDepth) : slabTop + 1;
				if (layerBlocks.size) {
					fillPaletteRange(x, z, Math.max(bottomY + 1, deep), c.h);
				} else {
					w.run(x, Math.max(bottomY + 1, deep), c.h - 4, z, stone);
				}
			}
			yield;
		}

		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const c = col(x, z);
				const specialSurface = c.road || c.lot || c.yard || c.field
					|| c.surface === "path" || c.surface === "farmland" || c.surface === "farm_water"
					|| c.surface === "airport_runway" || c.surface === "airport_runway_line";
				if (!layerBlocks.size || specialSurface) {
					const { top, sub } = Blocks.surface(c.surface, x, z, seed, c.roadClass, c.biome);
					w.run(x, Math.max(bottomY + 1, c.h - 3), c.h - 1, z, sub);
					w.set(x, c.h, z, top);
				}
				if (!specialSurface && c.h >= c.water) {
					const noiseMaterial = noiseMaterialAt(x, z);
					if (noiseMaterial) w.set(x, c.h, z, noiseMaterial.block);
				}
				const biomeSurface = c.customBiome && storedBiomeSurfaces.get(c.customBiome.name);
				if (biomeSurface && !specialSurface && c.h >= c.water) w.set(x, c.h, z, biomeSurface);
				if (c.h < c.water && coastUnderwaterBlock) {
					w.set(x, c.h, z, coastUnderwaterBlock);
				} else if (coastEdgeBlock && this.cfg.islandMode && c.coastDist >= -60 && c.coastDist <= 60) {
					w.set(x, c.h, z, coastEdgeBlock);
				}
				if (this.cfg.fillWater !== false && c.h < c.water) w.fill(x, c.h + 1, z, x, c.water, z, water);
			}
			yield;
		}

		if (this.cfg.cavesEnabled !== false) yield* this.carveCaves(w, x0, z0, col, water);

		if (this.cfg.decorations?.features?.roads !== false) yield* this.bridges(w, x0, z0, col);
		if (this.cfg.decorations?.features?.flora !== false) {
			yield* this.flora(w, x0, z0, col);
			yield* this.customFlora(w, x0, z0, col, customFlora);
			yield* this.trees(w, x0, z0, col);
		}
		if (this.cfg.decorations?.features?.customFlora === true) {
			yield* this.customFloraFeatures(w, x0, z0, col, this.cfg.decorations.customFlora || []);
		}
		if (this.cfg.decorations?.features?.customTrees === true) {
			yield* this.customTrees(w, x0, z0, col, this.cfg.decorations.customTrees || []);
		}
		w.flush();
		yield;
		w.volume(x0, bottomY, z0, x0 + 15, bottomY, z0 + 15, Blocks.get("minecraft:bedrock"));
	}

	*carveCaves(w, x0, z0, col, water) {
		const cfg = this.cfg;
		const seed = this.terrain.seed;
		const air = Blocks.get("minecraft:air");
		const maxDepth = Math.max(12, Math.min(96, Math.trunc(cfg.caveMaxDepth || 48)));
		const startOffset = Math.max(-32, Math.min(96, Math.trunc(cfg.caveStartOffset || 0)));
		const hasSpecialRegions = cfg.caveMountainsEnabled || cfg.caveCliffsEnabled || cfg.caveShoreRidgesEnabled;
		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const c = col(x, z);
				const protectedSurface = c.road || c.lot || c.yard || c.field
					|| c.surface === "path" || c.surface === "farmland" || c.surface === "farm_water"
					|| c.surface === "airport_runway" || c.surface === "airport_runway_line";
				if (protectedSurface) continue;
				if (hasSpecialRegions) {
					const inMountain = cfg.caveMountainsEnabled && c.h >= (cfg.mountainBaseY ?? 80);
					const inCliff = cfg.caveCliffsEnabled && cfg.randomCliffsEnabled && c.cliff;
					const atShoreRidge = cfg.caveShoreRidgesEnabled && cfg.shoreRidgesEnabled && c.coastDist >= -16 && c.coastDist <= 64;
					if (!inMountain && !inCliff && !atShoreRidge) continue;
				}
				const topY = Math.max(cfg.bottomY + 2, Math.min(cfg.maximumHeight - 1, c.h - 4 - startOffset));
				const bottom = Math.max(cfg.bottomY + 2, topY - maxDepth);
				for (let y = bottom; y <= topY; y++) {
					if (!caveCarvesAt(seed, x, y, z, cfg)) continue;
					w.set(x, y, z, cfg.fillWater !== false && y < c.water ? water : air);
				}
			}
			yield;
		}
	}

	/**
	 * Road decks over water. The ground below was left carved and flooded, so the deck,
	 * its parapet and the piers holding it up are written above the river.
	 */
	*bridges(w, x0, z0, col) {
		const c = this.cfg;
		const seed = this.terrain.seed;
		const deckId = c.bridgeDeck;
		const railBlock = Blocks.get(c.bridgeRail, undefined, "minecraft:cobblestone");
		const pierBlock = Blocks.get(c.bridgePierBlock, undefined, "minecraft:stone");
		const rubbleBlock = Blocks.get("minecraft:cobblestone");
		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const b = col(x, z).bridge;
				if (!b) continue;
				const deck = b.deckOverride
					? Blocks.get(b.deckOverride, undefined, "minecraft:stone")
					: b.surface === "asphalt" || b.surface === "line"
						? Blocks.surface(b.surface, x, z, seed).top
						: Blocks.get(deckId, undefined, "minecraft:stone");
				// Written with fill, not run: runs are flushed before the queued water, so
				// anything below the waterline has to go through the queue to survive.
				w.fill(x, b.y, z, x, b.y, z, deck);
				w.fill(x, b.y - 1, z, x, b.y - 1, z, pierBlock);
				if (b.rail) w.fill(x, b.y + 1, z, x, b.y + 1, z, railBlock);
				if (b.pier) {
					const bed = col(x, z).h;
					if (b.y - 2 >= bed + 1) w.fill(x, bed + 1, z, x, b.y - 2, z, pierBlock);
				}
				if (b.stumpPier) {
					// เสาสะพานพัง: โผล่จากพื้นทะเลขึ้นมาแค่บางส่วน ไม่ถึงพื้นสะพาน
					const bed = col(x, z).h;
					const top = Math.min(b.stumpHeight, b.y - 3);
					if (top >= bed + 1) w.fill(x, bed + 1, z, x, top, z, rubbleBlock);
				}
			}
			yield;
		}
	}

	*flora(w, x0, z0, col) {
		const F = this.floraCfg;
		const sea = this.cfg.seaLevel;
		const seed = this.terrain.seed;
		const litterScale = this.cfg.litter;
		const air = Blocks.get("minecraft:air");
		const grass = Blocks.get("minecraft:short_grass", undefined, "minecraft:tallgrass");
		const fern = Blocks.get("minecraft:fern", undefined, "minecraft:tallgrass");
		const tallLo = Blocks.get("minecraft:tall_grass", { upper_block_bit: false }, "minecraft:air");
		const tallHi = Blocks.get("minecraft:tall_grass", { upper_block_bit: true }, "minecraft:air");
		const fernLo = Blocks.get("minecraft:large_fern", { upper_block_bit: false }, "minecraft:air");
		const fernHi = Blocks.get("minecraft:large_fern", { upper_block_bit: true }, "minecraft:air");
		const seagrass = Blocks.get("minecraft:seagrass", undefined, "minecraft:water");
		const pebbles = Blocks.get(F.rocks.id, undefined, "minecraft:air");
		const papers = Blocks.get(F.trash.papers, undefined, "minecraft:air");
		const junk = Blocks.get(F.trash.junk, undefined, "minecraft:air");
		// null when the world type gives this area no flowers at all
		const flower = (list, x, z) => (list && list.length ? Blocks.get(this.flowerFor(list, x, z), undefined, "minecraft:poppy") : null);

		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const c = col(x, z);
				const y = c.h + 1;
				const r = hash2(x, z, seed + 301);
				const r2 = hash2(x, z, seed + 302);

				if (this.cfg.fillWater !== false && c.h < c.water) {
					if (c.h < c.water - 1 && r < F.seagrass) w.set(x, y, z, seagrass);
					continue;
				}
				if (c.lot) continue;

				if (c.field) {
					if (c.surface === "farmland" && r > F.cropGaps) w.set(x, y, z, this.crop(c.field, r2));
					continue;
				}

				if (c.road) {
					if (!c.town || papers === air) continue;
					const paved = c.surface === "sidewalk" || c.surface === "curb";
					const chance = (paved ? F.trash.sidewalkChance : F.trash.roadChance) * litterScale;
					if (r < chance) w.set(x, y, z, r2 < F.trash.junkShare ? junk : papers);
					continue;
				}

				if (this.rock(w, x, y, z, c, r, pebbles)) continue;
				if (c.surface !== "grass" && c.surface !== "podzol" && c.surface !== "coarse") continue;

				if (c.yard || (c.town && c.townDist < c.town.radius)) {
					if (c.town && c.town.city) continue;
					const bloom = r < F.town.flowerChance ? flower(F.flowers.field, x, z) : null;
					if (bloom) w.set(x, y, z, bloom);
					else if (r2 < F.town.grass) w.set(x, y, z, grass);
					continue;
				}

				if (c.wooded) {
					const f = c.wood === "taiga" ? F.taiga : F.forest;
					const list = c.wood === "taiga" ? F.flowers.taiga : F.flowers.forest;
					if (r < f.largeFern) {
						w.set(x, y, z, fernLo);
						w.set(x, y + 1, z, fernHi);
					} else if (r < f.largeFern + f.fern) {
						w.set(x, y, z, fern);
					} else if (r < f.largeFern + f.fern + f.grass) {
						w.set(x, y, z, grass);
					} else if (r2 < f.flowerChance) {
						const bloom = flower(list, x, z);
						if (bloom) w.set(x, y, z, bloom);
					}
					continue;
				}

				const f = F.field;
				const patch = this.terrain.detail.noise(x * F.patchScale + 400, z * F.patchScale - 400);
				const bloom = patch > f.flowerPatch && r < f.flowerChance ? flower(F.flowers.field, x, z) : null;
				if (bloom) {
					w.set(x, y, z, bloom);
				} else if (r2 < f.tallGrass) {
					w.set(x, y, z, tallLo);
					w.set(x, y + 1, z, tallHi);
				} else if (r2 < f.tallGrass + f.grass) {
					w.set(x, y, z, grass);
				}
			}
			yield;
		}
	}

	*customFlora(w, x0, z0, col, entries) {
		if (!entries.length) return;
		const seed = this.terrain.seed;
		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const c = col(x, z);
				if (c.h < c.water || c.h >= this.cfg.maximumHeight || c.road || c.lot || c.field) continue;
				const eligible = entries.filter(entry =>
					entry.biome === "*" || entry.biome === c.customBiome?.name
				);
				if (!eligible.length) continue;
				const chance = hash2(x, z, seed + 17389);
				if (chance >= 0.12) continue;
				const pick = Math.min(
					eligible.length - 1,
					Math.floor(hash2(x, z, seed + 17411) * eligible.length)
				);
				w.set(x, c.h + 1, z, eligible[pick].permutation);
			}
			yield;
		}
	}

	*customFloraFeatures(w, x0, z0, col, entries) {
		if (!entries.length) return;
		const seed = this.terrain.seed;
		for (let index = 0; index < entries.length; index++) {
			const entry = entries[index];
			if (!entry || typeof entry.block !== "string") continue;
			const spacing = Math.max(1, Math.min(128, Math.trunc(entry.spread || 12)));
			const featureSeed = seed + 18001 + index * 1013;
			if (entry.mode === "ores") {
				yield* this.customOreFeatures(w, x0, z0, col, entry, spacing, featureSeed);
				continue;
			}
			const block = Blocks.get(entry.block, undefined, "minecraft:air");
			for (let i = 0; i < 16; i++) {
				for (let k = 0; k < 16; k++) {
					const x = x0 + i;
					const z = z0 + k;
					const c = col(x, z);
					if (c.h < c.water || c.h >= this.cfg.maximumHeight || c.road || c.lot || c.field) continue;
					const roll = hash2(x, z, featureSeed);
					if (entry.mode === "grouped") {
						const patch = this.terrain.detail.noise(x / spacing + index * 37, z / spacing - index * 53);
						if (patch < 0.18 || roll > 0.22) continue;
					} else if (roll >= 1 / spacing) {
						continue;
					}
					w.set(x, c.h + 1, z, block);
				}
				yield;
			}
		}
	}

	*customOreFeatures(w, x0, z0, col, entry, spacing, featureSeed) {
		const amount = Math.max(1, Math.min(64, Math.trunc(entry.amount || 8)));
		const shape = ["splotch", "bubbled", "randomGrouped"].includes(entry.oreShape) ? entry.oreShape : "splotch";
		const block = Blocks.get(entry.block, undefined, "minecraft:stone");
		const directions = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

		for (let i = 0; i < 16; i++) {
			for (let k = 0; k < 16; k++) {
				const x = x0 + i;
				const z = z0 + k;
				const column = col(x, z);
				if (column.h < column.water || column.h >= this.cfg.maximumHeight || column.road || column.lot || column.field) continue;
				if (hash2(x, z, featureSeed) >= 1 / (spacing * spacing)) continue;

				const minimumY = this.cfg.bottomY + 4;
				const maximumY = Math.min(column.h - 4, this.cfg.maximumHeight - 2);
				if (maximumY < minimumY) continue;
				const centerY = minimumY + Math.floor(hash2(x, z, featureSeed + 17) * (maximumY - minimumY + 1));
				const radius = Math.max(1, Math.ceil(Math.cbrt(amount)));
				const angle = hash2(x, z, featureSeed + 29) * Math.PI * 2;
				const offsets = [];
				const used = new Set();
				let previous = [0, 0, 0];
				const addOffset = (dx, dy, dz) => {
					const key = `${dx},${dy},${dz}`;
					if (used.has(key)) return false;
					used.add(key);
					offsets.push([dx, dy, dz]);
					previous = [dx, dy, dz];
					return true;
				};
				const random = (attempt, salt) => hash2(x + attempt * 19, z - attempt * 31, featureSeed + salt);

				for (let attempt = 0; attempt < amount * 20 && offsets.length < amount; attempt++) {
					const first = random(attempt, 43);
					const second = random(attempt, 79);
					const third = random(attempt, 113);
					let dx;
					let dy;
					let dz;
					if (shape === "bubbled") {
						dx = Math.floor(first * (radius * 2 + 1)) - radius;
						dy = Math.floor(second * (radius * 2 + 1)) - radius;
						dz = Math.floor(third * (radius * 2 + 1)) - radius;
						if (dx * dx + dy * dy + dz * dz > radius * radius + 1) continue;
					} else if (shape === "splotch") {
						const along = (offsets.length / Math.max(1, amount - 1) - 0.5) * Math.max(2, Math.ceil(amount / 4));
						const jitter = (first - 0.5) * 2;
						dx = Math.round(Math.cos(angle) * along - Math.sin(angle) * jitter);
						dz = Math.round(Math.sin(angle) * along + Math.cos(angle) * jitter);
						dy = Math.round((second - 0.5) * 2);
					} else {
						const direction = directions[Math.floor(first * directions.length)];
						dx = previous[0] + direction[0];
						dy = previous[1] + direction[1];
						dz = previous[2] + direction[2];
					}
					addOffset(dx, dy, dz);
				}

				for (let attempt = 0; offsets.length < amount && attempt < amount * 40; attempt++) {
					const direction = directions[Math.floor(random(attempt, 197) * directions.length)];
					addOffset(previous[0] + direction[0], previous[1] + direction[1], previous[2] + direction[2]);
				}

				for (const [dx, dy, dz] of offsets) {
					const px = x + dx;
					const py = centerY + dy;
					const pz = z + dz;
					if (px < x0 || px >= x0 + 16 || pz < z0 || pz >= z0 + 16) continue;
					const target = col(px, pz);
					if (py <= this.cfg.bottomY || py >= target.h - 1 || target.road || target.lot || target.field) continue;
					if (this.cfg.cavesEnabled !== false && caveCarvesAt(seed, px, py, pz, this.cfg)) continue;
					w.set(px, py, pz, block);
				}
			}
			yield;
		}
	}

	crop(field, roll) {
		const list = this.floraCfg.crops;
		const spec = list[field.crop % list.length];
		const age = roll < 0.22 ? Math.floor(roll / 0.22 * spec.max) : spec.max;
		return Blocks.get(spec.id, { [spec.state]: age }, "minecraft:air");
	}

	rock(w, x, y, z, c, r, pebbles) {
		const R = this.floraCfg.rocks;
		const barren = c.surface === "stone" || c.surface === "gravel";
		if (!barren && c.surface !== "grass" && c.surface !== "coarse" && c.surface !== "podzol") return false;
		const seed = this.terrain.seed;
		const cell = R.clusterCell;
		if (hash2(Math.floor(x / cell), Math.floor(z / cell), seed + 306) > 0.45) return false;
		if (!barren && this.terrain.screeValue(x, z) < R.screeMin) return false;
		if (r > (barren ? R.barrenChance : R.chance)) return false;
		w.set(x, y, z, pebbles);
		return true;
	}

	flowerFor(list, x, z) {
		const seed = this.terrain.seed;
		const cell = this.floraCfg.patchCell;
		const base = hash2(Math.floor(x / cell), Math.floor(z / cell), seed + 303);
		const mix = hash2(x, z, seed + 304) < 0.2 ? hash2(x, z, seed + 305) : base;
		return list[Math.floor(mix * list.length)];
	}

	/**
	 * Picks one entry from a weighted list of [name, weight] (a bare name counts as weight 1).
	 * `kind` is a 0..1 roll; `t` is where the roll fell inside the chosen entry's own
	 * share (0..1), which the caller reuses to vary the tree's height.
	 *
	 * @returns {{ name: string, t: number } | null}
	 */
	pickSpecies(list, kind) {
		if (!list || !list.length) return null;
		const nameOf = e => (Array.isArray(e) ? e[0] : e);
		const weightOf = e => (Array.isArray(e) ? e[1] : 1);
		let total = 0;
		for (const e of list) total += Math.max(0, weightOf(e));
		if (total <= 0) return null;
		let pos = kind * total;
		let last = null;
		for (const e of list) {
			const weight = weightOf(e);
			if (weight <= 0) continue;
			last = e;
			if (pos < weight) return { name: nameOf(e), t: pos / weight };
			pos -= weight;
		}
		return { name: nameOf(last), t: 0.999 };
	}

	/**
	 * A tree only grows where there is soil to hold it: the ground under the trunk must be
	 * one of the allowed surfaces, the ground around it must be mostly soil and not a cliff,
	 * and it must sit below the tree line. Rock, gravel, scree and bare summits fail this,
	 * as does a slope steep enough to leave a wide trunk hanging over air.
	 */
	canGrow(spec, px, pz, c, col) {
		const S = this.floraCfg.trees.support;
		const soil = spec.soil ?? S.soil;
		if (c.h - this.cfg.seaLevel > this.cfg.rockLine - S.treeLineMargin) return false;
		const maxSlope = spec.maxSlope ?? S.maxSlope;
		const big = spec.shape === "bigSpruce";

		// The whole trunk footprint needs soil at (nearly) the same height.
		for (let dx = 0; dx <= (big ? 1 : 0); dx++) {
			for (let dz = 0; dz <= (big ? 1 : 0); dz++) {
				const n = col(px + dx, pz + dz);
				if (!soil.includes(n.surface) || n.road || n.lot || n.yard || n.h < n.water + 1) return false;
				if (Math.abs(n.h - c.h) > 1) return false;
			}
		}

		// Then the ground around it: not too steep, not mostly bare.
		const r = S.radius;
		const span = big ? 1 : 0;
		let bare = 0;
		for (const dx of [-r, 0, r + span]) {
			for (const dz of [-r, 0, r + span]) {
				if (dx === 0 && dz === 0) continue;
				const n = col(px + dx, pz + dz);
				if (Math.abs(n.h - c.h) > maxSlope) return false;
				if (!soil.includes(n.surface) && ++bare > S.maxBare) return false;
			}
		}
		return true;
	}

	*trees(w, x0, z0, col) {
		const { seaLevel, treeGrid: G } = this.cfg;
		const seed = this.terrain.seed;
		const T = this.floraCfg.trees;
		for (let gx = Math.floor((x0 - 4) / G); gx <= Math.floor((x0 + 19) / G); gx++) {
			for (let gz = Math.floor((z0 - 4) / G); gz <= Math.floor((z0 + 19) / G); gz++) {
				const px = gx * G + Math.floor(hash2(gx, gz, seed + 201) * G);
				const pz = gz * G + Math.floor(hash2(gx, gz, seed + 202) * G);
				if (px < x0 - 4 || px > x0 + 19 || pz < z0 - 4 || pz > z0 + 19) continue;
				const c = col(px, pz);
				if (c.h < c.water + 1 || c.h < seaLevel + 1 || c.road || c.lot || c.yard) continue;
				if (c.town && c.townDist < c.town.radius + 10) continue;
				const f = this.terrain.forestValue(px, pz, c.inland);
				const chance = f > 0.12 ? 0.75 : f > 0.02 ? 0.12 : 0.012;
				if (hash2(gx, gz, seed + 203) > chance) continue;
				if (col(px + 3, pz).road || col(px - 3, pz).road || col(px, pz + 3).road || col(px, pz - 3).road) continue;

				// Which trees this world grows here: the biome's own group if it has one, else by climate.
				const pick = this.pickSpecies(T.groups[c.biome] ?? T.groups[c.wood], hash2(gx, gz, seed + 204));
				const spec = pick && T.species[pick.name];
				if (!spec || !this.canGrow(spec, px, pz, c, col)) continue;

				const height = spec.min + Math.floor(pick.t * (spec.max - spec.min + 1));
				this.grow(w, spec, px, c.h, pz, height, col);
				yield;
			}
		}
	}

	grow(w, spec, x, y, z, height, col) {
		if (spec.shape === "round") this.round(w, x, y, z, height, spec);
		else if (spec.shape === "spruce") this.spruce(w, x, y, z, height, spec);
		else if (spec.shape === "bigSpruce") this.bigSpruce(w, x, y, z, height, spec, col);
	}

	leavesOf(spec) {
		return Blocks.get(spec.leaves, { persistent_bit: true }, "minecraft:oak_leaves");
	}

	logOf(spec) {
		return Blocks.get(spec.log, undefined, "minecraft:oak_log");
	}

	round(w, x, y, z, height, spec) {
		const leaves = this.leavesOf(spec);
		const top = y + height;
		for (let ly = top - (spec.crown ?? 2); ly <= top + 1; ly++) {
			const r = ly >= top ? 1 : 2;
			for (let dx = -r; dx <= r; dx++) {
				const m = Math.abs(dx) === r ? r - 1 : r;
				w.fill(x + dx, ly, z - m, x + dx, ly, z + m, leaves);
			}
		}
		w.fill(x, y + 1, z, x, top, z, this.logOf(spec));
	}

	spruce(w, x, y, z, height, spec) {
		const leaves = this.leavesOf(spec);
		const top = y + height;
		for (let ly = y + 3; ly <= top + 1; ly++) {
			let r = Math.round(((top + 1 - ly) / (height - 2)) * 3.2);
			if ((top - ly) % 2 === 1 && r > 1) r--;
			for (let dx = -r; dx <= r; dx++) {
				const m = Math.floor(Math.sqrt(r * r + 1 - dx * dx));
				w.fill(x + dx, ly, z - m, x + dx, ly, z + m, leaves);
			}
		}
		w.fill(x, top + 1, z, x, top + 2, z, leaves);
		w.fill(x, y + 1, z, x, top, z, this.logOf(spec));
	}

	/** 2x2 trunk. Every trunk column and podzol patch follows its own ground, so nothing hangs over a drop. */
	bigSpruce(w, x, y, z, height, spec, col) {
		const leaves = this.leavesOf(spec);
		const log = this.logOf(spec);
		const podzol = Blocks.get("minecraft:podzol");
		const soil = spec.soil ?? this.floraCfg.trees.support.soil;
		const top = y + height;
		for (let dx = -2; dx <= 3; dx++) {
			for (let dz = -2; dz <= 3; dz++) {
				if (dx * dx + dz * dz > 7) continue;
				const n = col(x + dx, z + dz);
				if (soil.includes(n.surface) && !n.road && !n.lot && !n.yard && n.h >= n.water) w.set(x + dx, n.h, z + dz, podzol);
			}
		}
		for (let ly = y + 5; ly <= top + 1; ly++) {
			const t = (top + 1 - ly) / Math.max(1, height - 4);
			let r = Math.round(t * 4.2);
			if ((top - ly) % 3 === 1 && r > 1) r--;
			for (let dx = -r; dx <= r + 1; dx++) {
				const m = Math.floor(Math.sqrt(Math.max(0, r * r + 1 - (dx > 0 ? dx - 1 : dx) ** 2)));
				w.fill(x + dx, ly, z - m, x + dx, ly, z + m + 1, leaves);
			}
		}
		w.fill(x, top + 2, z, x + 1, top + 2, z + 1, leaves);
		for (let dx = 0; dx <= 1; dx++) {
			for (let dz = 0; dz <= 1; dz++) w.fill(x + dx, col(x + dx, z + dz).h + 1, z + dz, x + dx, top, z + dz, log);
		}
	}

	*customTrees(w, x0, z0, col, entries) {
		if (!entries.length) return;
		const seed = this.terrain.seed;
		for (let index = 0; index < entries.length; index++) {
			const spec = entries[index];
			if (!spec || typeof spec.canopyBlock !== "string" || typeof spec.logBlock !== "string" || typeof spec.trunkBlock !== "string") continue;
			const radius = Math.max(1, Math.min(8, Math.trunc(spec.canopySize || 3)));
			const grid = Math.max(32, radius * 4 + 8);
			const featureSeed = seed + 22003 + index * 2017;
			const canopy = Blocks.get(spec.canopyBlock, undefined, "minecraft:oak_leaves");
			const log = Blocks.get(spec.logBlock, undefined, "minecraft:oak_log");
			const trunk = Blocks.get(spec.trunkBlock, undefined, "minecraft:oak_log");
			const minHeight = Math.max(3, Math.min(64, Math.trunc(spec.minHeight || 6)));
			const maxHeight = Math.max(minHeight, Math.min(64, Math.trunc(spec.maxHeight || 12)));
			const trunkWidth = Math.max(1, Math.min(3, Math.trunc(spec.trunkThickness || 1)));
			const branchWidth = Math.max(1, Math.min(3, Math.trunc(spec.logThickness || 1)));
			const candidates = [];
			for (let gx = Math.floor((x0 - radius) / grid); gx <= Math.floor((x0 + 15 + radius) / grid); gx++) {
				for (let gz = Math.floor((z0 - radius) / grid); gz <= Math.floor((z0 + 15 + radius) / grid); gz++) {
					const x = gx * grid + Math.floor(hash2(gx, gz, featureSeed + 1) * grid);
					const z = gz * grid + Math.floor(hash2(gx, gz, featureSeed + 2) * grid);
					if (x < x0 - radius || x > x0 + 15 + radius || z < z0 - radius || z > z0 + 15 + radius) continue;
					if (hash2(gx, gz, featureSeed + 3) > 0.72) continue;
					const ground = col(x, z);
					if (ground.h < ground.water || ground.road || ground.lot || ground.yard || ground.field) continue;
					const heightCeiling = Math.min(maxHeight, (this.cfg.maximumHeight ?? 319) - ground.h - 1);
					if (heightCeiling < minHeight) continue;
					const height = minHeight + Math.floor(hash2(gx, gz, featureSeed + 4) * (heightCeiling - minHeight + 1));
					candidates.push({ x, z, y: ground.h, height });
				}
			}
			for (const tree of candidates) {
				this.growCustomTree(w, tree.x, tree.y, tree.z, tree.height, {
					canopy, log, trunk, radius, trunkWidth, branchWidth, shape: spec.canopyShape
				});
				yield;
			}
		}
	}

	growCustomTree(w, x, groundY, z, height, spec) {
		const trunkTop = groundY + height;
		const half = Math.floor(spec.trunkWidth / 2);
		for (let dx = 0; dx < spec.trunkWidth; dx++) {
			for (let dz = 0; dz < spec.trunkWidth; dz++) {
				w.set(x + dx - half, groundY + 1, z + dz - half, spec.trunk);
				if (height > 1) w.fill(x + dx - half, groundY + 2, z + dz - half, x + dx - half, trunkTop, z + dz - half, spec.log);
			}
		}

		const branchY = groundY + Math.max(2, Math.floor(height * 0.68));
		const branchStart = Math.max(1, half + 1);
		for (let distance = branchStart; distance <= spec.radius; distance++) {
			for (let thickness = 0; thickness < spec.branchWidth; thickness++) {
				const y = branchY + thickness - Math.floor(spec.branchWidth / 2);
				for (let offset = -Math.floor((spec.branchWidth - 1) / 2); offset <= Math.floor(spec.branchWidth / 2); offset++) {
					w.set(x + distance, y, z + offset, spec.log);
					w.set(x - distance, y, z + offset, spec.log);
					w.set(x + offset, y, z + distance, spec.log);
					w.set(x + offset, y, z - distance, spec.log);
				}
			}
		}

		const canopyBottom = trunkTop - Math.max(2, spec.radius);
		const canopyHeight = Math.max(2, trunkTop - canopyBottom);
		for (let y = canopyBottom; y <= trunkTop + 1; y++) {
			const t = (y - canopyBottom) / canopyHeight;
			let layerRadius;
			if (spec.shape === "cone") layerRadius = Math.max(1, Math.round(spec.radius * (1 - t)));
			else if (spec.shape === "umbrella") layerRadius = Math.max(1, Math.round(spec.radius * (0.55 + 0.45 * (1 - Math.abs(t - 0.55) * 1.8))));
			else layerRadius = Math.max(1, Math.round(spec.radius * Math.sqrt(Math.max(0, 1 - ((t - 0.45) / 0.8) ** 2))));
			for (let dx = -layerRadius; dx <= layerRadius; dx++) {
				for (let dz = -layerRadius; dz <= layerRadius; dz++) {
					if (dx * dx + dz * dz > layerRadius * layerRadius + 1) continue;
					w.set(x + dx, y, z + dz, spec.canopy);
				}
			}
		}
	}
}
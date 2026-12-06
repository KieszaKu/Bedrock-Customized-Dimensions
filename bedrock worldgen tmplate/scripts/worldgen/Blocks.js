import { BlockPermutation } from "@minecraft/server";
import { hash2 } from "./Noise.js";
import { WorldConfig } from "./WorldConfig.js";

export class Blocks {
	static cache = new Map();

	/**
	 * @param {string} id
	 * @param {Record<string, string | number | boolean>} [states]
	 * @param {string} [fallback]
	 * @returns {BlockPermutation}
	 */
	static get(id, states, fallback) {
		const key = states ? id + JSON.stringify(states) : id;
		let perm = Blocks.cache.get(key);
		if (perm) return perm;
		try {
			perm = BlockPermutation.resolve(id, states);
		} catch (error) {
			if (!fallback) throw error;
			console.warn(`[Blocks] Invalid block id "${id}"; using "${fallback}": ${error}`);
			perm = Blocks.get(fallback);
		}
		Blocks.cache.set(key, perm);
		return perm;
	}

	/**
	 * @param {string} surface
	 * @param {number} x
	 * @param {number} z
	 * @param {number} seed
	 * @param {string} [roadClass]
	 * @param {string} [biome]
	 * @returns {{ top: BlockPermutation, sub: BlockPermutation }}
	 */
	static surface(surface, x, z, seed, roadClass, biome) {
		if (surface === "airport_runway") return { top: Blocks.get(WorldConfig.airportRunwayBlock, undefined, "minecraft:gray_concrete"), sub: Blocks.get("minecraft:stone") };
		if (surface === "airport_runway_line") return { top: Blocks.get(WorldConfig.airportRunwayLineBlock, undefined, "minecraft:white_concrete"), sub: Blocks.get("minecraft:stone") };
		const biomeKey = biome && biome !== "temperate" ? `${biome}_${surface}` : null;
		const road = roadClass && (
			(biomeKey && WorldConfig.roadBlocks?.[roadClass]?.[biomeKey])
			?? WorldConfig.roadBlocks?.[roadClass]?.[surface]
		);
		if (road) return { top: Blocks.get(road, undefined, SurfaceBlocks[surface]?.top?.[0]?.[0] ?? "minecraft:stone"), sub: Blocks.get(SurfaceBlocks[surface]?.sub ?? "minecraft:stone", undefined, "minecraft:stone") };
		const def = SurfaceBlocks[surface] ?? SurfaceBlocks.grass;
		const states = SurfaceStates[surface];
		let roll = hash2(x, z, seed + 33) * def.total;
		let id = def.top[0][0];
		for (const [candidate, weight] of def.top) {
			roll -= weight;
			if (roll < 0) {
				id = candidate;
				break;
			}
		}
		return { top: Blocks.get(id, states, "minecraft:stone"), sub: Blocks.get(def.sub, undefined, "minecraft:dirt") };
	}
}

const define = (top, sub) => ({ top, sub, total: top.reduce((s, t) => s + t[1], 0) });

export const SurfaceStates = {
	farmland: { moisturized_amount: 7 }
};

export const SurfaceBlocks = {
	grass: define([["minecraft:grass_block", 1]], "minecraft:dirt"),
	podzol: define([["minecraft:podzol", 1]], "minecraft:dirt"),
	coarse: define([["minecraft:coarse_dirt", 1]], "minecraft:dirt"),
	gravel: define([["minecraft:gravel", 1]], "minecraft:stone"),
	stone: define([["minecraft:stone", 1]], "minecraft:stone"),
	sand: define([["minecraft:sand", 10], ["minecraft:sandstone", 3]], "minecraft:sandstone"),
	snow: define([["minecraft:snow_block", 1]], "minecraft:dirt"),
	asphalt: define([["minecraft:cyan_terracotta", 80], ["minecraft:deepslate", 10], ["minecraft:basalt", 10]], "minecraft:stone"),
	curb: define([["minecraft:cyan_terracotta", 85], ["minecraft:grass_block", 3]], "minecraft:cyan_terracotta"),
	sidewalk: define([["minecraft:smooth_stone", 70], ["minecraft:stone", 10]], "minecraft:stone"),
	shoulder: define([["minecraft:gravel", 30], ["minecraft:coarse_dirt", 40]], "minecraft:dirt"),
	dirt_road: define([["minecraft:coarse_dirt", 55], ["minecraft:gravel", 30], ["minecraft:dirt", 15]], "minecraft:dirt"),
	path: define([["minecraft:coarse_dirt", 70], ["minecraft:gravel", 30]], "minecraft:dirt"),
	airport_runway: define([["minecraft:gray_concrete", 1]], "minecraft:stone"),
	airport_runway_line: define([["minecraft:white_concrete", 1]], "minecraft:stone"),
	farmland: define([["minecraft:farmland", 1]], "minecraft:dirt"),
	farm_water: define([["minecraft:water", 1]], "minecraft:dirt")
};
/**
 * @typedef {{ id: string, biomes: ("field" | "forest" | "farm" | "mountain" | "ocean")[], weight: number, group: [number, number], day?: number, night?: number }} AnimalEntry
 */

export const AnimalConfig = {
	interval: 80,
	cleanupInterval: 400,
	attemptsPerPlayer: 3,
	minDistance: 24,
	maxDistance: 64,
	capRadius: 96,
	capPerPlayer: 16,
	despawnDistance: 160,
	/** @type {AnimalEntry[]} */
	groups: [
		{ id: "minecraft:cow", biomes: ["field"], weight: 10, group: [2, 4] },
		{ id: "minecraft:sheep", biomes: ["field"], weight: 8, group: [2, 4] },
		{ id: "minecraft:horse", biomes: ["field"], weight: 2, group: [1, 3] },
		{ id: "minecraft:rabbit", biomes: ["field", "forest"], weight: 6, group: [1, 3] },
		{ id: "minecraft:chicken", biomes: ["farm"], weight: 10, group: [2, 5] },
		{ id: "minecraft:pig", biomes: ["farm"], weight: 6, group: [1, 3] },
		{ id: "minecraft:cow", biomes: ["farm"], weight: 4, group: [1, 3] },
		{ id: "minecraft:fox", biomes: ["forest"], weight: 4, group: [1, 2], night: 2 },
		{ id: "minecraft:wolf", biomes: ["forest"], weight: 2, group: [2, 4], night: 3 },
		{ id: "minecraft:goat", biomes: ["mountain"], weight: 6, group: [1, 3] },
		{ id: "minecraft:cod", biomes: ["ocean"], weight: 8, group: [3, 6] },
		{ id: "minecraft:salmon", biomes: ["ocean"], weight: 4, group: [2, 4] },
		{ id: "minecraft:squid", biomes: ["ocean"], weight: 3, group: [1, 2] }
	]
};

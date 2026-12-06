/**
 * @typedef {{ id: string, weight: number }} InfectedType
 * @typedef {{ perLot: number, max: number, reach: number, indoor: number }} ZoneRule
 */

export const InfectedConfig = {
	interval: 60,
	cleanupInterval: 300,
	activeRadius: 176,
	minDistance: 26,
	maxDistance: 120,
	maxPerPass: 3,
	globalCap: 70,
	despawnDistance: 220,
	respawnDelay: 1200,
	nightBonus: 1.35,
	wildChance: 0.12,
	wildNightChance: 0.3,

	/** @type {Record<string, InfectedType[]>} */
	types: {
		default: [{ id: "minecraft:zombie", weight: 10 }],
		city: [{ id: "minecraft:zombie", weight: 10 }],
		village: [{ id: "minecraft:zombie", weight: 10 }],
		farm: [{ id: "minecraft:zombie", weight: 10 }],
		military: [{ id: "minecraft:zombie", weight: 10 }],
		wild: [{ id: "minecraft:zombie", weight: 10 }]
	},

	/** @type {Record<string, ZoneRule>} */
	zones: {
		city: { perLot: 0.5, max: 26, reach: 1, indoor: 0.35 },
		village: { perLot: 0.7, max: 12, reach: 1, indoor: 0.3 },
		military: { perLot: 0.45, max: 18, reach: 0.85, indoor: 0.2 },
		farm: { perLot: 1.2, max: 5, reach: 1.2, indoor: 0.25 }
	}
};

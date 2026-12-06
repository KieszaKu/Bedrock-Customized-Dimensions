import { FloraConfig } from "./FloraConfig.js";

/**
 * Named world presets. `WorldConfig.worldType` picks one and its values are merged
 * over WorldConfig at startup, so anything a preset leaves out keeps the base value.
 *
 * `flora` is merged one level deeper, over FloraConfig.js: objects merge key by key, arrays
 * replace the whole list. So a preset only writes what differs, e.g.
 *
 *   flora: {
 *     flowers: { field: ["minecraft:dandelion"] },
 *     trees: { groups: { forest: [["oak", 1]], taiga: [["spruce", 1]] } }
 *   }
 *
 * Tree names come from FloraConfig.trees.species; add a new species there (or right here under
 * flora.trees.species) and refer to it by name.
 *
 * @typedef {Partial<Omit<typeof import("./WorldConfig.js").WorldConfig, "flora">> & { flora?: Record<string, any> }} WorldPreset
 */

export const WorldTypes = {
	dayz: {
		label: "DayZ",
		hillHeight: 26,
		peakHeight: 18,
		inlandLift: 10,
		wallHeight: 34,
		rockLine: 68,
		taigaBias: 0.06,
		forestDensity: 0,
		villageCell: 320,
		villageChance: 0.78,
		cityCell: 1024,
		cityChance: 0.7,
		militaryCell: 1536,
		militaryChance: 0.95,
		militaryAirportChance: 0.28,
		farmCell: 192,
		farmChance: 0.6,
		treeGrid: 7,
		litter: 0.6,
		flora: {
			flowers: {
				field: ["minecraft:dandelion", "minecraft:poppy", "minecraft:cornflower", "minecraft:oxeye_daisy", "minecraft:azure_bluet"],
				forest: ["minecraft:lily_of_the_valley", "minecraft:allium", "minecraft:poppy"],
				taiga: ["minecraft:lily_of_the_valley"]
			},
			trees: {
				groups: {
					forest: [["birch", 0.4], ["oak", 0.6]],
					taiga: [["bigSpruce", 0.22], ["spruce", 0.78]]
				}
			}
		}
	},
	deadzone: {
		label: "DeadZone",
		hillHeight: 22,
		peakHeight: 14,
		inlandLift: 8,
		wallHeight: 30,
		rockLine: 62,
		taigaBias: -0.04,
		forestDensity: 0.04,
		villageCell: 288,
		villageChance: 0.82,
		cityCell: 896,
		cityChance: 0.8,
		militaryCell: 1280,
		militaryChance: 1,
		militaryAirportChance: 0.32,
		farmCell: 176,
		farmChance: 0.68,
		treeGrid: 7,
		litter: 1.4,
		flora: {
			flowers: {
				field: ["minecraft:dandelion", "minecraft:poppy", "minecraft:cornflower", "minecraft:oxeye_daisy", "minecraft:azure_bluet"],
				forest: ["minecraft:lily_of_the_valley", "minecraft:allium", "minecraft:poppy"],
				taiga: ["minecraft:lily_of_the_valley"]
			},
			trees: {
				groups: {
					forest: [["birch", 0.4], ["oak", 0.6]],
					taiga: [["bigSpruce", 0.22], ["spruce", 0.78]]
				}
			}
		}
	},
	highland: {
		label: "Highland",
		hillHeight: 34,
		peakHeight: 30,
		inlandLift: 16,
		wallHeight: 40,
		rockLine: 52,
		taigaBias: 0.3,
		forestDensity: 0.03,
		villageCell: 352,
		villageChance: 0.7,
		cityCell: 1280,
		cityChance: 0.55,
		militaryCell: 1536,
		militaryChance: 0.9,
		militaryAirportChance: 0.22,
		farmCell: 224,
		farmChance: 0.5,
		treeGrid: 7,
		litter: 0.5,
		flora: {
			flowers: {
				field: ["minecraft:dandelion", "minecraft:poppy", "minecraft:cornflower", "minecraft:oxeye_daisy", "minecraft:azure_bluet"],
				forest: ["minecraft:lily_of_the_valley", "minecraft:allium", "minecraft:poppy"],
				taiga: ["minecraft:lily_of_the_valley"]
			},
			trees: {
				groups: {
					forest: [["birch", 0.4], ["oak", 0.6]],
					taiga: [["bigSpruce", 0.22], ["spruce", 0.78]]
				}
			}
		}
	},
	vostrovia: {
		label: "Vostrovia",
		islandMode: true,
		islandThreshold: 0.12,
		islandScale: 240,
		islandInlandScale: 300,
		islandFreq: 0.0008,
		islandDetailFreq: 0.0026,
		islandWarpFreq: 0.0011,
		islandWarpAmount: 240,
		climateBiomes: true,
		snowLine: 0.5,
		desertDryness: 0.28,
		hillHeight: 46,
		peakHeight: 70,
		inlandLift: 14,
		rockLine: 46,
		taigaBias: 0.1,
		forestDensity: 0.02,
		villageCell: 384,
		villageChance: 0.6,
		cityCell: 1280,
		cityChance: 0.45,
		militaryCell: 1792,
		militaryChance: 0.6,
		militaryAirportChance: 0.2,
		farmCell: 256,
		farmChance: 0.35,
		treeGrid: 8,
		litter: 0.5,
		flora: {
			flowers: {
				field: ["minecraft:dandelion", "minecraft:poppy", "minecraft:cornflower", "minecraft:oxeye_daisy", "minecraft:azure_bluet"],
				forest: ["minecraft:lily_of_the_valley", "minecraft:allium", "minecraft:poppy"],
				taiga: ["minecraft:lily_of_the_valley"]
			},
			trees: {
				groups: {
					forest: [["birch", 0.4], ["oak", 0.6]],
					taiga: [["bigSpruce", 0.22], ["spruce", 0.78]]
				}
			}
		},
		bridgeReach: 64,
		grandBridgeCell: 380,
		grandBridgeChance: 0.5,
		grandBridgeMinSpan: 60,
		grandBridgeMaxSpan: 300,
		grandBridgeWidth: 12,
		grandBridgeClearance: 22,
		grandBridgeRampLength: 70,
		grandBridgePierGap: 10,
		grandBridgeBrokenChance: 0.3,
		grandBridgeBrokenWidth: 26
	}
};

const isPlain = v => v !== null && typeof v === "object" && !Array.isArray(v);
const clone = v => JSON.parse(JSON.stringify(v));

/** Merges `patch` into `target` in place: objects key by key, everything else (arrays included) replaced. */
function mergeInto(target, patch) {
	for (const key of Object.keys(patch)) {
		const value = patch[key];
		if (isPlain(value) && isPlain(target[key])) mergeInto(target[key], value);
		else target[key] = clone(value);
	}
	return target;
}

/**
 * @param {typeof import("./WorldConfig.js").WorldConfig} cfg
 * @returns {typeof import("./WorldConfig.js").WorldConfig}
 */
export function applyWorldType(cfg) {
	const preset = WorldTypes[cfg.worldType];
	// FloraConfig itself is never mutated: every world gets its own merged copy.
	cfg.flora = mergeInto(clone(FloraConfig), preset?.flora ?? {});
	if (!preset) return cfg;
	for (const key of Object.keys(preset)) {
		if (key !== "label" && key !== "flora") cfg[key] = preset[key];
	}
	return cfg;
}

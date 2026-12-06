export const FloraConfig = {
	patchScale: 0.045,
	patchCell: 10,
	seagrass: 0.18,
	field: { grass: 0.3, tallGrass: 0.05, flowerPatch: 0.4, flowerChance: 0.35 },
	taiga: { grass: 0.1, fern: 0.17, largeFern: 0.035, flowerChance: 0.008 },
	forest: { grass: 0.2, fern: 0.04, largeFern: 0.008, flowerChance: 0.06 },
	town: { grass: 0.12, flowerChance: 0.02 },
	rocks: {
		id: "mcpe:pebbles",
		screeMin: 0.1,
		clusterCell: 7,
		chance: 0.12,
		barrenChance: 0.3
	},
	trash: {
		papers: "mcpe:papers",
		junk: "mcpe:junk",
		roadChance: 0.03,
		sidewalkChance: 0.06,
		junkShare: 0.4
	},
	
	flowers: {
		field: ["minecraft:dandelion", "minecraft:poppy", "minecraft:cornflower", "minecraft:oxeye_daisy", "minecraft:azure_bluet"],
		forest: ["minecraft:lily_of_the_valley", "minecraft:allium", "minecraft:poppy"],
		taiga: ["minecraft:lily_of_the_valley"]
	},
	
	crops: [
		{ id: "minecraft:wheat", state: "growth", max: 7 },
		{ id: "minecraft:potatoes", state: "growth", max: 7 },
		{ id: "minecraft:carrots", state: "growth", max: 7 },
		{ id: "minecraft:beetroot", state: "growth", max: 7 }
	],
	cropGaps: 0.16,
	 
	trees: {
		species: {
			oak: { shape: "round", log: "minecraft:oak_log", leaves: "minecraft:oak_leaves", min: 5, max: 8, crown: 2 },
			birch: { shape: "round", log: "minecraft:birch_log", leaves: "minecraft:birch_leaves", min: 6, max: 11, crown: 3 },
			spruce: { shape: "spruce", log: "minecraft:spruce_log", leaves: "minecraft:spruce_leaves", min: 8, max: 16 },
			bigSpruce: { shape: "bigSpruce", log: "minecraft:spruce_log", leaves: "minecraft:spruce_leaves", min: 15, max: 23, maxSlope: 1 },
			darkOak: { shape: "round", log: "minecraft:dark_oak_log", leaves: "minecraft:dark_oak_leaves", min: 6, max: 10, crown: 3 },
			acacia: { shape: "round", log: "minecraft:acacia_log", leaves: "minecraft:acacia_leaves", min: 5, max: 8, crown: 2 },
			cherry: { shape: "round", log: "minecraft:cherry_log", leaves: "minecraft:cherry_leaves", min: 5, max: 8, crown: 2 }
		},
		
		groups: {
			forest: [["birch", 0.4], ["oak", 0.6]],
			taiga: [["bigSpruce", 0.22], ["spruce", 0.78]]
		},
		
		support: {
			soil: ["grass", "podzol", "coarse", "snow"],
			radius: 2,
			maxSlope: 3,
			maxBare: 2,
			treeLineMargin: 2
		}
	}
};
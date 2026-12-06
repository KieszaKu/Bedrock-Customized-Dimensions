/**
 * @typedef {{ name: string, size: [number, number, number], front?: "n" | "e" | "s" | "w", yOffset?: number }} StructureSpec
 */

export const StructureSettings = {
	prefix: "mystructure:",
	defaultFront: "s",
	// Folders whose structures were re-saved facing a different way than defaultFront.
	frontByFolder: { "worldgen_city/": "n" },
	defaultYOffset: -1,
	overrides: {}
}; 

/** @type {Record<string, StructureSpec[]>} */
export const StructurePools = {
	villageCommon: [
		{ name: "town/building/house_0", size: [17, 15, 19] },
		{ name: "town/building/house_1", size: [20, 15, 14] },
		{ name: "town/building/house_10", size: [15, 15, 24] },
		{ name: "town/building/house_11", size: [16, 20, 20] },
		{ name: "town/building/house_12", size: [16, 15, 19] },
		{ name: "town/building/house_2", size: [16, 15, 15] },
		{ name: "town/building/house_3", size: [20, 15, 18] },
		{ name: "town/building/house_4", size: [18, 15, 19] },
		{ name: "town/building/house_5", size: [15, 15, 19] },
		{ name: "town/building/house_6", size: [22, 15, 19] },
		{ name: "town/building/house_7", size: [18, 15, 17] },
		{ name: "town/building/house_8", size: [17, 15, 17] },
		{ name: "town/building/house_9", size: [19, 15, 16] }
	],
	villageBarn: [
		{ name: "town/building/barn/barn_1", size: [16, 10, 25] },
		{ name: "town/building/barn/barn_2", size: [18, 10, 12] },
		{ name: "town/building/barn/barn_3", size: [16, 10, 16] }
	],
	villageRare: [
		{ name: "town/building/rare/church_1", size: [18, 25, 26] },
		{ name: "town/building/rare/clinic", size: [22, 15, 20] },
		{ name: "town/building/rare/container_yard", size: [34, 10, 34] },
		{ name: "town/building/rare/garage_yard", size: [22, 10, 26] },
		{ name: "town/building/rare/garage_yardr", size: [22, 15, 26] },
		{ name: "town/building/rare/gas_station", size: [31, 10, 33] },
		{ name: "town/building/rare/house_rare0", size: [24, 20, 17] },
		{ name: "town/building/rare/house_rare1", size: [21, 25, 29] },
		{ name: "town/building/rare/house_rare1r", size: [21, 25, 29] },
		{ name: "town/building/rare/house_rare2", size: [24, 20, 23] },
		{ name: "town/building/rare/house_rare2r", size: [24, 20, 23] },
		{ name: "town/building/rare/house_rare3", size: [24, 20, 17] },
		{ name: "town/building/rare/police_town", size: [21, 20, 20] },
		{ name: "town/building/rare/police_townr", size: [21, 20, 20] },
		{ name: "town/building/rare/radio_tower", size: [20, 25, 16] },
		{ name: "town/building/rare/storage_1", size: [24, 15, 18] },
		{ name: "town/building/rare/storage_1r", size: [24, 15, 18] }
	],
	cityCommon: [
		{ name: "worldgen_city/building_0", size: [18, 15, 15] },
		{ name: "worldgen_city/building_1", size: [14, 15, 18] },
		{ name: "worldgen_city/building_2_1", size: [18, 20, 14] },
		{ name: "worldgen_city/building_2_2", size: [18, 20, 14] },
		{ name: "worldgen_city/building_3", size: [15, 15, 14] },
		{ name: "worldgen_city/building_4", size: [13, 20, 13] },
		{ name: "worldgen_city/building_5", size: [18, 20, 15] },
		{ name: "worldgen_city/building_6", size: [12, 15, 16] },
		{ name: "worldgen_city/building_7", size: [15, 20, 17] },
		{ name: "worldgen_city/building_8", size: [14, 15, 14] },
		{ name: "worldgen_city/building_9", size: [14, 15, 13] },
		{ name: "worldgen_city/construction_0", size: [19, 20, 21] }
	],
	cityRare: [
		{ name: "worldgen_city/apartment_1", size: [22, 20, 17] },
		{ name: "worldgen_city/apartment_1r", size: [22, 20, 17] },
		{ name: "worldgen_city/apartment_2", size: [28, 25, 23] },
		{ name: "worldgen_city/apartment_2r", size: [28, 25, 23] },
		{ name: "worldgen_city/construction_1", size: [29, 20, 25] },
		{ name: "worldgen_city/construction_1r", size: [29, 20, 25] },
		{ name: "worldgen_city/electric_0", size: [28, 10, 19] },
		{ name: "worldgen_city/firefighter_1", size: [35, 20, 19] },
		{ name: "worldgen_city/firefighter_2", size: [35, 20, 19] },
		{ name: "worldgen_city/firefighter_3", size: [35, 20, 19] },
		{ name: "worldgen_city/firefighter_4", size: [35, 20, 19] },
		{ name: "worldgen_city/hospital", size: [43, 25, 26] },
		{ name: "worldgen_city/hospitalr", size: [43, 25, 26] },
		{ name: "worldgen_city/office", size: [43, 20, 23] },
		{ name: "worldgen_city/officer", size: [43, 20, 23] },
		{ name: "worldgen_city/police_city", size: [24, 20, 24] },
		{ name: "worldgen_city/police_cityr", size: [24, 20, 22] },
		{ name: "worldgen_city/rarebuild_1", size: [33, 15, 16] },
		{ name: "worldgen_city/rarebuild_1r", size: [33, 15, 16] },
		{ name: "worldgen_city/supermarket", size: [34, 15, 35] },
		{ name: "worldgen_city/supermarketr", size: [34, 15, 35] }
	],
	airportHangar: {
		plain: { name: "Hangar", size: [44, 15, 28] },
		woodland: { name: "Hangar", size: [44, 15, 28] },
		desert: { name: "Hangar", size: [44, 15, 28] },
		tundra: { name: "Hangar", size: [44, 15, 28] }
	},
	airportHeli: {
		plain: [
			{ name: "heli_plain_d0", size: [29, 10, 14] },
			{ name: "heli_plain_g0", size: [29, 10, 14] },
			{ name: "heli_plain_r0", size: [29, 10, 14] },
			{ name: "heli_plain_s0", size: [29, 10, 14] }
		],
		woodland: [
			{ name: "heli_plain_d0", size: [29, 10, 14] },
			{ name: "heli_plain_g0", size: [29, 10, 14] },
			{ name: "heli_plain_r0", size: [29, 10, 14] },
			{ name: "heli_plain_s0", size: [29, 10, 14] }
		],
		desert: [
			{ name: "heli_desert_d0", size: [29, 10, 14] },
			{ name: "heli_desert_g0", size: [29, 10, 14] },
			{ name: "heli_desert_r0", size: [29, 10, 14] },
			{ name: "heli_desert_s0", size: [29, 10, 14] }
		],
		tundra: [
			{ name: "heli_plain_d0", size: [29, 10, 14] },
			{ name: "heli_plain_g0", size: [29, 10, 14] },
			{ name: "heli_plain_r0", size: [29, 10, 14] },
			{ name: "heli_plain_s0", size: [29, 10, 14] }
		]
	},
	militaryWall: {
		woodland: [{ name: "military_woodland/building/wall_1", size: [17, 9, 12] }, { name: "military_woodland/building/wall_2", size: [17, 9, 12] }],
		desert: [{ name: "military_desert/building/wall_1", size: [17, 15, 12] }, { name: "military_desert/building/wall_2", size: [17, 15, 12] }, { name: "military_desert/building/wall_3", size: [17, 15, 12] }],
		tundra: [{ name: "military_tundra/building/wall_1", size: [17, 15, 12] }, { name: "military_tundra/building/wall_2", size: [17, 15, 12] }, { name: "military_tundra/building/wall_3", size: [17, 15, 12] }]
	},
	militaryTower: {
		woodland: [{ name: "military_woodland/tower", size: [5, 11, 6] }, { name: "military_woodland/tower2", size: [5, 14, 6] }],
		desert: [{ name: "military_tower1", size: [5, 11, 6] }, { name: "military_tower2", size: [5, 14, 6] }],
		tundra: [{ name: "military_tower1", size: [5, 11, 6] }, { name: "military_tower2", size: [5, 14, 6] }]
	},
	militaryBuilding: {
		woodland: [{ name: "military_woodland/building/barrack_large", size: [16, 15, 28] }, { name: "military_woodland/building/barrack_mid", size: [18, 15, 26] }],
		desert: [{ name: "military_desert/building/barrack_large", size: [16, 15, 28] }, { name: "military_desert/building/barrack_mid", size: [18, 15, 26] }],
		tundra: [{ name: "military_tundra/building/barrack_large", size: [16, 15, 28] }, { name: "military_tundra/building/barrack_mid", size: [18, 15, 26] }]
	},
	militaryRare: {
		woodland: [{ name: "military_woodland/building/woodland_hq", size: [25, 25, 28] }, { name: "military_woodland/building/woodland_prison", size: [30, 25, 22] }],
		desert: [{ name: "military_desert/building/desert_prison", size: [30, 25, 22] }],
		tundra: [{ name: "military_tundra/building/tundra_prison", size: [30, 25, 22] }]
	},
	guardrail: [
		{ name: "worldgen_city/guardrail_1", size: [17, 3, 1] },
		{ name: "worldgen_city/guardrail_2", size: [17, 3, 1] }
	],
	streetLight: [
		{ name: "worldgen_city/street_lamp1", size: [1, 11, 3], front: "s" },
		{ name: "worldgen_city/street_lamp2", size: [1, 11, 3], front: "s" },
		{ name: "worldgen_city/street_lamp3", size: [1, 11, 3], front: "s" }
	],
	pole: [
		{ name: "town/pole/pole_1", size: [1, 8, 1] },
		{ name: "town/pole/pole_2", size: [1, 8, 1] },
		{ name: "town/pole/pole_3", size: [1, 8, 1] },
		{ name: "town/pole/pole_4", size: [1, 8, 1] },
		{ name: "town/pole/pole_5", size: [1, 8, 1] }
	],
	car: [
		{ name: "worldgen_city/vehicle_1", size: [3, 3, 5] },
		{ name: "worldgen_city/vehicle_2", size: [3, 3, 5] },
		{ name: "worldgen_city/vehicle_3", size: [3, 3, 5] },
		{ name: "worldgen_city/vehicle_4", size: [3, 3, 5] },
		{ name: "worldgen_city/vehicle_5", size: [3, 3, 5] },
		{ name: "worldgen_city/vehicle_6", size: [3, 3, 5] },
		{ name: "worldgen_city/vehicle_7", size: [3, 3, 5] }
	],
	bench: [
		{ name: "city/bench/bench_1", size: [2, 5, 3] },
		{ name: "city/bench/bench_2", size: [2, 5, 3] },
		{ name: "city/bench/bench_3", size: [2, 5, 3] },
		{ name: "city/bench/bench_4", size: [2, 5, 3] }
	],
	barricade: [
		{ name: "city/barricade/barrier_1", size: [2, 5, 3] },
		{ name: "city/barricade/barrier_2", size: [2, 5, 3] },
		{ name: "city/barricade/barrier_3", size: [2, 5, 3] },
		{ name: "city/barricade/barrier_4", size: [3, 5, 2] },
		{ name: "city/barricade/barrier_5", size: [3, 5, 2] },
		{ name: "city/barricade/sandbag_1", size: [3, 5, 2] },
		{ name: "city/barricade/sandbag_2", size: [3, 5, 2] },
		{ name: "city/barricade/sandbag_3", size: [3, 5, 2] },
		{ name: "city/barricade/tallwall_1", size: [2, 5, 3] },
		{ name: "city/barricade/tallwall_2", size: [2, 5, 3] }
	]
};

/**
 * @param {StructureSpec} spec
 * @returns {{ id: string, front: "n" | "e" | "s" | "w", yOffset: number, size: [number, number, number] }}
 */
export function resolveSpec(spec) {
	const o = StructureSettings.overrides[spec.name] ?? {};
	const folderFront = Object.entries(StructureSettings.frontByFolder).find(([dir]) => spec.name.startsWith(dir))?.[1];
	return {
		id: StructureSettings.prefix + spec.name,
		front: o.front ?? spec.front ?? folderFront ?? StructureSettings.defaultFront,
		yOffset: o.yOffset ?? spec.yOffset ?? StructureSettings.defaultYOffset,
		size: spec.size
	};
}

const FRONTS = ["n", "e", "s", "w"];
const ROTATIONS = ["None", "Rotate90", "Rotate180", "Rotate270"];

/**
 * Rotation needed so the structure's front points to `dir`, plus the footprint it
 * covers after that rotation. Footprint comes from `size`, so keep `size` equal to
 * the real .mcstructure size.
 *
 * @param {StructureSpec} spec
 * @param {"n" | "e" | "s" | "w"} dir
 */
export function orient(spec, dir) {
	const r = resolveSpec(spec);
	const steps = (FRONTS.indexOf(dir) - FRONTS.indexOf(r.front) + 4) % 4;
	return { r, steps, rotation: ROTATIONS[steps], fx: steps % 2 ? r.size[2] : r.size[0], fz: steps % 2 ? r.size[0] : r.size[2] };
}

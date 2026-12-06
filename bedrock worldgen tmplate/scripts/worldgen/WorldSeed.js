import { world } from "@minecraft/server";
import { WorldConfig } from "./WorldConfig.js";

const SEED_PROPERTY = "dayz:seed";

export class WorldSeed {
	/**
	 * @returns {number}
	 */
	static resolve() {
		if (typeof WorldConfig.seedOverride === "number") return WorldConfig.seedOverride | 0;
		const stored = world.getDynamicProperty(SEED_PROPERTY);
		if (typeof stored === "number") return stored | 0;
		let seed;
		try {
			const raw = world.seed;
			if (raw !== undefined && raw !== null && String(raw) !== "") seed = WorldSeed.hash(String(raw));
		} catch {
			seed = undefined;
		}
		if (seed === undefined) seed = Math.floor(Math.random() * 2147483647);
		world.setDynamicProperty(SEED_PROPERTY, seed);
		return seed;
	}

	/**
	 * @param {string} text
	 * @returns {number}
	 */
	static hash(text) {
		let h = 0x811c9dc5;
		for (let i = 0; i < text.length; i++) {
			h ^= text.charCodeAt(i);
			h = Math.imul(h, 0x01000193);
		}
		return h | 0;
	}
}

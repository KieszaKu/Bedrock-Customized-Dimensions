import * as mc from "@minecraft/server";

const QUEUE_LIMIT = 64;
const LIST_MAX = 8192;

export class ChunkWriter {
	/**
	 * @param {mc.Dimension} dim
	 * @param {number} x0
	 * @param {number} z0
	 */
	constructor(dim, x0, z0) {
		this.dim = dim;
		this.minX = x0;
		this.minZ = z0;
		this.maxX = x0 + 15;
		this.maxZ = z0 + 15;
		this.queue = new Map();
		this.runs = new Map();
		this.calls = 0;
	}

	/**
	 * @param {number} ax
	 * @param {number} ay
	 * @param {number} az
	 * @param {number} bx
	 * @param {number} by
	 * @param {number} bz
	 * @param {mc.BlockPermutation} perm
	 */
	fill(ax, ay, az, bx, by, bz, perm) {
		const x1 = Math.max(ax, this.minX);
		const x2 = Math.min(bx, this.maxX);
		const z1 = Math.max(az, this.minZ);
		const z2 = Math.min(bz, this.maxZ);
		if (x1 > x2 || z1 > z2 || ay > by) return;
		if ((x2 - x1 + 1) * (by - ay + 1) * (z2 - z1 + 1) <= QUEUE_LIMIT) {
			for (let x = x1; x <= x2; x++) {
				for (let z = z1; z <= z2; z++) {
					for (let y = ay; y <= by; y++) this.queue.set(this.key(x, y, z), perm);
				}
			}
			return;
		}
		this.flush();
		this.volume(x1, ay, z1, x2, by, z2, perm);
	}

	/**
	 * Vertical run for the terrain pass. Runs are merged into boxes on flush, so this
	 * may only be used for blocks at or below the surface.
	 *
	 * @param {number} x
	 * @param {number} y1
	 * @param {number} y2
	 * @param {number} z
	 * @param {mc.BlockPermutation} perm
	 */
	run(x, y1, y2, z, perm) {
		if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ || y1 > y2) return;
		const key = `${y1}:${y2}`;
		let byPerm = this.runs.get(perm);
		if (!byPerm) {
			byPerm = new Map();
			this.runs.set(perm, byPerm);
		}
		let mask = byPerm.get(key);
		if (!mask) {
			mask = new Uint8Array(256);
			mask.y1 = y1;
			mask.y2 = y2;
			byPerm.set(key, mask);
		}
		mask[(x - this.minX) * 16 + (z - this.minZ)] = 1;
	}

	flushRuns() {
		for (const [perm, byPerm] of this.runs) {
			for (const mask of byPerm.values()) {
				for (let i = 0; i < 16; i++) {
					for (let k = 0; k < 16; k++) {
						if (!mask[i * 16 + k]) continue;
						let wide = 1;
						while (k + wide < 16 && mask[i * 16 + k + wide]) wide++;
						let deep = 1;
						for (; i + deep < 16; deep++) {
							let full = true;
							for (let dz = 0; dz < wide; dz++) {
								if (!mask[(i + deep) * 16 + k + dz]) {
									full = false;
									break;
								}
							}
							if (!full) break;
						}
						for (let dx = 0; dx < deep; dx++) {
							for (let dz = 0; dz < wide; dz++) mask[(i + dx) * 16 + k + dz] = 0;
						}
						this.volume(this.minX + i, mask.y1, this.minZ + k, this.minX + i + deep - 1, mask.y2, this.minZ + k + wide - 1, perm);
						k += wide - 1;
					}
				}
			}
		}
		this.runs.clear();
	}

	/**
	 * @param {mc.BlockPermutation} perm
	 */
	volume(x1, y1, z1, x2, y2, z2, perm) {
		this.dim.fillBlocks(new mc.BlockVolume({ x: x1, y: y1, z: z1 }, { x: x2, y: y2, z: z2 }), perm);
		this.calls++;
	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {mc.BlockPermutation} perm
	 */
	set(x, y, z, perm) {
		if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return;
		this.queue.set(this.key(x, y, z), perm);
	}

	key(x, y, z) {
		return ((y + 256) << 8) | ((z - this.minZ) << 4) | (x - this.minX);
	}

	flush() {
		this.flushRuns();
		if (!this.queue.size) return;
		const groups = new Map();
		for (const [k, perm] of this.queue) {
			let list = groups.get(perm);
			if (!list) {
				list = [];
				groups.set(perm, list);
			}
			list.push({ x: this.minX + (k & 15), y: (k >> 8) - 256, z: this.minZ + ((k >> 4) & 15) });
		}
		this.queue.clear();
		for (const [perm, list] of groups) {
			if (typeof mc.ListBlockVolume === "function") {
				for (let i = 0; i < list.length; i += LIST_MAX) {
					this.dim.fillBlocks(new mc.ListBlockVolume(list.slice(i, i + LIST_MAX)), perm);
					this.calls++;
				}
			} else {
				for (const loc of list) {
					this.dim.getBlock(loc)?.setPermutation(perm);
					this.calls++;
				}
			}
		}
	}
}

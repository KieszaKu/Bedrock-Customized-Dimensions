import { CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus, Dimension, Player, StructureRotation, system, world } from "@minecraft/server";
import { AnimalSpawner } from "./AnimalSpawner.js";
import { Blocks } from "./Blocks.js";
import { ChunkBuilder } from "./ChunkBuilder.js";
import { CrashEvent } from "./CrashEvent.js";
import { InfectedSpawner } from "./InfectedSpawner.js";
import { StructurePools, resolveSpec } from "./StructureCatalog.js";
import { StructurePlacer } from "./StructurePlacer.js";
import { Terrain } from "./Terrain.js";
import { WorldConfig } from "./WorldConfig.js";
import { applyWorldType } from "./WorldTypes.js";
import { WorldSeed } from "./WorldSeed.js";

const FREE_TAG = "dayz_free";
const clampRange = (v, a, b) => (v < a ? a : v > b ? b : v);
const FRONTS = ["n", "e", "s", "w"];
const ROTATIONS = ["None", "Rotate90", "Rotate180", "Rotate270"];

export class DayZWorld {
	/** @type {Terrain | null} */
	static terrain = null;
	/** @type {ChunkBuilder | null} */
	static builder = null;
	/** @type {StructurePlacer | null} */
	static placer = null;
	/** @type {Dimension | null} */
	static dim = null;
	/** @type {AnimalSpawner | null} */
	static animals = null;
	/** @type {InfectedSpawner | null} */
	static infected = null;
	static done = new Set();
	static cooldown = new Map();
	static queue = [];
	static tasks = [];
	static background = [];
	static current = null;
	static lotListeners = [];
	static spawnCount = 0;
	static pending = new Set();
	static scoutCooldown = new Map();
	static scoutAreas = [];

	static init() {
		system.beforeEvents.startup.subscribe(ev => {
			ev.dimensionRegistry.registerCustomDimension(WorldConfig.dimensionId);
			ev.customCommandRegistry.registerCommand(
				{ name: "dayz:spawn", description: "Spawn on the DayZ coast", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
				origin => {
					const player = origin.sourceEntity;
					if (!(player instanceof Player)) return { status: CustomCommandStatus.Failure, message: "Players only" };
					system.run(() => DayZWorld.spawnOnCoast(player).catch(e => console.warn(`[DayZWorld] spawn failed: ${e}`)));
					return { status: CustomCommandStatus.Success };
				}
			);
			ev.customCommandRegistry.registerCommand(
				{
					name: "dayz:find",
					description: "Find structures, towns, villages or farms by name (use 'list' to see names)",
					permissionLevel: CommandPermissionLevel.Any,
					cheatsRequired: false,
					mandatoryParameters: [{ type: CustomCommandParamType.String, name: "query" }]
				},
				(origin, query) => {
					const player = origin.sourceEntity;
					if (!(player instanceof Player)) return { status: CustomCommandStatus.Failure, message: "Players only" };
					system.run(() => DayZWorld.find(player, query));
					return { status: CustomCommandStatus.Success };
				}
			);
			ev.customCommandRegistry.registerCommand(
				{ name: "dayz:locate", description: "Find the nearest town, village or farm", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
				origin => {
					const player = origin.sourceEntity;
					if (!(player instanceof Player)) return { status: CustomCommandStatus.Failure, message: "Players only" };
					system.run(() => DayZWorld.locate(player));
					return { status: CustomCommandStatus.Success };
				}
			);
			ev.customCommandRegistry.registerCommand(
				{
					name: "dayz:preview",
					description: "Place a structure in all 4 rotations with the expected front marked red",
					permissionLevel: CommandPermissionLevel.GameDirectors,
					cheatsRequired: true,
					optionalParameters: [{ type: CustomCommandParamType.String, name: "structure" }]
				},
				(origin, name) => {
					const player = origin.sourceEntity;
					if (!(player instanceof Player)) return { status: CustomCommandStatus.Failure, message: "Players only" };
					system.run(() => DayZWorld.preview(player, name));
					return { status: CustomCommandStatus.Success };
				}
			);
			ev.customCommandRegistry.registerCommand(
				{ name: "dayz:bridge", description: "Teleport to the nearest grand bridge (island mode only)", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
				origin => {
					const player = origin.sourceEntity;
					if (!(player instanceof Player)) return { status: CustomCommandStatus.Failure, message: "Players only" };
					system.run(() => DayZWorld.locateBridge(player));
					return { status: CustomCommandStatus.Success };
				}
			);
		});
		world.afterEvents.itemUse.subscribe(ev => {
			if (!WorldConfig.scoutItems.includes(ev.itemStack?.typeId)) return;
			const player = ev.source;
			if (!(player instanceof Player) || player.dimension.id !== WorldConfig.dimensionId) return;
			system.run(() => DayZWorld.scout(player).catch(e => console.warn(`[DayZWorld] scout failed: ${e}`)));
		});
		world.afterEvents.playerSpawn.subscribe(ev => {
			if (!WorldConfig.forceDimension || !ev.player.isValid) return;
			if (ev.player.dimension.id === WorldConfig.dimensionId) return;
			system.run(() => DayZWorld.sendToWorld(ev.player));
		});
		world.afterEvents.worldLoad.subscribe(() => {
			applyWorldType(WorldConfig);
			const seed = WorldSeed.resolve();
			DayZWorld.terrain = new Terrain(WorldConfig, seed);
			DayZWorld.builder = new ChunkBuilder(DayZWorld.terrain);
			DayZWorld.placer = new StructurePlacer(DayZWorld.terrain);
			DayZWorld.placer.listeners = DayZWorld.lotListeners;
			DayZWorld.animals = new AnimalSpawner(DayZWorld.terrain, DayZWorld.done);
			DayZWorld.animals.start(() => DayZWorld.dim);
			DayZWorld.infected = new InfectedSpawner(DayZWorld.terrain, DayZWorld.done);
			DayZWorld.infected.start(() => DayZWorld.dim);
			CrashEvent.start(() => DayZWorld.dim, () => DayZWorld.terrain, () => DayZWorld.done);
			console.log(`[DayZWorld] seed ${seed}, world type ${WorldConfig.worldType}`);
			DayZWorld.startDriver();
			DayZWorld.background.push(DayZWorld.prewarmSites());
			system.runInterval(() => DayZWorld.leash(), WorldConfig.leashInterval);
			system.runInterval(() => DayZWorld.scan(), WorldConfig.scanInterval);
			system.runInterval(() => {
				if (DayZWorld.dim) DayZWorld.placer.pump(DayZWorld.dim, DayZWorld.done, WorldConfig.placeBudget);
			}, WorldConfig.placeInterval);
		});
	}

	static startDriver() {
		system.runInterval(() => {
			const end = Date.now() + WorldConfig.genBudgetMs;
			while (DayZWorld.tasks.length && Date.now() < end) {
				if (DayZWorld.tasks[0].next().done) DayZWorld.tasks.shift();
			}
			while (DayZWorld.background.length && Date.now() < end) {
				if (DayZWorld.background[0].next().done) DayZWorld.background.shift();
			}
		}, 1);
	}

	static *prewarmSites() {
		const { mapSize, regionCell } = WorldConfig;
		const cells = Math.ceil(mapSize / regionCell);
		for (let i = -1; i <= cells; i++) {
			for (let j = -1; j <= cells; j++) {
				DayZWorld.terrain.townsForCell(i, j);
				yield;
			}
		}
		console.log("[DayZWorld] site layout ready");
	}

	/**
	 * @param {(event: { dimension: Dimension, lot: import("./Terrain.js").Lot }) => void} fn
	 */
	static onLotPlaced(fn) {
		DayZWorld.lotListeners.push(fn);
	}

	static markDone(key, cx, cz) {
		DayZWorld.done.add(key);
		DayZWorld.cooldown.delete(key);
		DayZWorld.placer.enqueueChunk(cx, cz);
	}

	static scan() {
		let dim;
		try {
			dim = world.getDimension(WorldConfig.dimensionId);
		} catch {
			return;
		}
		DayZWorld.dim = dim;
		const players = dim.getPlayers();
		if (!players.length) return;
		const R = WorldConfig.genRadiusChunks;
		const best = new Map();
		for (const p of players) {
			const v = p.getVelocity();
			const aimX = (p.location.x + v.x * 40) / 16;
			const aimZ = (p.location.z + v.z * 40) / 16;
			const pcx = Math.floor(p.location.x / 16);
			const pcz = Math.floor(p.location.z / 16);
			for (let dx = -R; dx <= R; dx++) {
				for (let dz = -R; dz <= R; dz++) {
					if (dx * dx + dz * dz > R * R) continue;
					const cx = pcx + dx;
					const cz = pcz + dz;
					const key = `${cx},${cz}`;
					if (DayZWorld.done.has(key) || key === DayZWorld.current) continue;
					const d = (cx + 0.5 - aimX) ** 2 + (cz + 0.5 - aimZ) ** 2;
					const prev = best.get(key);
					if (!prev || d < prev.d) best.set(key, { cx, cz, d });
				}
			}
		}
		DayZWorld.queue = [...best.values()].sort((a, b) => a.d - b.d);
		DayZWorld.pump();
	}

	static pump() {
		const dim = DayZWorld.dim;
		if (DayZWorld.current || !dim) return;
		const tick = system.currentTick;
		while (DayZWorld.queue.length) {
			const { cx, cz } = DayZWorld.queue.shift();
			const key = `${cx},${cz}`;
			if (DayZWorld.done.has(key)) continue;
			if ((DayZWorld.cooldown.get(key) ?? 0) > tick) continue;
			const state = DayZWorld.builder.state(dim, cx, cz);
			if (state === "unloaded") continue;
			if (state === "generated") {
				DayZWorld.markDone(key, cx, cz);
				continue;
			}
			DayZWorld.current = key;
			DayZWorld.tasks.push(DayZWorld.job(dim, cx, cz, key));
			return;
		}
	}

	static *job(dim, cx, cz, key) {
		try {
			yield* DayZWorld.builder.build(dim, cx, cz);
			DayZWorld.markDone(key, cx, cz);
		} catch (e) {
			DayZWorld.cooldown.set(key, system.currentTick + WorldConfig.retryDelayTicks);
			if (!String(e).includes("Unloaded")) console.warn(`[DayZWorld] chunk ${key} failed: ${e}`);
		}
		DayZWorld.current = null;
		DayZWorld.pump();
	}

	static *buildMany(dim, chunks, resolve) {
		for (const { cx, cz } of chunks) {
			const key = `${cx},${cz}`;
			if (DayZWorld.done.has(key)) continue;
			if (DayZWorld.builder.state(dim, cx, cz) === "generated") {
				DayZWorld.markDone(key, cx, cz);
				continue;
			}
			try {
				yield* DayZWorld.builder.build(dim, cx, cz);
				DayZWorld.markDone(key, cx, cz);
			} catch (e) {
				console.warn(`[DayZWorld] spawn chunk ${key} failed: ${e}`);
			}
		}
		resolve();
	}

	/**
	 * Where a thrown item comes down, flown against the terrain model rather than the
	 * loaded world, so the landing point is known even when nothing is loaded there.
	 *
	 * @returns {{ x: number, z: number } | null}
	 */
	static landingPoint(player) {
		const t = DayZWorld.terrain;
		if (!t) return null;
		const view = player.getViewDirection();
		const head = player.getHeadLocation();
		const speed = WorldConfig.scoutSpeed;
		let x = head.x;
		let y = head.y;
		let z = head.z;
		let vx = view.x * speed;
		let vy = view.y * speed;
		let vz = view.z * speed;
		for (let step = 0; step < WorldConfig.scoutTicks; step++) {
			x += vx;
			y += vy;
			z += vz;
			vx *= 0.99;
			vy = vy * 0.99 - 0.03;
			vz *= 0.99;
			const b = t.base(x, z);
			const ground = Math.max(b.low, b.waterY > -9000 ? b.waterY : WorldConfig.seaLevel);
			if (y <= ground) break;
			if (Math.hypot(x - head.x, z - head.z) > WorldConfig.scoutRange) break;
		}
		// An egg only carries about fifty blocks, well inside what is already generated,
		// so the throw is read as a direction: a flat toss scouts close in, a high lob
		// reaches out to the edge of the range.
		let dx = x - head.x;
		let dz = z - head.z;
		const flight = Math.hypot(dx, dz);
		if (flight < 1) {
			dx = view.x;
			dz = view.z;
		}
		const aim = clampRange(flight * WorldConfig.scoutReach, WorldConfig.scoutMin, WorldConfig.scoutRange);
		const unit = Math.hypot(dx, dz) || 1;
		x = head.x + (dx / unit) * aim;
		z = head.z + (dz / unit) * aim;
		const [u, v] = t.toMap(x, z);
		const size = WorldConfig.mapSize;
		if (u < 0 || v < 0 || u > size || v > size) return null;
		return { x: Math.round(x), z: Math.round(z) };
	}

	/**
	 * Generate the ground where a thrown egg lands. Chunks the engine has not loaded
	 * cannot be written to, so the spot gets a ticking area of its own first and gives
	 * it back once the terrain is down.
	 */
	static async scout(player) {
		const tick = system.currentTick;
		if ((DayZWorld.scoutCooldown.get(player.id) ?? 0) > tick) return;
		DayZWorld.scoutCooldown.set(player.id, tick + WorldConfig.scoutCooldown);
		const spot = DayZWorld.landingPoint(player);
		if (!spot) return;
		const dim = world.getDimension(WorldConfig.dimensionId);
		const R = WorldConfig.scoutChunks;
		const pcx = Math.floor(spot.x / 16);
		const pcz = Math.floor(spot.z / 16);
		const chunks = [];
		for (let dx = -R; dx <= R; dx++) {
			for (let dz = -R; dz <= R; dz++) {
				if (dx * dx + dz * dz > R * R) continue;
				const key = `${pcx + dx},${pcz + dz}`;
				if (DayZWorld.done.has(key)) continue;
				chunks.push({ cx: pcx + dx, cz: pcz + dz, d: dx * dx + dz * dz });
			}
		}
		if (!chunks.length) return;
		chunks.sort((a, b) => a.d - b.d);
		const pad = R * 16 + 8;
		const areaId = `dayz_scout_${DayZWorld.spawnCount++}`;
		try {
			await world.tickingAreaManager.createTickingArea(areaId, {
				dimension: dim,
				from: { x: spot.x - pad, y: WorldConfig.bottomY, z: spot.z - pad },
				to: { x: spot.x + pad, y: WorldConfig.bottomY + 200, z: spot.z + pad }
			});
		} catch (e) {
			console.warn(`[DayZWorld] scout area failed: ${e}`);
			return;
		}
		DayZWorld.scoutAreas.push(areaId);
		while (DayZWorld.scoutAreas.length > WorldConfig.scoutAreas) {
			const old = DayZWorld.scoutAreas.shift();
			try {
				world.tickingAreaManager.removeTickingArea(old);
			} catch {
				/* already gone */
			}
		}
		if (player.isValid) player.onScreenDisplay.setActionBar(`§7Scouting §f${spot.x}, ${spot.z}§7 (${chunks.length} chunks)`);
		await new Promise(resolve => DayZWorld.tasks.unshift(DayZWorld.buildMany(dim, chunks, resolve)));
		if (player.isValid) player.onScreenDisplay.setActionBar(`§aReady §7at §f${spot.x}, ${spot.z}`);
	}

	static findCoastSpawn() {
		const { mapSize, seaLevel } = WorldConfig;
		const t = DayZWorld.terrain;

		// island mode: แผ่นดินอยู่ตรงไหนของแมพก็ได้ ไม่ได้ติดขอบแมพเหมือนแผ่นดินผืนเดียวแบบเดิม
		// จึงสุ่มจุดทั่วแมพแล้วคัดกรองด้วย landAt() (เบากว่า column() มาก) ก่อนค่อยยืนยันด้วย column()
		if (WorldConfig.islandMode) {
			for (let attempt = 0; attempt < 400; attempt++) {
				const x = Math.floor(Math.random() * mapSize);
				const z = Math.floor(Math.random() * mapSize);
				const info = t.landAt(x, z);
				if (info.coastDist < 0 || info.coastDist > 60) continue; // ต้องการริมชายฝั่ง ไม่ใช่กลางเกาะหรือกลางทะเล
				const c = t.column(x, z);
				if (c.h < seaLevel + 1 || c.h > seaLevel + 4) continue;
				if (c.lot || c.road) continue;
				return { x, y: c.h, z };
			}
			// หาชายฝั่งพอดีไม่เจอเลย -> ใช้จุดที่ "เป็นแผ่นดินที่สุด" ที่เจอแทน กัน spawn จมทะเล
			let best = null, bestLand = -Infinity;
			for (let attempt = 0; attempt < 200; attempt++) {
				const x = Math.floor(Math.random() * mapSize);
				const z = Math.floor(Math.random() * mapSize);
				const land = t.landAt(x, z).land;
				if (land > bestLand) { bestLand = land; best = { x, z }; }
			}
			if (best) return { x: best.x, y: t.column(best.x, best.z).h, z: best.z };
			return { x: Math.floor(mapSize / 2), y: seaLevel + 3, z: Math.floor(mapSize / 2) };
		}

		for (let attempt = 0; attempt < 300; attempt++) {
			const south = Math.random() < 0.5;
			const along = 400 + Math.floor(Math.random() * (mapSize - 1000));
			for (let d = mapSize + 150; d > mapSize - 500; d -= 3) {
				const [x, z] = t.toWorld(south ? along : d, south ? d : along);
				const c = t.column(x, z);
				if (c.h < seaLevel + 1) continue;
				if (c.h <= seaLevel + 4 && !c.lot && !c.road) return { x, y: c.h, z };
				break;
			}
		}
		const [x, z] = t.toWorld(mapSize / 2, mapSize / 2);
		return { x, y: t.column(x, z).h, z };
	}

	/**
	 * @param {number} ticks
	 * @returns {Promise<void>}
	 */
	static sleep(ticks) {
		return new Promise(resolve => system.runTimeout(resolve, ticks));
	}

	static leash() {
		if (!WorldConfig.forceDimension || !DayZWorld.terrain) return;
		for (const player of world.getAllPlayers()) {
			if (!player.isValid || player.dimension.id === WorldConfig.dimensionId) continue;
			if (player.hasTag(FREE_TAG) || DayZWorld.pending.has(player.id)) continue;
			DayZWorld.sendToWorld(player);
		}
	}

	/**
	 * @param {Player} player
	 */
	static async sendToWorld(player) {
		if (!player.isValid || player.hasTag(FREE_TAG)) return;
		if (DayZWorld.pending.has(player.id)) return;
		DayZWorld.pending.add(player.id);
		try {
			for (let wait = 0; !DayZWorld.terrain && wait < 40; wait++) await DayZWorld.sleep(10);
			if (!DayZWorld.terrain) return;
			try {
				player.onScreenDisplay.setTitle(WorldConfig.spawnTitle, { fadeInDuration: 10, stayDuration: 50, fadeOutDuration: 20, subtitle: WorldConfig.spawnSubtitle });
			} catch {
				player.sendMessage(WorldConfig.spawnSubtitle);
			}
			await DayZWorld.spawnOnCoast(player);
		} catch (e) {
			console.warn(`[DayZWorld] could not send ${player.name}: ${e}`);
		} finally {
			DayZWorld.pending.delete(player.id);
		}
	}

	/**
	 * @param {Player} player
	 */
	static async spawnOnCoast(player) {
		if (!DayZWorld.terrain) return;
		const dim = world.getDimension(WorldConfig.dimensionId);
		const spot = DayZWorld.findCoastSpawn();
		const areaId = `dayz_spawn_${DayZWorld.spawnCount++}`;
		await world.tickingAreaManager.createTickingArea(areaId, {
			dimension: dim,
			from: { x: spot.x - 20, y: WorldConfig.bottomY, z: spot.z - 20 },
			to: { x: spot.x + 20, y: spot.y + 10, z: spot.z + 20 }
		});
		const pcx = Math.floor(spot.x / 16);
		const pcz = Math.floor(spot.z / 16);
		const chunks = [];
		for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) chunks.push({ cx: pcx + dx, cz: pcz + dz });
		await new Promise(resolve => DayZWorld.tasks.unshift(DayZWorld.buildMany(dim, chunks, resolve)));
		if (player.isValid) {
			player.teleport({ x: spot.x + 0.5, y: spot.y + 1, z: spot.z + 0.5 }, { dimension: dim });
		}
		system.runTimeout(() => {
			try {
				world.tickingAreaManager.removeTickingArea(areaId);
			} catch {
				// already gone
			}
		}, WorldConfig.spawnHoldTicks);
	}

	static direction(dx, dz) {
		const dirs = ["North", "North-East", "East", "South-East", "South", "South-West", "West", "North-West"];
		const angle = (Math.atan2(dx, -dz) * 180) / Math.PI;
		return dirs[((Math.round(angle / 45) % 8) + 8) % 8];
	}

	/**
	 * @param {Player} player
	 * @param {string} query
	 */
	static find(player, query) {
		const q = String(query ?? "").trim().toLowerCase();
		if (!DayZWorld.terrain) return;
		if (!q || q === "list") {
			const names = new Set();
			for (const pool of ["villageCommon", "villageBarn", "villageRare", "cityCommon", "cityRare"]) {
				for (const spec of StructurePools[pool]) names.add(spec.name.split("/").pop().replace(/_?\d+r?$/, ""));
			}
			for (const pool of ["militaryBuilding", "militaryRare"]) {
				for (const list of Object.values(StructurePools[pool])) {
					for (const spec of list) names.add(spec.name.split("/").pop().replace(/_?\d+r?$/, ""));
				}
			}
			player.sendMessage(`§eSearchable: city, village, farm, military, ${[...names].sort().join(", ")}`);
			return;
		}
		player.sendMessage(`§7Searching for "${q}"...`);
		system.runJob(DayZWorld.findJob(player, q));
	}

	static siteLabel(place) {
		if (place.kind === "military") return "Military base";
		if (place.kind === "farm") return "Farm";
		return place.kind === "city" ? "City" : "Village";
	}

	static *scanSites(px, pz, radius) {
		const t = DayZWorld.terrain;
		const c = WorldConfig;
		const grids = [
			["village", c.villageCell],
			["city", c.cityCell],
			["military", c.militaryCell],
			["farm", c.farmCell]
		];
		for (const [kind, cell] of grids) {
			const r = Math.ceil(radius / cell);
			const gi = Math.floor(px / cell);
			const gj = Math.floor(pz / cell);
			for (let i = -r; i <= r; i++) {
				for (let j = -r; j <= r; j++) {
					const site = kind === "farm" ? t.farmAt(gi + i, gj + j) : t.siteAt(kind, gi + i, gj + j);
					if (site && Math.hypot(site.cx - px, site.cz - pz) <= radius) yield site;
					else yield null;
				}
			}
		}
	}

	static *findJob(player, q) {
		const { findRadius } = WorldConfig;
		const px = player.location.x;
		const pz = player.location.z;
		const kinds = {
			city: ["city"],
			village: ["village", "town"],
			farm: ["farm"],
			military: ["military", "base", "mil", "army"]
		};
		const wantKind = Object.keys(kinds).find(k => kinds[k].includes(q));
		const results = [];
		for (const place of DayZWorld.scanSites(px, pz, findRadius)) {
			yield;
			if (!place) continue;
			const label = DayZWorld.siteLabel(place);
			if (wantKind) {
				if (place.kind === wantKind) results.push({ name: label, where: "", x: Math.round(place.cx), y: place.baseY + 1, z: Math.round(place.cz) });
				continue;
			}
			for (const lot of place.lots) {
				const name = lot.name.split("/").pop();
				if (!name.toLowerCase().includes(q)) continue;
				results.push({ name, where: label, x: (lot.x1 + lot.x2) >> 1, y: lot.y + 1, z: (lot.z1 + lot.z2) >> 1 });
			}
		}
		if (!player.isValid) return;
		if (!results.length) {
			player.sendMessage(`§cNo "${q}" found within ${findRadius} blocks. Try /dayz:find list`);
			return;
		}
		for (const r of results) r.dist = Math.hypot(r.x - px, r.z - pz);
		results.sort((a, b) => a.dist - b.dist);
		player.sendMessage(`§aFound ${results.length}, nearest ${Math.min(5, results.length)}:`);
		for (const r of results.slice(0, 5)) {
			const where = r.where ? ` §7(${r.where})` : "";
			player.sendMessage(`§f${r.name}${where} §e${r.x} ${r.y} ${r.z} §7${Math.round(r.dist)} blocks ${DayZWorld.direction(r.x - px, r.z - pz)}`);
		}
	}

	/**
	 * @param {Player} player
	 */
	static locate(player) {
		if (!DayZWorld.terrain) return;
		player.sendMessage("§7Looking around...");
		system.runJob(DayZWorld.locateJob(player));
	}

	static locateBridge(player) {
		if (!DayZWorld.terrain) return;
		if (!WorldConfig.islandMode) {
			player.sendMessage("§7This world type has no grand bridges (needs island mode, e.g. vostrovia).");
			return;
		}
		player.sendMessage("§7Searching for the nearest grand bridge...");
		system.runJob(DayZWorld.locateBridgeJob(player));
	}

	static *locateBridgeJob(player) {
		const t = DayZWorld.terrain;
		const cell = WorldConfig.grandBridgeCell;
		const px = player.location.x;
		const pz = player.location.z;
		const ci = Math.floor(px / cell);
		const cj = Math.floor(pz / cell);
		const R = 6; // ค้นรัศมี 6 เซลล์รอบผู้เล่น (ราว ๆ ไม่กี่พันบล็อก)
		let best = null;
		for (let di = -R; di <= R; di++) {
			for (let dj = -R; dj <= R; dj++) {
				yield;
				const g = t.grandBridgeAt(ci + di, cj + dj);
				if (!g) continue;
				const mx = (g.ax + g.bx) / 2;
				const mz = (g.az + g.bz) / 2;
				const d = Math.hypot(mx - px, mz - pz);
				if (!best || d < best.d) best = { d, g };
			}
		}
		if (!player.isValid) return;
		if (!best) {
			player.sendMessage(`§7No grand bridge found within ${R * cell} blocks. Try again elsewhere, or it may just not have rolled here.`);
			return;
		}
		const { g, d } = best;
		const y = Math.round(t.landAt(g.ax, g.az).bankY) + 1;
		player.teleport({ x: g.ax + 0.5, y, z: g.az + 0.5 }, { dimension: player.dimension });
		player.sendMessage(`§aTeleported to a grand bridge${g.broken ? " §c(broken)" : ""}§a. §7Was ~${Math.round(d)} blocks away, span ${Math.round(g.length)} blocks.`);
	}

	static *locateJob(player) {
		const px = player.location.x;
		const pz = player.location.z;
		const best = new Map();
		for (const place of DayZWorld.scanSites(px, pz, WorldConfig.findRadius)) {
			yield;
			if (!place) continue;
			const d = Math.hypot(place.cx - px, place.cz - pz);
			const prev = best.get(place.kind);
			if (!prev || d < prev.d) best.set(place.kind, { d, place });
		}
		if (!player.isValid) return;
		if (!best.size) {
			player.sendMessage("§7No town, farm or base nearby");
			return;
		}
		const rows = [...best.values()].sort((a, b) => a.d - b.d);
		player.sendMessage("§aNearest of each kind:");
		for (const { d, place } of rows) {
			const x = Math.round(place.cx);
			const z = Math.round(place.cz);
			player.sendMessage(`§f${DayZWorld.siteLabel(place)} §e${x} ${place.baseY + 1} ${z} §7${Math.round(d)} blocks ${DayZWorld.direction(x - px, z - pz)}`);
		}
	}

	/**
	 * @param {Player} player
	 * @param {string} [name]
	 */
	static preview(player, name) {
		const all = Object.values(StructurePools).flat();
		const spec = all.find(s => s.name === name) ?? StructurePools.villageCommon[0];
		const r = resolveSpec(spec);
		const dim = player.dimension;
		const gap = Math.max(r.size[0], r.size[2]) + 8;
		const bx = Math.floor(player.location.x) + 4;
		const by = Math.floor(player.location.y);
		const bz = Math.floor(player.location.z) + 4;
		const red = Blocks.get("minecraft:red_concrete");
		for (let steps = 0; steps < 4; steps++) {
			const ox = bx + (steps % 2) * gap;
			const oz = bz + Math.floor(steps / 2) * gap;
			const fx = steps % 2 ? r.size[2] : r.size[0];
			const fz = steps % 2 ? r.size[0] : r.size[2];
			try {
				world.structureManager.place(r.id, dim, { x: ox, y: by + r.yOffset, z: oz }, { rotation: StructureRotation[ROTATIONS[steps]] });
			} catch (e) {
				player.sendMessage(`§cplace ${r.id} failed: ${e}`);
				return;
			}
			const front = FRONTS[(FRONTS.indexOf(r.front) + steps) % 4];
			const line = front === "n" ? [ox, oz - 2, ox + fx - 1, oz - 2] : front === "s" ? [ox, oz + fz + 1, ox + fx - 1, oz + fz + 1] : front === "w" ? [ox - 2, oz, ox - 2, oz + fz - 1] : [ox + fx + 1, oz, ox + fx + 1, oz + fz - 1];
			for (let x = line[0]; x <= line[2]; x++) {
				for (let z = line[1]; z <= line[3]; z++) dim.getBlock({ x, y: by - 1, z })?.setPermutation(red);
			}
		}
		player.sendMessage(`§e${r.id} front=${r.front} yOffset=${r.yOffset}: red lines should sit in front of the door in all 4 copies`);
	}
}
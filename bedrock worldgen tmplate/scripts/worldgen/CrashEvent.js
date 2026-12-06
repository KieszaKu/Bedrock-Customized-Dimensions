import { Player, StructureRotation, system, world } from "@minecraft/server";
import { Blocks } from "./Blocks.js";
import { InfectedConfig } from "./InfectedConfig.js";
import { WorldConfig } from "./WorldConfig.js";

const TAG = "dayz_crash_event";
const STORAGE_KEY = "dayz:crashEvents";
const MS_PER_TICK = 50;

export class CrashEvent {
	static active = new Map();
	static serial = 0;
	static loaded = false;

	static start(getDim, getTerrain, getDone) {
		system.runInterval(() => {
			const dim = getDim();
			const terrain = getTerrain();
			if (!dim || !terrain) return;
			
			if (!this.loaded) {
				this.loadState(dim, terrain);
				this.loaded = true;
			}

			this.tick(dim, terrain, getDone());
		}, WorldConfig.crashEventInterval);

		system.runInterval(() => {
			const dim = getDim();
			if (dim) this.cleanup(dim, getTerrain());
		}, 20);
		
		system.afterEvents.scriptEventReceive.subscribe((ev) => {
			if (ev.id !== "dayz:crash") return;

			const dim = getDim();
			const terrain = getTerrain();
			const done = getDone();

			if (!dim || !terrain) {
				console.warn(`[CrashEvent] force-crash failed: world not ready`);
				return;
			}

			console.warn(`[CrashEvent] force crash triggered via /scriptevent dayz:crash`);
			this.forceCrash(dim, terrain, done);
		});
	}
	
	static forceCrash(dim, terrain, done) {
		if (this.active.size >= 1) {
			console.warn(`[CrashEvent] force-crash skipped: event already active`);
			return;
		}

		const spot = this.findSpot(dim, terrain, done);

		if (spot) {
			console.warn(`[CrashEvent] force-crash spot found at x=${spot.x} z=${spot.z} y=${spot.y} -> creating`);
			this.create(dim, terrain, spot);
		} else {
			console.warn(`[CrashEvent] force-crash failed: No suitable spot was found`);
		}
	}

	static tick(dim, terrain, done) {
		console.warn(`[CrashEvent] tick check | players=${dim.getPlayers().length} active=${this.active.size}`);

		if (!dim.getPlayers().length || this.active.size >= 1) {
			console.warn(`[CrashEvent] skipped: no players or event already active`);
			return;
		}

		const roll = Math.random();
		console.warn(`[CrashEvent] roll=${roll.toFixed(3)} chance=${WorldConfig.crashEventChance}`);

		if (roll > WorldConfig.crashEventChance) {
			console.warn(`[CrashEvent] skipped: roll failed`);
			return;
		}

		const spot = this.findSpot(dim, terrain, done);

		if (spot) {
			console.warn(`[CrashEvent] spot found at x=${spot.x} z=${spot.z} y=${spot.y} -> creating`);
			this.create(dim, terrain, spot);
		} else {
			console.warn(`[CrashEvent] No suitable spot was found for this attempt.`);
		}
	}

	static findSpot(dim, terrain, done) {
		const players = dim.getPlayers();
		const doneChunks = Array.from(done);
		if (doneChunks.length === 0) return null;

		const pool = [...doneChunks];

		for (let i = pool.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[pool[i], pool[j]] = [pool[j], pool[i]];
		}

		let rejectedNear = 0, rejectedStrict = 0;
		const relaxedCandidates = [];
		const maxAttempts = pool.length;

		for (let attempt = 0; attempt < maxAttempts; attempt++) {
			const [chunkX, chunkZ] = pool[attempt].split(",").map(Number);

			for (let sub = 0; sub < 2; sub++) {
				const x = chunkX * 16 + Math.floor(Math.random() * 16);
				const z = chunkZ * 16 + Math.floor(Math.random() * 16);

				if (players.some(p => Math.hypot(p.location.x - x, p.location.z - z) < WorldConfig.crashEventMinDistance)) {
					rejectedNear++;
					continue;
				}

				const c = terrain.column(x, z);
				if (c.water < c.h + 1) continue;

				const flat = [
					terrain.column(x + 14, z),
					terrain.column(x - 14, z),
					terrain.column(x, z + 14),
					terrain.column(x, z - 14)
				];

				const strictOk = !c.town && !c.lot && !c.road && !c.field && !c.pond &&
					!flat.some(v => v.town || v.lot || v.road || v.field || Math.abs(v.h - c.h) > 3 || v.h < WorldConfig.seaLevel + 2);

				if (strictOk) return { x, z, y: c.h };
				rejectedStrict++;

				const relaxedOk = !c.town && !c.lot && !c.road &&
					!flat.some(v => v.town || v.lot || Math.abs(v.h - c.h) > 6);

				if (relaxedOk) relaxedCandidates.push({ x, z, y: c.h });
			}
		}

		if (relaxedCandidates.length > 0) {
			return relaxedCandidates[Math.floor(Math.random() * relaxedCandidates.length)];
		}

		console.warn(`[CrashEvent] findSpot failed | totalChunks=${pool.length} nearPlayer=${rejectedNear} strictFail=${rejectedStrict}`);
		return null;
	}

	static create(dim, terrain, spot) {
		const variant = terrain.militaryVariant(spot.x, spot.z);
		const prefix = variant === "desert" ? "heli_desert_" : "heli_plain_";
		const suffixes = ["d0", "d1", "g0", "g1", "r0", "r1", "s0", "s1"];
		const name = `${prefix}${suffixes[Math.floor(Math.random() * suffixes.length)]}`;
		const id = `mystructure:${name}`;
		const rotation = ["None", "Rotate90", "Rotate180", "Rotate270"][Math.floor(Math.random() * 4)];
		const width = rotation === "Rotate90" || rotation === "Rotate270" ? 14 : 29;
		const depth = rotation === "Rotate90" || rotation === "Rotate270" ? 29 : 14;
		const x1 = Math.floor(spot.x - width / 2);
		const z1 = Math.floor(spot.z - depth / 2);
		const key = `crash_${this.serial++}`;
		const landDelayTicks = 350;
		const now = Date.now();

		const event = {
			key,
			x1,
			z1,
			x2: x1 + width - 1,
			z2: z1 + depth - 1,
			y: spot.y,
			id,
			rotation,
			landAt: now + landDelayTicks * MS_PER_TICK,
			expiresAt: now + landDelayTicks * MS_PER_TICK + WorldConfig.crashEventDuration * MS_PER_TICK, // เวลาจริงที่ควรหมดอายุ (จะถูกคำนวณใหม่อีกทีตอน land)
			infected: [],
			landed: false
		};

		try {
			this.active.set(key, event);
			this.saveState(dim);
			this.playCrashSound(dim, event);

			console.warn(`[CrashEvent] helicopter incoming | x=${spot.x} y=${spot.y} z=${spot.z}`);

			system.runTimeout(() => {
				if (!this.active.has(key)) return;
				this.land(dim, terrain, spot, event, id, rotation);
			}, landDelayTicks);
		} catch (e) {
			this.active.delete(key);
			this.saveState(dim);
			console.warn(`[DayZWorld] crash event failed: ${e}`);
		}
	}

	static land(dim, terrain, spot, event, id, rotation) {
		try {
			world.structureManager.place(id, dim, { x: event.x1, y: event.y, z: event.z1 }, { rotation: StructureRotation[rotation] });

			event.landed = true;
			event.expiresAt = Date.now() + WorldConfig.crashEventDuration * MS_PER_TICK;
			this.saveState(dim);

			this.addFire(dim, event);
			this.spawnInfected(dim, event, terrain);
		//	this.notifyPlayers(dim, spot);

			console.warn(`[CrashEvent] helicopter crashed | x=${spot.x} y=${spot.y} z=${spot.z}`);
		} catch (e) {
			this.active.delete(event.key);
			this.saveState(dim);
			console.warn(`[DayZWorld] helicopter landing failed: ${e}`);
		}
	}

	static playCrashSound(dim, event) {
	try {
		const x = Math.floor((event.x1 + event.x2) / 2);
		const y = Math.floor(event.y + 1);
		const z = Math.floor((event.z1 + event.z2) / 2);

		dim.runCommand(`playsound event.heli_crash @a ${x} ${y} ${z} 200 1`);
	} catch (e) {
		console.warn(`[DayZWorld] crash sound failed: ${e}`);
	}
}

	static notifyPlayers(dim, spot) {
		for (const p of dim.getPlayers()) {
			const dx = spot.x - p.location.x;
			const dz = spot.z - p.location.z;
			const distance = Math.hypot(dx, dz);

			if (distance >= 160) continue;

			const angle = (Math.atan2(dz, dx) * 180 / Math.PI + 360) % 360;

			let direction;

			if (angle >= 337.5 || angle < 22.5) direction = "E";
			else if (angle < 67.5) direction = "SE";
			else if (angle < 112.5) direction = "S";
			else if (angle < 157.5) direction = "SW";
			else if (angle < 202.5) direction = "W";
			else if (angle < 247.5) direction = "NW";
			else if (angle < 292.5) direction = "N";
			else direction = "NE";

			p.sendMessage(`§c[DeadZone] §fHelicopter crash detected! §7X: ${Math.floor(spot.x)} Y: ${Math.floor(spot.y)} Z: ${Math.floor(spot.z)} §8| §fDirection: §e${direction}`);
		}
	}

	static addFire(dim, event) {
		const fire = Blocks.get("minecraft:fire");
		const netherrack = Blocks.get("minecraft:netherrack");

		for (const [x, z] of [
			[event.x1 + 4, event.z1 + 4],
			[event.x2 - 4, event.z2 - 4],
			[event.x1 + 4, event.z2 - 4]
		]) {
			try {
				dim.getBlock({ x, y: event.y - 1, z })?.setPermutation(netherrack);
				dim.getBlock({ x, y: event.y, z })?.setPermutation(fire);
			} catch {}
		}
	}

	static spawnInfected(dim, event, terrain) {
		const list = InfectedConfig.types.military ?? InfectedConfig.types.default;

		for (let i = 0; i < WorldConfig.crashEventInfected; i++) {
			for (let attempt = 0; attempt < 10; attempt++) {
				const a = Math.random() * Math.PI * 2;
				const d = 12 + Math.random() * WorldConfig.crashEventRadius;
				const x = Math.round((event.x1 + event.x2) / 2 + Math.cos(a) * d);
				const z = Math.round((event.z1 + event.z2) / 2 + Math.sin(a) * d);

				try {
					const groundY = terrain.column(x, z).h;
					if (groundY < WorldConfig.seaLevel + 1) continue;

					const c = dim.getBlock({ x, y: groundY, z });
					const feet = dim.getBlock({ x, y: groundY + 1, z });
					const head = dim.getBlock({ x, y: groundY + 2, z });

					if (!c || c.isAir || c.isLiquid || !feet?.isAir || !head?.isAir) continue;

					let roll = Math.random() * list.reduce((n, v) => n + v.weight, 0);
					let pick = list[0];

					for (const t of list) {
						roll -= t.weight;
						if (roll < 0) {
							pick = t;
							break;
						}
					}

					const entity = dim.spawnEntity(pick.id, { x: x + 0.5, y: groundY + 1, z: z + 0.5 });
					entity.addTag("dayz_infected");
					entity.addTag(TAG);
					event.infected.push(entity.id);
					break;
				} catch {
					break;
				}
			}
		}
	}

	static cleanup(dim, terrain) {
		const now = Date.now();

		for (const [key, event] of this.active) {
			if (now < event.expiresAt) continue;

			this.removeInfected(dim, event);
			this.restore(dim, terrain, event);
			this.active.delete(key);
			this.saveState(dim);
		}
	}
	
	static removeInfected(dim, event) {
		try {
			const all = dim.getEntities({ tags: [TAG] });

			for (const entity of all) {
				const loc = entity.location;
				if (
					loc.x >= event.x1 - 10 && loc.x <= event.x2 + 10 &&
					loc.z >= event.z1 - 10 && loc.z <= event.z2 + 10
				) {
					try { entity.remove(); } catch {}
				}
			}
		} catch (e) {
			console.warn(`[CrashEvent] removeInfected failed: ${e}`);
		}
	}

	static restore(dim, terrain, event) {
		const air = Blocks.get("minecraft:air");

		for (let x = event.x1; x <= event.x2; x++) {
			for (let z = event.z1; z <= event.z2; z++) {
				const c = terrain.column(x, z);

				for (let y = c.h + 1; y <= c.h + 16; y++) {
					try {
						dim.getBlock({ x, y, z })?.setPermutation(air);
					} catch {}
				}

				try {
					const { top, sub } = Blocks.surface(c.surface, x, z, terrain.seed, c.roadClass);
					dim.getBlock({ x, y: c.h - 3, z })?.setPermutation(sub);
					dim.getBlock({ x, y: c.h - 2, z })?.setPermutation(sub);
					dim.getBlock({ x, y: c.h - 1, z })?.setPermutation(sub);
					dim.getBlock({ x, y: c.h, z })?.setPermutation(top);

					if (c.h < c.water) {
						const water = Blocks.get("minecraft:water");
						dim.getBlock({ x, y: c.h + 1, z })?.setPermutation(water);
					}
				} catch {}
			}
		}
	}

	static saveState(dim) {
		try {
			const list = Array.from(this.active.values());
			world.setDynamicProperty(STORAGE_KEY, JSON.stringify(list));
		} catch (e) {
			console.warn(`[CrashEvent] saveState failed: ${e}`);
		}
	}

	static loadState(dim, terrain) {
		try {
			const raw = world.getDynamicProperty(STORAGE_KEY);
			if (!raw || typeof raw !== "string") return;

			const list = JSON.parse(raw);
			if (!Array.isArray(list) || list.length === 0) return;

			const now = Date.now();

			for (const event of list) {
				this.active.set(event.key, event);

				const num = parseInt(event.key.split("_")[1], 10);
				if (!Number.isNaN(num) && num >= this.serial) this.serial = num + 1;

				if (event.landed) continue;

				const spot = {
					x: Math.floor((event.x1 + event.x2) / 2),
					y: event.y,
					z: Math.floor((event.z1 + event.z2) / 2)
				};

				if (now >= event.landAt) {
					console.warn(`[CrashEvent] restoring overdue crash "${event.key}" -> landing now`);
					this.land(dim, terrain, spot, event, event.id, event.rotation);
				} else {
					const remainingTicks = Math.max(1, Math.floor((event.landAt - now) / MS_PER_TICK));
					console.warn(`[CrashEvent] restoring crash "${event.key}" -> will land in ${remainingTicks} ticks`);

					system.runTimeout(() => {
						if (!this.active.has(event.key) || event.landed) return;
						this.land(dim, terrain, spot, event, event.id, event.rotation);
					}, remainingTicks);
				}
			}

			console.warn(`[CrashEvent] loaded ${list.length} crash event(s) from storage`);
		} catch (e) {
			console.warn(`[CrashEvent] loadState failed: ${e}`);
		}
	}
}

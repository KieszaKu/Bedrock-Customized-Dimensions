import { DayZWorld } from "./worldgen/DayZWorld.js";

DayZWorld.init();

DayZWorld.onLotPlaced(({ lot }) => {
	console.log(`[Loot] ${lot.name} placed at ${lot.x1} ${lot.y} ${lot.z1}`);
});

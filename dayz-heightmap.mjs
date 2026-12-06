import { Terrain } from "./bedrock%20worldgen%20tmplate/scripts/worldgen/Terrain.js";
import { WorldConfig } from "./bedrock%20worldgen%20tmplate/scripts/worldgen/WorldConfig.js";
import { applyWorldType } from "./bedrock%20worldgen%20tmplate/scripts/worldgen/WorldTypes.js";
import { dayzConfigOverrides } from "./bedrock-bundle.mjs";

export function createDayzWorldConfig(config, dimensionId) {
  const worldConfig = JSON.parse(JSON.stringify(WorldConfig));
  applyWorldType(worldConfig);
  Object.assign(worldConfig, dayzConfigOverrides(config, dimensionId));
  return worldConfig;
}

export function createDayzTerrain(config, dimensionId) {
  const worldConfig = createDayzWorldConfig(config, dimensionId);
  return {
    terrain: new Terrain(worldConfig, worldConfig.seedOverride),
    config: worldConfig
  };
}

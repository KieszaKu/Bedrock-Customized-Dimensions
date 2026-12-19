const templateFiles = [
  "main.js",
  "worldgen/AnimalConfig.js",
  "worldgen/AnimalSpawner.js",
  "worldgen/Blocks.js",
  "worldgen/ChunkBuilder.js",
  "worldgen/ChunkWriter.js",
  "worldgen/CrashEvent.js",
  "worldgen/DayZWorld.js",
  "worldgen/FloraConfig.js",
  "worldgen/InfectedConfig.js",
  "worldgen/InfectedSpawner.js",
  "worldgen/Noise.js",
  "worldgen/RoadNetwork.js",
  "worldgen/StructureCatalog.js",
  "worldgen/StructurePlacer.js",
  "worldgen/Terrain.js",
  "worldgen/WorldConfig.js",
  "worldgen/WorldSeed.js",
  "worldgen/WorldTypes.js"
];

let templateSourcesPromise;

function loadTemplateSources() {
  if (!templateSourcesPromise) {
    const templateRoot = new URL("./bedrock worldgen tmplate/scripts/", import.meta.url);
    templateSourcesPromise = Promise.all(templateFiles.map(async path => {
      const response = await fetch(new URL(path, templateRoot));
      if (!response.ok) {
        throw new Error(`Could not load DayZ template file "${path}" (${response.status}).`);
      }
      return [path, await response.text()];
    })).then(entries => new Map(entries)).catch(error => {
      templateSourcesPromise = undefined;
      throw error;
    });
  }
  return templateSourcesPromise;
}

function resolveModuleId(importer, specifier) {
  const parts = importer.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function transformModule(path, source, sources) {
  const exportedNames = [];
  source = source.replace(
    /^[ \t]*import[ \t]+(\{[^}]*\}|\*[ \t]+as[ \t]+[A-Za-z_$][\w$]*)[ \t]+from[ \t]+(["'])([^"']+)\2[ \t]*;?[ \t]*$/gm,
    (_match, bindings, _quote, specifier) => {
      let moduleId;
      if (specifier.startsWith("@")) {
        if (specifier !== "@minecraft/server") {
          throw new Error(`Unsupported runtime import "${specifier}" in ${path}.`);
        }
        moduleId = specifier;
      } else {
        moduleId = resolveModuleId(path, specifier);
        if (!sources.has(moduleId)) {
          throw new Error(`Missing template module "${moduleId}" imported by ${path}.`);
        }
      }

      if (bindings.startsWith("* as ")) {
        return `const ${bindings.slice(5).trim()} = __require(${JSON.stringify(moduleId)});`;
      }

      const names = bindings.slice(1, -1).split(",").map(value => value.trim()).filter(Boolean);
      if (names.some(name => !/^[A-Za-z_$][\w$]*(?:\s+as\s+[A-Za-z_$][\w$]*)?$/.test(name))) {
        throw new Error(`Unsupported import binding in ${path}: ${bindings}`);
      }
      const destructuring = names.map(name => {
        const [imported, local] = name.split(/\s+as\s+/);
        return imported === local || !local ? imported : `${imported}: ${local}`;
      });
      return `const { ${destructuring.join(", ")} } = __require(${JSON.stringify(moduleId)});`;
    }
  );

  if (/^[ \t]*import\b/m.test(source)) {
    throw new Error(`Could not bundle every import in ${path}.`);
  }

  source = source.replace(
    /^[ \t]*export[ \t]+(class|function|const|let|var)[ \t]+([A-Za-z_$][\w$]*)/gm,
    (_match, declaration, name) => {
      exportedNames.push(name);
      return `${declaration} ${name}`;
    }
  );
  if (/^[ \t]*export\b/m.test(source)) {
    throw new Error(`Unsupported export syntax in ${path}.`);
  }
  if (exportedNames.length) {
    source += `\nObject.assign(exports, { ${exportedNames.map(name => `${name}: ${name}`).join(", ")} });\n`;
  }
  return source;
}

export function dayzConfigOverrides(config, dimensionId) {
  const minimumHeight = Math.round(config.minHeight);
  const maximumHeight = Math.round(config.maxHeight);
  const waterLevel = Math.max(minimumHeight, Math.min(maximumHeight, Math.round(config.waterLevel)));
  return {
    dimensionId,
    genRadiusChunks: Math.max(1, Math.min(5, Math.round(config.generationRadiusChunks || 5))),
    seedOverride: config.seed | 0,
    islandMode: Boolean(config.island),
    minimumHeight,
    maximumHeight,
    bottomY: minimumHeight - 1,
    seaLevel: waterLevel,
    noiseType: config.noiseType,
    noiseScale: config.scale,
    noiseOctaves: config.octaves,
    noisePersistence: config.persistence,
    noiseLacunarity: config.lacunarity,
    noiseFractalType: config.fractalType,
    cavesEnabled: config.cavesEnabled,
    caveType: config.caveType,
    caveFrequency: config.caveFrequency,
    caveOctaves: config.caveOctaves,
    cavePersistence: config.cavePersistence,
    caveLacunarity: config.caveLacunarity,
    caveThreshold: config.caveThreshold,
    caveVerticalScale: config.caveVerticalScale,
    caveMaxDepth: config.caveMaxDepth,
    caveStartOffset: config.caveStartOffset,
    caveSmoothing: config.caveSmoothing,
    caveMountainsEnabled: config.caveMountainsEnabled,
    caveCliffsEnabled: config.caveCliffsEnabled,
    caveShoreRidgesEnabled: config.caveShoreRidgesEnabled,
    mountainsEnabled: config.mountainsEnabled,
    mountainBaseY: config.mountainBaseY,
    mountainMaxHeight: config.mountainMaxHeight,
    mountainSmoothing: config.mountainSmoothing,
    randomCliffsEnabled: config.randomCliffsEnabled,
    shoreRidgesEnabled: config.shoreRidgesEnabled,
    riverWidth: config.riverWidth,
    riverDepth: config.riverDepth,
    riverSmoothing: config.riverSmoothing,
    riverBiome: config.riverBiome || "*",
    biomes: config.biomes.map(biome => ({ ...biome })),
    decorations: {
      features: {
        roads: true,
        rivers: false,
        flora: true,
        ponds: true,
        farms: true,
        customTrees: false,
        customFlora: false,
        ...(config.decorations?.features || {})
      },
      structures: {
        catalog: true,
        settlementLots: true,
        village: true,
        city: true,
        airport: true,
        military: true,
        ...(config.decorations?.structures || {}),
        customPlacements: (config.decorations?.structures?.customPlacements || []).map(entry => ({ ...entry }))
      },
      customTrees: (config.decorations?.customTrees || []).map(entry => ({ ...entry })),
      customFlora: (config.decorations?.customFlora || []).map(entry => ({ ...entry }))
    },
    blockLayers: config.blocks.map((block, index) => ({
      id: block.id,
      tags: Array.isArray(block.tags) && block.tags.length ? [...block.tags] : [block.tag || "terrain"],
      tag: block.tag || block.tags?.[0] || "terrain",
      layer: Number.isInteger(block.layer) ? block.layer : index,
      biome: block.biome || "",
      ...(block.noise ? { noise: { ...block.noise } } : {}),
      ...(block.coastModes ? { coastModes: { ...block.coastModes } } : {})
    })),
    layerThickness: 8,
    fillWater: Boolean(config.water),
    domainWarp: Boolean(config.warp),
    ridgedPeaks: Boolean(config.ridged),
    hillHeight: Math.round(config.amplitude / 2),
    peakHeight: Math.round(config.amplitude * (18 / 52))
  };
}

export function bundleDayzSources(sourceMap, config, dimensionId) {
  if (!(sourceMap instanceof Map)) throw new TypeError("Pass DayZ template sources as a Map.");
  for (const path of templateFiles) {
    if (!sourceMap.has(path)) throw new Error(`Missing DayZ template source "${path}".`);
  }

  const overrides = dayzConfigOverrides(config, dimensionId);
  const transformed = new Map(sourceMap);
  const entryPath = "main.js";
  const mainSource = transformed.get(entryPath);
  const initCall = "DayZWorld.init();";
  if (!mainSource.includes(initCall)) throw new Error("DayZ template entry point no longer calls DayZWorld.init().");
  transformed.set(
    entryPath,
    mainSource.replace(
      initCall,
      `Object.assign(__require("worldgen/WorldConfig.js").WorldConfig, __LIBDIM_CONFIG__);\n${initCall}`
    )
  );

  const worldPath = "worldgen/DayZWorld.js";
  const worldSource = transformed.get(worldPath);
  const presetCall = "applyWorldType(WorldConfig);";
  if (!worldSource.includes(presetCall)) throw new Error("DayZ template no longer applies its world preset at load.");
  transformed.set(
    worldPath,
    worldSource.replace(
      presetCall,
      `${presetCall}\n\t\t\tObject.assign(WorldConfig, __LIBDIM_CONFIG__);`
    )
  );

  const factories = templateFiles.map(path => {
    const source = transformModule(path, transformed.get(path), transformed);
    return `${JSON.stringify(path)}: (module, exports, __require) => {\n${source}\n}`;
  });

  return `import * as __MINECRAFT_SERVER__ from "@minecraft/server";

const __LIBDIM_EDITOR_CONFIG__ = ${JSON.stringify(config)};
const __LIBDIM_CONFIG__ = ${JSON.stringify(overrides, null, 2)};
const __moduleFactories = {
${factories.join(",\n")}
};
const __moduleCache = Object.create(null);

function __require(id) {
  if (id === "@minecraft/server") return __MINECRAFT_SERVER__;
  if (__moduleCache[id]) return __moduleCache[id].exports;
  const factory = __moduleFactories[id];
  if (!factory) throw new Error(\`Bundled module not found: \${id}\`);
  const module = { exports: {} };
  __moduleCache[id] = module;
  factory(module, module.exports, __require);
  return module.exports;
}

__require("main.js");
`;
}

export async function createDayzBundle(config, dimensionId) {
  return bundleDayzSources(await loadTemplateSources(), config, dimensionId);
}

import { caveCarvesAt } from "./noise.js";
import { createDayzTerrain } from "./dayz-heightmap.mjs";
import { createWorldPack, readWorldConfigFile, worldgenDefaults } from "./worldgen.js";

const stepContent = {
  world: {
    label: "STEP 01",
    title: 'Start with the <span>big picture.</span>',
    description: "Set the foundations for a world that feels like yours."
  },
  terrain: {
    label: "STEP 02",
    title: 'Shape a world <span>worth exploring.</span>',
    description: "Sculpt dramatic terrain, from rolling valleys to distant peaks."
  },
  noise: {
    label: "STEP 03",
    title: 'Tune the <span>noise field.</span>',
    description: "Control surface detail, fractal shape, and underground caverns."
  },
  biomes: {
    label: "STEP 04",
    title: 'Design <span>biome regions.</span>',
    description: "Blend biome presets or make custom regions with their own noise."
  },
  features: {
    label: "STEP 05",
    title: 'Fill the world with <span>things to find.</span>',
    description: "Choose natural features, structure types, and custom structure placements."
  },
  export: {
    label: "STEP 06",
    title: 'Ready to make it <span>real?</span>',
    description: "Your world is looking great. Let's get it ready for Bedrock."
  }
};

const biomeColors = {
  Meadow: "#84b76f",
  Forest: "#477b5e",
  Desert: "#dbb16c",
  Snow: "#e2e7ea",
  Badlands: "#b76d50",
  Mushroom: "#a1678f"
};

const dayzSurfaceColors = {
  grass: [91, 132, 66],
  podzol: [112, 91, 66],
  coarse: [133, 108, 75],
  gravel: [128, 128, 123],
  stone: [118, 116, 113],
  sand: [198, 180, 125],
  red_sand: [188, 71, 73],
  snow: [219, 226, 230],
  asphalt: [69, 72, 77],
  line: [207, 183, 73],
  curb: [153, 151, 139],
  sidewalk: [161, 161, 151],
  shoulder: [139, 128, 105],
  dirt_road: [132, 103, 72],
  path: [147, 122, 85],
  farmland: [107, 99, 60],
  farm_water: [54, 105, 126],
  airport_runway: [74, 77, 80],
  airport_runway_line: [211, 210, 192]
};

const previewResolution = 160;
const previewMapCache = { key: "", image: null, mapSize: 0, minimum: 0, maximum: 0 };

const required = selector => {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Missing required page element: ${selector}`);
  return element;
};

const canvas = required("#terrain-map");
const mapStage = required("#map-stage");
const gridOverlay = required("#grid-overlay");
const scaleBar = required(".map-scale > span:first-child");
const context = canvas.getContext("2d", { alpha: false });
if (!context) throw new Error("Unable to create the terrain map canvas context.");

const stepButtons = [...document.querySelectorAll(".side-button[data-step]")];
const panels = [...document.querySelectorAll("[data-panel]")];
const sidebarToggle = required("#sidebar-toggle");
const themeToggle = required("#dark-mode");
const worldName = required("#world-name");
const worldSeed = required("#world-seed");
const worldSize = required("#world-size");
const scriptApiVersionInput = required("#script-api-version");
scriptApiVersionInput.value = worldgenDefaults.scriptApiVersion;
const selectedBiomes = new Set(
  [...document.querySelectorAll(".biome-chip.selected")].map(button => button.dataset.biome)
);
const blockSlots = [
  { id: "minecraft:grass_block", layer: 0, tag: "terrain", tags: ["terrain"] },
  { id: "minecraft:dirt", layer: 1, tag: "terrain", tags: ["terrain"] },
  { id: "minecraft:stone", layer: 2, tag: "terrain", tags: ["terrain"] }
];
const allowedBlockTags = new Set(["terrain", "noise", "decoration", "stored_biome", "coast"]);
const customBiomes = [];
const customStructures = [];
const customTrees = [];
const customFlora = [];
let editingBiome = -1;
let editingBlockId = null;

let worldType = document.querySelector(".world-type.selected")?.dataset.worldType || "Continents";
let zoom = 1;
let mapPanX = 0;
let mapPanY = 0;
let mapDrag = null;
let toastTimer;
let renderFrame = 0;
let renderRevision = 0;

canvas.width = previewResolution * 2;
canvas.height = previewResolution * 2;

function applyMapTransform() {
  mapStage.classList.toggle("is-zoomed", zoom > 1);
  [canvas, gridOverlay].forEach(element => {
    element.style.setProperty("--map-zoom", zoom);
    element.style.setProperty("--map-pan-x", `${mapPanX}px`);
    element.style.setProperty("--map-pan-y", `${mapPanY}px`);
  });
}

function constrainMapPan() {
  const maxX = Math.max(0, (canvas.clientWidth * zoom - mapStage.clientWidth) / 2);
  const maxY = Math.max(0, (canvas.clientHeight * zoom - mapStage.clientHeight) / 2);
  mapPanX = Math.max(-maxX, Math.min(maxX, mapPanX));
  mapPanY = Math.max(-maxY, Math.min(maxY, mapPanY));
}

function setMapZoom(nextZoom, anchorX, anchorY) {
  const previousZoom = zoom;
  zoom = Math.max(1, Math.min(3, nextZoom));
  if (anchorX !== undefined && anchorY !== undefined && previousZoom !== zoom) {
    const bounds = mapStage.getBoundingClientRect();
    const x = anchorX - bounds.left - bounds.width / 2;
    const y = anchorY - bounds.top - bounds.height / 2;
    mapPanX = x - (x - mapPanX) * (zoom / previousZoom);
    mapPanY = y - (y - mapPanY) * (zoom / previousZoom);
  }
  constrainMapPan();
  applyMapTransform();
  updateMapScale();
}

function updateMapScale() {
  const side = canvas.clientWidth;
  if (side > 0) scaleBar.style.width = `${Math.round(side * zoom / 4)}px`;
}

function fitTerrainCanvas() {
  const side = Math.floor(Math.min(mapStage.clientWidth, mapStage.clientHeight));
  if (side > 0) {
    canvas.style.width = `${side}px`;
    canvas.style.height = `${side}px`;
    gridOverlay.style.width = `${side}px`;
    gridOverlay.style.height = `${side}px`;
    constrainMapPan();
    applyMapTransform();
    updateMapScale();
  }
}

let mapStageObserver;
if ("ResizeObserver" in window) {
  mapStageObserver = new ResizeObserver(fitTerrainCanvas);
  mapStageObserver.observe(mapStage);
} else {
  window.addEventListener("resize", fitTerrainCanvas);
}
fitTerrainCanvas();

function showToast(message) {
  const toast = required("#map-toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

function updateSummary() {
  required("#summary-name").textContent = worldName.value.trim() || "Untitled world";
  required("#summary-seed").textContent = worldSeed.value || "0";
}

function setStep(step) {
  if (!stepContent[step]) return;
  const activeIndex = stepButtons.findIndex(button => button.dataset.step === step);

  stepButtons.forEach((button, index) => {
    const isActive = button.dataset.step === step;
    button.classList.toggle("is-active", isActive);
    button.classList.toggle("is-complete", index < activeIndex);
    if (isActive) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  });

  panels.forEach(panel => {
    const isActive = panel.dataset.panel === step;
    panel.hidden = !isActive;
    panel.classList.toggle("is-visible", isActive);
  });

  required("#step-label").textContent = stepContent[step].label;
  required("#page-title").innerHTML = stepContent[step].title;
  required("#page-description").textContent = stepContent[step].description;
  updateSummary();
}

function readConfig() {
  const rawSeed = Number.parseInt(worldSeed.value, 10);
  const generationRadiusChunks = Number(worldSize.value) || worldgenDefaults.generationRadiusChunks;
  const seed = Number.isFinite(rawSeed)
    ? Math.max(-2147483648, Math.min(2147483647, rawSeed))
    : 0;
  const minHeight = Number(required("#min-height").value);
  const maxHeight = Number(required("#max-height").value);
  const seaLevel = Number(required("#water-level").value);
  const isFlat = worldType === "Superflat";
  const surfaceType = required("#surface-type").value;
  const features = {
    roads: required("#feature-roads").checked,
    rivers: !isFlat && required("#feature-rivers").checked,
    flora: required("#feature-flora").checked,
    ponds: required("#feature-ponds").checked,
    farms: required("#feature-farms").checked,
    customTrees: required("#feature-custom-trees").checked,
    customFlora: required("#feature-custom-flora").checked
  };
  const structures = {
    catalog: required("#structure-catalog").checked,
    settlementLots: required("#structure-settlement-lots").checked,
    village: required("#structure-village").checked,
    city: required("#structure-city").checked,
    airport: required("#structure-airport").checked,
    military: required("#structure-military").checked,
    customPlacements: customStructures.map(structure => ({
      ...structure,
      biome: biomeNames().includes(structure.biome) ? structure.biome : "*"
    }))
  };

  return {
    ...worldgenDefaults,
    worldName: worldName.value.trim().slice(0, 40) || worldgenDefaults.worldName,
    scriptApiVersion: scriptApiVersionInput.value.trim() || worldgenDefaults.scriptApiVersion,
    seed,
    worldType,
    areaSize: generationRadiusChunks * 32,
    generationRadiusChunks,
    surfaceType,
    noiseType: surfaceType,
    fractalType: required("#fractal-type").value,
    scale: Number(required("#scale").value),
    persistence: Number(required("#persistence").value),
    lacunarity: Number(required("#lacunarity").value),
    octaves: Number(required("#octaves").value),
    minHeight,
    maxHeight,
    minY: Number(required("#world-min-y").value),
    maxY: Number(required("#world-max-y").value),
    waterLevel: seaLevel,
    amplitude: isFlat ? 0 : Number(required("#amplitude").value),
    mountainsEnabled: !isFlat && required("#mountains-enabled").checked,
    mountainBaseY: Number(required("#mountain-base-y").value),
    mountainMaxHeight: Number(required("#mountain-max-height").value),
    mountainSmoothing: Number(required("#mountain-smoothing").value),
    randomCliffsEnabled: !isFlat && required("#random-cliffs-enabled").checked,
    shoreRidgesEnabled: !isFlat && required("#shore-ridges-enabled").checked,
    cavesEnabled: !isFlat && required("#caves-enabled").checked,
    caveType: required("#cave-noise-type").value,
    caveFrequency: Number(required("#cave-frequency").value),
    caveOctaves: Number(required("#cave-octaves").value),
    cavePersistence: Number(required("#cave-persistence").value),
    caveLacunarity: Number(required("#cave-lacunarity").value),
    caveThreshold: Number(required("#cave-threshold").value),
    caveVerticalScale: Number(required("#cave-vertical-scale").value),
    caveMaxDepth: Number(required("#cave-max-depth").value),
    caveStartOffset: Number(required("#cave-start-offset").value),
    caveSmoothing: Number(required("#cave-smoothing").value),
    caveMountainsEnabled: required("#cave-mountains-enabled").checked,
    caveCliffsEnabled: required("#cave-cliffs-enabled").checked,
    caveShoreRidgesEnabled: required("#cave-shore-ridges-enabled").checked,
    island: !isFlat && (worldType === "Archipelago" || required("#island").checked),
    ridged: required("#ridged").checked,
    warp: required("#warp").checked,
    water: required("#water").checked,
    riverWidth: Number(required("#river-width").value),
    riverDepth: Number(required("#river-depth").value),
    riverSmoothing: Number(required("#river-smoothing").value),
    riverBiome: required("#river-biome").value || "*",
    biomes: [
      ...[...selectedBiomes].map((name, index) => ({
      name,
      y: minHeight,
      priority: index,
      color: biomeColors[name],
      regionSize: 1
      })),
      ...customBiomes.map(biome => ({ ...biome }))
    ],
    blocks: blockSlots.map(block => ({ ...block, tags: [...block.tags] })),
    decorations: {
      features,
      structures,
      customTrees: customTrees.map(tree => ({ ...tree })),
      customFlora: customFlora.map(flora => ({ ...flora }))
    }
  };
}

function mixColor(from, to, amount) {
  return from.map((channel, index) => Math.round(channel * (1 - amount) + to[index] * amount));
}

function previewCaveDepth(config) {
  return Math.max(-32, Math.min(config.caveMaxDepth + 32, 4 + Math.round(config.caveMaxDepth * 0.5) + config.caveStartOffset));
}

function previewCaveRegionAllowed(config, column) {
  const hasSpecialRegions = config.caveMountainsEnabled || config.caveCliffsEnabled || config.caveShoreRidgesEnabled;
  if (!hasSpecialRegions) return true;
  return (config.caveMountainsEnabled && column.h >= config.mountainBaseY)
    || (config.caveCliffsEnabled && config.randomCliffsEnabled && column.cliff)
    || (config.caveShoreRidgesEnabled && config.shoreRidgesEnabled && column.coastDist >= -16 && column.coastDist <= 64);
}

function blendBiomeColor(baseColor, biomeColor) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(biomeColor || "");
  if (!match) return baseColor;
  return mixColor(baseColor, match.slice(1).map(channel => Number.parseInt(channel, 16)), 0.58);
}

async function renderMap(revision) {
  const config = readConfig();
  const key = JSON.stringify(config);
  let minimum;
  let maximum;
  let mapWorldSize;
  let image;

  try {
    if (previewMapCache.key === key && previewMapCache.image) {
      ({ image, minimum, maximum, mapSize: mapWorldSize } = previewMapCache);
    } else {
      const { terrain, config: worldConfig } = createDayzTerrain(config, "libdim:world");
      const heights = new Float32Array(previewResolution * previewResolution);
      const waters = new Float32Array(previewResolution * previewResolution);
      const surfaces = new Array(previewResolution * previewResolution);
      const customBiomesAt = new Array(previewResolution * previewResolution);
      const caveOpenings = new Uint8Array(previewResolution * previewResolution);
      const rivers = new Uint8Array(previewResolution * previewResolution);
      minimum = Infinity;
      maximum = -Infinity;
      mapWorldSize = worldConfig.mapSize;

      for (let py = 0; py < previewResolution; py += 1) {
        if (revision !== renderRevision) return;
        const worldZ = Math.floor(py / (previewResolution - 1) * (mapWorldSize - 1));
        for (let px = 0; px < previewResolution; px += 1) {
          const worldX = Math.floor(px / (previewResolution - 1) * (mapWorldSize - 1));
          const column = terrain.column(worldX, worldZ);
          const index = py * previewResolution + px;
          heights[index] = column.h;
          waters[index] = column.water;
          surfaces[index] = column.surface;
          customBiomesAt[index] = column.customBiome || null;
          rivers[index] = column.river ? 1 : 0;
          caveOpenings[index] = config.cavesEnabled && previewCaveRegionAllowed(config, column)
            && caveCarvesAt(config.seed, worldX, column.h - previewCaveDepth(config), worldZ, config) ? 1 : 0;
          minimum = Math.min(minimum, column.h);
          maximum = Math.max(maximum, column.h);
        }
        await new Promise(resolve => window.requestAnimationFrame(resolve));
      }

      if (revision !== renderRevision) return;
      image = context.createImageData(previewResolution, previewResolution);
      for (let py = 0; py < previewResolution; py += 1) {
        for (let px = 0; px < previewResolution; px += 1) {
          const index = py * previewResolution + px;
          const elevation = heights[index];
          const dx = heights[py * previewResolution + Math.min(previewResolution - 1, px + 1)]
            - heights[py * previewResolution + Math.max(0, px - 1)];
          const dz = heights[Math.min(previewResolution - 1, py + 1) * previewResolution + px]
            - heights[Math.max(0, py - 1) * previewResolution + px];
          const light = Math.max(0.58, Math.min(1.38, 0.94 + (-dx * 0.018 + dz * 0.02)));
          const water = waters[index];
          let color;
          if (config.water && elevation < water) {
            const depth = Math.max(0, Math.min(1, (water - elevation) / 34));
            const wavePhase = px * 0.79 + py * 0.43 + Math.sin(py * 0.2) * 1.4;
            const waveCrest = Math.pow(Math.max(0, Math.sin(wavePhase)), 8) * (1 - depth * 0.82);
            const waveShade = Math.sin(px * 0.27 - py * 0.18) * 0.08;
            color = [
              Math.round(34 - depth * 17 + waveCrest * 38 + waveShade * 16),
              Math.round(119 - depth * 58 + waveCrest * 72 + waveShade * 22),
              Math.round(139 - depth * 45 + waveCrest * 76 + waveShade * 24)
            ];
          } else {
            color = dayzSurfaceColors[surfaces[index]] || dayzSurfaceColors.grass;
          }
          if (customBiomesAt[index]) color = blendBiomeColor(color, customBiomesAt[index].color);
          if (rivers[index]) color = mixColor(color, [35, 112, 166], 0.82);
          if (caveOpenings[index]) color = mixColor(color, [174, 111, 226], 0.45);
          const pixel = index * 4;
          image.data[pixel] = Math.round(color[0] * light);
          image.data[pixel + 1] = Math.round(color[1] * light);
          image.data[pixel + 2] = Math.round(color[2] * light);
          image.data[pixel + 3] = 255;
        }
      }
      previewMapCache.key = key;
      previewMapCache.image = image;
      previewMapCache.mapSize = mapWorldSize;
      previewMapCache.minimum = minimum;
      previewMapCache.maximum = maximum;
    }

    if (revision !== renderRevision) return;
    const offscreen = document.createElement("canvas");
    offscreen.width = previewResolution;
    offscreen.height = previewResolution;
    const offscreenContext = offscreen.getContext("2d", { alpha: false });
    if (!offscreenContext) throw new Error("Unable to create the terrain preview image context.");
    offscreenContext.putImageData(image, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(offscreen, 0, 0, canvas.width, canvas.height);

    const mapEdge = mapWorldSize.toLocaleString();
    required("#stat-seed").textContent = config.seed.toLocaleString();
    required("#map-world-type").textContent = worldType.toUpperCase();
    required("#map-scale-value").textContent = `${Math.round(mapWorldSize / 4).toLocaleString()} blocks`;
    updateMapScale();
    required("#heightmap-range").textContent = `${minimum}–${maximum} Y`;
    required(".map-stats > span:nth-child(2) strong").textContent = `${mapWorldSize.toLocaleString()} × ${mapWorldSize.toLocaleString()}`;
    required("#map-coordinate-z").textContent = `Z 0–${mapEdge}`;
    required("#map-coordinate-x").textContent = `X 0–${mapEdge}`;
  } catch (error) {
    if (revision !== renderRevision) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    required("#heightmap-range").textContent = "Unavailable";
    console.error("Could not render the DayZ terrain preview.", error);
    showToast("Terrain preview is unavailable. Check the browser console for details.");
  }
}

function scheduleMapRender() {
  renderRevision += 1;
  if (renderFrame) return;
  renderFrame = window.requestAnimationFrame(() => {
    renderFrame = 0;
    void renderMap(renderRevision);
  });
}

function updateRange(range) {
  const min = Number(range.min);
  const max = Number(range.max);
  const value = Number(range.value);
  const progress = max > min ? ((value - min) / (max - min)) * 100 : 0;
  range.style.setProperty("--progress", `${Math.max(0, Math.min(100, progress))}%`);

  const output = document.querySelector(`output[for="${range.id}"]`);
  if (!output) return;
  const formatters = {
    "min-height": current => `${current} Y`,
    "max-height": current => `${current} Y`,
    "water-level": current => `${current} Y`,
    amplitude: current => `${current} blocks`,
    "mountain-base-y": current => `${current} Y`,
    "mountain-max-height": current => `${current} blocks`,
    "world-size": current => `${current} chunks`,
    "mountain-smoothing": current => current.toFixed(2),
    scale: current => current.toFixed(3),
    octaves: current => `${current} layers`,
    persistence: current => current.toFixed(2),
    lacunarity: current => current.toFixed(2),
    "cave-frequency": current => current.toFixed(3),
    "cave-octaves": current => `${current} layers`,
    "cave-persistence": current => current.toFixed(2),
    "cave-lacunarity": current => current.toFixed(2),
    "cave-threshold": current => current.toFixed(2),
    "cave-vertical-scale": current => current.toFixed(2),
    "cave-max-depth": current => `${current} blocks`,
    "cave-start-offset": current => `${current} blocks`,
    "cave-smoothing": current => current.toFixed(2),
    "river-width": current => `${current} blocks`,
    "river-depth": current => `${current} blocks`,
    "river-smoothing": current => current.toFixed(2),
    "biome-region-size-input": current => `${Math.round(current * 100)}%`,
    "biome-noise-scale": current => current.toFixed(3),
    "biome-noise-octaves": current => `${current} layers`,
    "biome-noise-persistence": current => current.toFixed(2)
  };
  output.textContent = formatters[range.id]
    ? formatters[range.id](value)
    : `${value} blocks`;
}

function updateMapSize() {
  scheduleMapRender();
}

function constrainHeightInputs(changedId = "") {
  const worldMinInput = required("#world-min-y");
  const worldMaxInput = required("#world-max-y");
  const minInput = required("#min-height");
  const maxInput = required("#max-height");
  const waterInput = required("#water-level");
  let worldMin = Math.max(-64, Math.min(318, Number(worldMinInput.value)));
  let worldMax = Math.max(-63, Math.min(319, Number(worldMaxInput.value)));
  if (worldMin >= worldMax) {
    if (changedId === "world-min-y") worldMax = Math.min(319, worldMin + 1);
    else worldMin = Math.max(-64, worldMax - 1);
  }
  worldMinInput.value = String(worldMin);
  worldMaxInput.value = String(worldMax);
  worldMinInput.max = String(worldMax - 1);
  worldMaxInput.min = String(worldMin + 1);

  let minimum = Number(minInput.value);
  let maximum = Number(maxInput.value);
  minimum = Math.max(worldMin, Math.min(worldMax - 1, minimum));
  maximum = Math.max(minimum + 1, Math.min(worldMax, maximum));
  if (maximum > worldMax) {
    maximum = worldMax;
    minimum = Math.min(minimum, maximum - 1);
  }
  minInput.min = String(worldMin);
  minInput.max = String(worldMax - 1);
  maxInput.min = String(minimum + 1);
  maxInput.max = String(worldMax);
  minInput.value = String(minimum);
  maxInput.value = String(maximum);
  waterInput.min = String(minimum);
  waterInput.max = String(maximum);
  const water = Math.max(minimum, Math.min(maximum, Number(waterInput.value)));
  if (Number(waterInput.value) !== water) waterInput.value = String(water);
  [minInput, maxInput, waterInput].forEach(updateRange);
}

function renderBlockList() {
  const list = required("#block-list");
  const sortedBlocks = [...blockSlots].sort((a, b) => a.layer - b.layer);
  list.replaceChildren();
  sortedBlocks.forEach(block => {
    const row = document.createElement("div");
    row.className = "block-entry";
    const layer = document.createElement("span");
    layer.className = "block-layer-number";
    layer.textContent = String(block.layer);
    layer.tabIndex = 0;
    layer.setAttribute("role", "button");
    layer.setAttribute("aria-label", `Edit layer number ${block.layer}`);
    layer.title = "Click to edit layer number";
    const beginLayerEdit = () => editBlockLayerInline(block, layer);
    layer.addEventListener("click", beginLayerEdit);
    layer.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      beginLayerEdit();
    });
    const copy = document.createElement("div");
    copy.className = "block-entry-copy";
    const id = document.createElement("code");
    id.textContent = block.id;
    const tags = document.createElement("span");
    tags.className = "block-entry-tags";
    tags.textContent = (block.tags || [block.tag || "terrain"]).join(" · ");
    copy.append(id, tags);
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "maker-edit";
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", `Edit ${block.id}, layer ${block.layer}`);
    edit.addEventListener("click", () => editBlock(block));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "maker-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove layer ${block.layer}, ${block.id}`);
    remove.addEventListener("click", () => {
      const index = blockSlots.findIndex(entry => entry.layer === block.layer);
      if (index >= 0) blockSlots.splice(index, 1);
      if (editingBlockId === block.id) resetBlockEditor();
      renderBlockList();
      scheduleMapRender();
    });
    row.append(layer, copy, edit, remove);
    list.append(row);
  });
  required("#block-count").textContent = `${blockSlots.length} ${blockSlots.length === 1 ? "LAYER" : "LAYERS"}`;
}

function resetBlockEditor() {
  editingBlockId = null;
  required("#block-id-input").value = "";
  document.querySelectorAll('input[name="block-tag"]').forEach(input => {
    input.checked = input.value === "terrain";
  });
  required("#block-layer-input").value = String(Math.min(64, Math.max(-1, ...blockSlots.map(block => block.layer)) + 1));
  required("#block-add-button").textContent = "ADD / UPDATE LAYER";
  required("#block-cancel-button").hidden = true;
}

function editBlock(block) {
  editingBlockId = block.id;
  required("#block-id-input").value = block.id;
  required("#block-layer-input").value = String(block.layer);
  const tags = new Set(block.tags || [block.tag || "terrain"]);
  document.querySelectorAll('input[name="block-tag"]').forEach(input => {
    input.checked = tags.has(input.value);
  });
  required("#block-add-button").textContent = "SAVE BLOCK";
  required("#block-cancel-button").hidden = false;
  required("#block-status").textContent = `Editing ${block.id}.`;
  required("#block-id-input").focus();
}

function editBlockLayerInline(block, layerBadge) {
  const input = document.createElement("input");
  input.type = "number";
  input.min = "0";
  input.max = "64";
  input.step = "1";
  input.value = String(block.layer);
  input.className = "text-field block-layer-number-input";
  input.setAttribute("aria-label", `New layer number for ${block.id}`);
  let finished = false;

  const finish = commit => {
    if (finished) return;
    finished = true;
    if (commit) {
      const layer = Number(input.value);
      if (!Number.isInteger(layer) || layer < 0 || layer > 64) {
        required("#block-status").textContent = "Layer must be a whole number from 0 to 64.";
      } else if (blockSlots.some(entry => entry !== block && entry.layer === layer)) {
        required("#block-status").textContent = `Layer ${layer} is already assigned to another block.`;
      } else {
        block.layer = layer;
        if (editingBlockId === block.id) required("#block-layer-input").value = String(layer);
        required("#block-status").textContent = `Updated ${block.id} to layer ${layer}.`;
        scheduleMapRender();
      }
    }
    renderBlockList();
  };

  input.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
  layerBadge.replaceWith(input);
  input.focus();
  input.select();
}

function saveBlock() {
  const id = required("#block-id-input").value.trim();
  const layer = Number(required("#block-layer-input").value);
  const status = required("#block-status");
  const tags = [...document.querySelectorAll('input[name="block-tag"]:checked')].map(input => input.value);
  const editingIndex = editingBlockId === null
    ? -1
    : blockSlots.findIndex(block => block.id === editingBlockId);
  const targetLayerIndex = blockSlots.findIndex(block => block.layer === layer);

  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) {
    status.textContent = "Enter a valid namespaced block ID, such as minecraft:stone.";
    return;
  }
  if (!Number.isInteger(layer) || layer < 0 || layer > 64) {
    status.textContent = "Layer must be a whole number from 0 to 64.";
    return;
  }
  if (!tags.length) {
    status.textContent = "Select at least one block tag.";
    return;
  }
  if (blockSlots.some((block, index) =>
    index !== editingIndex && block.id === id && (editingIndex >= 0 || block.layer !== layer)
  )) {
    status.textContent = "Each block ID can be used in only one terrain layer.";
    return;
  }
  if (editingIndex >= 0 && targetLayerIndex >= 0 && targetLayerIndex !== editingIndex) {
    status.textContent = `Layer ${layer} is already assigned to another block.`;
    return;
  }
  if (editingBlockId !== null && editingIndex < 0) {
    status.textContent = "The block being edited no longer exists. Cancel and try again.";
    return;
  }

  const writeIndex = editingIndex >= 0 ? editingIndex : targetLayerIndex;
  const existing = editingIndex >= 0 ? blockSlots[editingIndex] : {};
  const block = { ...existing, id, layer, tag: tags[0], tags };
  if (writeIndex >= 0) blockSlots[writeIndex] = block;
  else blockSlots.push(block);
  resetBlockEditor();
  status.textContent = `Layer ${layer} set to ${id}.`;
  renderBlockList();
  scheduleMapRender();
}

function normalizeImportedBlocks(value, allowRepeatedStoneFill = false) {
  const entries = Array.isArray(value) ? value : value?.blocks;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 65) {
    throw new Error("Choose a JSON array of 1–65 blocks, or an object containing a blocks array.");
  }

  const blocks = entries.map((entry, index) => {
    const source = typeof entry === "string" ? { id: entry, layer: index, tags: ["terrain"] } : entry;
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      throw new Error(`Block ${index + 1} must be a block ID string or block object.`);
    }
    const id = typeof source.id === "string" ? source.id.trim() : "";
    const layer = source.layer === undefined ? index : Number(source.layer);
    const sourceTags = source.tags === undefined
      ? [typeof source.tag === "string" ? source.tag : "terrain"]
      : source.tags;
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) {
      throw new Error(`Block ${index + 1} has an invalid namespaced block ID.`);
    }
    if (!Number.isInteger(layer) || layer < 0 || layer > 64) {
      throw new Error(`Block ${index + 1} layer must be a whole number from 0 to 64.`);
    }
    if (!Array.isArray(sourceTags) || !sourceTags.length || sourceTags.some(tag => !allowedBlockTags.has(tag))) {
      throw new Error(`Block ${index + 1} must have one or more valid tags: ${[...allowedBlockTags].join(", ")}.`);
    }
    const tags = [...new Set(sourceTags)];
    return {
      ...source,
      id,
      layer,
      tag: tags[0],
      tags
    };
  });

  const uniqueBlocks = [];
  const seenIds = new Set();
  blocks.forEach(block => {
    if (seenIds.has(block.id) && allowRepeatedStoneFill && block.id === "minecraft:stone") return;
    seenIds.add(block.id);
    uniqueBlocks.push(block);
  });
  if (new Set(uniqueBlocks.map(block => block.id)).size !== uniqueBlocks.length) {
    throw new Error("Imported block IDs must be unique.");
  }
  if (new Set(uniqueBlocks.map(block => block.layer)).size !== uniqueBlocks.length) {
    throw new Error("Imported layer numbers must be unique.");
  }
  return uniqueBlocks.sort((a, b) => a.layer - b.layer);
}

function normalizeAppImportConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("The imported world configuration must be a JSON object.");
  }
  const worldTypeValue = config.worldType ?? "Continents";
  if (!["Continents", "Archipelago", "Superflat"].includes(worldTypeValue)) {
    throw new Error("The imported configuration has an unsupported world type.");
  }
  const radiusValue = config.generationRadiusChunks ?? (config.areaSize === undefined
    ? worldgenDefaults.generationRadiusChunks
    : Number(config.areaSize) / 32);
  const generationRadiusChunks = Number(radiusValue);
  if (!Number.isInteger(generationRadiusChunks) || generationRadiusChunks < 1 || generationRadiusChunks > 5) {
    throw new Error("The imported generation radius must be from 1 to 5 chunks.");
  }
  const surfaceType = config.surfaceType ?? config.noiseType ?? worldgenDefaults.noiseType;
  if (!["value", "simplex", "perlin", "cellular"].includes(surfaceType)) {
    throw new Error("The imported configuration has an unsupported surface type.");
  }
  const decorations = config.decorations && typeof config.decorations === "object" ? config.decorations : {};
  const structures = decorations.structures && typeof decorations.structures === "object"
    ? decorations.structures
    : {};
  return {
    ...config,
    worldType: worldTypeValue,
    generationRadiusChunks,
    surfaceType,
    blocks: normalizeImportedBlocks(config.blocks, Boolean(config._runtimeBlockLayers)),
    biomes: Array.isArray(config.biomes) ? config.biomes : [],
    decorations: {
      ...decorations,
      features: decorations.features && typeof decorations.features === "object" ? decorations.features : {},
      structures: {
        ...structures,
        customPlacements: Array.isArray(structures.customPlacements)
          ? structures.customPlacements
          : Array.isArray(decorations.customStructures) ? decorations.customStructures : []
      },
      customTrees: Array.isArray(decorations.customTrees) ? decorations.customTrees : [],
      customFlora: Array.isArray(decorations.customFlora) ? decorations.customFlora : []
    }
  };
}

function applyImportedConfig(config) {
  worldName.value = config.worldName || worldgenDefaults.worldName;
  worldSeed.value = String(config.seed ?? worldgenDefaults.seed);
  scriptApiVersionInput.value = config.scriptApiVersion || worldgenDefaults.scriptApiVersion;
  worldType = config.worldType;
  worldSize.value = String(config.generationRadiusChunks);
  required("#surface-type").value = config.surfaceType;
  document.querySelectorAll(".world-type").forEach(button => {
    const selected = button.dataset.worldType === worldType;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  const valueFields = {
    "#fractal-type": config.fractalType,
    "#scale": config.scale,
    "#persistence": config.persistence,
    "#lacunarity": config.lacunarity,
    "#octaves": config.octaves,
    "#min-height": config.minHeight,
    "#max-height": config.maxHeight,
    "#world-min-y": config.minY,
    "#world-max-y": config.maxY,
    "#water-level": config.waterLevel,
    "#amplitude": config.amplitude,
    "#mountain-base-y": config.mountainBaseY,
    "#mountain-max-height": config.mountainMaxHeight,
    "#mountain-smoothing": config.mountainSmoothing,
    "#cave-noise-type": config.caveType,
    "#cave-frequency": config.caveFrequency,
    "#cave-octaves": config.caveOctaves,
    "#cave-persistence": config.cavePersistence,
    "#cave-lacunarity": config.caveLacunarity,
    "#cave-threshold": config.caveThreshold,
    "#cave-vertical-scale": config.caveVerticalScale,
    "#cave-max-depth": config.caveMaxDepth,
    "#cave-start-offset": config.caveStartOffset,
    "#cave-smoothing": config.caveSmoothing,
    "#river-width": config.riverWidth,
    "#river-depth": config.riverDepth,
    "#river-smoothing": config.riverSmoothing
  };
  Object.entries(valueFields).forEach(([selector, value]) => {
    if (value !== undefined && value !== null) required(selector).value = String(value);
  });

  const checkboxFields = {
    "#mountains-enabled": config.mountainsEnabled,
    "#random-cliffs-enabled": config.randomCliffsEnabled,
    "#shore-ridges-enabled": config.shoreRidgesEnabled,
    "#caves-enabled": config.cavesEnabled,
    "#cave-mountains-enabled": config.caveMountainsEnabled,
    "#cave-cliffs-enabled": config.caveCliffsEnabled,
    "#cave-shore-ridges-enabled": config.caveShoreRidgesEnabled,
    "#island": config.island,
    "#ridged": config.ridged,
    "#warp": config.warp,
    "#water": config.water,
    "#feature-roads": config.decorations.features.roads,
    "#feature-rivers": config.decorations.features.rivers,
    "#feature-flora": config.decorations.features.flora,
    "#feature-ponds": config.decorations.features.ponds,
    "#feature-farms": config.decorations.features.farms,
    "#feature-custom-trees": config.decorations.features.customTrees,
    "#feature-custom-flora": config.decorations.features.customFlora,
    "#structure-catalog": config.decorations.structures.catalog,
    "#structure-settlement-lots": config.decorations.structures.settlementLots,
    "#structure-village": config.decorations.structures.village,
    "#structure-city": config.decorations.structures.city,
    "#structure-airport": config.decorations.structures.airport,
    "#structure-military": config.decorations.structures.military
  };
  Object.entries(checkboxFields).forEach(([selector, checked]) => {
    if (typeof checked === "boolean") required(selector).checked = checked;
  });

  blockSlots.splice(0, blockSlots.length, ...config.blocks);
  resetBlockEditor();
  renderBlockList();
  const presetNames = new Set(Object.keys(biomeColors));
  const importedBiomes = config.biomes.length ? config.biomes : [...presetNames].map(name => ({
    name,
    y: config.minHeight,
    priority: 0,
    color: biomeColors[name],
    regionSize: 1
  }));
  selectedBiomes.clear();
  customBiomes.splice(0, customBiomes.length);
  importedBiomes.forEach(biome => {
    if (presetNames.has(biome.name)) selectedBiomes.add(biome.name);
    else customBiomes.push({ ...biome });
  });
  document.querySelectorAll(".biome-chip").forEach(button => {
    const selected = selectedBiomes.has(button.dataset.biome);
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
    button.querySelector("span").textContent = selected ? "✓" : "+";
  });
  resetBiomeForm();
  customStructures.splice(0, customStructures.length, ...config.decorations.structures.customPlacements);
  customTrees.splice(0, customTrees.length, ...config.decorations.customTrees);
  customFlora.splice(0, customFlora.length, ...config.decorations.customFlora);
  renderCustomBiomes();
  renderStructures();
  renderCustomEntries("#custom-tree-list", customTrees, tree =>
    `${tree.minHeight}–${tree.maxHeight} blocks · ${tree.canopyShape} canopy · ${tree.canopyBlock}`, "tree");
  renderCustomEntries("#custom-flora-list", customFlora, flora =>
    `${flora.mode} · ${flora.block} · spread ${flora.spread}`, "flora");
  required("#river-biome").value = config.riverBiome || "*";
  required("#river-settings").open = Boolean(config.decorations.features.rivers);

  constrainHeightInputs();
  document.querySelectorAll('input[type="range"]').forEach(updateRange);
  updateSummary();
  scheduleMapRender();
}

function biomeNames() {
  return [...selectedBiomes, ...customBiomes.map(biome => biome.name)];
}

function refreshBiomeSelects() {
  [
    ["#river-biome", "Global · any biome"],
    ["#structure-biome-select", "Global · any biome"]
  ].forEach(([selector, label]) => {
    const select = required(selector);
    const current = select.value || "*";
    select.replaceChildren(new Option(label, "*"));
    biomeNames().forEach(name => select.add(new Option(name, name)));
    select.value = biomeNames().includes(current) ? current : "*";
  });
}

function resetBiomeForm() {
  editingBiome = -1;
  required("#biome-name-input").value = "";
  required("#biome-y-input").value = "62";
  required("#biome-priority-input").value = "0";
  required("#biome-color-input").value = "#d6b66f";
  required("#biome-region-size-input").value = "1";
  required("#biome-custom-noise").checked = false;
  required("#biome-custom-noise-fields").hidden = true;
  required("#biome-noise-type").value = "value";
  required("#biome-noise-scale").value = "0.012";
  required("#biome-noise-octaves").value = "4";
  required("#biome-noise-persistence").value = "0.48";
  required("#biome-save-button").textContent = "Add biome";
  required("#biome-cancel-button").hidden = true;
  required("#biome-status").textContent = "At least one biome must remain selected.";
  document.querySelectorAll("#biome-region-size-input, #biome-noise-scale, #biome-noise-octaves, #biome-noise-persistence")
    .forEach(updateRange);
}

function renderCustomBiomes() {
  const list = required("#custom-biome-list");
  list.replaceChildren();
  customBiomes.forEach((biome, index) => {
    const row = document.createElement("div");
    row.className = "maker-list-entry";
    const swatch = document.createElement("span");
    swatch.className = "biome-swatch";
    swatch.style.backgroundColor = biome.color;
    const description = document.createElement("span");
    description.className = "maker-entry-copy";
    const name = document.createElement("strong");
    name.textContent = biome.name;
    const details = document.createElement("small");
    details.textContent = `Y ≥ ${biome.y} · priority ${biome.priority} · ${Math.round(biome.regionSize * 100)}% region`;
    description.append(name, details);
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "maker-edit";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => {
      editingBiome = index;
      required("#biome-name-input").value = biome.name;
      required("#biome-y-input").value = String(biome.y);
      required("#biome-priority-input").value = String(biome.priority);
      required("#biome-color-input").value = biome.color;
      required("#biome-region-size-input").value = String(biome.regionSize);
      required("#biome-custom-noise").checked = Boolean(biome.customNoise);
      required("#biome-custom-noise-fields").hidden = !biome.customNoise;
      required("#biome-noise-type").value = biome.noiseType || "value";
      required("#biome-noise-scale").value = String(biome.noiseScale || 0.012);
      required("#biome-noise-octaves").value = String(biome.noiseOctaves || 4);
      required("#biome-noise-persistence").value = String(biome.noisePersistence || 0.48);
      required("#biome-save-button").textContent = "Update biome";
      required("#biome-cancel-button").hidden = false;
      required("#biome-status").textContent = `Editing "${biome.name}".`;
      [required("#biome-region-size-input"), required("#biome-noise-scale"), required("#biome-noise-octaves"), required("#biome-noise-persistence")].forEach(updateRange);
      required("#biome-name-input").focus();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "maker-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${biome.name}`);
    remove.addEventListener("click", () => {
      if (customBiomes.length === 1 && selectedBiomes.size === 0) {
        required("#biome-status").textContent = "Keep at least one preset or custom biome.";
        return;
      }
      customBiomes.splice(index, 1);
      if (editingBiome === index) resetBiomeForm();
      else if (editingBiome > index) editingBiome -= 1;
      renderCustomBiomes();
      refreshBiomeSelects();
      scheduleMapRender();
    });
    row.append(swatch, description, edit, remove);
    list.append(row);
  });
  required("#custom-biome-count").textContent = `${customBiomes.length} ${customBiomes.length === 1 ? "BIOME" : "BIOMES"}`;
  refreshBiomeSelects();
}

function saveBiome() {
  const name = required("#biome-name-input").value.trim().slice(0, 32);
  const y = Number(required("#biome-y-input").value);
  const priority = Number(required("#biome-priority-input").value);
  const regionSize = Number(required("#biome-region-size-input").value);
  const color = required("#biome-color-input").value;
  const status = required("#biome-status");
  const duplicate = [
    ...Object.keys(biomeColors),
    ...customBiomes.filter((_biome, index) => index !== editingBiome).map(biome => biome.name)
  ].some(entry => entry.toLowerCase() === name.toLowerCase());
  if (!name) status.textContent = "Enter a biome name before saving.";
  else if (duplicate) status.textContent = "Biome names must be unique.";
  else if (!Number.isInteger(y) || y < -63 || y > 319) status.textContent = "Start Y must be a whole number from -63 to 319.";
  else if (!Number.isInteger(priority) || priority < -1000 || priority > 1000) status.textContent = "Priority must be a whole number from -1000 to 1000.";
  else if (!Number.isFinite(regionSize) || regionSize < 0.25 || regionSize > 4) status.textContent = "Region weight must be between 25% and 400%.";
  else if (!/^#[0-9a-f]{6}$/i.test(color)) status.textContent = "Choose a valid map color.";
  else {
    const customNoise = required("#biome-custom-noise").checked;
    const biome = {
      name, y, priority, regionSize, color, customNoise,
      noiseType: required("#biome-noise-type").value,
      noiseScale: Number(required("#biome-noise-scale").value),
      noiseOctaves: Number(required("#biome-noise-octaves").value),
      noisePersistence: Number(required("#biome-noise-persistence").value)
    };
    if (editingBiome < 0) customBiomes.push(biome);
    else customBiomes[editingBiome] = biome;
    resetBiomeForm();
    renderCustomBiomes();
    scheduleMapRender();
  }
}

function renderStructures() {
  const list = required("#structure-list");
  list.replaceChildren();
  customStructures.forEach((structure, index) => {
    const row = document.createElement("div");
    row.className = "maker-list-entry";
    const copy = document.createElement("span");
    copy.className = "maker-entry-copy";
    const name = document.createElement("strong");
    name.textContent = structure.id;
    const details = document.createElement("small");
    details.textContent = `${structure.biome === "*" ? "Any biome" : structure.biome} · every ${structure.spacing} blocks`;
    copy.append(name, details);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "maker-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${structure.id}`);
    remove.addEventListener("click", () => {
      customStructures.splice(index, 1);
      renderStructures();
    });
    row.append(copy, remove);
    list.append(row);
  });
  required("#structure-count").textContent = `${customStructures.length} ${customStructures.length === 1 ? "STRUCTURE" : "STRUCTURES"}`;
}

function renderCustomEntries(listId, entries, describe, kind) {
  const list = required(listId);
  list.replaceChildren();
  entries.forEach((entry, index) => {
    const row = document.createElement("div");
    row.className = "maker-list-entry";
    const copy = document.createElement("span");
    copy.className = "maker-entry-copy";
    const name = document.createElement("strong");
    name.textContent = entry.name;
    const details = document.createElement("small");
    details.textContent = describe(entry);
    copy.append(name, details);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "maker-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${entry.name}`);
    remove.addEventListener("click", () => {
      entries.splice(index, 1);
      renderCustomEntries(listId, entries, describe, kind);
      scheduleMapRender();
    });
    row.append(copy, remove);
    list.append(row);
  });
  if (kind === "tree") {
    required("#custom-tree-status").textContent = `${entries.length} tree ${entries.length === 1 ? "template" : "templates"} configured.`;
  } else {
    required("#custom-flora-status").textContent = `${entries.length} flora ${entries.length === 1 ? "template" : "templates"} configured.`;
  }
}

stepButtons.forEach(button => button.addEventListener("click", () => setStep(button.dataset.step)));
sidebarToggle.setAttribute("aria-expanded", "true");
sidebarToggle.addEventListener("click", () => {
  const collapsed = document.body.classList.toggle("sidebar-collapsed");
  sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  sidebarToggle.setAttribute("aria-label", collapsed ? "Expand menu" : "Collapse menu");
  sidebarToggle.title = collapsed ? "Expand menu" : "Collapse menu";
});

themeToggle.addEventListener("click", () => {
  const dark = document.body.classList.toggle("theme-dark");
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  themeToggle.title = dark ? "Light mode" : "Dark mode";
  themeToggle.textContent = dark ? "☼" : "◐";
});

document.querySelectorAll(".world-type").forEach(button => {
  button.setAttribute("aria-pressed", String(button.dataset.worldType === worldType));
  button.addEventListener("click", () => {
    worldType = button.dataset.worldType;
    document.querySelectorAll(".world-type").forEach(option => {
      const selected = option === button;
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-pressed", String(selected));
    });
    scheduleMapRender();
  });
});

document.querySelectorAll(".biome-chip").forEach(button => {
  button.setAttribute("aria-pressed", String(selectedBiomes.has(button.dataset.biome)));
  button.addEventListener("click", () => {
    const biome = button.dataset.biome;
    if (selectedBiomes.has(biome)) {
      if (selectedBiomes.size === 1 && customBiomes.length === 0) {
        showToast("Keep at least one biome selected.");
        return;
      }
      selectedBiomes.delete(biome);
    } else {
      selectedBiomes.add(biome);
    }

    const selected = selectedBiomes.has(biome);
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
    button.querySelector("span").textContent = selected ? "✓" : "+";
    refreshBiomeSelects();
    scheduleMapRender();
  });
});

worldName.addEventListener("input", updateSummary);
worldSeed.addEventListener("input", () => {
  updateSummary();
  scheduleMapRender();
});
required("#random-seed").addEventListener("click", () => {
  worldSeed.value = Math.floor(Math.random() * 2000000000) - 1000000000;
  worldSeed.dispatchEvent(new Event("input", { bubbles: true }));
});

document.querySelectorAll('input[type="range"]').forEach(range => {
  updateRange(range);
  range.addEventListener("input", () => {
    if (["min-height", "max-height", "water-level"].includes(range.id)) constrainHeightInputs(range.id);
    updateRange(range);
    scheduleMapRender();
  });
});
["#world-min-y", "#world-max-y"].forEach(selector => {
  required(selector).addEventListener("input", event => {
    constrainHeightInputs(event.currentTarget.id);
    scheduleMapRender();
  });
});
document.querySelectorAll(
  "#mountains-enabled, #random-cliffs-enabled, #shore-ridges-enabled, #caves-enabled, " +
  "#cave-mountains-enabled, #cave-cliffs-enabled, #cave-shore-ridges-enabled, " +
  "#island, #warp, #ridged, #water, #feature-roads, #feature-rivers, #feature-flora, " +
  "#feature-ponds, #feature-farms, #feature-custom-trees, #feature-custom-flora, " +
  "#structure-catalog, #structure-settlement-lots, #structure-village, #structure-city, " +
  "#structure-airport, #structure-military"
).forEach(toggle => toggle.addEventListener("change", () => {
  if (toggle.id === "feature-rivers") required("#river-settings").open = toggle.checked;
  scheduleMapRender();
}));
document.querySelectorAll(
  "#surface-type, #fractal-type, #cave-noise-type, #biome-noise-type, #river-biome, #structure-biome-select"
).forEach(select => {
  select.addEventListener("change", scheduleMapRender);
});
required("#biome-custom-noise").addEventListener("change", event => {
  required("#biome-custom-noise-fields").hidden = !event.currentTarget.checked;
});
required("#biome-save-button").addEventListener("click", saveBiome);
required("#biome-cancel-button").addEventListener("click", resetBiomeForm);
required("#block-add-button").addEventListener("click", saveBlock);
required("#block-cancel-button").addEventListener("click", () => {
  resetBlockEditor();
  required("#block-status").textContent = "Block edit cancelled.";
});
const blockImportButton = required("#block-import-button");
const blockImportFile = required("#block-import-file");
blockImportButton.addEventListener("click", () => blockImportFile.click());
blockImportFile.addEventListener("change", async () => {
  const file = blockImportFile.files?.[0];
  if (!file) return;
  const status = required("#world-import-status");
  try {
    const config = normalizeAppImportConfig(await readWorldConfigFile(file));
    applyImportedConfig(config);
    status.textContent = `Imported world settings from ${file.name}. Review them before exporting.`;
  } catch (error) {
    status.textContent = `Import failed: ${error.message || String(error)}`;
    console.error("Could not import world settings.", error);
  } finally {
    blockImportFile.value = "";
  }
});
required("#structure-add-button").addEventListener("click", () => {
  const id = required("#structure-id").value.trim();
  const spacing = Number(required("#structure-spacing").value);
  const biome = required("#structure-biome-select").value || "*";
  const status = required("#structure-status");
  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) {
    status.textContent = "Enter a valid namespaced structure ID, such as my_pack:ruins.";
    return;
  }
  if (!Number.isInteger(spacing) || spacing < 32 || spacing > 1024) {
    status.textContent = "Spacing must be a whole number from 32 to 1024 blocks.";
    return;
  }
  if (customStructures.some(structure => structure.id === id)) {
    status.textContent = "That structure ID is already in the list.";
    return;
  }
  customStructures.push({ id, biome, spacing });
  required("#structure-id").value = "";
  status.textContent = "Placement saved. The matching .mcstructure asset must be supplied in the behavior pack.";
  renderStructures();
});
required("#add-custom-tree").addEventListener("click", () => {
  const name = required("#custom-tree-name").value.trim();
  const minHeight = Number(required("#custom-tree-min-height").value);
  const maxHeight = Number(required("#custom-tree-max-height").value);
  const logThickness = Number(required("#custom-tree-log-thickness").value);
  const trunkThickness = Number(required("#custom-tree-trunk-thickness").value);
  const canopySize = Number(required("#custom-tree-canopy-size").value);
  const canopyBlock = required("#custom-tree-canopy-block").value.trim();
  const logBlock = required("#custom-tree-log-block").value.trim();
  const trunkBlock = required("#custom-tree-trunk-block").value.trim();
  const blockIdPattern = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
  const status = required("#custom-tree-status");
  if (!name || ![canopyBlock, logBlock, trunkBlock].every(id => blockIdPattern.test(id))) {
    status.textContent = "Enter a name and valid namespaced IDs for canopy, branch, and trunk blocks.";
    return;
  }
  if (!Number.isInteger(minHeight) || !Number.isInteger(maxHeight) || minHeight < 3 || maxHeight > 64 || minHeight > maxHeight) {
    status.textContent = "Tree heights must be whole numbers from 3 to 64, with maximum at least minimum.";
    return;
  }
  if (![logThickness, trunkThickness].every(value => Number.isInteger(value) && value >= 1 && value <= 3)
    || !Number.isInteger(canopySize) || canopySize < 1 || canopySize > 8) {
    status.textContent = "Branch and trunk thickness must be 1–3; canopy size must be 1–8.";
    return;
  }
  customTrees.push({
    name: name.slice(0, 32),
    minHeight,
    maxHeight,
    logThickness,
    trunkThickness,
    canopyShape: required("#custom-tree-canopy-shape").value,
    canopySize,
    canopyBlock,
    logBlock,
    trunkBlock
  });
  required("#feature-custom-trees").checked = true;
  required("#custom-tree-name").value = "";
  renderCustomEntries("#custom-tree-list", customTrees, tree =>
    `${tree.minHeight}–${tree.maxHeight} blocks · ${tree.canopyShape} canopy · ${tree.canopyBlock}`, "tree");
  scheduleMapRender();
});
required("#add-custom-flora").addEventListener("click", () => {
  const name = required("#custom-flora-name").value.trim();
  const block = required("#custom-flora-block").value.trim();
  const mode = required("#custom-flora-mode").value;
  const spread = Number(required("#custom-flora-spread").value);
  const amount = Number(required("#custom-flora-amount").value);
  const oreShape = required("#custom-flora-ore-shape").value;
  const status = required("#custom-flora-status");
  if (!name || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(block)) {
    status.textContent = "Enter a name and a valid namespaced flora block ID.";
    return;
  }
  if (!Number.isInteger(spread) || spread < 1 || spread > 128) {
    status.textContent = "Spread must be a whole number from 1 to 128.";
    return;
  }
  if (mode === "ores" && (!Number.isInteger(amount) || amount < 1 || amount > 64)) {
    status.textContent = "Ore size must be a whole number from 1 to 64 blocks.";
    return;
  }
  customFlora.push({ name: name.slice(0, 32), block, mode, spread, amount, oreShape });
  required("#feature-custom-flora").checked = true;
  required("#custom-flora-name").value = "";
  renderCustomEntries("#custom-flora-list", customFlora, flora =>
    `${flora.mode} · ${flora.block} · spread ${flora.spread}`, "flora");
  scheduleMapRender();
});
const mapLayers = required("#map-layers");
gridOverlay.classList.toggle("is-hidden", mapLayers.getAttribute("aria-pressed") !== "true");
mapLayers.addEventListener("click", event => {
  const button = event.currentTarget;
  const active = button.getAttribute("aria-pressed") !== "true";
  button.setAttribute("aria-pressed", String(active));
  gridOverlay.classList.toggle("is-hidden", !active);
});
mapStage.addEventListener("pointerdown", event => {
  if (zoom <= 1 || event.button !== 0 || (event.target !== mapStage && event.target !== canvas)) return;
  mapDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    panX: mapPanX,
    panY: mapPanY
  };
  mapStage.setPointerCapture(event.pointerId);
  mapStage.classList.add("is-dragging");
  event.preventDefault();
});
mapStage.addEventListener("pointermove", event => {
  if (!mapDrag || event.pointerId !== mapDrag.pointerId) return;
  mapPanX = mapDrag.panX + event.clientX - mapDrag.startX;
  mapPanY = mapDrag.panY + event.clientY - mapDrag.startY;
  constrainMapPan();
  applyMapTransform();
});
const finishMapDrag = event => {
  if (!mapDrag || event.pointerId !== mapDrag.pointerId) return;
  mapDrag = null;
  mapStage.classList.remove("is-dragging");
};
mapStage.addEventListener("pointerup", finishMapDrag);
mapStage.addEventListener("pointercancel", finishMapDrag);
mapStage.addEventListener("lostpointercapture", finishMapDrag);
mapStage.addEventListener("keydown", event => {
  if (zoom <= 1) return;
  const movement = event.shiftKey ? 80 : 32;
  const directions = {
    ArrowLeft: [-movement, 0],
    ArrowRight: [movement, 0],
    ArrowUp: [0, -movement],
    ArrowDown: [0, movement]
  };
  const direction = directions[event.key];
  if (!direction) return;
  event.preventDefault();
  mapPanX += direction[0];
  mapPanY += direction[1];
  constrainMapPan();
  applyMapTransform();
});
required("#zoom-in").addEventListener("click", () => {
  setMapZoom(zoom * 1.25);
});
required("#zoom-out").addEventListener("click", () => {
  setMapZoom(zoom / 1.25);
});
required("#map-fit").addEventListener("click", () => {
  zoom = 1;
  mapPanX = 0;
  mapPanY = 0;
  applyMapTransform();
  updateMapScale();
  showToast("Map fit to view.");
});
required("#map-menu").addEventListener("click", () => showToast("Map options are ready to customize."));

function terrainCanvasPngBytes() {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) {
        reject(new Error("Could not encode the terrain map as a PNG."));
        return;
      }
      blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)), reject);
    }, "image/png");
  });
}

required("#export-button").addEventListener("click", async event => {
  const button = event.currentTarget;
  const label = button.textContent;
  const status = required("#export-status");
  button.disabled = true;
  button.textContent = "Building world pack…";
  const offlineFileMode = window.location.protocol === "file:";
  status.textContent = offlineFileMode
    ? "Creating pack_icon.png and generating standalone terrain and caves. Serve this page over HTTP to bundle biome, feature, and structure behavior."
    : "Creating pack_icon.png and generating your Bedrock behavior pack with the selected features.";

  try {
    const config = readConfig();
    const packIcon = await terrainCanvasPngBytes();
    const pack = await createWorldPack(config, packIcon);
    const url = URL.createObjectURL(pack);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${config.worldName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "world"}.mcpack`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = offlineFileMode
      ? "Standalone terrain pack with pack_icon.png downloaded. Use a local web server for full biome, feature, and structure generation."
      : "World pack with pack_icon.png downloaded. Activate it in a Bedrock world to generate terrain and configured content.";
  } catch (error) {
    status.textContent = `Export failed: ${error.message || String(error)}`;
    console.error("Could not build the Bedrock world pack.", error);
    showToast("Export failed. See the status message for details.");
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});

constrainHeightInputs();
renderBlockList();
renderCustomBiomes();
renderStructures();
renderCustomEntries("#custom-tree-list", customTrees, tree =>
  `${tree.minHeight}–${tree.maxHeight} blocks · ${tree.canopyShape} canopy · ${tree.canopyBlock}`, "tree");
renderCustomEntries("#custom-flora-list", customFlora, flora =>
  `${flora.mode} · ${flora.block} · spread ${flora.spread}`, "flora");
updateMapSize();
updateSummary();
setStep("world");

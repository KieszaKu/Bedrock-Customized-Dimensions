import { caveCarvesAt, noise2, riverStrengthAt, sampleHeight, selectBiomeAt } from "./noise.js";
import { createDayzBundle } from "./bedrock-bundle.mjs";

const defaults = {
  //surfaceType
  surfaceType: "value",
  worldName: "LibDim World",
  scriptApiVersion: "2.12.0",
  seed: 24816,
  noiseType: "value",
  water: true,
  scale: 0.012,
  minHeight: 26,
  maxHeight: 130,
  waterLevel: 62,
  amplitude: 52,
  octaves: 5,
  persistence: 0.48,
  lacunarity: 2,
  fractalType: "fbm",
  //caverns
  cavesEnabled: true,
  caveType: "value",
  caveFrequency: 0.035,
  caveOctaves: 3,
  cavePersistence: 0.5,
  caveLacunarity: 2,
  caveThreshold: 0.1,
  caveVerticalScale: 0.7,
  caveMaxDepth: 48,
  caveStartOffset: 0,
  caveSmoothing: 0.5,
  caveMountainsEnabled: false,
  caveCliffsEnabled: false,
  caveShoreRidgesEnabled: false,
  //Amplified terrain
  mountainsEnabled: false,
  mountainBaseY: 80,
  mountainMaxHeight: 72,
  mountainSmoothing: 0.5,
  randomCliffsEnabled: false,
  shoreRidgesEnabled: false,
  riverWidth: 14,
  riverDepth: 10,
  riverSmoothing: 0.6,
  riverBiome: "*",
  island: true,
  ridged: false,
  warp: true,
 //misc
  areaSize: 160,
  generationRadiusChunks: 5,
  minY: -64,
  maxY: 319
};

const sliders = {
  scale: { input: "scale", output: "scale-value", format: value => Number(value).toFixed(3) },
  minHeight: { input: "min-height", output: "min-height-value", format: value => `${value} Y` },
  maxHeight: { input: "max-height", output: "max-height-value", format: value => `${value} Y` },
  waterLevel: { input: "water-level", output: "water-level-value", format: value => `${value} Y` },
  amplitude: { input: "amplitude", output: "amplitude-value", format: value => `${value} blocks` },
  octaves: { input: "octaves", output: "octaves-value", format: value => value },
  persistence: { input: "persistence", output: "persistence-value", format: value => Number(value).toFixed(2) },
  lacunarity: { input: "lacunarity", output: "lacunarity-value", format: value => Number(value).toFixed(2) },
  caveFrequency: { input: "cave-frequency", output: "cave-frequency-value", format: value => Number(value).toFixed(3) },
  caveOctaves: { input: "cave-octaves", output: "cave-octaves-value", format: value => value },
  cavePersistence: { input: "cave-persistence", output: "cave-persistence-value", format: value => Number(value).toFixed(2) },
  caveLacunarity: { input: "cave-lacunarity", output: "cave-lacunarity-value", format: value => Number(value).toFixed(2) },
  caveThreshold: { input: "cave-threshold", output: "cave-threshold-value", format: value => Number(value).toFixed(2) },
  caveVerticalScale: { input: "cave-vertical-scale", output: "cave-vertical-scale-value", format: value => Number(value).toFixed(2) },
  caveMaxDepth: { input: "cave-max-depth", output: "cave-max-depth-value", format: value => `${value} blocks` },
  caveStartOffset: { input: "cave-start-offset", output: "cave-start-offset-value", format: value => `${value} blocks` },
  caveSmoothing: { input: "cave-smoothing", output: "cave-smoothing-value", format: value => Number(value).toFixed(2) },
  mountainBaseY: { input: "mountain-base-y", output: "mountain-base-y-value", format: value => `${value} Y` },
  mountainMaxHeight: { input: "mountain-max-height", output: "mountain-max-height-value", format: value => `${value} blocks` },
  mountainSmoothing: { input: "mountain-smoothing", output: "mountain-smoothing-value", format: value => Number(value).toFixed(2) },
  areaSize: { input: "area-size", output: "area-size-value", format: value => `${value} × ${value}` }
};

const checks = ["island", "ridged", "warp", "water"];
const blockSlots = [];
const blockTagOptions = [
  { value: "terrain", label: "Terrain layer" },
  { value: "noise", label: "Noise material" },
  { value: "decoration", label: "Decoration" },
  { value: "stored_biome", label: "Stored biome surface" },
  { value: "coast", label: "Coast modifier" }
];
const decorationOptions = {
  features: [
    { key: "roads", label: "Road network, roads, streets & bridges" },
    { key: "rivers", label: "Custom rivers" },
    { key: "flora", label: "Flora & trees" },
    { key: "ponds", label: "Ponds" },
    { key: "farms", label: "Farms & fields" },
    { key: "customTrees", label: "Custom trees" },
    { key: "customFlora", label: "Custom flora" }
  ],
  structures: [
    { key: "catalog", label: "Structure catalog placement" },
    { key: "settlementLots", label: "Towns, props & lots" },
    { key: "village", label: "Villages" },
    { key: "city", label: "Cities" },
    { key: "airport", label: "Airports" },
    { key: "military", label: "Military sites" }
  ]
};
const selectedDecorations = new Set(
  Object.entries(decorationOptions).flatMap(([group, entries]) =>
    entries
      .filter(entry => !["customTrees", "customFlora", "rivers"].includes(entry.key))
      .map(entry => `${group}.${entry.key}`)
  )
);
let selectedBlockSlot = 0;
let pendingBlockTags = [];
const customTrees = [];
const customFlora = [];
const customStructures = [];
const biomeSlots = [];
let selectedBiomeSlot = -1;
let blockDefinitions = {};
let terrainTextures = {};
let resourceFiles = new Map();
let objectUrls = new Map();
let resourcePackHint = "";
const formatMeta = {
  bedrock: { file: "scripts/main.js", note: "Installable .mcpack · LibDim Bedrock world generator", tab: "tab-bedrock" },
  mcworld: { file: "generated-world.mcworld", note: "Pre-generated export requires a Bedrock LevelDB chunk writer.", tab: "tab-mcworld" },
  config: { file: "noise.config.json", note: "JSON · portable generator settings", tab: "tab-config" }
};

let activeFormat = "bedrock";
let activeNoiseType = defaults.noiseType;
let renderFrame = 0;
let previewRevision = 0;
let debugConfigRevision = 0;
const mapView = { zoom: 1, centerX: 0.5, centerZ: 0.5 };
let panStart = null;
let dayzPreviewModulePromise = null;
let dayzPreviewCache = null;
let noisePreviewCache = null;
const preview = typeof document === "undefined" ? null : document.querySelector("#terrain-preview");
const context = preview?.getContext("2d", { alpha: false }) ?? null;
const output = typeof document === "undefined" ? null : document.querySelector("#code-output");

function dimensionIdentifier(worldName) {
  const slug = worldName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return `libdim:${slug || "world"}`;
}

function findResourceFile(suffix) {
  const normalizedSuffix = suffix.toLowerCase();
  for (const [path, file] of resourceFiles) {
    if (path === normalizedSuffix || path.endsWith(`/${normalizedSuffix}`)) return file;
  }
  return null;
}

function firstTexturePath(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const path = firstTexturePath(item);
      if (path) return path;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  if (typeof value.path === "string") return value.path;
  if ("textures" in value) return firstTexturePath(value.textures);
  return null;
}

function getBlockTexture(blockId) {
  if (!blockId.startsWith("minecraft:")) return null;
  const name = blockId.slice("minecraft:".length);
  const definitionName = {
    oak_planks: "planks",
    spruce_planks: "planks",
    birch_planks: "planks",
    jungle_planks: "planks",
    acacia_planks: "planks",
    dark_oak_planks: "planks"
  }[name];
  const definition = blockDefinitions[name]
    || blockDefinitions[name.replace(/_block$/, "")]
    || blockDefinitions[definitionName];
  const faces = definition && definition.textures;
  const textureName = typeof faces === "string"
    ? faces
    : faces && (faces.up || faces.side || faces.down);
  const textureEntry = terrainTextures[textureName || name];
  const path = firstTexturePath(textureEntry) || firstTexturePath(textureName);
  if (!path) return null;

  const normalizedPath = path.replace(/\.png$/i, "").toLowerCase();
  const file = findResourceFile(`${normalizedPath}.png`)
    || findResourceFile(`${normalizedPath}.tga`)
    || findResourceFile(`${normalizedPath}.jpg`);
  if (!file) return null;
  if (!objectUrls.has(file)) objectUrls.set(file, URL.createObjectURL(file));
  return objectUrls.get(file);
}

function createPlaceholderIcon() {
  const icon = document.createElement("span");
  icon.className = "block-placeholder";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "◇";
  return icon;
}

function blockIdHint(blockId, textureUrl) {
  if (!blockId) return resourcePackHint || "Add a block ID or leave this bubble empty.";
  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(blockId)) {
    return "Use a namespaced ID, for example minecraft:stone.";
  }
  if (blockId === "minecraft:redstone") {
    return "minecraft:redstone is an item ID, not a block. Use minecraft:redstone_wire.";
  }
  if (!blockId.startsWith("minecraft:")) return "Custom namespace — showing placeholder icon.";
  if (textureUrl) return "Mojang resource-pack texture loaded.";
  return resourcePackHint || "No texture found. Load an unpacked vanilla resource-pack folder.";
}

function nextLayerNumber(excludingIndex = -1) {
  const used = new Set(blockSlots
    .map((block, index) => index === excludingIndex || !blockHasTag(block, "terrain") ? null : block.layer)
    .filter(Number.isInteger));
  for (let layer = 0; layer <= 64; layer += 1) {
    if (!used.has(layer)) return layer;
  }
  return -1;
}

function blockTags(block) {
  const tags = Array.isArray(block.tags) ? block.tags : [block.tag || "terrain"];
  return [...new Set(tags.map(tag => tag === "island_coast" ? "coast" : tag))];
}

function defaultBlockNoiseConfig() {
  return { type: "perlin", scale: 0.012, octaves: 4, persistence: 0.5, priority: 0 };
}

function normalizeBlockNoiseConfig(value) {
  const noise = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const numberOr = (key, fallback) => Number.isFinite(Number(noise[key])) ? Number(noise[key]) : fallback;
  return {
    type: ["value", "simplex", "perlin", "cellular"].includes(noise.type) ? noise.type : "perlin",
    scale: Math.max(0.003, Math.min(0.04, numberOr("scale", 0.012))),
    octaves: Math.max(1, Math.min(8, Math.trunc(numberOr("octaves", 4)))),
    persistence: Math.max(0.2, Math.min(0.8, numberOr("persistence", 0.5))),
    priority: Math.max(-1000, Math.min(1000, Math.trunc(numberOr("priority", 0))))
  };
}

function blockHasTag(block, tag) {
  return blockTags(block).includes(tag);
}

function setBlockTags(block, tags) {
  block.tags = [...new Set(tags)];
  block.tag = block.tags[0] || "";
}

function applyBlockTags(block, tags) {
  const previousTags = blockTags(block);
  const previousBiome = block.biome;
  setBlockTags(block, tags);
  if (blockHasTag(block, "coast") && !block.coastModes) {
    block.coastModes = { water: false, edge: true, underwater: true };
  }
  if (blockHasTag(block, "noise") && !block.noise) block.noise = defaultBlockNoiseConfig();
  if (blockHasTag(block, "flora") && !blockHasTag(block, "stored_biome") && !block.biome) block.biome = "*";
  const storedBiomeAlreadyUsed = blockSlots.some((other, index) =>
    index !== selectedBlockSlot && blockHasTag(other, "stored_biome") && other.biome === block.biome
  );
  if (blockHasTag(block, "stored_biome") && (
    !biomeSlots.some(biome => biome.name === block.biome) || storedBiomeAlreadyUsed
  )) {
    block.biome = biomeSlots.find(biome => !blockSlots.some((other, index) =>
      index !== selectedBlockSlot && blockHasTag(other, "stored_biome") && other.biome === biome.name
    ))?.name || "";
  }
  if (blockHasTag(block, "terrain") && blockSlots.some((other, index) =>
    index !== selectedBlockSlot && blockHasTag(other, "terrain") && other.layer === block.layer
  )) {
    const availableLayer = nextLayerNumber(selectedBlockSlot);
    if (availableLayer < 0) {
      setBlockTags(block, previousTags);
      block.biome = previousBiome;
      renderBlockSlots();
      document.getElementById("block-id-hint").textContent = "All terrain layer numbers from 0 to 64 are in use.";
      return;
    }
    block.layer = availableLayer;
  }
  renderBlockSlots();
  update();
}

function makeSelectionChip(label, onRemove) {
  const chip = document.createElement("span");
  chip.className = "multi-select-chip";
  const text = document.createElement("span");
  text.textContent = label;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "multi-select-chip-remove";
  remove.setAttribute("aria-label", `Remove ${label}`);
  remove.textContent = "×";
  remove.addEventListener("click", onRemove);
  chip.append(text, remove);
  return chip;
}

function renderBlockTagPicker(block) {
  const chips = document.getElementById("block-tag-chips");
  const select = document.getElementById("block-tag-select");
  const selectedTags = block ? blockTags(block) : pendingBlockTags;
  chips.replaceChildren();
  selectedTags.forEach(tag => {
    const option = blockTagOptions.find(entry => entry.value === tag);
    if (!option) return;
    chips.append(makeSelectionChip(option.label, () => {
      const tags = selectedTags.filter(value => value !== tag);
      if (!tags.length) {
        document.getElementById("block-id-hint").textContent = "Select at least one block tag.";
        return;
      }
      if (block) applyBlockTags(block, tags);
      else {
        pendingBlockTags = tags;
        renderBlockSlots();
      }
    }));
  });
  select.replaceChildren(new Option("Add a tag...", ""));
  blockTagOptions
    .filter(option => !selectedTags.includes(option.value))
    .forEach(option => select.add(new Option(option.label, option.value)));
}

function renderDecorationControls() {
  const entries = decorationOptions.features;
  const chips = document.getElementById("feature-chips");
  const select = document.getElementById("feature-select");
  chips.replaceChildren();
  entries.filter(entry => selectedDecorations.has(`features.${entry.key}`)).forEach(entry => {
    chips.append(makeSelectionChip(entry.label, () => {
      selectedDecorations.delete(`features.${entry.key}`);
      renderDecorationControls();
      update();
    }));
  });
  select.replaceChildren(new Option("Add a feature...", ""));
  entries
    .filter(entry => !selectedDecorations.has(`features.${entry.key}`))
    .forEach(entry => select.add(new Option(entry.label, entry.key)));
  document.getElementById("custom-tree-config").hidden = !selectedDecorations.has("features.customTrees");
  document.getElementById("custom-flora-config").hidden = !selectedDecorations.has("features.customFlora");
  document.getElementById("custom-river-config").hidden = !selectedDecorations.has("features.rivers");
  updateCustomFloraModeControls();
  renderCustomEntryLists();
  refreshDecorationBlockOptions();
  refreshStructureBiomeOptions();
  refreshRiverBiomeOptions();
  const standardEntries = [
    ...decorationOptions.features.filter(entry => !["customTrees", "customFlora", "rivers"].includes(entry.key))
      .map(entry => `features.${entry.key}`),
    ...decorationOptions.structures.map(entry => `structures.${entry.key}`)
  ];
  const standardEnabled = standardEntries.filter(key => selectedDecorations.has(key)).length;
  const customEnabled = ["features.customTrees", "features.customFlora", "features.rivers"]
    .filter(key => selectedDecorations.has(key)).length;
  const count = document.getElementById("decoration-count");
  count.textContent = standardEnabled === standardEntries.length
    ? customEnabled ? `ALL ENABLED · ${customEnabled} CUSTOM` : "ALL ENABLED"
    : `${standardEnabled}/${standardEntries.length} ENABLED`;
}

function refreshDecorationBlockOptions() {
  const ids = ["custom-tree-canopy-block", "custom-tree-log-block", "custom-tree-trunk-block", "custom-flora-block"];
  const options = blockSlots.filter(block => blockHasTag(block, "decoration"));
  ids.forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;
    const current = select.value;
    select.replaceChildren(new Option(options.length ? "Select a decoration block..." : "Tag a palette block as Decoration first", ""));
    options.forEach(block => select.add(new Option(block.id, block.id)));
    if (options.some(block => block.id === current)) select.value = current;
  });
}

function refreshStructureBiomeOptions() {
  const select = document.getElementById("structure-biome-select");
  if (!select) return;
  const current = select.value || "*";
  select.replaceChildren(new Option("Global · any biome", "*"));
  biomeSlots.forEach(biome => select.add(new Option(biome.name, biome.name)));
  select.value = biomeSlots.some(biome => biome.name === current) ? current : "*";
}

function refreshRiverBiomeOptions() {
  const select = document.getElementById("river-biome-select");
  if (!select) return;
  const current = select.value || "*";
  select.replaceChildren(new Option("Global · any biome", "*"));
  biomeSlots.forEach(biome => select.add(new Option(biome.name, biome.name)));
  select.value = biomeSlots.some(biome => biome.name === current) ? current : "*";
}

function updateCustomFloraModeControls() {
  const mode = document.getElementById("custom-flora-mode").value;
  document.getElementById("custom-flora-ore-settings").hidden = mode !== "ores";
}

function renderCustomEntryLists() {
  const render = (id, entries, describe, removeAt) => {
    const list = document.getElementById(id);
    list.replaceChildren();
    entries.forEach((entry, index) => {
      list.append(makeSelectionChip(describe(entry), () => {
        removeAt(index);
        renderCustomEntryLists();
        update();
      }));
    });
  };
  render("custom-tree-list", customTrees, tree => `${tree.name} · ${tree.minHeight}-${tree.maxHeight}h`, index => customTrees.splice(index, 1));
  render("custom-flora-list", customFlora, flora =>
    `${flora.name} · ${flora.mode} / ${flora.spread}${flora.mode === "ores" ? ` / ${flora.amount} blocks · ${flora.oreShape}` : ""}`,
  index => customFlora.splice(index, 1));
  render("custom-structure-list", customStructures, structure =>
    `${structure.id} · ${structure.biome === "*" ? "global" : structure.biome} / ${structure.spacing}b`,
  index => customStructures.splice(index, 1));
}

function renderBlockSlots() {
  const grid = document.getElementById("block-grid");
  const idInput = document.getElementById("block-id-input");
  const layerInput = document.getElementById("block-layer-input");
  const configFields = document.querySelector(".block-config-fields");
  const biomeWrap = document.getElementById("block-biome-wrap");
  const biomeInput = document.getElementById("block-biome-input");
  const count = document.getElementById("block-count");
  const currentBlock = blockSlots[selectedBlockSlot] || null;
  const currentId = currentBlock ? currentBlock.id : "";
  const textureUrl = getBlockTexture(currentId);
  const hint = document.getElementById("block-id-hint");
  const visibleSlots = [...blockSlots, null];

  grid.replaceChildren();
  visibleSlots.forEach((block, index) => {
    const blockId = block ? block.id : "";
    const slot = document.createElement("div");
    slot.className = "block-slot";
    if (index === selectedBlockSlot) slot.classList.add("selected");

    const bubble = document.createElement("button");
    bubble.type = "button";
    bubble.className = "block-bubble";
    const tags = block ? blockTags(block) : [];
    bubble.setAttribute("aria-label", block ? `Edit ${blockId}, tags ${tags.join(", ")}` : "Add a block ID");
    bubble.setAttribute("aria-pressed", String(index === selectedBlockSlot));
    if (block) bubble.title = `${blockId} · ${tags.join(", ")}${blockHasTag(block, "terrain") ? ` · layer ${block.layer}` : ""}`;
    if (blockId.startsWith("minecraft:")) {
      const imageUrl = getBlockTexture(blockId);
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = "";
        image.title = blockId;
        bubble.append(image);
      } else {
        bubble.append(createPlaceholderIcon());
      }
    } else {
      bubble.append(createPlaceholderIcon());
    }

    const name = document.createElement("span");
    name.className = "block-bubble-name";
    name.textContent = blockId ? blockId.replace(/^minecraft:/, "") : "ADD BLOCK";
    bubble.append(name);
    bubble.addEventListener("click", () => {
      const switchingToBlankSlot = !block && selectedBlockSlot !== index;
      selectedBlockSlot = index;
      if (switchingToBlankSlot) pendingBlockTags = [];
      renderBlockSlots();
      idInput.focus();
    });
    slot.append(bubble);

    if (block) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "block-remove";
      remove.setAttribute("aria-label", `Remove ${blockId}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        blockSlots.splice(index, 1);
        if (selectedBlockSlot > index) selectedBlockSlot -= 1;
        else if (selectedBlockSlot === index) selectedBlockSlot = Math.min(index, blockSlots.length);
        renderBlockSlots();
        update();
      });
      slot.append(remove);
    }
    grid.append(slot);
  });

  idInput.value = currentId;
  renderBlockTagPicker(currentBlock);
  const suggestedLayer = nextLayerNumber(currentBlock ? selectedBlockSlot : -1);
  layerInput.value = String(currentBlock ? currentBlock.layer : suggestedLayer >= 0 ? suggestedLayer : "");
  const hasTerrainTag = currentBlock && blockHasTag(currentBlock, "terrain");
  layerInput.disabled = !currentBlock || !hasTerrainTag || suggestedLayer < 0;
  const hasFloraTag = currentBlock && blockHasTag(currentBlock, "flora");
  const hasStoredBiomeTag = currentBlock && blockHasTag(currentBlock, "stored_biome");
  const hasCoastTag = currentBlock && blockHasTag(currentBlock, "coast");
  const needsBiome = currentBlock && (hasFloraTag || hasStoredBiomeTag);
  biomeWrap.hidden = !needsBiome;
  configFields.classList.toggle("single", !needsBiome);
  const coastOptions = document.getElementById("coast-options");
  coastOptions.hidden = !hasCoastTag;
  const coastModes = currentBlock?.coastModes || { water: false, edge: true, underwater: true };
  document.getElementById("coast-water-toggle").checked = Boolean(coastModes.water);
  document.getElementById("coast-edge-toggle").checked = coastModes.edge !== false;
  document.getElementById("coast-underwater-toggle").checked = coastModes.underwater !== false;
  const hasNoiseTag = currentBlock && blockHasTag(currentBlock, "noise");
  document.getElementById("block-noise-config").hidden = !hasNoiseTag;
  if (hasNoiseTag) {
    const noise = normalizeBlockNoiseConfig(currentBlock.noise);
    document.getElementById("block-noise-type").value = noise.type;
    document.getElementById("block-noise-priority").value = String(noise.priority);
    const scaleInput = document.getElementById("block-noise-scale");
    scaleInput.value = String(noise.scale);
    scaleInput.style.setProperty("--progress", `${(noise.scale - 0.003) / (0.04 - 0.003) * 100}%`);
    document.getElementById("block-noise-scale-value").textContent = noise.scale.toFixed(3);
    const octavesInput = document.getElementById("block-noise-octaves");
    octavesInput.value = String(noise.octaves);
    octavesInput.style.setProperty("--progress", `${(noise.octaves - 1) / 7 * 100}%`);
    document.getElementById("block-noise-octaves-value").textContent = String(noise.octaves);
    const persistenceInput = document.getElementById("block-noise-persistence");
    persistenceInput.value = String(noise.persistence);
    persistenceInput.style.setProperty("--progress", `${(noise.persistence - 0.2) / 0.6 * 100}%`);
    document.getElementById("block-noise-persistence-value").textContent = noise.persistence.toFixed(2);
  }
  biomeInput.replaceChildren();
  const targetBiome = currentBlock ? currentBlock.biome : "";
  if (hasFloraTag) {
    const allBiomes = document.createElement("option");
    allBiomes.value = "*";
    allBiomes.textContent = "All biomes";
    biomeInput.append(allBiomes);
  } else if (hasStoredBiomeTag) {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = biomeSlots.length ? "Select a custom biome" : "Add a custom biome first";
    placeholder.disabled = true;
    biomeInput.append(placeholder);
  }
  if (currentBlock) {
    biomeSlots.forEach(biome => {
      const option = document.createElement("option");
      option.value = biome.name;
      option.textContent = biome.name;
      biomeInput.append(option);
    });
    biomeInput.value = targetBiome || (hasFloraTag && !hasStoredBiomeTag ? "*" : "");
  }
  biomeInput.disabled = !needsBiome || (hasStoredBiomeTag && !biomeSlots.length);

  hint.textContent = currentBlock && hasStoredBiomeTag && !currentBlock.biome
    ? "Choose a saved biome to use this block as its surface."
    : blockIdHint(currentId, textureUrl);
  count.textContent = `${blockSlots.length} ${blockSlots.length === 1 ? "BLOCK" : "BLOCKS"}`;
  refreshDecorationBlockOptions();
}

function createBiomeNoiseDetails(biome, index) {
  const details = document.createElement("details");
  details.className = "noise-dropdown biome-noise-dropdown";
  details.hidden = !biome.customNoise;
  details.open = Boolean(biome.customNoise);
  details.dataset.biomeIndex = String(index);

  const summary = document.createElement("summary");
  summary.className = "noise-dropdown-summary";
  const heading = document.createElement("span");
  const kicker = document.createElement("span");
  kicker.className = "section-kicker";
  kicker.textContent = "CUSTOM NOISE";
  const title = document.createElement("strong");
  title.textContent = "Biome region settings";
  heading.append(kicker, title);
  const chevron = document.createElement("span");
  chevron.className = "dropdown-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.textContent = "⌄";
  summary.append(heading, chevron);
  details.append(summary);

  const controls = document.createElement("div");
  controls.className = "biome-noise-controls";
  const typeLabel = document.createElement("label");
  typeLabel.htmlFor = `biome-${index}-noise-type`;
  typeLabel.textContent = "NOISE TYPE";
  const typeSelect = document.createElement("select");
  typeSelect.id = `biome-${index}-noise-type`;
  typeSelect.className = "block-config-select";
  typeSelect.dataset.biomeNoise = "noiseType";
  typeSelect.dataset.biomeIndex = String(index);
  [
    ["value", "Value FBM"],
    ["simplex", "Simplex FBM"],
    ["perlin", "Perlin FBM"],
    ["cellular", "Cellular FBM"]
  ].forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    typeSelect.append(option);
  });
  typeSelect.value = biome.noiseType || defaults.noiseType;
  controls.append(typeLabel, typeSelect);

  const sliderList = document.createElement("div");
  sliderList.className = "slider-list biome-noise-slider-list";
  const noiseSliders = [
    { key: "noiseScale", label: "Region scale", min: 0.003, max: 0.04, step: 0.001, format: value => Number(value).toFixed(3) },
    { key: "noiseOctaves", label: "Detail layers", min: 1, max: 8, step: 1, format: value => String(value) },
    { key: "noisePersistence", label: "Persistence", min: 0.2, max: 0.8, step: 0.01, format: value => Number(value).toFixed(2) }
  ];
  noiseSliders.forEach(item => {
    const control = document.createElement("div");
    control.className = "slider-control";
    const labelRow = document.createElement("div");
    labelRow.className = "slider-label";
    const label = document.createElement("label");
    label.htmlFor = `biome-${index}-${item.key}`;
    label.textContent = item.label;
    const output = document.createElement("output");
    output.dataset.biomeNoiseOutput = item.key;
    output.textContent = item.format(biome[item.key]);
    labelRow.append(label, output);
    const input = document.createElement("input");
    input.id = `biome-${index}-${item.key}`;
    input.type = "range";
    input.min = String(item.min);
    input.max = String(item.max);
    input.step = String(item.step);
    input.value = String(biome[item.key]);
    input.dataset.biomeNoise = item.key;
    input.dataset.biomeIndex = String(index);
    const progress = (Number(input.value) - item.min) / (item.max - item.min) * 100;
    input.style.setProperty("--progress", `${progress}%`);
    control.append(labelRow, input);
    sliderList.append(control);
  });
  controls.append(sliderList);
  const hint = document.createElement("p");
  hint.className = "biome-noise-hint";
  hint.textContent = "Higher priority wins where eligible custom biome regions overlap.";
  controls.append(hint);
  details.append(controls);
  return details;
}

function renderBiomeSlots() {
  const list = document.getElementById("biome-list");
  const legend = document.getElementById("biome-map-legend");
  list.replaceChildren();
  legend.replaceChildren();
  biomeSlots.forEach((biome, index) => {
    const row = document.createElement("div");
    row.className = "biome-entry";
    row.dataset.biomeIndex = String(index);
    if (index === selectedBiomeSlot) row.classList.add("selected");

    const select = document.createElement("button");
    select.type = "button";
    select.className = "biome-entry-select";
    select.setAttribute("aria-pressed", String(index === selectedBiomeSlot));
    select.setAttribute("aria-label", `Edit ${biome.name}, starts at Y ${biome.y}`);
    const swatch = document.createElement("span");
    swatch.className = "biome-swatch";
    swatch.style.backgroundColor = biome.color;
    const name = document.createElement("span");
    name.className = "biome-entry-name";
    name.textContent = biome.name;
    const elevation = document.createElement("span");
    elevation.className = "biome-entry-y";
    elevation.textContent = `Y ≥ ${biome.y} · P${biome.priority ?? 0} · ${Math.round((biome.regionSize ?? 1) * 100)}%`;
    select.append(swatch, name, elevation);
    select.addEventListener("click", () => {
      selectedBiomeSlot = index;
      document.getElementById("biome-name-input").value = biome.name;
      document.getElementById("biome-y-input").value = String(biome.y);
      document.getElementById("biome-priority-input").value = String(biome.priority ?? 0);
      document.getElementById("biome-region-size-input").value = String(biome.regionSize ?? 1);
      document.getElementById("biome-region-size-input").style.setProperty("--progress", `${((biome.regionSize ?? 1) - 0.25) / 3.75 * 100}%`);
      document.getElementById("biome-region-size-value").textContent = `${Math.round((biome.regionSize ?? 1) * 100)}%`;
      document.getElementById("biome-color-input").value = biome.color;
      document.getElementById("biome-save-button").textContent = "UPDATE BIOME";
      document.getElementById("biome-cancel-button").hidden = false;
      document.getElementById("biome-help").textContent = `Editing "${biome.name}". Save changes or cancel.`;
      renderBiomeSlots();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "biome-entry-remove";
    remove.setAttribute("aria-label", `Remove ${biome.name}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      biomeSlots.splice(index, 1);
      blockSlots.forEach(block => {
        if (block.biome === biome.name) block.biome = blockHasTag(block, "flora") && !blockHasTag(block, "stored_biome") ? "*" : "";
      });
      if (selectedBiomeSlot === index) {
        selectedBiomeSlot = -1;
        resetBiomeForm();
      } else if (selectedBiomeSlot > index) {
        selectedBiomeSlot -= 1;
      }
      renderBiomeSlots();
      renderBlockSlots();
      update();
    });

    const controls = document.createElement("div");
    controls.className = "biome-entry-controls";
    controls.append(select, remove);
    const noiseToggle = document.createElement("label");
    noiseToggle.className = "biome-noise-toggle";
    const toggleText = document.createElement("span");
    toggleText.textContent = "CUSTOM NOISE";
    const toggleInput = document.createElement("input");
    toggleInput.type = "checkbox";
    toggleInput.checked = Boolean(biome.customNoise);
    toggleInput.dataset.biomeNoiseToggle = String(index);
    toggleInput.setAttribute("aria-label", `Use custom noise for ${biome.name}`);
    const toggleTrack = document.createElement("span");
    toggleTrack.className = "toggle-track";
    toggleTrack.setAttribute("aria-hidden", "true");
    noiseToggle.append(toggleText, toggleInput, toggleTrack);

    row.append(controls, noiseToggle, createBiomeNoiseDetails(biome, index));
    const regionSize = Number(biome.regionSize ?? 1);
    const regionControl = document.createElement("div");
    regionControl.className = "biome-region-weight";
    const regionLabel = document.createElement("label");
    regionLabel.textContent = "REGION SIZE";
    const regionOutput = document.createElement("output");
    regionOutput.dataset.biomeRegionSizeOutput = String(index);
    regionOutput.textContent = `${Math.round(regionSize * 100)}%`;
    regionLabel.append(regionOutput);
    const regionInput = document.createElement("input");
    regionInput.type = "range";
    regionInput.min = "0.25";
    regionInput.max = "4";
    regionInput.step = "0.05";
    regionInput.value = String(regionSize);
    regionInput.dataset.biomeRegionSize = String(index);
    regionInput.setAttribute("aria-label", `${biome.name} region size weight`);
    regionInput.style.setProperty("--progress", `${(regionSize - 0.25) / 3.75 * 100}%`);
    regionControl.append(regionLabel, regionInput);
    row.append(regionControl);
    list.append(row);

    const key = document.createElement("span");
    key.className = "biome-map-key";
    const keySwatch = document.createElement("span");
    keySwatch.className = "biome-swatch";
    keySwatch.style.backgroundColor = biome.color;
    const keyName = document.createElement("span");
    keyName.textContent = biome.name;
    key.append(keySwatch, keyName);
    legend.append(key);
  });
  document.getElementById("biome-count").textContent = `${biomeSlots.length} ${biomeSlots.length === 1 ? "BIOME" : "BIOMES"}`;
  refreshStructureBiomeOptions();
  refreshRiverBiomeOptions();
}

function resetBiomeForm() {
  document.getElementById("biome-name-input").value = "";
  document.getElementById("biome-y-input").value = "62";
  document.getElementById("biome-priority-input").value = "0";
  document.getElementById("biome-region-size-input").value = "1";
  document.getElementById("biome-region-size-input").style.setProperty("--progress", `${(1 - 0.25) / (4 - 0.25) * 100}%`);
  document.getElementById("biome-region-size-value").textContent = "100%";
  document.getElementById("biome-color-input").value = "#d6b66f";
  document.getElementById("biome-save-button").textContent = "ADD BIOME";
  document.getElementById("biome-cancel-button").hidden = true;
  document.getElementById("biome-help").textContent =
    "Region size changes each biome's weighted X/Z share; 100% is the default weight. A single eligible biome covers the full map.";
}

function saveBiome() {
  const name = document.getElementById("biome-name-input").value.trim();
  const y = Number(document.getElementById("biome-y-input").value);
  const priority = Number(document.getElementById("biome-priority-input").value);
  const color = document.getElementById("biome-color-input").value;
  const hint = document.getElementById("biome-help");
  if (!name) {
    hint.textContent = "Enter a biome name before saving.";
    return;
  }
  if (biomeSlots.some((biome, index) =>
    index !== selectedBiomeSlot && biome.name.toLowerCase() === name.toLowerCase()
  )) {
    hint.textContent = "Biome names must be unique so stored-biome blocks can target them.";
    return;
  }
  if (!Number.isInteger(y) || y < -63 || y > 319) {
    hint.textContent = "Start Y must be a whole number from -63 to 319.";
    return;
  }
  if (!Number.isInteger(priority) || priority < -1000 || priority > 1000) {
    hint.textContent = "Priority must be a whole number from -1000 to 1000.";
    return;
  }
  const regionSize = Number(document.getElementById("biome-region-size-input").value);
  if (!Number.isFinite(regionSize) || regionSize < 0.25 || regionSize > 4) {
    hint.textContent = "Region size must be from 25% to 400%.";
    return;
  }
  if (!/^#[0-9a-f]{6}$/i.test(color)) {
    hint.textContent = "Choose a valid map color.";
    return;
  }
  const existing = selectedBiomeSlot < 0 ? null : biomeSlots[selectedBiomeSlot];
  const biome = {
    ...(existing || {}),
    name: name.slice(0, 32),
    y,
    priority,
    regionSize,
    color,
    customNoise: Boolean(existing && existing.customNoise),
    noiseType: existing ? existing.noiseType : activeNoiseType,
    noiseScale: existing ? existing.noiseScale : Number(document.getElementById("scale").value),
    noiseOctaves: existing ? existing.noiseOctaves : Number(document.getElementById("octaves").value),
    noisePersistence: existing ? existing.noisePersistence : Number(document.getElementById("persistence").value)
  };
  if (existing && name !== existing.name) {
    blockSlots.forEach(block => {
      if (block.biome === existing.name) block.biome = biome.name;
    });
  }
  if (selectedBiomeSlot < 0) biomeSlots.push(biome);
  else biomeSlots[selectedBiomeSlot] = biome;
  selectedBiomeSlot = -1;
  resetBiomeForm();
  renderBiomeSlots();
  renderBlockSlots();
  update();
}

async function loadResourcePack(files) {
  for (const url of objectUrls.values()) URL.revokeObjectURL(url);
  objectUrls = new Map();
  resourceFiles = new Map();
  for (const file of files) {
    resourceFiles.set(file.webkitRelativePath.toLowerCase(), file);
  }

  try {
    const terrainFile = findResourceFile("textures/terrain_texture.json");
    const blocksFile = findResourceFile("blocks.json");
    if (!terrainFile || !blocksFile) {
      throw new Error("Choose the vanilla resource-pack folder containing textures/terrain_texture.json and blocks.json.");
    }
    [terrainTextures, blockDefinitions] = await Promise.all([
      terrainFile.text().then(text => JSON.parse(text)).then(data => data.texture_data || {}),
      blocksFile.text().then(text => JSON.parse(text))
    ]);

    const hasTextureImages = [...resourceFiles.keys()].some(path => /textures\/blocks\/.+\.(png|tga|jpg)$/i.test(path));
    const hint = document.getElementById("block-id-hint");
    resourcePackHint = hasTextureImages
      ? "Resource pack loaded. Choose a Minecraft block to preview its texture."
      : "Pack metadata loaded, but textures are archived. Select an unpacked pack with textures/blocks images.";
    hint.textContent = resourcePackHint;
    renderBlockSlots();
  } catch (error) {
    terrainTextures = {};
    blockDefinitions = {};
    resourcePackHint = error.message;
    document.getElementById("block-id-hint").textContent = error.message;
    renderBlockSlots();
    console.error("Could not load the selected Minecraft resource pack.", error);
  }
}

function readConfig() {
  const config = {};
  for (const [key, slider] of Object.entries(sliders)) {
    config[key] = Number(document.getElementById(slider.input).value);
  }
  const seed = Number(document.getElementById("seed").value);
  config.worldName = document.getElementById("world-name").value.trim().slice(0, 40) || defaults.worldName;
  config.seed = Number.isFinite(seed) ? Math.max(-2147483648, Math.min(2147483647, Math.trunc(seed))) : 0;
  config.noiseType = activeNoiseType;
  config.fractalType = document.getElementById("fractal-type").value;
  config.cavesEnabled = document.getElementById("caves-enabled").checked;
  config.caveType = document.getElementById("cave-noise-type").value;
  config.mountainsEnabled = document.getElementById("mountains-enabled").checked;
  config.randomCliffsEnabled = document.getElementById("random-cliffs-enabled").checked;
  config.shoreRidgesEnabled = document.getElementById("shore-ridges-enabled").checked;
  config.caveMountainsEnabled = document.getElementById("cave-mountains-enabled").checked;
  config.caveCliffsEnabled = document.getElementById("cave-cliffs-enabled").checked;
  config.caveShoreRidgesEnabled = document.getElementById("cave-shore-ridges-enabled").checked;
  const riverWidth = Number(document.getElementById("river-width").value);
  const riverDepth = Number(document.getElementById("river-depth").value);
  const riverSmoothing = Number(document.getElementById("river-smoothing").value);
  config.riverWidth = Number.isFinite(riverWidth) ? Math.max(4, Math.min(48, riverWidth)) : defaults.riverWidth;
  config.riverDepth = Number.isFinite(riverDepth) ? Math.max(2, Math.min(40, riverDepth)) : defaults.riverDepth;
  config.riverSmoothing = Number.isFinite(riverSmoothing) ? Math.max(0, Math.min(1, riverSmoothing)) : defaults.riverSmoothing;
  config.riverBiome = document.getElementById("river-biome-select").value || "*";
  for (const id of checks) config[id] = document.getElementById(id).checked;
  config.blocks = blockSlots.map(block => ({
    ...block,
    ...(block.noise ? { noise: { ...block.noise } } : {})
  }));
  config.biomes = biomeSlots.map(biome => ({ ...biome }));
  config.decorations = {
    features: {},
    structures: {},
    customTrees: customTrees.map(tree => ({ ...tree })),
    customFlora: customFlora.map(flora => ({ ...flora }))
  };
  decorationOptions.features.forEach(entry => {
    config.decorations.features[entry.key] = selectedDecorations.has(`features.${entry.key}`);
  });
  decorationOptions.structures.forEach(entry => {
    config.decorations.structures[entry.key] = selectedDecorations.has(`structures.${entry.key}`);
  });
  config.decorations.structures.customPlacements = customStructures.map(structure => ({ ...structure }));
  config.minHeight = Number(document.getElementById("min-height").value);
  config.maxHeight = Number(document.getElementById("max-height").value);
  config.waterLevel = Number(document.getElementById("water-level").value);
  config.minY = defaults.minY;
  config.maxY = defaults.maxY;
  return config;
}

function constrainHeightInputs() {
  const minInput = document.getElementById("min-height");
  const maxInput = document.getElementById("max-height");
  const waterInput = document.getElementById("water-level");
  const minHeight = Number(minInput.value);
  const maxHeight = Number(maxInput.value);
  minInput.max = String(Math.min(318, maxHeight - 1));
  maxInput.min = String(Math.max(-62, minHeight + 1));
  waterInput.min = String(minHeight);
  waterInput.max = String(maxHeight);
  waterInput.value = String(Math.max(minHeight, Math.min(maxHeight, Number(waterInput.value))));
}

function updateSliderOutputs(config) {
  for (const [key, slider] of Object.entries(sliders)) {
    const input = document.getElementById(slider.input);
    const progress = ((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
    input.style.setProperty("--progress", `${progress}%`);
    document.getElementById(slider.output).textContent = slider.format(config[key]);
  }
}

function terrainColor(height, slope, minHeight, maxHeight, waterLevel) {
  if (height < waterLevel - 2) {
    const depth = Math.max(0, Math.min(1, (waterLevel - height) / Math.max(1, waterLevel - minHeight)));
    return [Math.round(34 - depth * 17), Math.round(119 - depth * 58), Math.round(139 - depth * 45)];
  }
  if (height < waterLevel + 9) return [105, 139, 88];
  const relativeHeight = (height - minHeight) / Math.max(1, maxHeight - minHeight);
  if (relativeHeight < 0.65) return slope > 3.2 ? [119, 111, 83] : [157, 151, 105];
  if (relativeHeight < 0.9) return slope > 4 ? [107, 98, 91] : [145, 130, 113];
  return [202, 202, 187];
}

function blendBiomeColor(baseColor, biomeColor) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(biomeColor || "");
  if (!match) return baseColor;
  const overlay = match.slice(1).map(channel => Number.parseInt(channel, 16));
  const opacity = 0.58;
  return baseColor.map((channel, index) => Math.round(channel * (1 - opacity) + overlay[index] * opacity));
}

function cavePreviewDepth(config) {
  return Math.max(-32, Math.min(config.caveMaxDepth + 32, 4 + Math.round(config.caveMaxDepth * 0.5) + config.caveStartOffset));
}

function caveRegionAllowed(config, surfaceY, cliff, coastDist) {
  const hasSpecialRegions = config.caveMountainsEnabled || config.caveCliffsEnabled || config.caveShoreRidgesEnabled;
  if (!hasSpecialRegions) return true;
  return (config.caveMountainsEnabled && surfaceY >= config.mountainBaseY)
    || (config.caveCliffsEnabled && config.randomCliffsEnabled && cliff)
    || (config.caveShoreRidgesEnabled && config.shoreRidgesEnabled && coastDist >= -16 && coastDist <= 64);
}

function clampViewCenter() {
  const halfSpan = 0.5 / mapView.zoom;
  mapView.centerX = Math.max(halfSpan, Math.min(1 - halfSpan, mapView.centerX));
  mapView.centerZ = Math.max(halfSpan, Math.min(1 - halfSpan, mapView.centerZ));
}

function drawMapImage(image, width, height, mapSize) {
  const span = 1 / mapView.zoom;
  const startX = Math.max(0, Math.min(1 - span, mapView.centerX - span / 2));
  const startZ = Math.max(0, Math.min(1 - span, mapView.centerZ - span / 2));
  context.imageSmoothingEnabled = true;
  context.drawImage(image, startX * width, startZ * height, span * width, span * height, 0, 0, preview.width, preview.height);
  document.getElementById("coord-x").textContent = String(Math.round(startX * mapSize)).padStart(4, "0");
  document.getElementById("coord-z").textContent = String(Math.round((startZ + span) * mapSize)).padStart(4, "0");
  document.getElementById("zoom-level").textContent = `${Math.round(mapView.zoom * 100)}%`;
}

function redrawMapView() {
  cancelAnimationFrame(renderFrame);
  const config = readConfig();
  renderFrame = requestAnimationFrame(() => renderPreview(config));
}

function setMapZoom(zoom, anchorX = 0.5, anchorZ = 0.5) {
  const nextZoom = Math.max(1, Math.min(8, zoom));
  const oldSpan = 1 / mapView.zoom;
  const newSpan = 1 / nextZoom;
  const worldX = mapView.centerX + (anchorX - 0.5) * oldSpan;
  const worldZ = mapView.centerZ + (anchorZ - 0.5) * oldSpan;
  mapView.zoom = nextZoom;
  mapView.centerX = worldX - (anchorX - 0.5) * newSpan;
  mapView.centerZ = worldZ - (anchorZ - 0.5) * newSpan;
  clampViewCenter();
  redrawMapView();
}

function renderNoisePreview(config) {
  const width = 256;
  const height = 168;
  const key = JSON.stringify([
    config.seed, config.noiseType, config.scale, config.minHeight, config.maxHeight, config.waterLevel,
    config.amplitude, config.octaves, config.persistence, config.lacunarity, config.fractalType,
    config.cavesEnabled, config.caveType, config.caveFrequency, config.caveOctaves, config.cavePersistence,
    config.caveLacunarity, config.caveThreshold, config.caveVerticalScale, config.caveMaxDepth,
    config.caveStartOffset, config.caveSmoothing, config.caveMountainsEnabled, config.caveCliffsEnabled,
    config.caveShoreRidgesEnabled, config.mountainsEnabled, config.mountainBaseY, config.mountainMaxHeight,
    config.mountainSmoothing, config.randomCliffsEnabled, config.shoreRidgesEnabled,
    config.riverWidth, config.riverDepth, config.riverSmoothing, config.decorations,
    config.areaSize, config.island, config.ridged, config.warp, config.biomes
  ]);
  if (!noisePreviewCache || noisePreviewCache.key !== key) {
    const image = context.createImageData(width, height);
    let min = Infinity;
    let max = -Infinity;
    const values = new Float32Array((width + 2) * (height + 2));
    const stride = width + 2;
    for (let y = 0; y < height + 2; y += 1) {
      for (let x = 0; x < width + 2; x += 1) {
        const worldX = (x - 1) / (width - 1) * config.areaSize;
        const worldZ = (y - 1) / (height - 1) * config.areaSize;
        const value = sampleHeight(config, worldX, worldZ);
        values[y * stride + x] = value;
        if (x > 0 && x <= width && y > 0 && y <= height) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
    }

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const worldX = x / (width - 1) * config.areaSize;
        const worldZ = y / (height - 1) * config.areaSize;
        const index = y * width + x;
        const elevation = values[(y + 1) * stride + x + 1];
        const dx = values[(y + 1) * stride + x + 2] - values[(y + 1) * stride + x];
        const dz = values[(y + 2) * stride + x + 1] - values[y * stride + x + 1];
        const slope = Math.hypot(dx, dz);
        const light = Math.max(0.58, Math.min(1.38, 0.94 + (-dx * 0.038 + dz * 0.045)));
        const baseColor = terrainColor(elevation, slope, config.minHeight, config.maxHeight, config.waterLevel);
        const biome = selectBiomeAt(config.biomes, config.seed, worldX, worldZ, elevation, config.areaSize);
        let color = biome ? blendBiomeColor(baseColor, biome.color) : baseColor;
        const riverStrength = riverStrengthAt(config.seed, worldX, worldZ, config, elevation);
        if (riverStrength > 0) color = color.map((channel, i) => Math.round(channel * (1 - riverStrength * 0.82) + [35, 112, 166][i] * riverStrength * 0.82));
        const cliff = config.randomCliffsEnabled && noise2(config.seed + 29017, Math.floor(worldX / 8), Math.floor(worldZ / 8)) > 0.58;
        const center = config.areaSize / 2;
        const mapDistance = Math.hypot(worldX - center, worldZ - center) / (config.areaSize * 0.68);
        const coastDist = (0.76 - mapDistance) * config.areaSize * 0.68;
        if (config.cavesEnabled && caveRegionAllowed(config, elevation, cliff, coastDist)
          && caveCarvesAt(config.seed, worldX, elevation - cavePreviewDepth(config), worldZ, config)) {
          color = color.map((channel, i) => Math.round(channel * 0.55 + [174, 111, 226][i] * 0.45));
        }
        const shade = Math.min(1.08, light + Math.max(0, noise2(config.seed + 229, worldX * 0.6, worldZ * 0.6)) * 0.07);
        image.data[index * 4] = Math.round(color[0] * shade);
        image.data[index * 4 + 1] = Math.round(color[1] * shade);
        image.data[index * 4 + 2] = Math.round(color[2] * shade);
        image.data[index * 4 + 3] = 255;
      }
    }

    const offscreen = document.createElement("canvas");
    offscreen.width = width;
    offscreen.height = height;
    offscreen.getContext("2d").putImageData(image, 0, 0);
    noisePreviewCache = { key, image: offscreen, width, height, min, max };
  }

  const { image, min, max } = noisePreviewCache;
  drawMapImage(image, width, height, config.areaSize);
  document.getElementById("heightmap-min").textContent = `${min} Y`;
  document.getElementById("heightmap-max").textContent = `${max} Y`;
  document.getElementById("area-stat").textContent = `${config.areaSize} × ${config.areaSize}`;
  document.getElementById("seed-stat").textContent = config.seed;
}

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

function dayzPreviewKey(config) {
  return [
    config.seed, config.island, config.minHeight, config.maxHeight, config.waterLevel,
    config.amplitude, config.noiseType, config.scale, config.octaves, config.persistence,
    config.lacunarity, config.fractalType, config.cavesEnabled, config.caveType,
    config.caveFrequency, config.caveOctaves, config.cavePersistence, config.caveLacunarity,
    config.caveThreshold, config.caveVerticalScale, config.caveMaxDepth,
    config.caveStartOffset, config.caveSmoothing, config.caveMountainsEnabled, config.caveCliffsEnabled,
    config.caveShoreRidgesEnabled, config.mountainsEnabled, config.mountainBaseY, config.mountainMaxHeight,
    config.mountainSmoothing, config.randomCliffsEnabled, config.shoreRidgesEnabled,
    config.riverWidth, config.riverDepth, config.riverSmoothing, config.decorations,
    config.water, JSON.stringify(config.blocks), JSON.stringify(config.biomes)
  ].join(":");
}

function loadDayzPreviewModule() {
  if (!dayzPreviewModulePromise) {
    dayzPreviewModulePromise = import("./dayz-heightmap.mjs").catch(error => {
      dayzPreviewModulePromise = null;
      throw error;
    });
  }
  return dayzPreviewModulePromise;
}

async function renderDayzPreview(config, revision) {
  try {
    const { createDayzTerrain } = await loadDayzPreviewModule();
    if (revision !== previewRevision) return;

    const key = dayzPreviewKey(config);
    if (!dayzPreviewCache || dayzPreviewCache.key !== key) {
      const { terrain, config: worldConfig } = createDayzTerrain(config, dimensionIdentifier(config.worldName));
      document.getElementById("heightmap-min").textContent = "Sampling";
      document.getElementById("heightmap-max").textContent = "DayZ map";
      document.getElementById("area-stat").textContent = `${worldConfig.mapSize} × ${worldConfig.mapSize}`;
      document.getElementById("seed-stat").textContent = config.seed;
      const width = 96;
      const height = 63;
      const heights = new Float32Array(width * height);
      const waters = new Float32Array(width * height);
      const surfaces = new Array(width * height);
      const customBiomes = new Array(width * height);
      const caveOpenings = new Uint8Array(width * height);
      const rivers = new Uint8Array(width * height);
      let min = Infinity;
      let max = -Infinity;

      for (let y = 0; y < height; y += 1) {
        if (revision !== previewRevision) return;
        const worldZ = Math.floor(y / (height - 1) * (worldConfig.mapSize - 1));
        for (let x = 0; x < width; x += 1) {
          const worldX = Math.floor(x / (width - 1) * (worldConfig.mapSize - 1));
          const column = terrain.column(worldX, worldZ);
          const index = y * width + x;
          heights[index] = column.h;
          waters[index] = column.water;
          surfaces[index] = column.surface;
          customBiomes[index] = column.customBiome || null;
          rivers[index] = column.river ? 1 : 0;
          caveOpenings[index] = config.cavesEnabled && caveRegionAllowed(config, column.h, column.cliff, column.coastDist)
            && caveCarvesAt(config.seed, worldX, column.h - cavePreviewDepth(config), worldZ, config) ? 1 : 0;
          min = Math.min(min, column.h);
          max = Math.max(max, column.h);
        }
        await new Promise(resolve => requestAnimationFrame(resolve));
      }

      if (revision !== previewRevision) return;
      dayzPreviewCache = { key, width, height, heights, waters, surfaces, customBiomes, caveOpenings, rivers, min, max, mapSize: worldConfig.mapSize };
    }

    if (revision !== previewRevision) return;
    const { width, height, heights, waters, surfaces, customBiomes, caveOpenings, rivers, min, max, mapSize } = dayzPreviewCache;
    const image = context.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const elevation = heights[index];
        const dx = heights[y * width + Math.min(width - 1, x + 1)] - heights[y * width + Math.max(0, x - 1)];
        const dz = heights[Math.min(height - 1, y + 1) * width + x] - heights[Math.max(0, y - 1) * width + x];
        const light = Math.max(0.58, Math.min(1.38, 0.94 + (-dx * 0.018 + dz * 0.02)));
        const water = waters[index];
        let color;
        if (config.water && elevation < water) {
          const depth = Math.max(0, Math.min(1, (water - elevation) / 34));
          const wavePhase = x * 0.79 + y * 0.43 + Math.sin(y * 0.2) * 1.4;
          const waveCrest = Math.pow(Math.max(0, Math.sin(wavePhase)), 8) * (1 - depth * 0.82);
          const waveShade = Math.sin(x * 0.27 - y * 0.18) * 0.08;
          color = [
            Math.round(34 - depth * 17 + waveCrest * 38 + waveShade * 16),
            Math.round(119 - depth * 58 + waveCrest * 72 + waveShade * 22),
            Math.round(139 - depth * 45 + waveCrest * 76 + waveShade * 24)
          ];
        } else {
          color = dayzSurfaceColors[surfaces[index]] || dayzSurfaceColors.grass;
        }
        if (customBiomes[index]) color = blendBiomeColor(color, customBiomes[index].color);
        if (rivers[index]) color = color.map((channel, i) => Math.round(channel * 0.18 + [35, 112, 166][i] * 0.82));
        if (caveOpenings[index]) color = color.map((channel, i) => Math.round(channel * 0.55 + [174, 111, 226][i] * 0.45));
        const shade = Math.min(1.08, light + Math.max(0, noise2(config.seed + 229, x * 0.6, y * 0.6)) * 0.07);
        image.data[index * 4] = Math.round(color[0] * shade);
        image.data[index * 4 + 1] = Math.round(color[1] * shade);
        image.data[index * 4 + 2] = Math.round(color[2] * shade);
        image.data[index * 4 + 3] = 255;
      }
    }

    const offscreen = document.createElement("canvas");
    offscreen.width = width;
    offscreen.height = height;
    offscreen.getContext("2d").putImageData(image, 0, 0);
    drawMapImage(offscreen, width, height, mapSize);
    document.getElementById("heightmap-min").textContent = `${min} Y`;
    document.getElementById("heightmap-max").textContent = `${max} Y`;
    document.getElementById("area-stat").textContent = `${mapSize} × ${mapSize}`;
    document.getElementById("seed-stat").textContent = config.seed;
  } catch (error) {
    if (revision !== previewRevision) return;
    context.clearRect(0, 0, preview.width, preview.height);
    document.getElementById("heightmap-min").textContent = "Unavailable";
    document.getElementById("heightmap-max").textContent = "Unavailable";
    document.getElementById("area-stat").textContent = "—";
    console.error("Could not render the DayZ heightmap preview.", error);
  }
}

function renderPreview(config) {
  const revision = ++previewRevision;
  document.getElementById("cave-map-legend").hidden = !config.cavesEnabled;
  document.getElementById("river-map-legend").hidden = !config.decorations.features.rivers;
  if (activeFormat === "bedrock") {
    setHeightmapLegend(true);
    renderDayzPreview(config, revision);
    return;
  }
  setHeightmapLegend(false);
  renderNoisePreview(config);
}

function setHeightmapLegend(dayz) {
  document.getElementById("heightmap-legend").classList.toggle("dayz", dayz);
  const labels = dayz
    ? ["OCEAN", "RED SAND / SHORE", "LOWLAND", "PEAK / SNOW"]
    : ["OCEAN", "LOWLAND", "PLATEAU", "PEAK"];
  labels.forEach((label, index) => {
    document.getElementById(`legend-label-${index + 1}`).textContent = label;
  });
}

function noiseBedrockExport(config, dimensionId = dimensionIdentifier(config.worldName)) {
  const runtimeConfig = { ...config };
  const terrainLayers = Array.isArray(config.blocks)
    ? config.blocks.filter(block => typeof block === "string" || blockHasTag(block, "terrain"))
    : [];
  if (terrainLayers.some(block => typeof block === "string")) {
    runtimeConfig.blocks = terrainLayers.map(block => typeof block === "string" ? block : block.id);
  } else if (terrainLayers.length) {
    const layers = terrainLayers
      .filter(block => block && typeof block.id === "string" && Number.isInteger(block.layer) && block.layer >= 0 && block.layer < 65)
      .sort((a, b) => a.layer - b.layer);
    const blockIds = Array(Math.max(3, ...layers.map(block => block.layer + 1))).fill("minecraft:stone");
    layers.forEach(block => {
      blockIds[block.layer] = block.id;
    });
    runtimeConfig.blocks = blockIds;
  } else {
    runtimeConfig.blocks = [];
  }
  const serialized = JSON.stringify(runtimeConfig, null, 2);
  const imports = `import { BlockPermutation, BlockVolume, system, world } from "@minecraft/server";`;
  const usageNote = `// Self-contained script: registers its custom dimension and generates terrain automatically on player entry.`;
  const dimensionStartup = `
const CUSTOM_DIMENSION_ID = ${JSON.stringify(dimensionId)};
system.beforeEvents.startup.subscribe(event => {
  event.dimensionRegistry.registerCustomDimension(CUSTOM_DIMENSION_ID);
});

const generatedChunks = new Set();
const queuedChunks = new Set();
const retryTicks = new Map();
const chunkQueue = [];
let terrainBlocks;
let chunkJobActive = false;
let chunkScannerStarted = false;

function startDimensionGeneration(dimension) {
  if (dimension.id !== CUSTOM_DIMENSION_ID) return;
  if (!terrainBlocks) {
    try {
      terrainBlocks = resolveTerrainBlocks(NOISE_CONFIG);
    } catch (error) {
      console.error("[LibDim] Terrain generation could not start because a configured terrain block ID is invalid.", error);
      return;
    }
  }
  if (!chunkScannerStarted) {
    chunkScannerStarted = true;
    system.runInterval(scanLoadedChunks, 10);
  }
  scanLoadedChunks();
}

function scanLoadedChunks() {
  let dimension;
  try {
    dimension = world.getDimension(CUSTOM_DIMENSION_ID);
  } catch (error) {
    console.error("[LibDim] Could not access the custom dimension while scanning for chunks.", error);
    return;
  }
  const players = dimension.getPlayers();
  if (!players.length || !terrainBlocks) return;
  const radius = Math.max(1, Math.min(5, Math.round(NOISE_CONFIG.generationRadiusChunks || 5)));
  const minY = Math.max(NOISE_CONFIG.minY, dimension.heightRange.min);
  const candidates = new Map();

  for (const player of players) {
    const playerChunkX = Math.floor(player.location.x / 16);
    const playerChunkZ = Math.floor(player.location.z / 16);
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared > radius * radius) continue;
        const chunkX = playerChunkX + dx;
        const chunkZ = playerChunkZ + dz;
        const key = \`\${chunkX},\${chunkZ}\`;
        if (generatedChunks.has(key) || queuedChunks.has(key) || (retryTicks.get(key) || 0) > system.currentTick) continue;
        if (!dimension.isChunkLoaded({ x: chunkX * 16, y: minY, z: chunkZ * 16 })) continue;
        const previous = candidates.get(key);
        if (!previous || distanceSquared < previous.distanceSquared) {
          candidates.set(key, { chunkX, chunkZ, key, distanceSquared });
        }
      }
    }
  }

  for (const candidate of candidates.values()) {
    queuedChunks.add(candidate.key);
    chunkQueue.push(candidate);
  }
  chunkQueue.sort((a, b) => a.distanceSquared - b.distanceSquared);
  startChunkQueue(dimension);
}

function startChunkQueue(dimension) {
  if (chunkJobActive || !chunkQueue.length || !terrainBlocks) return;
  chunkJobActive = true;
  system.runJob(processChunkQueue(dimension));
}

function* processChunkQueue(dimension) {
  try {
    while (chunkQueue.length) {
      const chunk = chunkQueue.shift();
      try {
        if (!dimension.isChunkLoaded({
          x: chunk.chunkX * 16,
          y: Math.max(NOISE_CONFIG.minY, dimension.heightRange.min),
          z: chunk.chunkZ * 16
        })) continue;
        yield* buildChunk(dimension, chunk.chunkX, chunk.chunkZ, NOISE_CONFIG, terrainBlocks);
        generatedChunks.add(chunk.key);
        retryTicks.delete(chunk.key);
      } catch (error) {
        retryTicks.set(chunk.key, system.currentTick + 100);
        if (!/unloaded|no longer loaded/i.test(String(error))) {
          console.warn(\`[LibDim] Chunk \${chunk.key} generation failed and will be retried.\`, error);
        }
      } finally {
        queuedChunks.delete(chunk.key);
      }
    }
  } finally {
    chunkJobActive = false;
    if (chunkQueue.length) startChunkQueue(dimension);
  }
}

world.afterEvents.playerDimensionChange.subscribe(event => {
  startDimensionGeneration(event.toDimension);
});
world.afterEvents.playerSpawn.subscribe(event => {
  const player = event.player;
  if (!player.isValid) return;
  startDimensionGeneration(player.dimension);
  if (!event.initialSpawn || player.dimension.id === CUSTOM_DIMENSION_ID) return;
  system.run(() => {
    if (!player.isValid || player.dimension.id === CUSTOM_DIMENSION_ID) return;
    try {
      const dimension = world.getDimension(CUSTOM_DIMENSION_ID);
      const heightRange = dimension.heightRange;
      const terrainMidpoint = (NOISE_CONFIG.minHeight + NOISE_CONFIG.maxHeight) / 2;
      const spawnY = Math.max(
        heightRange.min + 1,
        Math.min(heightRange.max - 2, terrainMidpoint + Math.abs(NOISE_CONFIG.amplitude) + 8)
      );
      const location = { x: 0, y: spawnY, z: 0 };
      player.teleport(location, { dimension });
      startDimensionGeneration(dimension);
    } catch (error) {
      console.error("[LibDim] Could not teleport the joining player to the custom dimension.", error);
    }
  });
});
`;
  return `${imports}

${usageNote}

export const NOISE_CONFIG = ${serialized};
const defaultBlocks = ["minecraft:grass_block", "minecraft:dirt", "minecraft:stone"];

function resolveTerrainBlocks(config) {
  const blockIds = config.blocks.length ? config.blocks : defaultBlocks;
  return blockIds.map(blockId => {
    try {
      return BlockPermutation.resolve(blockId);
    } catch (error) {
      throw new Error(\`Invalid terrain block ID "\${blockId}". Use a valid placeable block ID, not an item ID. \${error}\`);
    }
  });
}

function fade(value) {
  return value * value * (3 - 2 * value);
}

function hash2(x, z, seed) {
  let hash = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295 * 2 - 1;
}

function noise2(seed, x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = fade(x - x0);
  const tz = fade(z - z0);
  const a = hash2(x0, z0, seed);
  const b = hash2(x0 + 1, z0, seed);
  const c = hash2(x0, z0 + 1, seed);
  const d = hash2(x0 + 1, z0 + 1, seed);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * tz;
}

function gradientDot(seed, latticeX, latticeZ, x, z) {
  const angle = (hash2(latticeX, latticeZ, seed) + 1) * Math.PI;
  return Math.cos(angle) * x + Math.sin(angle) * z;
}

function simplexNoise(seed, x, z) {
  const skew = (x + z) * 0.3660254037844386;
  const i = Math.floor(x + skew);
  const j = Math.floor(z + skew);
  const unskew = (i + j) * 0.21132486540518713;
  const x0 = x - (i - unskew);
  const z0 = z - (j - unskew);
  const i1 = x0 > z0 ? 1 : 0;
  const j1 = 1 - i1;
  const corners = [
    [i, j, x0, z0],
    [i + i1, j + j1, x0 - i1 + 0.21132486540518713, z0 - j1 + 0.21132486540518713],
    [i + 1, j + 1, x0 - 1 + 2 * 0.21132486540518713, z0 - 1 + 2 * 0.21132486540518713]
  ];
  let total = 0;
  for (const [latticeX, latticeZ, dx, dz] of corners) {
    let attenuation = 0.5 - dx * dx - dz * dz;
    if (attenuation <= 0) continue;
    attenuation *= attenuation;
    total += attenuation * attenuation * gradientDot(seed, latticeX, latticeZ, dx, dz);
  }
  return 70 * total;
}

function perlinNoise(seed, x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = x - x0;
  const tz = z - z0;
  const fadeQuintic = value => value * value * value * (value * (value * 6 - 15) + 10);
  const top = gradientDot(seed, x0, z0, tx, tz);
  const topRight = gradientDot(seed, x0 + 1, z0, tx - 1, tz);
  const bottom = gradientDot(seed, x0, z0 + 1, tx, tz - 1);
  const bottomRight = gradientDot(seed, x0 + 1, z0 + 1, tx - 1, tz - 1);
  const u = fadeQuintic(tx);
  const v = fadeQuintic(tz);
  const upper = top + (topRight - top) * u;
  const lower = bottom + (bottomRight - bottom) * u;
  return Math.max(-1, Math.min(1, (upper + (lower - upper) * v) * 1.7));
}

function cellularNoise(seed, x, z) {
  const cellX = Math.floor(x);
  const cellZ = Math.floor(z);
  let nearest = Infinity;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const featureX = cellX + dx + (hash2(cellX + dx, cellZ + dz, seed) + 1) * 0.5;
      const featureZ = cellZ + dz + (hash2(cellX + dx, cellZ + dz, seed + 1013) + 1) * 0.5;
      nearest = Math.min(nearest, Math.hypot(featureX - x, featureZ - z));
    }
  }
  return Math.max(-1, Math.min(1, (0.42 - nearest) * 2.4));
}

function sampleNoise(type, seed, x, z) {
  if (type === "simplex") return simplexNoise(seed, x, z);
  if (type === "perlin") return perlinNoise(seed, x, z);
  if (type === "cellular") return cellularNoise(seed, x, z);
  return noise2(seed, x, z);
}

function smoothstep(edge0, edge1, value) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sampleHeight(x, z, config = NOISE_CONFIG) {
  let sampleX = x * config.scale;
  let sampleZ = z * config.scale;

  if (config.warp) {
    sampleX += sampleNoise(config.noiseType, config.seed + 7919, sampleX * 0.6, sampleZ * 0.6) * 1.8;
    sampleZ += sampleNoise(config.noiseType, config.seed + 15401, sampleX * 0.6 + 17, sampleZ * 0.6 - 11) * 1.8;
  }

  const sampleFractal = (offsetX, offsetZ, octaves = config.octaves) => {
    let sum = 0;
    let normalization = 0;
    let frequency = 1;
    let amplitude = 1;
    const lacunarity = Number.isFinite(config.lacunarity) ? config.lacunarity : 2;
    for (let octave = 0; octave < octaves; octave += 1) {
      let value = sampleNoise(config.noiseType, config.seed + octave * 1013, offsetX * frequency, offsetZ * frequency);
      if (config.fractalType === "ridged" || (config.fractalType !== "pingpong" && config.ridged)) value = 1 - Math.abs(value) * 2;
      else if (config.fractalType === "pingpong") value = Math.abs(value) * 2 - 1;
      sum += value * amplitude;
      normalization += amplitude;
      amplitude *= config.persistence;
      frequency *= lacunarity;
    }
    return normalization === 0 ? 0 : sum / normalization;
  };

  const range = Math.max(0, config.maxHeight - config.minHeight);
  const relief = Math.min(config.amplitude, range / 2);
  let height = (config.minHeight + config.maxHeight) / 2 + sampleFractal(sampleX, sampleZ) * relief;
  if (config.mountainsEnabled) {
    const broad = sampleFractal(sampleX * 0.42, sampleZ * 0.42, Math.min(2, config.octaves));
    const detailed = sampleFractal(sampleX * 0.95, sampleZ * 0.95);
    const smoothing = Math.max(0, Math.min(1, config.mountainSmoothing || 0));
    const field = detailed * (1 - smoothing) + broad * smoothing;
    const gate = smoothstep(config.mountainBaseY - 18, config.mountainBaseY + 18, height);
    height += Math.max(0, field) * 2 * config.mountainMaxHeight * gate;
  }
  if (config.randomCliffsEnabled && sampleNoise("value", config.seed + 29017, Math.floor(x / 8), Math.floor(z / 8)) > 0.58) {
    height += 12 + Math.max(0, config.maxHeight - height) * 0.12;
  }

  let mapDistance = 0;
  if (config.island) {
    const center = config.areaSize / 2;
    mapDistance = Math.hypot(x - center, z - center) / (config.areaSize * 0.68);
    height = config.waterLevel + (height - config.waterLevel) * (1 - smoothstep(0.64, 1, mapDistance));
    if (config.shoreRidgesEnabled) {
      const shoreline = Math.abs(mapDistance - 0.76);
      height += (1 - smoothstep(0.025, 0.12, shoreline)) * 18;
    }
  }
  const river = riverStrengthAt(config.seed, x, z, config);
  if (river > 0) height -= river * config.riverDepth;
  return Math.round(Math.max(config.minHeight, Math.min(config.maxHeight, height)));
}

function riverStrengthAt(seed, x, z, config) {
  if (!config.decorations || !config.decorations.features || !config.decorations.features.rivers) return 0;
  const scale = Number.isFinite(config.scale) ? config.scale / 0.012 : 1;
  const field = sampleNoise(config.noiseType, seed + 1, (x * 0.0031 + 1400) * scale, (z * 0.0031 - 2300) * scale);
  const halfWidth = Math.max(4, Math.min(48, config.riverWidth || 14)) * 0.0031;
  const smoothing = Math.max(0, Math.min(1, config.riverSmoothing || 0));
  const feather = Math.max(0.001, halfWidth * (0.12 + smoothing * 0.88));
  return 1 - smoothstep(halfWidth - feather, halfWidth + feather, Math.abs(field));
}

function caveCarvesAt(seed, x, y, z, config) {
  if (!config.cavesEnabled) return false;
  let frequency = Number.isFinite(config.caveFrequency) ? config.caveFrequency : 0.035;
  let amplitude = 1;
  let sum = 0;
  let normalization = 0;
  let first = 0;
  const octaves = Math.max(1, Math.min(6, Math.trunc(config.caveOctaves || 3)));
  const persistence = Number.isFinite(config.cavePersistence) ? config.cavePersistence : 0.5;
  const lacunarity = Number.isFinite(config.caveLacunarity) ? config.caveLacunarity : 2;
  const verticalScale = Number.isFinite(config.caveVerticalScale) ? config.caveVerticalScale : 0.7;
  for (let octave = 0; octave < octaves; octave += 1) {
    const vertical = y * verticalScale;
    const value = (
      sampleNoise(config.caveType, seed + octave * 1013, x * frequency, z * frequency)
      + sampleNoise(config.caveType, seed + 7919 + octave * 1013, (x + vertical * 0.73) * frequency, (z - vertical * 0.41) * frequency)
    ) * 0.5;
    if (octave === 0) first = value;
    sum += value * amplitude;
    normalization += amplitude;
    amplitude *= persistence;
    frequency *= lacunarity;
  }
  const smoothing = Math.max(0, Math.min(1, config.caveSmoothing || 0));
  const density = (sum / normalization) * (1 - smoothing) + first * smoothing;
  return Math.abs(density) <= (Number.isFinite(config.caveThreshold) ? config.caveThreshold : 0.1);
}

function fillVertical(dimension, x, z, minY, maxY, permutation) {
  if (minY > maxY) return;
  dimension.fillBlocks(
    new BlockVolume({ x, y: minY, z }, { x, y: maxY, z }),
    permutation
  );
}

function* waitForLoadedColumn(dimension, x, z, minY) {
  for (let attempt = 0; attempt < 600; attempt += 1) {
    if (dimension.isChunkLoaded({ x, y: minY, z })) return;
    yield;
  }
  throw new Error(\`Timed out waiting for the terrain chunk at \${x}, \${z} to load.\`);
}

function* buildArea(dimension, origin, config, terrainBlocks) {
  const waterBlock = BlockPermutation.resolve("minecraft:water");
  const airBlock = BlockPermutation.resolve("minecraft:air");
  const heightRange = dimension.heightRange;
  const minY = Math.max(config.minY, heightRange.min);
  const maxY = Math.min(config.maxY, heightRange.max - 1);
  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || minY > maxY) {
    throw new RangeError("The configured terrain Y range does not overlap this dimension's height range.");
  }
  const terrainConfig = { ...config, minY, maxY };
  const size = config.areaSize;
  let processedColumns = 0;
  for (let offsetZ = 0; offsetZ < size; offsetZ += 1) {
    for (let offsetX = 0; offsetX < size; offsetX += 1) {
      const worldX = Math.floor(origin.x) + offsetX;
      const worldZ = Math.floor(origin.z) + offsetZ;
      yield* waitForLoadedColumn(dimension, worldX, worldZ, minY);
      const surfaceY = sampleHeight(offsetX, offsetZ, terrainConfig);
      const topY = Math.min(maxY, surfaceY);
      const deepestDepth = surfaceY - minY;

      for (let depthStart = 4; depthStart <= deepestDepth;) {
        const blockIndex = Math.min(2 + Math.floor((depthStart - 4) / 8), terrainBlocks.length - 1);
        const depthEnd = Math.min(
          deepestDepth,
          blockIndex === terrainBlocks.length - 1 ? deepestDepth : depthStart + 7
        );
        fillVertical(
          dimension,
          worldX,
          worldZ,
          Math.max(minY, surfaceY - depthEnd),
          Math.min(topY, surfaceY - depthStart),
          terrainBlocks[blockIndex]
        );
        depthStart = depthEnd + 1;
      }

      fillVertical(
        dimension,
        worldX,
        worldZ,
        Math.max(minY, surfaceY - 3),
        Math.min(topY, surfaceY - 1),
        terrainBlocks[Math.min(1, terrainBlocks.length - 1)]
      );
      fillVertical(dimension, worldX, worldZ, surfaceY, topY, terrainBlocks[0]);
      if (config.water && surfaceY < config.waterLevel) {
        fillVertical(
          dimension,
          worldX,
          worldZ,
          Math.max(minY, surfaceY + 1),
          Math.min(maxY, config.waterLevel),
          waterBlock
        );
      }

      if (config.cavesEnabled && surfaceY - minY > 5) {
        const center = size / 2;
        const mapDistance = Math.hypot(offsetX - center, offsetZ - center) / (size * 0.68);
        const coastDistance = (0.76 - mapDistance) * size * 0.68;
        const cliff = config.randomCliffsEnabled
          && sampleNoise("value", config.seed + 29017, Math.floor(offsetX / 8), Math.floor(offsetZ / 8)) > 0.58;
        const hasCaveRegions = config.caveMountainsEnabled || config.caveCliffsEnabled || config.caveShoreRidgesEnabled;
        const caveRegionAllowed = !hasCaveRegions
          || (config.caveMountainsEnabled && surfaceY >= config.mountainBaseY)
          || (config.caveCliffsEnabled && cliff)
          || (config.caveShoreRidgesEnabled && config.shoreRidgesEnabled && coastDistance >= -16 && coastDistance <= 64);
        if (caveRegionAllowed) {
          const caveBottom = Math.max(minY, surfaceY - Math.max(12, config.caveMaxDepth || 48));
          let carveTop = -1;
          for (let caveY = surfaceY - 4; caveY >= caveBottom; caveY -= 1) {
            const carve = caveCarvesAt(config.seed, offsetX, caveY + (config.caveStartOffset || 0), offsetZ, config);
            if (carve && carveTop < 0) carveTop = caveY;
            else if (!carve && carveTop >= 0) {
              fillVertical(dimension, worldX, worldZ, caveY + 1, carveTop, airBlock);
              carveTop = -1;
            }
          }
          if (carveTop >= 0) fillVertical(dimension, worldX, worldZ, caveBottom, carveTop, airBlock);
        }
      }

      processedColumns += 1;
      if (processedColumns % 16 === 0) yield;
    }
  }
}

function* buildChunk(dimension, chunkX, chunkZ, config, terrainBlocks) {
  const waterBlock = BlockPermutation.resolve("minecraft:water");
  const airBlock = BlockPermutation.resolve("minecraft:air");
  const heightRange = dimension.heightRange;
  const minY = Math.max(config.minY, heightRange.min);
  const maxY = Math.min(config.maxY, heightRange.max - 1);
  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || minY > maxY) {
    throw new RangeError("The configured terrain Y range does not overlap this dimension's height range.");
  }
  const terrainConfig = { ...config, minY, maxY };
  let processedColumns = 0;
  for (let offsetZ = 0; offsetZ < 16; offsetZ += 1) {
    for (let offsetX = 0; offsetX < 16; offsetX += 1) {
      const worldX = chunkX * 16 + offsetX;
      const worldZ = chunkZ * 16 + offsetZ;
      if (!dimension.isChunkLoaded({ x: worldX, y: minY, z: worldZ })) {
        throw new Error(\`Chunk at \${chunkX}, \${chunkZ} is no longer loaded.\`);
      }
      const terrainX = worldX + config.areaSize / 2;
      const terrainZ = worldZ + config.areaSize / 2;
      const surfaceY = sampleHeight(terrainX, terrainZ, terrainConfig);
      const topY = Math.min(maxY, surfaceY);
      const deepestDepth = surfaceY - minY;

      for (let depthStart = 4; depthStart <= deepestDepth;) {
        const blockIndex = Math.min(2 + Math.floor((depthStart - 4) / 8), terrainBlocks.length - 1);
        const depthEnd = Math.min(
          deepestDepth,
          blockIndex === terrainBlocks.length - 1 ? deepestDepth : depthStart + 7
        );
        fillVertical(
          dimension,
          worldX,
          worldZ,
          Math.max(minY, surfaceY - depthEnd),
          Math.min(topY, surfaceY - depthStart),
          terrainBlocks[blockIndex]
        );
        depthStart = depthEnd + 1;
      }

      fillVertical(
        dimension,
        worldX,
        worldZ,
        Math.max(minY, surfaceY - 3),
        Math.min(topY, surfaceY - 1),
        terrainBlocks[Math.min(1, terrainBlocks.length - 1)]
      );
      fillVertical(dimension, worldX, worldZ, surfaceY, topY, terrainBlocks[0]);
      if (config.water && surfaceY < config.waterLevel) {
        fillVertical(
          dimension,
          worldX,
          worldZ,
          Math.max(minY, surfaceY + 1),
          Math.min(maxY, config.waterLevel),
          waterBlock
        );
      }

      if (config.cavesEnabled && surfaceY - minY > 5) {
        const center = config.areaSize / 2;
        const mapDistance = Math.hypot(terrainX - center, terrainZ - center) / (config.areaSize * 0.68);
        const coastDistance = (0.76 - mapDistance) * config.areaSize * 0.68;
        const cliff = config.randomCliffsEnabled
          && sampleNoise("value", config.seed + 29017, Math.floor(terrainX / 8), Math.floor(terrainZ / 8)) > 0.58;
        const hasCaveRegions = config.caveMountainsEnabled || config.caveCliffsEnabled || config.caveShoreRidgesEnabled;
        const caveRegionAllowed = !hasCaveRegions
          || (config.caveMountainsEnabled && surfaceY >= config.mountainBaseY)
          || (config.caveCliffsEnabled && cliff)
          || (config.caveShoreRidgesEnabled && config.shoreRidgesEnabled && coastDistance >= -16 && coastDistance <= 64);
        if (caveRegionAllowed) {
          const caveBottom = Math.max(minY, surfaceY - Math.max(12, config.caveMaxDepth || 48));
          let carveTop = -1;
          for (let caveY = surfaceY - 4; caveY >= caveBottom; caveY -= 1) {
            const carve = caveCarvesAt(config.seed, terrainX, caveY + (config.caveStartOffset || 0), terrainZ, config);
            if (carve && carveTop < 0) carveTop = caveY;
            else if (!carve && carveTop >= 0) {
              fillVertical(dimension, worldX, worldZ, caveY + 1, carveTop, airBlock);
              carveTop = -1;
            }
          }
          if (carveTop >= 0) fillVertical(dimension, worldX, worldZ, caveBottom, carveTop, airBlock);
        }
      }

      processedColumns += 1;
      if (processedColumns % 16 === 0) yield;
    }
  }
}

export function generateNoiseArea(dimension, origin) {
  if (!dimension || typeof dimension.getBlock !== "function") {
    throw new TypeError("Pass a loaded Minecraft dimension.");
  }
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) {
    throw new TypeError("Pass an origin with finite x and z coordinates.");
  }
  return system.runJob(buildArea(dimension, origin, NOISE_CONFIG, resolveTerrainBlocks(NOISE_CONFIG)));
}
${dimensionStartup}
`;
}

function bedrockExport(config, dimensionId = dimensionIdentifier(config.worldName)) {
  return createDayzBundle(config, dimensionId);
}

function javaExport(config) {
  return `import java.util.List;

public final class NoiseField {
    public record Config(int seed, String noiseType, double scale, int minHeight, int maxHeight, int waterLevel, int amplitude,
                         int octaves, double persistence, int areaSize,
                         int minY, int maxY,
                         boolean island, boolean ridged, boolean warp, List<String> blocks) {}

    public static final Config CONFIG = new Config(
            ${config.seed}, ${JSON.stringify(config.noiseType)}, ${config.scale}, ${config.minHeight}, ${config.maxHeight},
            ${config.waterLevel}, ${config.amplitude},
            ${config.octaves}, ${config.persistence}, ${config.areaSize},
            ${config.minY}, ${config.maxY},
            ${config.island}, ${config.ridged}, ${config.warp},
            List.of(${config.blocks
              .filter(block => blockHasTag(block, "terrain"))
              .sort((a, b) => a.layer - b.layer)
              .map(block => JSON.stringify(block.id))
              .join(", ")});

    private NoiseField() {}

    public static int sampleHeight(double x, double z) {
        Config config = CONFIG;
        double sampleX = x * config.scale();
        double sampleZ = z * config.scale();
        if (config.warp()) {
            sampleX += sampleNoise(config.noiseType(), config.seed() + 7919, sampleX * 0.6, sampleZ * 0.6) * 1.8;
            sampleZ += sampleNoise(config.noiseType(), config.seed() + 15401, sampleX * 0.6 + 17, sampleZ * 0.6 - 11) * 1.8;
        }

        double sum = 0;
        double normalization = 0;
        double frequency = 1;
        double amplitude = 1;
        for (int octave = 0; octave < config.octaves(); octave++) {
            double value = sampleNoise(config.noiseType(), config.seed() + octave * 1013,
                    sampleX * frequency, sampleZ * frequency);
            if (config.ridged()) value = 1 - Math.abs(value) * 2;
            sum += value * amplitude;
            normalization += amplitude;
            amplitude *= config.persistence();
            frequency *= 2;
        }

        double relief = Math.min(config.amplitude(), (config.maxHeight() - config.minHeight()) / 2.0);
        double height = (config.minHeight() + config.maxHeight()) / 2.0 + (normalization == 0 ? 0 : sum / normalization) * relief;
        if (config.island()) {
            double center = config.areaSize() / 2.0;
            double distance = Math.hypot(x - center, z - center) / (config.areaSize() * 0.68);
            height = config.waterLevel() + (height - config.waterLevel()) * (1 - smoothstep(0.64, 1, distance));
        }
        return (int) Math.round(Math.max(config.minHeight(), Math.min(config.maxHeight(), height)));
    }

    private static double valueNoise(int seed, double x, double z) {
        int x0 = (int) Math.floor(x);
        int z0 = (int) Math.floor(z);
        double tx = fade(x - x0);
        double tz = fade(z - z0);
        double top = lerp(hashValue(x0, z0, seed), hashValue(x0 + 1, z0, seed), tx);
        double bottom = lerp(hashValue(x0, z0 + 1, seed), hashValue(x0 + 1, z0 + 1, seed), tx);
        return lerp(top, bottom, tz);
    }

    private static double simplexNoise(int seed, double x, double z) {
        double skew = (x + z) * 0.3660254037844386;
        int i = (int) Math.floor(x + skew);
        int j = (int) Math.floor(z + skew);
        double unskew = (i + j) * 0.21132486540518713;
        double x0 = x - (i - unskew);
        double z0 = z - (j - unskew);
        int i1 = x0 > z0 ? 1 : 0;
        int j1 = 1 - i1;
        double x1 = x0 - i1 + 0.21132486540518713;
        double z1 = z0 - j1 + 0.21132486540518713;
        double x2 = x0 - 1 + 2 * 0.21132486540518713;
        double z2 = z0 - 1 + 2 * 0.21132486540518713;
        return 70 * (
                simplexContribution(seed, i, j, x0, z0)
                + simplexContribution(seed, i + i1, j + j1, x1, z1)
                + simplexContribution(seed, i + 1, j + 1, x2, z2));
    }

    private static double simplexContribution(int seed, int latticeX, int latticeZ, double x, double z) {
        double attenuation = 0.5 - x * x - z * z;
        if (attenuation <= 0) return 0;
        attenuation *= attenuation;
        return attenuation * attenuation * gradientDot(seed, latticeX, latticeZ, x, z);
    }

    private static double perlinNoise(int seed, double x, double z) {
        int x0 = (int) Math.floor(x);
        int z0 = (int) Math.floor(z);
        double tx = x - x0;
        double tz = z - z0;
        double top = gradientDot(seed, x0, z0, tx, tz);
        double topRight = gradientDot(seed, x0 + 1, z0, tx - 1, tz);
        double bottom = gradientDot(seed, x0, z0 + 1, tx, tz - 1);
        double bottomRight = gradientDot(seed, x0 + 1, z0 + 1, tx - 1, tz - 1);
        double u = fadeQuintic(tx);
        double v = fadeQuintic(tz);
        double upper = lerp(top, topRight, u);
        double lower = lerp(bottom, bottomRight, u);
        return Math.max(-1, Math.min(1, lerp(upper, lower, v) * 1.7));
    }

    private static double cellularNoise(int seed, double x, double z) {
        int cellX = (int) Math.floor(x);
        int cellZ = (int) Math.floor(z);
        double nearest = Double.POSITIVE_INFINITY;
        for (int dz = -1; dz <= 1; dz++) {
            for (int dx = -1; dx <= 1; dx++) {
                double featureX = cellX + dx + (hashValue(cellX + dx, cellZ + dz, seed) + 1) * 0.5;
                double featureZ = cellZ + dz + (hashValue(cellX + dx, cellZ + dz, seed + 1013) + 1) * 0.5;
                nearest = Math.min(nearest, Math.hypot(featureX - x, featureZ - z));
            }
        }
        return Math.max(-1, Math.min(1, (0.42 - nearest) * 2.4));
    }

    private static double sampleNoise(String type, int seed, double x, double z) {
        return switch (type) {
            case "simplex" -> simplexNoise(seed, x, z);
            case "perlin" -> perlinNoise(seed, x, z);
            case "cellular" -> cellularNoise(seed, x, z);
            default -> valueNoise(seed, x, z);
        };
    }

    private static double gradientDot(int seed, int latticeX, int latticeZ, double x, double z) {
        double angle = (hashValue(latticeX, latticeZ, seed) + 1) * Math.PI;
        return Math.cos(angle) * x + Math.sin(angle) * z;
    }

    private static int hash2(int x, int z, int seed) {
        int hash = x * 374761393 + z * 668265263 + seed * 1442695041;
        hash = (hash ^ (hash >>> 13)) * 1274126177;
        hash ^= hash >>> 16;
        return hash;
    }

    private static double hashValue(int x, int z, int seed) {
        return Integer.toUnsignedLong(hash2(x, z, seed)) / 4294967295.0 * 2 - 1;
    }

    private static double fade(double value) {
        return value * value * (3 - 2 * value);
    }

    private static double fadeQuintic(double value) {
        return value * value * value * (value * (value * 6 - 15) + 10);
    }

    private static double smoothstep(double edge0, double edge1, double value) {
        double t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
    }

    private static double lerp(double from, double to, double amount) {
        return from + (to - from) * amount;
    }
}
`;
}

function configExport(config) {
  const algorithms = {
    value: "seeded-value-noise-fbm",
    simplex: "seeded-simplex-noise-fbm",
    perlin: "seeded-perlin-noise-fbm",
    cellular: "seeded-cellular-noise-fbm"
  };
  return `${JSON.stringify({
    format: "LibDim-noise-config",
    version: 1,
    algorithm: algorithms[config.noiseType] || algorithms.value,
    ...config
  }, null, 2)}\n`;
}

const crc32Table = (() => {
  const table = new Uint32Array(256);
  for (let value = 0; value < table.length; value += 1) {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[value] = crc >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (crc >>> 8) ^ crc32Table[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatenateBytes(chunks) {
  const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function createZip(files) {
  const encoder = new TextEncoder();
  const localRecords = [];
  const centralRecords = [];
  let localOffset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.content === "string" ? encoder.encode(file.content) : file.content;
    const checksum = crc32(data);
    const localRecord = new Uint8Array(30 + name.length + data.length);
    const localView = new DataView(localRecord.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(12, 0x21, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    localRecord.set(name, 30);
    localRecord.set(data, 30 + name.length);
    localRecords.push(localRecord);

    const centralRecord = new Uint8Array(46 + name.length);
    const centralView = new DataView(centralRecord.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(14, 0x21, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    centralRecord.set(name, 46);
    centralRecords.push(centralRecord);
    localOffset += localRecord.length;
  }

  const localData = concatenateBytes(localRecords);
  const centralData = concatenateBytes(centralRecords);
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralData.length, true);
  endView.setUint32(16, localData.length, true);
  endView.setUint16(20, 0, true);
  return new Blob([localData, centralData, endRecord], { type: "application/zip" });
}

async function createBedrockAddon(config, packIcon) {
  const dimensionId = dimensionIdentifier(config.worldName);
  const scriptApiVersion = config.scriptApiVersion?.trim() || defaults.scriptApiVersion;
  const script = await bedrockExport(config, dimensionId);
  const manifest = {
    format_version: 2,
    header: {
      name: `${config.worldName} - DayZ World`,
      description: `DayZ terrain and custom dimension ${dimensionId}`,
      uuid: crypto.randomUUID(),
      version: [1, 0, 0],
      min_engine_version: [1, 21, 130]
    },
    modules: [
      { type: "data", uuid: crypto.randomUUID(), version: [1, 0, 0] },
      {
        type: "script",
        language: "javascript",
        entry: "scripts/main.js",
        uuid: crypto.randomUUID(),
        version: [1, 0, 0]
      }
    ],
    dependencies: [{ module_name: "@minecraft/server", version: scriptApiVersion }]
  };
  const readme = `${config.worldName}

This add-on bundles the supplied world-generation JavaScript into scripts/main.js. It registers ${dimensionId}, sends players to that dimension on initial spawn, and generates terrain as nearby chunks load.

LibDim settings:
- World name: ${config.worldName}
- Seed: ${config.seed}
- Island mode: ${config.island ? "enabled" : "disabled"}
- Minimum height: ${config.minHeight}
- Maximum height: ${config.maxHeight}
- Water level: ${config.waterLevel}
- Relief: hill height ${Math.round(config.amplitude / 2)}, peak height ${Math.round(config.amplitude * (18 / 52))}
- Noise: ${config.noiseType}, scale ${config.scale}, ${config.octaves} detail layers, persistence ${config.persistence}
- River scope: ${config.riverBiome === "*" ? "global" : config.riverBiome}
- Custom surface regions: ${config.biomes.length ? config.biomes.map(biome => `${biome.name} (Y ${biome.y}+, priority ${biome.priority ?? 0}, ${biome.color})`).join("; ") : "none"}
- Terrain layers: ${config.blocks.filter(block => blockHasTag(block, "terrain")).length
    ? config.blocks.filter(block => blockHasTag(block, "terrain")).sort((a, b) => a.layer - b.layer).map(block => `layer ${block.layer}: ${block.id}`).join(", ")
    : "template surface blocks"}
- Noise materials: ${config.blocks.filter(block => blockHasTag(block, "noise")).map(block => `${block.id} (${block.noise?.type ?? "perlin"}, scale ${block.noise?.scale ?? 0.012}, priority ${block.noise?.priority ?? 0})`).join(", ") || "none"}
- Decoration-tagged blocks: ${config.blocks.filter(block => blockHasTag(block, "decoration")).map(block => block.id).join(", ") || "none"}
- Custom tree features: ${config.decorations.customTrees.map(tree => `${tree.name} (${tree.minHeight}-${tree.maxHeight} blocks, ${tree.canopyShape} canopy)`).join(", ") || "none"}
- Custom flora features: ${config.decorations.customFlora.map(flora => `${flora.name} (${flora.mode}, spread ${flora.spread})`).join(", ") || "none"}
- Custom structures: ${config.decorations.structures.customPlacements.map(structure => `${structure.id} (${structure.biome === "*" ? "global" : structure.biome}, spacing ${structure.spacing})`).join(", ") || "none"}
- Stored-biome surfaces: ${config.blocks.filter(block => blockHasTag(block, "stored_biome")).map(block => `${block.biome || "unassigned"}: ${block.id}`).join(", ") || "none"}
- Decorations: ${JSON.stringify(config.decorations)}

Biome regions use their own seeded X/Z noise and apply from the configured surface Y upward. Higher biome priority wins when eligible regions overlap; equal priorities preserve the existing list order. A biome's Custom Noise toggle enables its own algorithm, scale, detail, and persistence settings; otherwise it shares the default biome-region field. Recognized names such as Desert and Snow select matching surface classifications; other names use temperate surfaces. Their colors are heightmap-only because Script API cannot register native biome IDs. Terrain tags use zero-based 8-block bands; duplicate band numbers are rejected, gaps use stone, and the highest configured band continues toward the surface. Noise-tagged blocks define independent material regions with selectable Value, Simplex, Perlin/gradient, or Cellular noise; regions activate at 50%, and the highest priority wins overlaps, with palette order breaking ties. Noise materials replace ordinary dry terrain surfaces only, leaving roads, stored-biome surfaces, coast modifiers, and decoration block IDs intact. Coast modifier blocks can independently replace ocean and river water, underwater column surfaces, and island shoreline surfaces. Blocks may combine multiple tags. Decoration-tagged blocks are selectable as canopy, log, trunk-base, and custom flora blocks. Custom trees use the selected trunk-base block in the bottommost trunk layer, the log block above it and in branches, and the canopy block for leaves. Custom flora can use deterministic random spread or grouped noise placement, or create underground ore clusters with a chosen shape and block amount. Custom structure IDs are placed on a deterministic grid globally or only in the selected biome. The referenced .mcstructure assets must be present in an active behavior pack under the matching structures/ namespace; this generated pack contains the configured IDs and placement logic but cannot invent or bundle structure assets that were not supplied. Invalid block IDs are reported in the content log and replaced with a fallback so a typo does not stop chunk generation. Stored-biome tags override the top surface for their selected biome. Existing template roads, flora, ponds, farms, structure catalog, settlement lots/props, villages, cities, airports, and military sites retain their enabled defaults.

1. Import this .mcpack into Minecraft Bedrock.
2. Create or edit a world and activate this behavior pack.
3. On initial spawn, the script teleports the player to the custom dimension. Terrain is generated near players as the template's chunk scanner runs.
4. The template's commands include /dayz:spawn, /dayz:find, /dayz:locate, and /dayz:bridge.

This pack registers its custom dimension through the Script API startup event and imports only @minecraft/server. It does not import template modules or any other external package at runtime.
`;
  const files = [
    { name: "manifest.json", content: JSON.stringify(manifest, null, 2) },
    { name: "scripts/main.js", content: script },
    { name: "README.txt", content: readme },
    ...(packIcon ? [{ name: "pack_icon.png", content: packIcon }] : [])
  ];
  return createZip(files);
}

function createStandaloneWorldPack(config, packIcon) {
  const dimensionId = dimensionIdentifier(config.worldName);
  const scriptApiVersion = config.scriptApiVersion?.trim() || defaults.scriptApiVersion;
  const script = noiseBedrockExport(config, dimensionId);
  const manifest = {
    format_version: 2,
    header: {
      name: `${config.worldName} World Generator`,
      description: `Procedural terrain for ${dimensionId}`,
      uuid: crypto.randomUUID(),
      version: [1, 0, 0],
      min_engine_version: [1, 21, 130]
    },
    modules: [
      { type: "data", uuid: crypto.randomUUID(), version: [1, 0, 0] },
      {
        type: "script",
        language: "javascript",
        entry: "scripts/main.js",
        uuid: crypto.randomUUID(),
        version: [1, 0, 0]
      }
    ],
    dependencies: [{ module_name: "@minecraft/server", version: scriptApiVersion }]
  };
  const readme = `${config.worldName}

Import this behavior pack into Minecraft Bedrock and activate it in a world.
The pack registers ${dimensionId}, sends the player to that custom dimension on
initial spawn, and generates the configured terrain around the player.

Seed: ${config.seed}
Noise: ${config.noiseType} ${config.fractalType}
Generation area: ${config.areaSize} x ${config.areaSize}
Continuous chunk generation radius: ${config.generationRadiusChunks} chunks around each player
Height range: ${config.minHeight} to ${config.maxHeight}; water level ${config.waterLevel}

This offline pack continuously generates loaded chunks near players and carves caverns from the configured noise field.
Biome, feature, and structure settings are included in the exported settings, but need
the full template bundle for runtime behavior. Serve the generator over HTTP(S) to bundle it.
`;
  const files = [
    { name: "manifest.json", content: JSON.stringify(manifest, null, 2) },
    { name: "scripts/main.js", content: script },
    { name: "README.txt", content: readme },
    ...(packIcon ? [{ name: "pack_icon.png", content: packIcon }] : [])
  ];
  return createZip(files);
}

async function createWorldPack(config, packIcon) {
  if (typeof location === "undefined" || location.protocol === "file:") {
    return createStandaloneWorldPack(config, packIcon);
  }
  return createBedrockAddon(config, packIcon);
}

function parseEmbeddedJsonObject(source, variableName) {
  const declaration = new RegExp(`^[\\t ]*(?:export\\s+)?(?:const|let|var)\\s+${variableName}\\s*=\\s*`, "m");
  const match = declaration.exec(source);
  if (!match) return null;
  let start = match.index + match[0].length;
  while (/\s/.test(source[start] || "")) start += 1;
  if (source[start] !== "{") throw new Error(`The embedded ${variableName} is not a JSON object.`);

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") inString = false;
      continue;
    }
    if (character === "\"") inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(source.slice(start, index + 1));
    }
  }
  throw new Error(`The embedded ${variableName} is incomplete.`);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function editorConfigFromRuntime(runtime) {
  const config = {
    ...defaults,
    worldName: String(runtime.dimensionId || "").split(":").pop().replace(/_/g, " ") || defaults.worldName,
    seed: runtime.seedOverride,
    noiseType: runtime.noiseType,
    scale: runtime.noiseScale,
    minHeight: runtime.minimumHeight,
    maxHeight: runtime.maximumHeight,
    waterLevel: runtime.seaLevel,
    amplitude: Number.isFinite(runtime.hillHeight) ? Math.round(runtime.hillHeight * 2) : defaults.amplitude,
    octaves: runtime.noiseOctaves,
    persistence: runtime.noisePersistence,
    lacunarity: runtime.noiseLacunarity,
    fractalType: runtime.noiseFractalType,
    cavesEnabled: runtime.cavesEnabled,
    caveType: runtime.caveType,
    caveFrequency: runtime.caveFrequency,
    caveOctaves: runtime.caveOctaves,
    cavePersistence: runtime.cavePersistence,
    caveLacunarity: runtime.caveLacunarity,
    caveThreshold: runtime.caveThreshold,
    caveVerticalScale: runtime.caveVerticalScale,
    caveMaxDepth: runtime.caveMaxDepth,
    caveStartOffset: runtime.caveStartOffset,
    caveSmoothing: runtime.caveSmoothing,
    caveMountainsEnabled: runtime.caveMountainsEnabled,
    caveCliffsEnabled: runtime.caveCliffsEnabled,
    caveShoreRidgesEnabled: runtime.caveShoreRidgesEnabled,
    mountainsEnabled: runtime.mountainsEnabled,
    mountainBaseY: runtime.mountainBaseY,
    mountainMaxHeight: runtime.mountainMaxHeight,
    mountainSmoothing: runtime.mountainSmoothing,
    randomCliffsEnabled: runtime.randomCliffsEnabled,
    shoreRidgesEnabled: runtime.shoreRidgesEnabled,
    riverWidth: runtime.riverWidth,
    riverDepth: runtime.riverDepth,
    riverSmoothing: runtime.riverSmoothing,
    riverBiome: runtime.riverBiome,
    island: runtime.islandMode,
    ridged: runtime.ridgedPeaks,
    warp: runtime.domainWarp,
    water: runtime.fillWater,
    blocks: (runtime.blockLayers || []).map(block => ({ ...block })),
    biomes: (runtime.biomes || []).map(biome => ({ ...biome })),
    decorations: runtime.decorations || {}
  };
  if (Array.isArray(runtime.decorations?.structures?.customPlacements)) {
    config.decorations = {
      ...config.decorations,
      customStructures: runtime.decorations.structures.customPlacements
    };
  }
  return config;
}

function normalizeImportedConfig(source) {
  if (!isRecord(source)) throw new Error("The imported LibDim configuration is not an object.");
  const merged = { ...defaults, ...source };
  const numericKeys = [...Object.keys(sliders), "riverWidth", "riverDepth", "riverSmoothing"];
  for (const key of numericKeys) {
    if (merged[key] !== undefined && !Number.isFinite(Number(merged[key]))) {
      throw new Error(`The imported configuration has an invalid "${key}" value.`);
    }
    merged[key] = Number(merged[key] ?? defaults[key]);
  }
  if (merged.worldName !== undefined && typeof merged.worldName !== "string") {
    throw new Error("The imported configuration has an invalid world name.");
  }
  merged.worldName = (merged.worldName || defaults.worldName).trim().slice(0, 40) || defaults.worldName;
  merged.seed = merged.seed !== null && merged.seed !== undefined && merged.seed !== ""
    && Number.isFinite(Number(merged.seed))
    ? Math.max(-2147483648, Math.min(2147483647, Math.trunc(Number(merged.seed))))
    : defaults.seed;
  if (!["value", "simplex", "perlin", "cellular"].includes(merged.noiseType)) {
    throw new Error("The imported configuration uses an unsupported terrain noise type.");
  }
  if (!["value", "simplex", "perlin", "cellular"].includes(merged.caveType)) {
    merged.caveType = defaults.caveType;
  }
  if (!["fbm", "ridged", "pingpong"].includes(merged.fractalType)) merged.fractalType = defaults.fractalType;

  for (const key of [...checks, "cavesEnabled", "mountainsEnabled", "randomCliffsEnabled", "shoreRidgesEnabled",
    "caveMountainsEnabled", "caveCliffsEnabled", "caveShoreRidgesEnabled"]) {
    if (typeof merged[key] !== "boolean") merged[key] = Boolean(merged[key]);
  }
  const blocks = Array.isArray(merged.blocks) ? merged.blocks : [];
  merged.blocks = blocks.map((block, index) => {
    if (typeof block === "string") {
      return { id: block, tag: "terrain", tags: ["terrain"], layer: index };
    }
    if (!isRecord(block) || typeof block.id !== "string") throw new Error(`Imported block entry ${index + 1} is invalid.`);
    const tags = Array.isArray(block.tags) ? [...block.tags] : [block.tag || "terrain"];
    return {
      ...block,
      tags,
      layer: Number.isFinite(Number(block.layer)) ? Number(block.layer) : index,
      ...(tags.includes("noise") ? { noise: normalizeBlockNoiseConfig(block.noise) } : {})
    };
  });
  const biomes = Array.isArray(merged.biomes) ? merged.biomes : [];
  merged.biomes = biomes.map((biome, index) => {
    if (!isRecord(biome) || typeof biome.name !== "string" || !Number.isFinite(Number(biome.y))) {
      throw new Error(`Imported biome entry ${index + 1} is invalid.`);
    }
    const color = typeof biome.color === "string" && /^#[0-9a-f]{6}$/i.test(biome.color) ? biome.color : "#8a9b70";
    return { ...biome, y: Number(biome.y), color };
  });
  merged.riverBiome = typeof merged.riverBiome === "string"
    && merged.biomes.some(biome => biome.name === merged.riverBiome)
    ? merged.riverBiome
    : "*";

  const defaultsForFeatures = { roads: true, rivers: false, flora: true, ponds: true, farms: true, customTrees: false, customFlora: false };
  const defaultsForStructures = { catalog: true, settlementLots: true, village: true, city: true, airport: true, military: true };
  const decorations = isRecord(merged.decorations) ? merged.decorations : {};
  const featureValues = isRecord(decorations.features) ? decorations.features : {};
  const structureValues = isRecord(decorations.structures) ? decorations.structures : {};
  merged.decorations = {
    features: Object.fromEntries(Object.keys(defaultsForFeatures).map(key => [
      key, typeof featureValues[key] === "boolean" ? featureValues[key] : defaultsForFeatures[key]
    ])),
    structures: {
      ...Object.fromEntries(Object.keys(defaultsForStructures).map(key => [
        key, typeof structureValues[key] === "boolean" ? structureValues[key] : defaultsForStructures[key]
      ])),
      customPlacements: Array.isArray(structureValues.customPlacements)
        ? structureValues.customPlacements.filter(isRecord).map(entry => ({ ...entry }))
        : Array.isArray(decorations.customStructures) ? decorations.customStructures.filter(isRecord).map(entry => ({ ...entry })) : []
    },
    customTrees: Array.isArray(decorations.customTrees) ? decorations.customTrees.filter(isRecord).map(entry => ({ ...entry })) : [],
    customFlora: Array.isArray(decorations.customFlora) ? decorations.customFlora.filter(isRecord).map(entry => ({
      ...entry,
      mode: ["spread", "grouped", "ores"].includes(entry.mode) ? entry.mode : "spread",
      amount: Number.isInteger(Number(entry.amount)) && Number(entry.amount) >= 1 && Number(entry.amount) <= 64
        ? Number(entry.amount)
        : 8,
      oreShape: ["splotch", "bubbled", "randomGrouped"].includes(entry.oreShape) ? entry.oreShape : "splotch"
    })) : []
  };
  return merged;
}

function editorConfigFromMainScript(source) {
  source = source.replace(/^\uFEFF/, "");
  const editorConfig = parseEmbeddedJsonObject(source, "__LIBDIM_EDITOR_CONFIG__")
    || parseEmbeddedJsonObject(source, "__STRATA_EDITOR_CONFIG__");
  if (editorConfig) return normalizeImportedConfig(editorConfig);
  const runtimeConfig = parseEmbeddedJsonObject(source, "__LIBDIM_CONFIG__")
    || parseEmbeddedJsonObject(source, "__STRATA_CONFIG__");
  if (runtimeConfig) return normalizeImportedConfig(editorConfigFromRuntime(runtimeConfig));
  const olderNoiseConfig = parseEmbeddedJsonObject(source, "NOISE_CONFIG");
  if (olderNoiseConfig) return normalizeImportedConfig(olderNoiseConfig);
  throw new Error('No embedded LibDim settings were found. Import a generated Bedrock archive or its "scripts/main.js" file.');
}

async function extractMainScriptFromMcpack(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdSearchStart = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let offset = bytes.length - 22; offset >= eocdSearchStart; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50
      && offset + 22 + view.getUint16(offset + 20, true) === bytes.length) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("The selected archive is not a valid ZIP package.");
  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const directoryDisk = view.getUint16(eocdOffset + 6, true);
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const entryCount = view.getUint16(eocdOffset + 10, true);
  const directorySize = view.getUint32(eocdOffset + 12, true);
  const directoryOffset = view.getUint32(eocdOffset + 16, true);
  if (diskNumber !== 0 || directoryDisk !== 0 || entriesOnDisk !== entryCount
    || entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff
    || directoryOffset + directorySize > eocdOffset) {
    throw new Error("Multi-disk and ZIP64 archives are not supported.");
  }

  const decoder = new TextDecoder();
  let cursor = directoryOffset;
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("The archive ZIP directory is damaged.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    if (nameStart + nameLength + extraLength + commentLength > bytes.length) {
      throw new Error("The archive ZIP directory is incomplete.");
    }
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength))
      .replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
    cursor = nameStart + nameLength + extraLength + commentLength;
    if (name !== "scripts/main.js" && !name.endsWith("/scripts/main.js")) continue;
    if (flags & 1) throw new Error("Encrypted archive entries are not supported.");
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error("The archive main.js entry is damaged.");
    }
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length || uncompressedSize > 20 * 1024 * 1024) {
      throw new Error("The archive main.js entry is too large or incomplete.");
    }
    const compressed = bytes.subarray(dataStart, dataEnd);
    let scriptBytes;
    if (method === 0) scriptBytes = compressed;
    else if (method === 8) {
      if (typeof DecompressionStream !== "function") {
        throw new Error("This browser cannot decompress the archive. Import scripts/main.js directly instead.");
      }
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      const chunks = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > uncompressedSize || totalBytes > 20 * 1024 * 1024) {
          await reader.cancel();
          throw new Error("The decompressed archive main.js exceeds its declared size.");
        }
        chunks.push(value);
      }
      scriptBytes = new Uint8Array(totalBytes);
      let outputOffset = 0;
      for (const chunk of chunks) {
        scriptBytes.set(chunk, outputOffset);
        outputOffset += chunk.byteLength;
      }
    } else {
      throw new Error(`The archive uses unsupported ZIP compression method ${method}.`);
    }
    if (scriptBytes.length !== uncompressedSize) throw new Error("The archive main.js entry did not decompress correctly.");
    return new TextDecoder("utf-8", { fatal: true }).decode(scriptBytes);
  }
  throw new Error('The selected archive does not contain a "scripts/main.js" world generator.');
}

async function readImportedMainScript(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error("The selected file is too large to import (20 MB maximum).");
  const name = file.name.toLowerCase();
  if ([".mcpack", ".mcaddon", ".zip"].some(extension => name.endsWith(extension))) {
    return extractMainScriptFromMcpack(file);
  }
  if (name.endsWith(".js")) return file.text();
  throw new Error("Choose a .json, .js, .mcpack, .mcaddon, or .zip file.");
}

export async function readWorldConfigFile(file) {
  if (!file || file.size > 20 * 1024 * 1024) {
    throw new Error("The selected file is too large to import (20 MB maximum).");
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".json")) {
    const source = JSON.parse(await file.text());
    return normalizeImportedConfig(Array.isArray(source) ? { blocks: source } : source);
  }
  const script = await readImportedMainScript(file);
  const runtimeConfig = parseEmbeddedJsonObject(script, "__LIBDIM_CONFIG__")
    || parseEmbeddedJsonObject(script, "__STRATA_CONFIG__")
    || parseEmbeddedJsonObject(script, "NOISE_CONFIG");
  const imported = editorConfigFromMainScript(script);
  const runtimeBlocks = runtimeConfig?.blockLayers || runtimeConfig?.blocks;
  if (Array.isArray(runtimeBlocks) && runtimeBlocks.some(block => typeof block === "string")) {
    imported._runtimeBlockLayers = true;
  }
  return imported;
}

function applyImportedConfig(config) {
  document.getElementById("world-name").value = config.worldName;
  document.getElementById("seed").value = String(config.seed);
  activeNoiseType = config.noiseType;
  renderNoiseChoices();
  document.getElementById("fractal-type").value = config.fractalType;
  document.getElementById("caves-enabled").checked = config.cavesEnabled;
  document.getElementById("cave-noise-type").value = config.caveType;
  document.getElementById("mountains-enabled").checked = config.mountainsEnabled;
  document.getElementById("random-cliffs-enabled").checked = config.randomCliffsEnabled;
  document.getElementById("shore-ridges-enabled").checked = config.shoreRidgesEnabled;
  document.getElementById("cave-mountains-enabled").checked = config.caveMountainsEnabled;
  document.getElementById("cave-cliffs-enabled").checked = config.caveCliffsEnabled;
  document.getElementById("cave-shore-ridges-enabled").checked = config.caveShoreRidgesEnabled;
  document.getElementById("river-width").value = String(config.riverWidth);
  document.getElementById("river-depth").value = String(config.riverDepth);
  document.getElementById("river-smoothing").value = String(config.riverSmoothing);
  for (const [key, slider] of Object.entries(sliders)) {
    document.getElementById(slider.input).value = String(config[key]);
  }
  for (const id of checks) document.getElementById(id).checked = config[id];

  blockSlots.splice(0, blockSlots.length, ...config.blocks.map(block => ({ ...block })));
  biomeSlots.splice(0, biomeSlots.length, ...config.biomes.map(biome => ({ ...biome })));
  customTrees.splice(0, customTrees.length, ...config.decorations.customTrees.map(entry => ({ ...entry })));
  customFlora.splice(0, customFlora.length, ...config.decorations.customFlora.map(entry => ({ ...entry })));
  customStructures.splice(0, customStructures.length, ...config.decorations.structures.customPlacements.map(entry => ({ ...entry })));
  selectedBlockSlot = 0;
  selectedBiomeSlot = -1;
  pendingBlockTags = [];
  resetBiomeForm();
  selectedDecorations.clear();
  for (const group of Object.keys(decorationOptions)) {
    for (const entry of decorationOptions[group]) {
      if (config.decorations[group][entry.key]) selectedDecorations.add(`${group}.${entry.key}`);
    }
  }
  document.getElementById("custom-tree-status").textContent = "";
  document.getElementById("custom-flora-status").textContent = "";
  document.getElementById("custom-structure-status").textContent = "";
  renderDecorationControls();
  renderBlockSlots();
  renderBiomeSlots();
  document.getElementById("river-biome-select").value = config.riverBiome;
  document.getElementById("tab-bedrock").click();
}


let exportRevision = 0;
async function updateExport(config) {
  const revision = ++exportRevision;
  const meta = formatMeta[activeFormat];
  const isBedrock = activeFormat === "bedrock";
  const isMcworld = activeFormat === "mcworld";
  const dimensionId = dimensionIdentifier(config.worldName);
  document.getElementById("download-button").disabled = isMcworld;
  document.getElementById("copy-button").disabled = isMcworld;
  document.getElementById("file-label").textContent = meta.file;
  if (isMcworld) {
    output.setAttribute("aria-labelledby", meta.tab);
    output.textContent = "// Pre-generated .mcworld export is unavailable.\n// A valid Bedrock LevelDB chunk writer is required to bake the configured terrain.";
    document.getElementById("export-note").textContent = meta.note;
    document.getElementById("download-label").textContent = "PRE-GENERATION UNAVAILABLE";
    document.getElementById("line-count").textContent = "NOT AVAILABLE";
    return;
  }
  document.getElementById("export-note").textContent = isBedrock
    ? `Download .mcpack · ${dimensionId}`
    : meta.note;
  document.getElementById("download-label").textContent = isBedrock ? "DOWNLOAD .MCPACK" : "DOWNLOAD";
  output.setAttribute("aria-labelledby", meta.tab);
  if (!isBedrock) {
    const text = getExport(config);
    output.textContent = text;
    document.getElementById("line-count").textContent = `${text.split("\n").length} LINES`;
    return;
  }

  output.textContent = "// Bundling the supplied world-generation template...";
  document.getElementById("line-count").textContent = "BUNDLING";
  try {
    const text = await bedrockExport(config, dimensionId);
    if (revision !== exportRevision) return;
    output.textContent = text;
    document.getElementById("line-count").textContent = `${text.split("\n").length} LINES`;
  } catch (error) {
    if (revision !== exportRevision) return;
    output.textContent = `// Bundle failed: ${error.message || error}`;
    document.getElementById("export-note").textContent = "Could not load template files; see console.";
    document.getElementById("line-count").textContent = "BUNDLE FAILED";
    console.error("Could not bundle the supplied world-generation template.", error);
  }
}

function update() {
  constrainHeightInputs();
  const config = readConfig();
  updateSliderOutputs(config);
  document.getElementById("caves-state-label").textContent = config.cavesEnabled ? "ON" : "OFF";
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(() => renderPreview(config));
  updateExport(config);
  updateDebugConfig(config);
}

async function updateDebugConfig(config) {
  const revision = ++debugConfigRevision;
  const debugOutput = document.getElementById("debug-config-output");
  try {
    const { createDayzWorldConfig } = await loadDayzPreviewModule();
    if (revision !== debugConfigRevision) return;
    const dimensionId = dimensionIdentifier(config.worldName);
    debugOutput.textContent = JSON.stringify({
      activeExport: activeFormat,
      LibDimConfig: config,
      bedrockRuntime: {
        dimensionId,
        minimumEngineVersion: [1, 21, 130],
        scriptApi: { module: "@minecraft/server", version: config.scriptApiVersion },
        entryScript: "scripts/main.js",
        worldConfig: createDayzWorldConfig(config, dimensionId)
      }
    }, null, 2);
  } catch (error) {
    if (revision !== debugConfigRevision) return;
    debugOutput.textContent = JSON.stringify({
      activeExport: activeFormat,
      LibDimConfig: config,
      bedrockRuntimeConfigError: error.message || String(error)
    }, null, 2);
  }
}

function renderNoiseChoices() {
  const names = {
    value: "Value FBM · Default",
    simplex: "Simplex FBM",
    perlin: "Perlin FBM",
    cellular: "Cellular FBM"
  };
  document.querySelectorAll(".noise-choice").forEach(button => {
    const selected = button.dataset.noiseType === activeNoiseType;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.getElementById("noise-generator-name").textContent = names[activeNoiseType] || names.value;
}

if (preview) {
document.querySelectorAll(".noise-choice").forEach(button => {
  button.addEventListener("click", () => {
    activeNoiseType = button.dataset.noiseType;
    renderNoiseChoices();
    update();
  });
});

for (const [tabId, panelId] of [["terrain-tab", "terrain-generator-panel"], ["cave-tab", "cave-generator-panel"]]) {
  document.getElementById(tabId).addEventListener("click", () => {
    for (const [otherTabId, otherPanelId] of [["terrain-tab", "terrain-generator-panel"], ["cave-tab", "cave-generator-panel"]]) {
      const selected = otherTabId === tabId;
      document.getElementById(otherTabId).classList.toggle("is-active", selected);
      document.getElementById(otherTabId).setAttribute("aria-selected", String(selected));
      document.getElementById(otherPanelId).hidden = !selected;
    }
  });
}

for (const slider of Object.values(sliders)) {
  document.getElementById(slider.input).addEventListener("input", update);
}
for (const id of checks) document.getElementById(id).addEventListener("change", update);
for (const id of [
  "fractal-type", "cave-noise-type", "caves-enabled", "mountains-enabled", "random-cliffs-enabled",
  "shore-ridges-enabled", "cave-mountains-enabled", "cave-cliffs-enabled", "cave-shore-ridges-enabled",
  "river-width", "river-depth", "river-smoothing"
]) document.getElementById(id).addEventListener("change", update);
document.getElementById("decoration-editor").addEventListener("change", event => {
  const select = event.target.closest("[data-decoration-select]");
  if (!select || !select.value) return;
  selectedDecorations.add(`${select.dataset.decorationSelect}.${select.value}`);
  renderDecorationControls();
  update();
});
document.getElementById("custom-flora-mode").addEventListener("change", () => {
  updateCustomFloraModeControls();
  update();
});
document.getElementById("river-biome-select").addEventListener("change", update);
document.getElementById("add-custom-tree").addEventListener("click", () => {
  const name = document.getElementById("custom-tree-name").value.trim();
  const minHeight = Number(document.getElementById("custom-tree-min-height").value);
  const maxHeight = Number(document.getElementById("custom-tree-max-height").value);
  const logThickness = Number(document.getElementById("custom-tree-log-thickness").value);
  const trunkThickness = Number(document.getElementById("custom-tree-trunk-thickness").value);
  const canopySize = Number(document.getElementById("custom-tree-canopy-size").value);
  const logBlock = document.getElementById("custom-tree-log-block").value;
  const trunkBlock = document.getElementById("custom-tree-trunk-block").value;
  const canopyBlock = document.getElementById("custom-tree-canopy-block").value;
  const status = document.getElementById("custom-tree-status");
  if (!name || !canopyBlock || !logBlock || !trunkBlock) {
    status.textContent = "Enter a feature name and choose canopy, log, and trunk-base Decoration blocks.";
    return;
  }
  if (!Number.isInteger(minHeight) || !Number.isInteger(maxHeight) || minHeight < 3 || maxHeight > 64 || minHeight > maxHeight) {
    status.textContent = "Tree heights must be whole numbers from 3 to 64, with maximum at least minimum.";
    return;
  }
  if (![logThickness, trunkThickness].every(value => Number.isInteger(value) && value >= 1 && value <= 3)
    || !Number.isInteger(canopySize) || canopySize < 1 || canopySize > 8) {
    status.textContent = "Log and trunk thickness must be 1-3 blocks; canopy size must be 1-8 blocks.";
    return;
  }
  customTrees.push({
    name,
    minHeight,
    maxHeight,
    logThickness,
    canopyShape: document.getElementById("custom-tree-canopy-shape").value,
    canopySize,
    trunkThickness,
    canopyBlock,
    logBlock,
    trunkBlock
  });
  document.getElementById("custom-tree-name").value = "";
  status.textContent = `${name} added. The trunk-base block is placed at the bottom of the tree.`;
  renderCustomEntryLists();
  update();
});
document.getElementById("add-custom-flora").addEventListener("click", () => {
  const name = document.getElementById("custom-flora-name").value.trim();
  const spread = Number(document.getElementById("custom-flora-spread").value);
  const amount = Number(document.getElementById("custom-flora-amount").value);
  const block = document.getElementById("custom-flora-block").value;
  const mode = document.getElementById("custom-flora-mode").value;
  const oreShape = document.getElementById("custom-flora-ore-shape").value;
  const status = document.getElementById("custom-flora-status");
  if (!name || !block) {
    status.textContent = "Enter a feature name and choose a Decoration block.";
    return;
  }
  if (!Number.isInteger(spread) || spread < 1 || spread > 128) {
    status.textContent = "Random spread must be a whole number from 1 to 128.";
    return;
  }
  if (mode === "ores" && (!Number.isInteger(amount) || amount < 1 || amount > 64)) {
    status.textContent = "Ore block amount must be a whole number from 1 to 64.";
    return;
  }
  customFlora.push({ name, spread, block, mode, amount, oreShape });
  document.getElementById("custom-flora-name").value = "";
  status.textContent = `${name} added using ${mode} placement.`;
  renderCustomEntryLists();
  update();
});
document.getElementById("add-custom-structure").addEventListener("click", () => {
  const id = document.getElementById("structure-select").value.trim();
  const biome = document.getElementById("structure-biome-select").value || "*";
  const spacing = Number(document.getElementById("structure-spacing").value);
  const status = document.getElementById("custom-structure-status");
  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) {
    status.textContent = "Enter a namespaced .mcstructure ID, for example mystructure:ruins.";
    return;
  }
  if (!Number.isInteger(spacing) || spacing < 32 || spacing > 1024) {
    status.textContent = "Structure spacing must be a whole number from 32 to 1024.";
    return;
  }
  if (customStructures.some(entry => entry.id === id && entry.biome === biome)) {
    status.textContent = "That structure ID is already configured for this biome scope.";
    return;
  }
  customStructures.push({ id, biome, spacing });
  document.getElementById("structure-select").value = "";
  status.textContent = `${id} added for ${biome === "*" ? "all biomes" : biome}.`;
  renderCustomEntryLists();
  update();
});
for (const id of ["coast-water-toggle", "coast-edge-toggle", "coast-underwater-toggle"]) {
  document.getElementById(id).addEventListener("change", () => {
    const block = blockSlots[selectedBlockSlot];
    if (!block || !blockHasTag(block, "coast")) return;
    block.coastModes = {
      water: document.getElementById("coast-water-toggle").checked,
      edge: document.getElementById("coast-edge-toggle").checked,
      underwater: document.getElementById("coast-underwater-toggle").checked
    };
    update();
  });
}
document.getElementById("world-name").addEventListener("input", update);
document.getElementById("seed").addEventListener("input", update);

document.getElementById("biome-save-button").addEventListener("click", saveBiome);
document.getElementById("biome-region-size-input").addEventListener("input", event => {
  const value = Number(event.currentTarget.value);
  event.currentTarget.style.setProperty("--progress", `${(value - 0.25) / 3.75 * 100}%`);
  document.getElementById("biome-region-size-value").textContent = `${Math.round(value * 100)}%`;
});
document.getElementById("biome-cancel-button").addEventListener("click", () => {
  selectedBiomeSlot = -1;
  resetBiomeForm();
  renderBiomeSlots();
});

document.getElementById("biome-list").addEventListener("change", event => {
  const toggle = event.target.closest("[data-biome-noise-toggle]");
  if (toggle) {
    const biome = biomeSlots[Number(toggle.dataset.biomeNoiseToggle)];
    if (!biome) return;
    biome.customNoise = toggle.checked;
    renderBiomeSlots();
    update();
    return;
  }
  const input = event.target.closest("[data-biome-noise]");
  if (!input || input.dataset.biomeNoise !== "noiseType") return;
  const biome = biomeSlots[Number(input.dataset.biomeIndex)];
  if (!biome) return;
  biome.noiseType = input.value;
  update();
});
document.getElementById("biome-list").addEventListener("input", event => {
  const regionInput = event.target.closest("[data-biome-region-size]");
  if (regionInput) {
    const index = Number(regionInput.dataset.biomeRegionSize);
    const biome = biomeSlots[index];
    if (!biome) return;
    biome.regionSize = Number(regionInput.value);
    regionInput.style.setProperty("--progress", `${(biome.regionSize - 0.25) / 3.75 * 100}%`);
    const output = document.querySelector(`[data-biome-region-size-output="${index}"]`);
    output.textContent = `${Math.round(biome.regionSize * 100)}%`;
    update();
    return;
  }
  const input = event.target.closest("[data-biome-noise]");
  if (!input || input.dataset.biomeNoise === "noiseType") return;
  const biome = biomeSlots[Number(input.dataset.biomeIndex)];
  if (!biome) return;
  const key = input.dataset.biomeNoise;
  biome[key] = Number(input.value);
  const minimum = Number(input.min);
  const maximum = Number(input.max);
  input.style.setProperty("--progress", `${(Number(input.value) - minimum) / (maximum - minimum) * 100}%`);
  const output = input.closest(".slider-control").querySelector(`[data-biome-noise-output="${key}"]`);
  output.textContent = key === "noiseScale"
    ? biome[key].toFixed(3)
    : key === "noisePersistence"
      ? biome[key].toFixed(2)
      : String(biome[key]);
  update();
});

document.getElementById("zoom-in").addEventListener("click", () => setMapZoom(mapView.zoom * 1.25));
document.getElementById("zoom-out").addEventListener("click", () => setMapZoom(mapView.zoom / 1.25));
document.getElementById("zoom-reset").addEventListener("click", () => {
  mapView.zoom = 1;
  mapView.centerX = 0.5;
  mapView.centerZ = 0.5;
  redrawMapView();
});
preview.addEventListener("wheel", event => {
  event.preventDefault();
  const rect = preview.getBoundingClientRect();
  setMapZoom(
    mapView.zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2),
    (event.clientX - rect.left) / rect.width,
    (event.clientY - rect.top) / rect.height
  );
}, { passive: false });
preview.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  panStart = { x: event.clientX, y: event.clientY, centerX: mapView.centerX, centerZ: mapView.centerZ };
  preview.setPointerCapture(event.pointerId);
  preview.classList.add("is-panning");
});
preview.addEventListener("pointermove", event => {
  if (!panStart) return;
  const rect = preview.getBoundingClientRect();
  mapView.centerX = panStart.centerX - (event.clientX - panStart.x) / rect.width / mapView.zoom;
  mapView.centerZ = panStart.centerZ - (event.clientY - panStart.y) / rect.height / mapView.zoom;
  clampViewCenter();
  redrawMapView();
});
const endMapPan = () => {
  panStart = null;
  preview.classList.remove("is-panning");
};
preview.addEventListener("pointerup", endMapPan);
preview.addEventListener("pointercancel", endMapPan);

document.getElementById("block-id-input").addEventListener("input", event => {
  const value = event.currentTarget.value;
  if (value) {
    const currentBlock = blockSlots[selectedBlockSlot];
    if (currentBlock) {
      currentBlock.id = value;
    } else {
      const tags = [...pendingBlockTags];
      if (!tags.length) tags.push("terrain");
      const layer = Number(document.getElementById("block-layer-input").value);
      if (tags.includes("terrain") && (!Number.isInteger(layer) || layer < 0 || layer > 64 || blockSlots.some(block => blockHasTag(block, "terrain") && block.layer === layer))) {
        document.getElementById("block-id-hint").textContent = "No unused terrain layer number is available from 0 to 64.";
        event.currentTarget.value = "";
        return;
      }
      const initialBiome = tags.includes("stored_biome")
        ? biomeSlots.find(biome => !blockSlots.some(block => blockHasTag(block, "stored_biome") && block.biome === biome.name))?.name || ""
        : tags.includes("flora") ? "*" : "";
      blockSlots.splice(selectedBlockSlot, 0, {
        id: value,
        tags,
        tag: tags[0],
        layer: Number.isInteger(layer) ? layer : nextLayerNumber(),
        biome: initialBiome,
        ...(tags.includes("noise") ? { noise: defaultBlockNoiseConfig() } : {}),
        ...(tags.includes("coast") ? { coastModes: { water: false, edge: true, underwater: true } } : {})
      });
      pendingBlockTags = [];
    }
  } else if (selectedBlockSlot < blockSlots.length) {
    blockSlots.splice(selectedBlockSlot, 1);
    selectedBlockSlot = Math.min(selectedBlockSlot, blockSlots.length);
  }
  renderBlockSlots();
  update();
});

document.getElementById("block-tag-select").addEventListener("change", event => {
  const tag = event.currentTarget.value;
  if (!tag) return;
  const block = blockSlots[selectedBlockSlot];
  if (block) {
    applyBlockTags(block, [...blockTags(block), tag]);
  } else {
    pendingBlockTags = [...new Set([...pendingBlockTags, tag])];
    renderBlockSlots();
  }
});

const blockNoiseConfig = document.getElementById("block-noise-config");
blockNoiseConfig.addEventListener("input", event => {
  const input = event.target;
  if (input.id === "block-noise-scale") {
    input.style.setProperty("--progress", `${(Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    document.getElementById("block-noise-scale-value").textContent = Number(input.value).toFixed(3);
  } else if (input.id === "block-noise-octaves") {
    input.style.setProperty("--progress", `${(Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    document.getElementById("block-noise-octaves-value").textContent = input.value;
  } else if (input.id === "block-noise-persistence") {
    input.style.setProperty("--progress", `${(Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    document.getElementById("block-noise-persistence-value").textContent = Number(input.value).toFixed(2);
  }
});
blockNoiseConfig.addEventListener("change", () => {
  const block = blockSlots[selectedBlockSlot];
  if (!block || !blockHasTag(block, "noise")) return;
  block.noise = normalizeBlockNoiseConfig({
    type: document.getElementById("block-noise-type").value,
    priority: document.getElementById("block-noise-priority").value,
    scale: document.getElementById("block-noise-scale").value,
    octaves: document.getElementById("block-noise-octaves").value,
    persistence: document.getElementById("block-noise-persistence").value
  });
  renderBlockSlots();
  update();
});

document.getElementById("block-layer-input").addEventListener("change", event => {
  const block = blockSlots[selectedBlockSlot];
  if (!block) return;
  const layer = Number(event.currentTarget.value);
  const isTaken = blockSlots.some((other, index) =>
    index !== selectedBlockSlot && blockHasTag(other, "terrain") && other.layer === layer
  );
  if (!Number.isInteger(layer) || layer < 0 || layer > 64 || isTaken) {
    event.currentTarget.value = String(block.layer);
    document.getElementById("block-id-hint").textContent = isTaken
      ? "That terrain layer number is already in use."
      : "Layer number must be a whole number from 0 to 64.";
    return;
  }
  block.layer = layer;
  renderBlockSlots();
  update();
});

document.getElementById("block-biome-input").addEventListener("change", event => {
  const block = blockSlots[selectedBlockSlot];
  if (!block) return;
  const biomeName = event.currentTarget.value;
  if (blockHasTag(block, "stored_biome") && blockSlots.some((other, index) =>
    index !== selectedBlockSlot && blockHasTag(other, "stored_biome") && other.biome === biomeName
  )) {
    event.currentTarget.value = block.biome;
    document.getElementById("block-id-hint").textContent = "Each saved biome can have one stored surface block.";
    return;
  }
  block.biome = biomeName;
  renderBlockSlots();
  update();
});

document.getElementById("resource-pack-input").addEventListener("change", event => {
  if (event.currentTarget.files.length) loadResourcePack(event.currentTarget.files);
});

document.getElementById("random-seed").addEventListener("click", () => {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] | 0;
  document.getElementById("seed").value = seed;
  update();
});

document.getElementById("reset-button").addEventListener("click", () => {
  document.getElementById("world-name").value = defaults.worldName;
  document.getElementById("seed").value = defaults.seed;
  activeNoiseType = defaults.noiseType;
  renderNoiseChoices();
  document.getElementById("fractal-type").value = defaults.fractalType;
  document.getElementById("caves-enabled").checked = defaults.cavesEnabled;
  document.getElementById("cave-noise-type").value = defaults.caveType;
  document.getElementById("mountains-enabled").checked = defaults.mountainsEnabled;
  document.getElementById("random-cliffs-enabled").checked = defaults.randomCliffsEnabled;
  document.getElementById("shore-ridges-enabled").checked = defaults.shoreRidgesEnabled;
  document.getElementById("cave-mountains-enabled").checked = defaults.caveMountainsEnabled;
  document.getElementById("cave-cliffs-enabled").checked = defaults.caveCliffsEnabled;
  document.getElementById("cave-shore-ridges-enabled").checked = defaults.caveShoreRidgesEnabled;
  document.getElementById("river-width").value = String(defaults.riverWidth);
  document.getElementById("river-depth").value = String(defaults.riverDepth);
  document.getElementById("river-smoothing").value = String(defaults.riverSmoothing);
  document.getElementById("terrain-tab").click();
  blockSlots.length = 0;
  selectedBlockSlot = 0;
  biomeSlots.length = 0;
  selectedBiomeSlot = -1;
  resetBiomeForm();
  mapView.zoom = 1;
  mapView.centerX = 0.5;
  mapView.centerZ = 0.5;
  document.getElementById("min-height").max = "318";
  document.getElementById("max-height").min = "-62";
  document.getElementById("water-level").min = "-63";
  document.getElementById("water-level").max = "319";
  for (const [key, slider] of Object.entries(sliders)) {
    document.getElementById(slider.input).value = defaults[key];
  }
  for (const id of checks) document.getElementById(id).checked = defaults[id];
  pendingBlockTags = [];
  customTrees.length = 0;
  customFlora.length = 0;
  customStructures.length = 0;
  selectedDecorations.clear();
  Object.entries(decorationOptions).forEach(([group, entries]) => {
    entries
      .filter(entry => !["customTrees", "customFlora", "rivers"].includes(entry.key))
      .forEach(entry => selectedDecorations.add(`${group}.${entry.key}`));
  });
  document.getElementById("custom-tree-status").textContent = "";
  document.getElementById("custom-flora-status").textContent = "";
  document.getElementById("custom-structure-status").textContent = "";
  renderDecorationControls();
  renderBlockSlots();
  renderBiomeSlots();
  update();
});

document.querySelectorAll(".export-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    activeFormat = tab.dataset.format;
    document.querySelectorAll(".export-tab").forEach(item => {
      const selected = item === tab;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-selected", String(selected));
    });
    update();
  });
});

document.getElementById("copy-button").addEventListener("click", async event => {
  const button = event.currentTarget;
  try {
    const config = readConfig();
    const text = activeFormat === "bedrock"
      ? await bedrockExport(config, dimensionIdentifier(config.worldName))
      : output.textContent;
    await navigator.clipboard.writeText(text);
    button.textContent = "COPIED";
    window.setTimeout(() => { button.textContent = "COPY"; }, 1400);
  } catch (error) {
    button.textContent = "COPY FAILED";
    window.setTimeout(() => { button.textContent = "COPY"; }, 1800);
    console.error("Could not copy the generated export.", error);
  }
});

const importButton = document.getElementById("import-button");
const importInput = document.getElementById("import-pack-input");
importButton.addEventListener("click", () => {
  if (typeof importInput.showPicker === "function") {
    try {
      importInput.showPicker();
      return;
    } catch (error) {
      console.warn("The file picker could not be opened with showPicker(); falling back to click().", error);
    }
  }
  importInput.click();
});
importInput.addEventListener("change", async event => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  importButton.disabled = true;
  importButton.textContent = "IMPORTING...";
  try {
    const source = await readImportedMainScript(file);
    const config = editorConfigFromMainScript(source);
    applyImportedConfig(config);
    document.getElementById("export-note").textContent = `Imported ${file.name} · review settings, then download.`;
  } catch (error) {
    document.getElementById("export-note").textContent = `Import failed: ${error.message || error}`;
    console.error("Could not import LibDim settings from the selected Bedrock pack.", error);
  } finally {
    importButton.disabled = false;
    importButton.textContent = "IMPORT";
    importInput.value = "";
  }
});

document.getElementById("download-button").addEventListener("click", async event => {
  const button = event.currentTarget;
  const config = readConfig();
  const isBedrock = activeFormat === "bedrock";
  button.disabled = true;
  document.getElementById("download-label").textContent = isBedrock ? "BUNDLING..." : "PREPARING...";
  try {
    const blob = isBedrock
      ? await createBedrockAddon(config)
      : new Blob([output.textContent], { type: activeFormat === "config" ? "application/json" : "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = isBedrock
      ? `${dimensionIdentifier(config.worldName).split(":")[1]}.mcpack`
      : formatMeta[activeFormat].file;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    document.getElementById("export-note").textContent = `Export failed: ${error.message || error}`;
    console.error("Could not create the requested export.", error);
  } finally {
    button.disabled = false;
    document.getElementById("download-label").textContent =
      activeFormat === "bedrock" ? "DOWNLOAD .MCPACK" : "DOWNLOAD";
  }
});

const resizeObserver = new ResizeObserver(() => update());
resizeObserver.observe(preview);
renderDecorationControls();
renderBlockSlots();
renderBiomeSlots();
update();
}

export { createStandaloneWorldPack, createWorldPack, defaults as worldgenDefaults };

function fade(value) {
  return value * value * (3 - 2 * value);
}

function hash2(x, z, seed) {
  let hash = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295 * 2 - 1;
}

export function noise2(seed, x, z) {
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

export function biomeNoise(seed, x, z, settings) {
  if (settings) {
    let frequency = 1;
    let amplitude = 1;
    let sum = 0;
    let normalization = 0;
    const scale = Number.isFinite(settings.noiseScale) ? settings.noiseScale / 0.012 : 1;
    const octaves = Math.max(1, Math.min(8, Math.trunc(settings.noiseOctaves || 1)));
    const persistence = Number.isFinite(settings.noisePersistence) ? settings.noisePersistence : 0.48;
    for (let octave = 0; octave < octaves; octave += 1) {
      sum += sampleNoise(settings.noiseType || "value", seed + octave * 1013, x * scale * frequency, z * scale * frequency) * amplitude;
      normalization += amplitude;
      amplitude *= persistence;
      frequency *= 2;
    }
    return Math.max(0, Math.min(1, (sum / normalization + 1) / 2));
  }
  const broad = (noise2(seed, x, z) + 1) / 2;
  const detail = (noise2(seed + 1013, x * 2.7, z * 2.7) + 1) / 2;
  return Math.max(0, Math.min(1, broad * 0.72 + detail * 0.28));
}

export function selectBiomeAt(biomes, seed, x, z, surfaceY, mapSize) {
  if (!Array.isArray(biomes) || !biomes.length) return null;
  const eligible = biomes.filter(biome => Number.isFinite(biome.y) && surfaceY >= biome.y);
  if (!eligible.length) return null;
  if (eligible.length === 1) return eligible[0];
  const scale = 5 / Math.max(1, mapSize);
  const defaultNoiseBiomes = [];
  let winner = null;
  let winnerPriority = -Infinity;
  let winnerIndex = Infinity;
  const consider = (biome, index) => {
    const priority = Number.isFinite(biome.priority) ? biome.priority : 0;
    if (priority > winnerPriority || (priority === winnerPriority && index < winnerIndex)) {
      winner = biome;
      winnerPriority = priority;
      winnerIndex = index;
    }
  };
  for (const biome of eligible) {
    if (!biome.customNoise) {
      defaultNoiseBiomes.push(biome);
      continue;
    }
    const biomeIndex = biomes.indexOf(biome);
    const region = biomeNoise(seed + 0x51a7 + biomeIndex * 7919, x * scale, z * scale, biome);
    const regionSize = Math.max(0.25, Math.min(4, Number.isFinite(biome.regionSize) ? biome.regionSize : 1));
    if (region >= 1 / (1 + regionSize)) consider(biome, biomeIndex);
  }
  if (defaultNoiseBiomes.length) {
    const region = Math.min(0.999999, biomeNoise(seed + 0x51a7, x * scale, z * scale));
    const weights = defaultNoiseBiomes.map(biome => Math.max(0.25, Math.min(4, Number.isFinite(biome.regionSize) ? biome.regionSize : 1)));
    const total = weights.reduce((sum, weight) => sum + weight, 1);
    let slice = region * total;
    let biome = null;
    for (let index = 0; index < defaultNoiseBiomes.length; index += 1) {
      slice -= weights[index];
      if (slice < 0) {
        biome = defaultNoiseBiomes[index];
        break;
      }
    }
    if (biome) consider(biome, biomes.indexOf(biome));
  }
  return winner;
}

function gradientDot(seed, latticeX, latticeZ, x, z) {
  const angle = (hash2(latticeX, latticeZ, seed) + 1) * Math.PI;
  return Math.cos(angle) * x + Math.sin(angle) * z;
}

export function simplex2(seed, x, z) {
  const skew = (x + z) * 0.3660254037844386;
  const i = Math.floor(x + skew);
  const j = Math.floor(z + skew);
  const unskew = (i + j) * 0.21132486540518713;
  const x0 = x - (i - unskew);
  const z0 = z - (j - unskew);
  const i1 = x0 > z0 ? 1 : 0;
  const j1 = 1 - i1;
  const x1 = x0 - i1 + 0.21132486540518713;
  const z1 = z0 - j1 + 0.21132486540518713;
  const x2 = x0 - 1 + 2 * 0.21132486540518713;
  const z2 = z0 - 1 + 2 * 0.21132486540518713;
  const contribution = (latticeX, latticeZ, dx, dz) => {
    let attenuation = 0.5 - dx * dx - dz * dz;
    if (attenuation <= 0) return 0;
    attenuation *= attenuation;
    return attenuation * attenuation * gradientDot(seed, latticeX, latticeZ, dx, dz);
  };
  return 70 * (
    contribution(i, j, x0, z0)
    + contribution(i + i1, j + j1, x1, z1)
    + contribution(i + 1, j + 1, x2, z2)
  );
}

function quinticFade(value) {
  return value * value * value * (value * (value * 6 - 15) + 10);
}

export function perlin2(seed, x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = x - x0;
  const tz = z - z0;
  const top = gradientDot(seed, x0, z0, tx, tz);
  const topRight = gradientDot(seed, x0 + 1, z0, tx - 1, tz);
  const bottom = gradientDot(seed, x0, z0 + 1, tx, tz - 1);
  const bottomRight = gradientDot(seed, x0 + 1, z0 + 1, tx - 1, tz - 1);
  const u = quinticFade(tx);
  const v = quinticFade(tz);
  const upper = top + (topRight - top) * u;
  const lower = bottom + (bottomRight - bottom) * u;
  return Math.max(-1, Math.min(1, (upper + (lower - upper) * v) * 1.7));
}

export function cellular2(seed, x, z) {
  const cellX = Math.floor(x);
  const cellZ = Math.floor(z);
  let nearest = Infinity;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const featureX = cellX + dx + (hash2(cellX + dx, cellZ + dz, seed) + 1) * 0.5;
      const featureZ = cellZ + dz + (hash2(cellX + dx, cellZ + dz, seed + 1013) + 1) * 0.5;
      const distanceX = featureX - x;
      const distanceZ = featureZ - z;
      nearest = Math.min(nearest, Math.hypot(distanceX, distanceZ));
    }
  }
  return Math.max(-1, Math.min(1, (0.42 - nearest) * 2.4));
}

function hash3(x, y, z, seed, salt = 0) {
  let hash = (
    Math.imul(x | 0, 374761393)
    + Math.imul(y | 0, 668265263)
    + Math.imul(z | 0, 1442695041)
    + Math.imul((seed + salt) | 0, 1274126177)
  ) | 0;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295 * 2 - 1;
}

const gradients3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]
];

function valueNoise3(seed, x, y, z) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const tx = fade(x - x0);
  const ty = fade(y - y0);
  const tz = fade(z - z0);
  const at = (dx, dy, dz) => hash3(x0 + dx, y0 + dy, z0 + dz, seed);
  const x00 = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * tx;
  const x10 = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * tx;
  const x01 = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * tx;
  const x11 = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * tx;
  const y0v = x00 + (x10 - x00) * ty;
  const y1v = x01 + (x11 - x01) * ty;
  return y0v + (y1v - y0v) * tz;
}

function perlinNoise3(seed, x, y, z) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const tx = x - x0;
  const ty = y - y0;
  const tz = z - z0;
  const fade5 = value => value * value * value * (value * (value * 6 - 15) + 10);
  const u = fade5(tx);
  const v = fade5(ty);
  const w = fade5(tz);
  const dot = (dx, dy, dz, ox, oy, oz) => {
    const gradient = gradients3[Math.floor((hash3(x0 + dx, y0 + dy, z0 + dz, seed) + 1) * 6) % gradients3.length];
    return gradient[0] * ox + gradient[1] * oy + gradient[2] * oz;
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const lower = lerp(
    lerp(dot(0, 0, 0, tx, ty, tz), dot(1, 0, 0, tx - 1, ty, tz), u),
    lerp(dot(0, 1, 0, tx, ty - 1, tz), dot(1, 1, 0, tx - 1, ty - 1, tz), u),
    v
  );
  const upper = lerp(
    lerp(dot(0, 0, 1, tx, ty, tz - 1), dot(1, 0, 1, tx - 1, ty, tz - 1), u),
    lerp(dot(0, 1, 1, tx, ty - 1, tz - 1), dot(1, 1, 1, tx - 1, ty - 1, tz - 1), u),
    v
  );
  return Math.max(-1, Math.min(1, lerp(lower, upper, w) * 1.5));
}

function simplexNoise3(seed, x, y, z) {
  const skew = (x + y + z) / 3;
  const i = Math.floor(x + skew);
  const j = Math.floor(y + skew);
  const k = Math.floor(z + skew);
  const unskew = (i + j + k) / 6;
  const x0 = x - (i - unskew);
  const y0 = y - (j - unskew);
  const z0 = z - (k - unskew);
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
    else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
  } else if (y0 < z0) {
    i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1;
  } else if (x0 < z0) {
    i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1;
  } else {
    i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
  }
  const offsets = [
    [x0, y0, z0, i, j, k],
    [x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6, i + i1, j + j1, k + k1],
    [x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3, i + i2, j + j2, k + k2],
    [x0 - 0.5, y0 - 0.5, z0 - 0.5, i + 1, j + 1, k + 1]
  ];
  let sum = 0;
  for (const [dx, dy, dz, gx, gy, gz] of offsets) {
    let attenuation = 0.6 - dx * dx - dy * dy - dz * dz;
    if (attenuation <= 0) continue;
    const gradient = gradients3[Math.floor((hash3(gx, gy, gz, seed) + 1) * 6) % gradients3.length];
    attenuation *= attenuation;
    sum += attenuation * attenuation * (gradient[0] * dx + gradient[1] * dy + gradient[2] * dz);
  }
  return Math.max(-1, Math.min(1, sum * 32));
}

function cellularNoise3(seed, x, y, z) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const cellZ = Math.floor(z);
  let nearest = Infinity;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const px = cellX + dx;
        const py = cellY + dy;
        const pz = cellZ + dz;
        const featureX = px + (hash3(px, py, pz, seed, 1013) + 1) * 0.5;
        const featureY = py + (hash3(px, py, pz, seed, 7919) + 1) * 0.5;
        const featureZ = pz + (hash3(px, py, pz, seed, 15401) + 1) * 0.5;
        nearest = Math.min(nearest, Math.hypot(featureX - x, featureY - y, featureZ - z));
      }
    }
  }
  return Math.max(-1, Math.min(1, (0.72 - nearest) * 2));
}

function caveNoise(type, seed, x, y, z) {
  if (type === "perlin") return perlinNoise3(seed, x, y, z);
  if (type === "simplex") return simplexNoise3(seed, x, y, z);
  if (type === "cellular") return cellularNoise3(seed, x, y, z);
  return valueNoise3(seed, x, y, z);
}

export function riverStrengthAt(seed, x, z, config, surfaceY) {
  if (!config.decorations?.features?.rivers) return 0;
  const scale = Number.isFinite(config.scale) ? config.scale / 0.012 : 1;
  const field = sampleNoise(config.noiseType, seed + 1, (x * 0.0031 + 1400) * scale, (z * 0.0031 - 2300) * scale);
  const halfWidth = Math.max(4, Math.min(48, config.riverWidth ?? 14)) * 0.0031;
  const smoothing = Math.max(0, Math.min(1, config.riverSmoothing ?? 0.6));
  const feather = Math.max(0.001, halfWidth * (0.12 + smoothing * 0.88));
  const channel = 1 - smoothstep(halfWidth - feather, halfWidth + feather, Math.abs(field));
  const height = Number.isFinite(surfaceY) ? surfaceY : sampleHeight(config, x, z);
  const volume = 1 - smoothstep(0.15, 0.7, Math.abs(caveDensityAt(seed + 0x726976, x, height - (config.riverDepth ?? 10) * 0.5, z, config)));
  return channel * (0.8 + volume * 0.2);
}

export function caveDensityAt(seed, x, y, z, config) {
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
    const sample = caveNoise(config.caveType, seed + octave * 1013, x * frequency, y * frequency * verticalScale, z * frequency);
    if (octave === 0) first = sample;
    sum += sample * amplitude;
    normalization += amplitude;
    amplitude *= persistence;
    frequency *= lacunarity;
  }
  const smoothing = Math.max(0, Math.min(1, Number.isFinite(config.caveSmoothing) ? config.caveSmoothing : 0.5));
  const field = (sum / normalization) * (1 - smoothing) + first * smoothing;
  return field;
}

export function caveCarvesAt(seed, x, y, z, config) {
  if (!config.cavesEnabled) return false;
  const threshold = Number.isFinite(config.caveThreshold) ? config.caveThreshold : 0.1;
  return Math.abs(caveDensityAt(seed, x, y, z, config)) <= threshold;
}

function sampleNoise(type, seed, x, z) {
  if (type === "simplex") return simplex2(seed, x, z);
  if (type === "perlin") return perlin2(seed, x, z);
  if (type === "cellular") return cellular2(seed, x, z);
  return noise2(seed, x, z);
}

function fractal(config, x, z) {
  let frequency = 1;
  let amplitude = 1;
  let sum = 0;
  let normalization = 0;
  const lacunarity = Number.isFinite(config.lacunarity) ? config.lacunarity : 2;

  for (let octave = 0; octave < config.octaves; octave += 1) {
    let value = sampleNoise(config.noiseType, config.seed + octave * 1013, x * frequency, z * frequency);
    if (config.fractalType === "ridged") value = 1 - Math.abs(value) * 2;
    else if (config.fractalType === "pingpong") value = Math.abs(value) * 2 - 1;
    else if (config.ridged) value = 1 - Math.abs(value) * 2;
    sum += value * amplitude;
    normalization += amplitude;
    amplitude *= config.persistence;
    frequency *= lacunarity;
  }

  return normalization === 0 ? 0 : sum / normalization;
}

function smoothstep(edge0, edge1, value) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function sampleHeight(config, x, z) {
  let sampleX = x * config.scale;
  let sampleZ = z * config.scale;

  if (config.warp) {
    sampleX += sampleNoise(config.noiseType, config.seed + 7919, sampleX * 0.6, sampleZ * 0.6) * 1.8;
    sampleZ += sampleNoise(config.noiseType, config.seed + 15401, sampleX * 0.6 + 17, sampleZ * 0.6 - 11) * 1.8;
  }

  const range = Math.max(0, config.maxHeight - config.minHeight);
  const relief = Math.min(config.amplitude, range / 2);
  let height = (config.minHeight + config.maxHeight) / 2 + fractal(config, sampleX, sampleZ) * relief;
  if (config.mountainsEnabled) {
    const broad = fractal({ ...config, octaves: Math.min(2, config.octaves) }, sampleX * 0.42, sampleZ * 0.42);
    const detailed = fractal(config, sampleX * 0.95, sampleZ * 0.95);
    const smoothing = Math.max(0, Math.min(1, config.mountainSmoothing ?? 0.5));
    const field = detailed * (1 - smoothing) + broad * smoothing;
    const baseY = Number.isFinite(config.mountainBaseY) ? config.mountainBaseY : 80;
    const gate = smoothstep(baseY - 18, baseY + 18, height);
    height += Math.max(0, field) * 2 * (config.mountainMaxHeight ?? 72) * gate;
  }
  if (config.randomCliffsEnabled) {
    const cliff = noise2(config.seed + 29017, Math.floor(x / 8), Math.floor(z / 8));
    if (cliff > 0.58) height += 12 + Math.max(0, config.maxHeight - height) * 0.12;
  }
  if (config.island) {
    const center = config.areaSize / 2;
    const distance = Math.hypot(x - center, z - center) / (config.areaSize * 0.68);
    const edgeFade = 1 - smoothstep(0.64, 1, distance);
    height = config.waterLevel + (height - config.waterLevel) * edgeFade;
    if (config.shoreRidgesEnabled) {
      const shoreline = Math.abs(distance - 0.76);
      height += (1 - smoothstep(0.025, 0.12, shoreline)) * 18;
    }
  }

  return Math.round(Math.max(config.minHeight, Math.min(config.maxHeight, height)));
}

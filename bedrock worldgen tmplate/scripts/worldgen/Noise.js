const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * @param {number} a
 * @returns {() => number}
 */
export function mulberry32(a) {
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number} seed
 * @returns {number} 0..1
 */
export function hash2(x, z, seed) {
	let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

function hash3(x, y, z, seed, salt = 0) {
	let h = (
		Math.imul(x | 0, 374761393)
		+ Math.imul(y | 0, 668265263)
		+ Math.imul(z | 0, 1442695041)
		+ Math.imul((seed + salt) | 0, 1274126177)
	) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967295 * 2 - 1;
}

const GRAD3 = [
	[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
	[1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
	[0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]
];

function valueNoise3(seed, x, y, z) {
	const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
	const fade = v => v * v * (3 - 2 * v);
	const tx = fade(x - x0), ty = fade(y - y0), tz = fade(z - z0);
	const at = (dx, dy, dz) => hash3(x0 + dx, y0 + dy, z0 + dz, seed);
	const x00 = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * tx;
	const x10 = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * tx;
	const x01 = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * tx;
	const x11 = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * tx;
	const lower = x00 + (x10 - x00) * ty;
	const upper = x01 + (x11 - x01) * ty;
	return lower + (upper - lower) * tz;
}

function perlinNoise3(seed, x, y, z) {
	const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
	const tx = x - x0, ty = y - y0, tz = z - z0;
	const fade = v => v * v * v * (v * (v * 6 - 15) + 10);
	const u = fade(tx), v = fade(ty), w = fade(tz);
	const dot = (dx, dy, dz, ox, oy, oz) => {
		const g = GRAD3[Math.floor((hash3(x0 + dx, y0 + dy, z0 + dz, seed) + 1) * 6) % 12];
		return g[0] * ox + g[1] * oy + g[2] * oz;
	};
	const mix = (a, b, t) => a + (b - a) * t;
	const lower = mix(
		mix(dot(0, 0, 0, tx, ty, tz), dot(1, 0, 0, tx - 1, ty, tz), u),
		mix(dot(0, 1, 0, tx, ty - 1, tz), dot(1, 1, 0, tx - 1, ty - 1, tz), u), v
	);
	const upper = mix(
		mix(dot(0, 0, 1, tx, ty, tz - 1), dot(1, 0, 1, tx - 1, ty, tz - 1), u),
		mix(dot(0, 1, 1, tx, ty - 1, tz - 1), dot(1, 1, 1, tx - 1, ty - 1, tz - 1), u), v
	);
	return Math.max(-1, Math.min(1, mix(lower, upper, w) * 1.5));
}

function simplexNoise3(seed, x, y, z) {
	const skew = (x + y + z) / 3;
	const i = Math.floor(x + skew), j = Math.floor(y + skew), k = Math.floor(z + skew);
	const unskew = (i + j + k) / 6;
	const x0 = x - (i - unskew), y0 = y - (j - unskew), z0 = z - (k - unskew);
	let i1, j1, k1, i2, j2, k2;
	if (x0 >= y0) {
		if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
		else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
		else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
	} else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
	else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
	else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
	const points = [
		[x0, y0, z0, i, j, k],
		[x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6, i + i1, j + j1, k + k1],
		[x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3, i + i2, j + j2, k + k2],
		[x0 - 0.5, y0 - 0.5, z0 - 0.5, i + 1, j + 1, k + 1]
	];
	let sum = 0;
	for (const [dx, dy, dz, gx, gy, gz] of points) {
		let a = 0.6 - dx * dx - dy * dy - dz * dz;
		if (a <= 0) continue;
		const g = GRAD3[Math.floor((hash3(gx, gy, gz, seed) + 1) * 6) % 12];
		a *= a;
		sum += a * a * (g[0] * dx + g[1] * dy + g[2] * dz);
	}
	return Math.max(-1, Math.min(1, sum * 32));
}

function cellularNoise3(seed, x, y, z) {
	const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
	let nearest = Infinity;
	for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
		const px = cx + dx, py = cy + dy, pz = cz + dz;
		const fx = px + (hash3(px, py, pz, seed, 1013) + 1) * 0.5;
		const fy = py + (hash3(px, py, pz, seed, 7919) + 1) * 0.5;
		const fz = pz + (hash3(px, py, pz, seed, 15401) + 1) * 0.5;
		nearest = Math.min(nearest, Math.hypot(fx - x, fy - y, fz - z));
	}
	return Math.max(-1, Math.min(1, (0.72 - nearest) * 2));
}

function caveNoise(type, seed, x, y, z) {
	if (type === "perlin") return perlinNoise3(seed, x, y, z);
	if (type === "simplex") return simplexNoise3(seed, x, y, z);
	if (type === "cellular") return cellularNoise3(seed, x, y, z);
	return valueNoise3(seed, x, y, z);
}

export function caveDensityAt(seed, x, y, z, config) {
	let frequency = Number.isFinite(config.caveFrequency) ? config.caveFrequency : 0.035;
	let amplitude = 1, sum = 0, normalization = 0;
	let first = 0;
	const octaves = Math.max(1, Math.min(6, Math.trunc(config.caveOctaves || 3)));
	const persistence = Number.isFinite(config.cavePersistence) ? config.cavePersistence : 0.5;
	const lacunarity = Number.isFinite(config.caveLacunarity) ? config.caveLacunarity : 2;
	const verticalScale = Number.isFinite(config.caveVerticalScale) ? config.caveVerticalScale : 0.7;
	for (let octave = 0; octave < octaves; octave++) {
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
	if (!config || config.cavesEnabled === false) return false;
	const threshold = Number.isFinite(config.caveThreshold) ? config.caveThreshold : 0.1;
	return Math.abs(caveDensityAt(seed, x, y, z, config)) <= threshold;
}

function valueNoise(seed, x, z) {
	const x0 = Math.floor(x);
	const z0 = Math.floor(z);
	const tx = x - x0;
	const tz = z - z0;
	const u = tx * tx * (3 - 2 * tx);
	const v = tz * tz * (3 - 2 * tz);
	const at = (ix, iz) => hash2(ix, iz, seed) * 2 - 1;
	const upper = at(x0, z0) + (at(x0 + 1, z0) - at(x0, z0)) * u;
	const lower = at(x0, z0 + 1) + (at(x0 + 1, z0 + 1) - at(x0, z0 + 1)) * u;
	return upper + (lower - upper) * v;
}

function simplexNoise2(seed, x, z) {
	const skew = (x + z) * 0.3660254037844386;
	const i = Math.floor(x + skew);
	const j = Math.floor(z + skew);
	const unskew = (i + j) * 0.21132486540518713;
	const x0 = x - (i - unskew);
	const z0 = z - (j - unskew);
	const i1 = x0 > z0 ? 1 : 0;
	const j1 = 1 - i1;
	const contribution = (latticeX, latticeZ, dx, dz) => {
		let attenuation = 0.5 - dx * dx - dz * dz;
		if (attenuation <= 0) return 0;
		attenuation *= attenuation;
		const angle = hash2(latticeX, latticeZ, seed) * Math.PI * 2;
		return attenuation * attenuation * (Math.cos(angle) * dx + Math.sin(angle) * dz);
	};
	return 70 * (
		contribution(i, j, x0, z0)
		+ contribution(i + i1, j + j1, x0 - i1 + 0.21132486540518713, z0 - j1 + 0.21132486540518713)
		+ contribution(i + 1, j + 1, x0 - 1 + 2 * 0.21132486540518713, z0 - 1 + 2 * 0.21132486540518713)
	);
}

function sampleBiomeNoise(type, seed, x, z) {
	if (type === "simplex") return simplexNoise2(seed, x, z);
	if (type === "perlin") return perlinNoise(seed, x, z);
	if (type === "cellular") return cellularNoise(seed, x, z);
	return valueNoise(seed, x, z);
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
		for (let octave = 0; octave < octaves; octave++) {
			sum += sampleBiomeNoise(settings.noiseType ?? "value", seed + octave * 1013, x * scale * frequency, z * scale * frequency) * amplitude;
			normalization += amplitude;
			amplitude *= persistence;
			frequency *= 2;
		}
		return Math.max(0, Math.min(1, (sum / normalization + 1) / 2));
	}
	const broad = (valueNoise(seed, x, z) + 1) / 2;
	const detail = (valueNoise(seed + 1013, x * 2.7, z * 2.7) + 1) / 2;
	return Math.max(0, Math.min(1, broad * 0.72 + detail * 0.28));
}

function perlinNoise(seed, x, z) {
	const x0 = Math.floor(x);
	const z0 = Math.floor(z);
	const tx = x - x0;
	const tz = z - z0;
	const dot = (ix, iz, dx, dz) => {
		const angle = hash2(ix, iz, seed) * Math.PI * 2;
		return Math.cos(angle) * dx + Math.sin(angle) * dz;
	};
	const fade = value => value * value * value * (value * (value * 6 - 15) + 10);
	const u = fade(tx);
	const v = fade(tz);
	const upper = dot(x0, z0, tx, tz) + (dot(x0 + 1, z0, tx - 1, tz) - dot(x0, z0, tx, tz)) * u;
	const lower = dot(x0, z0 + 1, tx, tz - 1) + (dot(x0 + 1, z0 + 1, tx - 1, tz - 1) - dot(x0, z0 + 1, tx, tz - 1)) * u;
	return Math.max(-1, Math.min(1, (upper + (lower - upper) * v) * 1.7));
}

function cellularNoise(seed, x, z) {
	const cellX = Math.floor(x);
	const cellZ = Math.floor(z);
	let nearest = Infinity;
	for (let dz = -1; dz <= 1; dz++) {
		for (let dx = -1; dx <= 1; dx++) {
			const featureX = cellX + dx + hash2(cellX + dx, cellZ + dz, seed);
			const featureZ = cellZ + dz + hash2(cellX + dx, cellZ + dz, seed + 1013);
			nearest = Math.min(nearest, Math.hypot(featureX - x, featureZ - z));
		}
	}
	return Math.max(-1, Math.min(1, (0.42 - nearest) * 2.4));
}

export class Simplex {
	/**
	 * @param {number} seed
	 * @param {typeof import("./WorldConfig.js").WorldConfig} [options]
	 */
	constructor(seed, options = {}) {
		this.seed = seed;
		this.noiseType = options.noiseType ?? "simplex";
		this.scale = (options.noiseScale ?? 0.012) / 0.012;
		this.octaves = (options.noiseOctaves ?? 5) / 5;
		this.persistence = options.noisePersistence ?? 0.5;
		this.lacunarity = options.noiseLacunarity ?? 2;
		this.fractalType = options.noiseFractalType ?? "fbm";
		const rand = mulberry32(seed);
		const p = new Uint8Array(256);
		for (let i = 0; i < 256; i++) p[i] = i;
		for (let i = 255; i > 0; i--) {
			const j = Math.floor(rand() * (i + 1));
			const t = p[i];
			p[i] = p[j];
			p[j] = t;
		}
		this.perm = new Uint8Array(512);
		for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
	}

	/**
	 * @param {number} xin
	 * @param {number} yin
	 * @returns {number} about -1..1
	 */
	noise(xin, yin) {
		xin *= this.scale;
		yin *= this.scale;
		if (this.noiseType === "value") return valueNoise(this.seed, xin, yin);
		if (this.noiseType === "perlin") return perlinNoise(this.seed, xin, yin);
		if (this.noiseType === "cellular") return cellularNoise(this.seed, xin, yin);

		const perm = this.perm;
		const s = (xin + yin) * F2;
		const i = Math.floor(xin + s);
		const j = Math.floor(yin + s);
		const t = (i + j) * G2;
		const x0 = xin - (i - t);
		const y0 = yin - (j - t);
		const i1 = x0 > y0 ? 1 : 0;
		const j1 = 1 - i1;
		const x1 = x0 - i1 + G2;
		const y1 = y0 - j1 + G2;
		const x2 = x0 - 1 + 2 * G2;
		const y2 = y0 - 1 + 2 * G2;
		const ii = i & 255;
		const jj = j & 255;
		let n = 0;
		let t0 = 0.5 - x0 * x0 - y0 * y0;
		if (t0 > 0) {
			const g = GRAD[perm[ii + perm[jj]] & 7];
			t0 *= t0;
			n += t0 * t0 * (g[0] * x0 + g[1] * y0);
		}
		let t1 = 0.5 - x1 * x1 - y1 * y1;
		if (t1 > 0) {
			const g = GRAD[perm[ii + i1 + perm[jj + j1]] & 7];
			t1 *= t1;
			n += t1 * t1 * (g[0] * x1 + g[1] * y1);
		}
		let t2 = 0.5 - x2 * x2 - y2 * y2;
		if (t2 > 0) {
			const g = GRAD[perm[ii + 1 + perm[jj + 1]] & 7];
			t2 *= t2;
			n += t2 * t2 * (g[0] * x2 + g[1] * y2);
		}
		return 70 * n;
	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} octaves
	 * @returns {number}
	 */
	fbm(x, y, octaves = 4) {
		let amp = 1;
		let freq = 1;
		let sum = 0;
		let norm = 0;
		const layers = Math.max(1, Math.min(8, Math.round(octaves * this.octaves)));
		for (let o = 0; o < layers; o++) {
			let value = this.noise(x * freq + o * 31.7, y * freq - o * 17.3);
			if (this.fractalType === "ridged") value = 1 - Math.abs(value) * 2;
			else if (this.fractalType === "pingpong") value = Math.abs(value) * 2 - 1;
			sum += value * amp;
			norm += amp;
			amp *= this.persistence;
			freq *= this.lacunarity;
		}
		return sum / norm;
	}
}

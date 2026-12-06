// Generador QR ISO/IEC 18004 puro en ES Module (Byte mode, Nivel M, Versiones 1-10)

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// ISO/IEC 18004 EC Level M (0b00) specs for Versions 1..10
const VERSION_M = [
  null,
  { totalData: 16, align: [], blocks: [[16, 10]] },
  { totalData: 28, align: [6, 18], blocks: [[28, 16]] },
  { totalData: 44, align: [6, 22], blocks: [[44, 26]] },
  { totalData: 64, align: [6, 26], blocks: [[32, 18], [32, 18]] },
  { totalData: 86, align: [6, 30], blocks: [[43, 24], [43, 24]] },
  { totalData: 108, align: [6, 34], blocks: [[27, 16], [27, 16], [27, 16], [27, 16]] },
  { totalData: 124, align: [6, 22, 38], blocks: [[31, 18], [31, 18], [31, 18], [31, 18]] },
  { totalData: 154, align: [6, 24, 42], blocks: [[38, 22], [38, 22], [39, 22], [39, 22]] },
  { totalData: 182, align: [6, 26, 46], blocks: [[36, 22], [36, 22], [36, 22], [37, 22], [37, 22]] },
  { totalData: 216, align: [6, 28, 50], blocks: [[43, 26], [43, 26], [43, 26], [43, 26], [44, 26]] },
];

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function bchDigit(data) {
  let d = 0;
  let v = data;
  while (v !== 0) {
    d++;
    v >>>= 1;
  }
  return d;
}

function bchFormatInfo(data) {
  const G15 = 0x537;
  const G15_MASK = 0x5412;
  let d = data << 10;
  while (bchDigit(d) - bchDigit(G15) >= 0) {
    d ^= G15 << (bchDigit(d) - bchDigit(G15));
  }
  return ((data << 10) | d) ^ G15_MASK;
}

function bchVersionInfo(version) {
  const G18 = 0x1f25;
  let d = version << 12;
  while (bchDigit(d) - bchDigit(G18) >= 0) {
    d ^= G18 << (bchDigit(d) - bchDigit(G18));
  }
  return (version << 12) | d;
}

function buildCodewords(bytes, version) {
  const spec = VERSION_M[version];
  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  const countBits = version >= 10 ? 16 : 8;
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, countBits);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const maxBits = spec.totalData * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }

  let padToggle = true;
  while (dataBytes.length < spec.totalData) {
    dataBytes.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  const dcBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  let maxDc = 0;
  let maxEc = 0;
  for (const [dCount, eCount] of spec.blocks) {
    const slice = Uint8Array.from(dataBytes.slice(offset, offset + dCount));
    offset += dCount;
    const ec = rsEncode(slice, eCount);
    dcBlocks.push(slice);
    ecBlocks.push(ec);
    if (dCount > maxDc) maxDc = dCount;
    if (eCount > maxEc) maxEc = eCount;
  }

  const out = [];
  for (let i = 0; i < maxDc; i++) {
    for (let b = 0; b < dcBlocks.length; b++) {
      if (i < dcBlocks[b].length) out.push(dcBlocks[b][i]);
    }
  }
  for (let i = 0; i < maxEc; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      if (i < ecBlocks[b].length) out.push(ecBlocks[b][i]);
    }
  }
  return out;
}

function buildMatrixForMask(version, codewords, maskPattern, testMode = false) {
  const size = version * 4 + 17;
  // null = unset data slot; true/false = module value; reserved grid separates function modules
  const mod = Array.from({ length: size }, () => new Array(size).fill(null));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const placeFinder = (row, col) => {
    for (let dr = -1; dr <= 7; dr++) {
      const r = row + dr;
      if (r < 0 || r >= size) continue;
      for (let dc = -1; dc <= 7; dc++) {
        const c = col + dc;
        if (c < 0 || c >= size) continue;
        const dark =
          (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
          (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
        mod[r][c] = dark;
        reserved[r][c] = 1;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(size - 7, 0);
  placeFinder(0, size - 7);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (mod[6][i] === null) {
      mod[6][i] = i % 2 === 0;
      reserved[6][i] = 1;
    }
    if (mod[i][6] === null) {
      mod[i][6] = i % 2 === 0;
      reserved[i][6] = 1;
    }
  }

  // Alignment patterns
  const alignPos = VERSION_M[version].align;
  for (let i = 0; i < alignPos.length; i++) {
    for (let j = 0; j < alignPos.length; j++) {
      const cr = alignPos[i];
      const cc = alignPos[j];
      if (mod[cr][cc] !== null) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          mod[cr + dr][cc + dc] =
            dr === -2 || dr === 2 || dc === -2 || dc === 2 || (dr === 0 && dc === 0);
          reserved[cr + dr][cc + dc] = 1;
        }
      }
    }
  }

  // Reserve & write format info (EC Level M = 0)
  const fmtBits = bchFormatInfo((0 << 3) | maskPattern);
  for (let i = 0; i < 15; i++) {
    const bitVal = !testMode && ((fmtBits >>> i) & 1) === 1;
    // Vertical
    if (i < 6) {
      mod[i][8] = bitVal;
      reserved[i][8] = 1;
    } else if (i < 8) {
      mod[i + 1][8] = bitVal;
      reserved[i + 1][8] = 1;
    } else {
      mod[size - 15 + i][8] = bitVal;
      reserved[size - 15 + i][8] = 1;
    }
    // Horizontal
    if (i < 8) {
      mod[8][size - i - 1] = bitVal;
      reserved[8][size - i - 1] = 1;
    } else if (i < 9) {
      mod[8][15 - i] = bitVal;
      reserved[8][15 - i] = 1;
    } else {
      mod[8][15 - i - 1] = bitVal;
      reserved[8][15 - i - 1] = 1;
    }
  }
  mod[size - 8][8] = !testMode;
  reserved[size - 8][8] = 1;

  // Version info for >= 7
  if (version >= 7) {
    const verBits = bchVersionInfo(version);
    for (let i = 0; i < 18; i++) {
      const bitVal = !testMode && ((verBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      mod[a][b] = bitVal;
      reserved[a][b] = 1;
      mod[b][a] = bitVal;
      reserved[b][a] = 1;
    }
  }

  // Place data bits in zigzag
  const maskFn = MASK_FNS[maskPattern];
  let inc = -1;
  let row = size - 1;
  let bitIdx = 7;
  let byteIdx = 0;

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    while (true) {
      for (let cOff = 0; cOff < 2; cOff++) {
        const c = col - cOff;
        if (!reserved[row][c]) {
          let dark = false;
          if (byteIdx < codewords.length) {
            dark = ((codewords[byteIdx] >>> bitIdx) & 1) === 1;
          }
          if (maskFn(row, c)) dark = !dark;
          mod[row][c] = dark;
          bitIdx--;
          if (bitIdx === -1) {
            byteIdx++;
            bitIdx = 7;
          }
        }
      }
      row += inc;
      if (row < 0 || row >= size) {
        row -= inc;
        inc = -inc;
        break;
      }
    }
  }

  return mod;
}

function lostPoint(mod) {
  const n = mod.length;
  let lost = 0;

  // Rule 1: adjacent modules in row/col with same color
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let same = 0;
      const dark = Boolean(mod[r][c]);
      for (let dr = -1; dr <= 1; dr++) {
        if (r + dr < 0 || r + dr >= n) continue;
        for (let dc = -1; dc <= 1; dc++) {
          if (c + dc < 0 || c + dc >= n) continue;
          if (dr === 0 && dc === 0) continue;
          if (dark === Boolean(mod[r + dr][c + dc])) same++;
        }
      }
      if (same > 5) lost += 3 + same - 5;
    }
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const c0 = mod[r][c] ? 1 : 0;
      const sum = c0 + (mod[r + 1][c] ? 1 : 0) + (mod[r][c + 1] ? 1 : 0) + (mod[r + 1][c + 1] ? 1 : 0);
      if (sum === 0 || sum === 4) lost += 3;
    }
  }

  // Rule 3: 1:1:3:1:1 finder-like patterns in rows/cols
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n - 6; c++) {
      if (
        mod[r][c] &&
        !mod[r][c + 1] &&
        mod[r][c + 2] &&
        mod[r][c + 3] &&
        mod[r][c + 4] &&
        !mod[r][c + 5] &&
        mod[r][c + 6]
      ) {
        lost += 40;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n - 6; r++) {
      if (
        mod[r][c] &&
        !mod[r + 1][c] &&
        mod[r + 2][c] &&
        mod[r + 3][c] &&
        mod[r + 4][c] &&
        !mod[r + 5][c] &&
        mod[r + 6][c]
      ) {
        lost += 40;
      }
    }
  }

  // Rule 4: dark ratio deviation from 50%
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mod[r][c]) darkCount++;
    }
  }
  const ratio = Math.abs((100 * darkCount) / (n * n) - 50) / 5;
  lost += Math.floor(ratio) * 10;

  return lost;
}

export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  let version = 1;
  while (version <= 10) {
    const spec = VERSION_M[version];
    const countBits = version >= 10 ? 16 : 8;
    const bitLen = 4 + countBits + bytes.length * 8;
    if (bitLen <= spec.totalData * 8) break;
    version++;
  }
  if (version > 10) {
    throw new Error(`QR payload too long (${bytes.length} bytes)`);
  }

  const codewords = buildCodewords(bytes, version);
  let bestMask = 0;
  let minLost = Infinity;
  for (let m = 0; m < 8; m++) {
    const testMat = buildMatrixForMask(version, codewords, m, true);
    const lp = lostPoint(testMat);
    if (lp < minLost) {
      minLost = lp;
      bestMask = m;
    }
  }

  return buildMatrixForMask(version, codewords, bestMask, false);
}

export function drawQrToCanvas(canvas, text, opts = {}) {
  if (!canvas) return null;
  const {
    size = 196,
    quiet = 4,
    dark = "#0b2244",
    light = "#ffffff",
  } = opts;
  const matrix = generateQrMatrix(text);
  const count = matrix.length;
  const total = count + quiet * 2;
  const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const px = Math.round(size * dpr);
  canvas.width = px;
  canvas.height = px;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;

  const ctx = canvas.getContext("2d");
  if (!ctx) return matrix;
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, px, px);

  const cell = px / total;
  ctx.fillStyle = dark;
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (!matrix[r][c]) continue;
      const x = Math.floor((c + quiet) * cell);
      const y = Math.floor((r + quiet) * cell);
      const x2 = Math.ceil((c + quiet + 1) * cell);
      const y2 = Math.ceil((r + quiet + 1) * cell);
      ctx.fillRect(x, y, x2 - x, y2 - y);
    }
  }
  return matrix;
}

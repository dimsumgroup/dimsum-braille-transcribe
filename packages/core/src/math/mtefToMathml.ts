/**
 * Pure TypeScript OLE2 Compound File (CFB) & MathType / Equation Editor (MTEF v3 & v5) Converter.
 *
 * Extracts the `Equation Native` stream from `word/embeddings/oleObject*.bin` inside `.docx`
 * files and converts both:
 *  - Equation Editor 3.x (MTEF v3, `Equation.3`)
 *  - MathType 4.x–7.x (MTEF v5, `Equation.DSMT4` / `Equation.DSMT7`)
 * into Presentation MathML (for MathCAT UEB Math Braille) and "做法 C" editable display text.
 */

import type { ConvertedMath } from './ommlToMathml.js';
import {
  decodeSymbolFontCode,
  MT_EXTRA_MAP,
  normalizeMathUnicodeAlnum,
} from './symbolFontMap.js';
import { escapeXml } from './xmlMiniDom.js';

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

function readU16LE(b: Uint8Array, off: number): number {
  return b[off]! | (b[off + 1]! << 8);
}

function readU32LE(b: Uint8Array, off: number): number {
  return (
    (b[off]! | (b[off + 1]! << 8) | (b[off + 2]! << 16) | (b[off + 3]! << 24)) >>> 0
  );
}

/**
 * Extract the `Equation Native` binary payload (stripping 28-byte `EQNOLEFILEHDR`)
 * from a Windows OLE2 Compound File (`word/embeddings/oleObject*.bin`).
 */
export function extractEquationNativeStream(oleBytes: Uint8Array): Uint8Array | null {
  if (oleBytes.length < 512) return null;
  for (let i = 0; i < 8; i++) {
    if (oleBytes[i] !== CFB_SIGNATURE[i]) return null;
  }

  const sectorShift = readU16LE(oleBytes, 30);
  const miniSectorShift = readU16LE(oleBytes, 32);
  if (sectorShift < 7 || sectorShift > 16 || miniSectorShift < 4 || miniSectorShift > sectorShift) {
    return null;
  }
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;
  const maxSectors = Math.ceil(oleBytes.length / sectorSize) + 1;

  const numFatSectors = Math.min(readU32LE(oleBytes, 44), maxSectors);
  const firstDirSector = readU32LE(oleBytes, 48);
  const miniStreamCutoff = readU32LE(oleBytes, 56);
  const firstMiniFatSector = readU32LE(oleBytes, 60);
  const firstDifatSector = readU32LE(oleBytes, 68);
  const numDifatSectors = Math.min(readU32LE(oleBytes, 72), maxSectors);

  const sectorOffset = (secId: number): number => (secId + 1) * sectorSize;

  // Collect FAT sector IDs from header DIFAT (up to 109 entries) + extension DIFAT chain
  const fatSectorIds: number[] = [];
  for (let i = 0; i < 109 && fatSectorIds.length < numFatSectors; i++) {
    const sid = readU32LE(oleBytes, 76 + i * 4);
    if (sid < 0xfffffffa) fatSectorIds.push(sid);
  }
  let difatSec = firstDifatSector;
  let difatGuard = 0;
  const difatSeen = new Set<number>();
  while (
    fatSectorIds.length < numFatSectors &&
    difatSec < 0xfffffffa &&
    !difatSeen.has(difatSec) &&
    difatGuard++ < numDifatSectors + 2
  ) {
    difatSeen.add(difatSec);
    const off = sectorOffset(difatSec);
    if (off + sectorSize > oleBytes.length) break;
    const perSector = sectorSize / 4 - 1;
    for (let i = 0; i < perSector && fatSectorIds.length < numFatSectors; i++) {
      const sid = readU32LE(oleBytes, off + i * 4);
      if (sid < 0xfffffffa) fatSectorIds.push(sid);
    }
    difatSec = readU32LE(oleBytes, off + perSector * 4);
  }

  // Build flat FAT table
  const entriesPerSector = sectorSize / 4;
  const fat = new Uint32Array(fatSectorIds.length * entriesPerSector);
  for (let s = 0; s < fatSectorIds.length; s++) {
    const off = sectorOffset(fatSectorIds[s]!);
    if (off + sectorSize > oleBytes.length) break;
    for (let j = 0; j < entriesPerSector; j++) {
      fat[s * entriesPerSector + j] = readU32LE(oleBytes, off + j * 4);
    }
  }

  const readChain = (startSector: number, maxBytes?: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let cur = startSector;
    let total = 0;
    const seen = new Set<number>();
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < fat.length && !seen.has(cur)) {
      seen.add(cur);
      const off = sectorOffset(cur);
      if (off >= oleBytes.length) break;
      const end = Math.min(oleBytes.length, off + sectorSize);
      chunks.push(oleBytes.subarray(off, end));
      total += end - off;
      if (maxBytes !== undefined && total >= maxBytes) break;
      cur = fat[cur]!;
    }
    const out = new Uint8Array(maxBytes !== undefined ? Math.min(total, maxBytes) : total);
    let pos = 0;
    for (const c of chunks) {
      const take = Math.min(c.length, out.length - pos);
      if (take <= 0) break;
      out.set(c.subarray(0, take), pos);
      pos += take;
    }
    return out;
  };

  const dirBytes = readChain(firstDirSector, oleBytes.length);
  if (dirBytes.length < 128) return null;

  // Root entry (index 0) provides the Mini Stream container
  const rootStart = readU32LE(dirBytes, 116);
  const rootSize = Math.min(readU32LE(dirBytes, 120), oleBytes.length);
  const miniStream =
    rootStart < 0xfffffffa && rootSize > 0 ? readChain(rootStart, rootSize) : new Uint8Array(0);

  let miniFat = new Uint32Array(0);
  if (firstMiniFatSector < 0xfffffffa) {
    const mfBytes = readChain(firstMiniFatSector, oleBytes.length);
    miniFat = new Uint32Array(Math.floor(mfBytes.length / 4));
    for (let i = 0; i < miniFat.length; i++) {
      miniFat[i] = readU32LE(mfBytes, i * 4);
    }
  }

  const readMiniChain = (startMiniSec: number, size: number): Uint8Array => {
    const safeSize = Math.min(size, miniStream.length);
    const out = new Uint8Array(safeSize);
    let cur = startMiniSec;
    let pos = 0;
    const seen = new Set<number>();
    while (
      pos < safeSize &&
      cur !== ENDOFCHAIN &&
      cur !== FREESECT &&
      cur < miniFat.length &&
      !seen.has(cur)
    ) {
      seen.add(cur);
      const off = cur * miniSectorSize;
      if (off >= miniStream.length) break;
      const take = Math.min(miniSectorSize, safeSize - pos, miniStream.length - off);
      out.set(miniStream.subarray(off, off + take), pos);
      pos += take;
      cur = miniFat[cur]!;
    }
    return out;
  };

  const utf16Decoder = new TextDecoder('utf-16le');
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const objType = dirBytes[off + 66]!;
    if (objType !== 2) continue; // STGTY_STREAM = 2
    const nameByteLen = readU16LE(dirBytes, off + 64);
    const charBytes = Math.max(0, Math.min(64, nameByteLen - 2));
    const entryName = utf16Decoder.decode(dirBytes.subarray(off, off + charBytes));
    if (entryName.toLowerCase() === 'equation native') {
      const streamStart = readU32LE(dirBytes, off + 116);
      const streamSize = readU32LE(dirBytes, off + 120);
      if (streamSize < 16) return null;
      const payload =
        streamSize < miniStreamCutoff
          ? readMiniChain(streamStart, streamSize)
          : readChain(streamStart, streamSize);
      if (payload.length < 16) return null;
      const cbHdr = readU16LE(payload, 0);
      const cbObj = readU32LE(payload, 8);
      if (cbHdr > payload.length) return null;
      const end = cbObj > 0 ? Math.min(payload.length, cbHdr + cbObj) : payload.length;
      return payload.subarray(cbHdr, end);
    }
  }

  return null;
}

// ==================== AST & Rendering Helpers ====================

type AstNode =
  | { kind: 'row'; items: AstNode[] }
  | { kind: 'char'; ch: string; isFunctionName?: boolean }
  | { kind: 'frac'; num: AstNode; den: AstNode }
  | { kind: 'root'; rad: AstNode; deg?: AstNode }
  | { kind: 'script'; base: AstNode; sub?: AstNode; sup?: AstNode; preceding?: boolean }
  | { kind: 'fence'; left: string; right: string; inner: AstNode }
  | { kind: 'over'; base: AstNode; over: string }
  | { kind: 'under'; base: AstNode; under: string }
  | { kind: 'bigop'; op: string; sub?: AstNode; sup?: AstNode; body: AstNode }
  | { kind: 'lim'; base: AstNode; sub?: AstNode; sup?: AstNode }
  | { kind: 'pile'; lines: AstNode[] }
  | { kind: 'matrix'; rows: number; cols: number; cells: AstNode[] };

const KNOWN_FUNCS = new Set([
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'lg',
  'lim',
  'exp',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'gcd',
  'lcm',
]);

const KNOWN_FUNCS_SORTED = Array.from(KNOWN_FUNCS).sort((a, b) => b.length - a.length);

const MTEF_OPERATORS = new Set([
  '+',
  '-',
  '−',
  '=',
  '<',
  '>',
  '≤',
  '≥',
  '≠',
  '≈',
  '≅',
  '≡',
  '∝',
  '∼',
  '±',
  '∓',
  '×',
  '÷',
  '⋅',
  '∗',
  '*',
  '⊥',
  '∥',
  '∠',
  '△',
  '▽',
  '∴',
  '∵',
  '∈',
  '∉',
  '⊂',
  '⊆',
  '⊄',
  '⊃',
  '⊇',
  '∪',
  '∩',
  '→',
  '←',
  '↔',
  '⇒',
  '⇐',
  '⇔',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '|',
  '‖',
  ',',
  ';',
  ':',
  '!',
  '°',
  '′',
  '″',
  '%',
  '…',
  '⋯',
  '/',
  '⁄',
]);

function rowToMathmlAndDisp(node: AstNode): { mml: string; disp: string; singleNode: boolean } {
  switch (node.kind) {
    case 'char': {
      const ch = node.ch;
      if (!ch) return { mml: '', disp: '', singleNode: true };
      if (ch === '-' || ch === '−') return { mml: '<mo>-</mo>', disp: '-', singleNode: true };
      if (ch === '…' || ch === '⋯') return { mml: '<mo>…</mo>', disp: '...', singleNode: true };
      if (ch === ':') return { mml: '<mo>:</mo><mspace width="0.25em"/>', disp: ' : ', singleNode: false };
      if (ch === ' ') return { mml: '', disp: ' ', singleNode: true };
      if (/^[0-9]$/.test(ch)) return { mml: `<mn>${ch}</mn>`, disp: ch, singleNode: true };
      if (MTEF_OPERATORS.has(ch)) {
        return { mml: `<mo>${escapeXml(ch)}</mo>`, disp: ch, singleNode: true };
      }
      return { mml: `<mi>${escapeXml(ch)}</mi>`, disp: ch, singleNode: true };
    }

    case 'row': {
      const items = node.items;
      const mmlParts: string[] = [];
      let disp = '';
      let i = 0;

      while (i < items.length) {
        const cur = items[i]!;
        if (
          cur.kind === 'script' &&
          cur.preceding &&
          cur.base.kind === 'row' &&
          cur.base.items.length === 0 &&
          i + 1 < items.length
        ) {
          const r = rowToMathmlAndDisp({ ...cur, base: items[i + 1]! });
          mmlParts.push(r.mml);
          disp += r.disp;
          i += 2;
          continue;
        }
        if (cur.kind !== 'char') {
          const r = rowToMathmlAndDisp(cur);
          mmlParts.push(r.mml);
          disp += r.disp;
          i++;
          continue;
        }

        // Merge consecutive digits into one `<mn>` (safely handles leading `.5` and standalone `.`)
        if (
          /^[0-9]$/.test(cur.ch) ||
          (cur.ch === '.' &&
            i + 1 < items.length &&
            items[i + 1]!.kind === 'char' &&
            /^[0-9]$/.test((items[i + 1] as { ch: string }).ch))
        ) {
          let j = i;
          let num = '';
          while (j < items.length) {
            const it = items[j]!;
            if (it.kind === 'char' && (/^[0-9]$/.test(it.ch) || (it.ch === '.' && !num.includes('.')))) {
              num += it.ch;
              j++;
            } else {
              break;
            }
          }
          mmlParts.push(`<mn>${num}</mn>`);
          disp += num;
          i = j;
          continue;
        }
        if (cur.ch === '.') {
          mmlParts.push('<mo>.</mo>');
          disp += '.';
          i++;
          continue;
        }

        // Merge consecutive ASCII letters for known functions (`sin`, `sinh`, `log`) or uppercase geometry (`AC`, `ABD`)
        if (/^[A-Za-z]$/.test(cur.ch)) {
          let j = i;
          let word = '';
          while (j < items.length && items[j]!.kind === 'char' && /^[A-Za-z]$/.test((items[j] as { ch: string }).ch)) {
            word += (items[j] as { ch: string }).ch;
            j++;
          }
          const matchedFunc = KNOWN_FUNCS_SORTED.find((f) => word === f || word.startsWith(f));
          if (matchedFunc && (items[i] as { isFunctionName?: boolean }).isFunctionName !== false) {
            mmlParts.push(`<mi>${matchedFunc}</mi>`);
            disp += matchedFunc;
            i += matchedFunc.length;
          } else if (/^[A-Z]{2,}$/.test(word)) {
            mmlParts.push(`<mi>${word}</mi>`);
            disp += word;
            i = j;
          } else {
            // Single char `<mi>` (keeps `pq`, `mn`, `bi` safely split!)
            mmlParts.push(`<mi>${cur.ch}</mi>`);
            disp += cur.ch;
            i++;
          }
          continue;
        }

        const r = rowToMathmlAndDisp(cur);
        mmlParts.push(r.mml);
        disp += r.disp;
        i++;
      }

      return {
        mml: mmlParts.join(''),
        disp,
        singleNode: mmlParts.length === 1,
      };
    }

    case 'frac': {
      const n = rowToMathmlAndDisp(node.num);
      const d = rowToMathmlAndDisp(node.den);
      const nMml = n.singleNode && n.mml ? n.mml : `<mrow>${n.mml}</mrow>`;
      const dMml = d.singleNode && d.mml ? d.mml : `<mrow>${d.mml}</mrow>`;
      const nd = n.disp.trim();
      const dd = d.disp.trim();
      const simple = /^[A-Za-z0-9α-ωΑ-Ω.]{1,8}$/.test(nd) && /^[A-Za-z0-9α-ωΑ-Ω.]{1,8}$/.test(dd);
      return {
        mml: `<mfrac>${nMml}${dMml}</mfrac>`,
        disp: simple ? `${nd}/${dd}` : `\\frac{${nd}}{${dd}}`,
        singleNode: true,
      };
    }

    case 'root': {
      const r = rowToMathmlAndDisp(node.rad);
      const rMml = r.singleNode && r.mml ? r.mml : `<mrow>${r.mml}</mrow>`;
      if (node.deg) {
        const d = rowToMathmlAndDisp(node.deg);
        if (d.mml) {
          const dMml = d.singleNode ? d.mml : `<mrow>${d.mml}</mrow>`;
          return {
            mml: `<mroot>${rMml}${dMml}</mroot>`,
            disp: `\\sqrt[${d.disp.trim()}]{${r.disp.trim()}}`,
            singleNode: true,
          };
        }
      }
      return {
        mml: `<msqrt>${rMml}</msqrt>`,
        disp: `√(${r.disp.trim()})`,
        singleNode: true,
      };
    }

    case 'script': {
      const b = rowToMathmlAndDisp(node.base);
      const bMml = b.singleNode && b.mml ? b.mml : `<mrow>${b.mml || '<mi></mi>'}</mrow>`;
      const sub = node.sub ? rowToMathmlAndDisp(node.sub) : null;
      const sup = node.sup ? rowToMathmlAndDisp(node.sup) : null;
      const subMml = sub?.mml ? (sub.singleNode ? sub.mml : `<mrow>${sub.mml}</mrow>`) : '';
      const supMml = sup?.mml ? (sup.singleNode ? sup.mml : `<mrow>${sup.mml}</mrow>`) : '';
      const fmtArg = (s: string) => {
        const t = s.trim();
        return /^[A-Za-z0-9α-ωΑ-Ω]$/.test(t) ? t : `{${t}}`;
      };

      if (node.preceding) {
        const mml = `<mmultiscripts>${bMml}<mprescripts/>${subMml || '<none/>'}${supMml || '<none/>'}</mmultiscripts>`;
        const disp = `${subMml ? `_${fmtArg(sub!.disp)}` : ''}${supMml ? `^${fmtArg(sup!.disp)}` : ''}${b.disp}`;
        return { mml, disp, singleNode: true };
      }

      if (subMml && supMml) {
        return {
          mml: `<msubsup>${bMml}${subMml}${supMml}</msubsup>`,
          disp: `${b.disp}_${fmtArg(sub!.disp)}^${fmtArg(sup!.disp)}`,
          singleNode: true,
        };
      }
      if (subMml) {
        return {
          mml: `<msub>${bMml}${subMml}</msub>`,
          disp: `${b.disp}_${fmtArg(sub!.disp)}`,
          singleNode: true,
        };
      }
      if (supMml) {
        return {
          mml: `<msup>${bMml}${supMml}</msup>`,
          disp: `${b.disp}^${fmtArg(sup!.disp)}`,
          singleNode: true,
        };
      }
      return b;
    }

    case 'fence': {
      const inner = rowToMathmlAndDisp(node.inner);
      const lMml = node.left ? `<mo>${escapeXml(node.left)}</mo>` : '';
      const rMml = node.right ? `<mo>${escapeXml(node.right)}</mo>` : '';
      return {
        mml: `<mrow>${lMml}${inner.mml}${rMml}</mrow>`,
        disp: `${node.left}${inner.disp}${node.right}`,
        singleNode: true,
      };
    }

    case 'over': {
      const b = rowToMathmlAndDisp(node.base);
      const bMml = b.mml ? (b.singleNode ? b.mml : `<mrow>${b.mml}</mrow>`) : '<mrow></mrow>';
      return {
        mml: `<mover accent="true">${bMml}<mo>${escapeXml(node.over)}</mo></mover>`,
        disp: b.disp,
        singleNode: true,
      };
    }

    case 'under': {
      const b = rowToMathmlAndDisp(node.base);
      const bMml = b.mml ? (b.singleNode ? b.mml : `<mrow>${b.mml}</mrow>`) : '<mrow></mrow>';
      return {
        mml: `<munder accentunder="true">${bMml}<mo>${escapeXml(node.under)}</mo></munder>`,
        disp: b.disp,
        singleNode: true,
      };
    }

    case 'bigop': {
      const body = rowToMathmlAndDisp(node.body);
      const sub = node.sub ? rowToMathmlAndDisp(node.sub) : null;
      const sup = node.sup ? rowToMathmlAndDisp(node.sup) : null;
      let opMml = `<mo>${escapeXml(node.op)}</mo>`;
      let opDisp = node.op;
      const subMml = sub?.mml ? (sub.singleNode ? sub.mml : `<mrow>${sub.mml}</mrow>`) : '';
      const supMml = sup?.mml ? (sup.singleNode ? sup.mml : `<mrow>${sup.mml}</mrow>`) : '';
      if (subMml && supMml) {
        opMml = `<msubsup>${opMml}${subMml}${supMml}</msubsup>`;
        opDisp += `_{${sub!.disp.trim()}}^{${sup!.disp.trim()}}`;
      } else if (subMml) {
        opMml = `<msub>${opMml}${subMml}</msub>`;
        opDisp += `_{${sub!.disp.trim()}}`;
      } else if (supMml) {
        opMml = `<msup>${opMml}${supMml}</msup>`;
        opDisp += `^{${sup!.disp.trim()}}`;
      }
      return {
        mml: `${opMml}${body.mml}`,
        disp: `${opDisp} ${body.disp}`.trim(),
        singleNode: false,
      };
    }

    case 'lim': {
      const b = rowToMathmlAndDisp(node.base);
      const sub = node.sub ? rowToMathmlAndDisp(node.sub) : null;
      const sup = node.sup ? rowToMathmlAndDisp(node.sup) : null;
      const bMml = b.mml ? (b.singleNode ? b.mml : `<mrow>${b.mml}</mrow>`) : '<mrow></mrow>';
      if (sub?.mml && sup?.mml) {
        return {
          mml: `<munderover>${bMml}${sub.singleNode ? sub.mml : `<mrow>${sub.mml}</mrow>`}${sup.singleNode ? sup.mml : `<mrow>${sup.mml}</mrow>`}</munderover>`,
          disp: `${b.disp}_{${sub.disp}}^{${sup.disp}}`,
          singleNode: true,
        };
      }
      if (sub?.mml) {
        return {
          mml: `<munder>${bMml}${sub.singleNode ? sub.mml : `<mrow>${sub.mml}</mrow>`}</munder>`,
          disp: `${b.disp}_{${sub.disp}}`,
          singleNode: true,
        };
      }
      if (sup?.mml) {
        return {
          mml: `<mover>${bMml}${sup.singleNode ? sup.mml : `<mrow>${sup.mml}</mrow>`}</mover>`,
          disp: `${b.disp}^{${sup.disp}}`,
          singleNode: true,
        };
      }
      return b;
    }

    case 'pile': {
      const lines = node.lines.map(rowToMathmlAndDisp);
      return {
        mml: `<mtable>${lines.map((l) => `<mtr><mtd>${l.mml}</mtd></mtr>`).join('')}</mtable>`,
        disp: lines.map((l) => l.disp).join('; '),
        singleNode: true,
      };
    }

    case 'matrix': {
      const cells = node.cells.map(rowToMathmlAndDisp);
      const trs: string[] = [];
      const rowTexts: string[] = [];
      for (let r = 0; r < node.rows; r++) {
        const tds: string[] = [];
        const colTexts: string[] = [];
        for (let c = 0; c < node.cols; c++) {
          const cell = cells[r * node.cols + c] ?? { mml: '', disp: '', singleNode: true };
          tds.push(`<mtd>${cell.mml}</mtd>`);
          colTexts.push(cell.disp.trim());
        }
        trs.push(`<mtr>${tds.join('')}</mtr>`);
        rowTexts.push(colTexts.join(', '));
      }
      return {
        mml: `<mtable>${trs.join('')}</mtable>`,
        disp: `[${rowTexts.join('; ')}]`,
        singleNode: true,
      };
    }
  }
}

function cleanDisplayText(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*(=|≠|≤|≥|≈|≅|≡|∝|<|>|±|×|÷|\+)\s*/g, ' $1 ');
  s = s.replace(/([A-Za-z0-9)\]}°α-ωΑ-Ω′″])\s*-\s*([A-Za-z0-9(\[{√α-ωΑ-Ω\\])/g, '$1 - $2');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/\^\{\s*-\s+/g, '^{-').replace(/_\{\s*-\s+/g, '_{-');
  s = s.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  return s;
}

// ==================== MTEF Binary Reader Base ====================

class BinaryCursor {
  pos = 0;
  constructor(private readonly data: Uint8Array) {}

  get eof(): boolean {
    return this.pos >= this.data.length;
  }

  peekByte(): number {
    return this.data[this.pos] ?? 0;
  }

  u8(): number {
    if (this.pos >= this.data.length) return 0;
    return this.data[this.pos++]!;
  }

  u16(): number {
    const lo = this.u8();
    const hi = this.u8();
    return lo | (hi << 8);
  }

  cstrBytes(): Uint8Array {
    const start = this.pos;
    while (this.pos < this.data.length && this.data[this.pos] !== 0) {
      this.pos++;
    }
    const slice = this.data.subarray(start, this.pos);
    if (this.pos < this.data.length) this.pos++; // skip NUL
    return slice;
  }

  cstrAscii(): string {
    return new TextDecoder('latin1').decode(this.cstrBytes());
  }

  mtefUint(): number {
    const b = this.u8();
    return b < 255 ? b : this.u16();
  }

  mtefSint(): number {
    const b = this.u8();
    return b === 255 ? this.u16() - 32768 : b - 128;
  }

  skipNudge(): void {
    const dx = this.u8();
    const dy = this.u8();
    if (dx === 128 && dy === 128) {
      this.u16();
      this.u16();
    }
  }

  skipDimArray(): void {
    const count = this.u8();
    if (count === 0) return;
    let termsFound = 0;
    while (termsFound < count && !this.eof) {
      const byte = this.u8();
      if ((byte >> 4) === 0x0f) termsFound++;
      if (termsFound < count && (byte & 0x0f) === 0x0f) termsFound++;
    }
  }
}

const MAX_MTEF_DEPTH = 64;

function mapMtCodeAndFont(
  code: number,
  typeface: number,
  fontName: string | undefined,
  encName: string | undefined,
  isUnicodeMtCode = false,
): string {
  const fnLower = (fontName ?? '').toLowerCase();
  const encLower = (encName ?? '').toLowerCase();
  const isSymbolStyle =
    typeface === 6 ||
    encLower === 'symbol' ||
    fnLower.includes('symbol');
  const isMtExtra =
    typeface === 11 ||
    encLower === 'mtextra' ||
    fnLower.includes('mt extra');

  // Filter MathType PUA spacing characters (`0xEF00..0xEF08`)
  if (code >= 0xef00 && code <= 0xef08) {
    return code >= 0xef04 ? ' ' : '';
  }

  if (!isUnicodeMtCode && code > 0 && code < 0x100) {
    if (isSymbolStyle) {
      return decodeSymbolFontCode(code);
    }
    if (isMtExtra) {
      return MT_EXTRA_MAP[code] ?? decodeSymbolFontCode(code);
    }
  }

  if (code >= 0xf020 && code <= 0xf0ff) {
    return decodeSymbolFontCode(code);
  }

  if (code === 0x2212) return '−';
  if (code === 0) return '';
  return normalizeMathUnicodeAlnum(String.fromCodePoint(code));
}

function attachPostScriptToLast(
  items: AstNode[],
  sub: AstNode | undefined,
  sup: AstNode | undefined,
): void {
  const prev = items.pop();
  const base: AstNode = prev ?? { kind: 'row', items: [] };
  if (prev && prev.kind === 'script' && !prev.preceding) {
    items.push({
      kind: 'script',
      base: prev.base,
      sub: prev.sub ?? sub,
      sup: prev.sup ?? sup,
    });
    return;
  }
  items.push({ kind: 'script', base, sub, sup });
}

function fencePairFromSelector(sel: number, defaultLeft: string, defaultRight: string, hasL: boolean, hasR: boolean): [string, string] {
  const pairs: Record<number, [string, string]> = {
    0: ['⟨', '⟩'],
    1: ['(', ')'],
    2: ['{', '}'],
    3: ['[', ']'],
    4: ['|', '|'],
    5: ['‖', '‖'],
    6: ['⌊', '⌋'],
    7: ['⌈', '⌉'],
  };
  const [dl, dr] = pairs[sel] ?? [defaultLeft, defaultRight];
  return [hasL ? dl : '', hasR ? dr : ''];
}

// ==================== MTEF v3 Parser ====================

function parseMtefV3(cur: BinaryCursor): AstNode {
  // Header: ver(1), platform(1), product(1), prodVer(1), prodSub(1)
  cur.u8(); // ver=3
  cur.u8(); // platform
  cur.u8(); // product
  cur.u8(); // prodVer
  cur.u8(); // prodSubVer

  const fontNames = new Map<number, string>(); // tface (-idx) -> name

  const readEmbellList = (baseCh: string): AstNode => {
    let node: AstNode = { kind: 'char', ch: baseCh };
    let primes = '';
    while (!cur.eof) {
      const tag = cur.u8();
      const type = tag & 0x0f;
      const opt = (tag >> 4) & 0x0f;
      if (type === 0) break;
      if (opt & 0x8) cur.skipNudge();
      if (type === 6) {
        const emb = cur.u8();
        if (emb === 5) primes += '′';
        else if (emb === 6) primes += '″';
        else if (emb === 18) primes += '‴';
        else if (emb === 11 || emb === 14) node = { kind: 'over', base: node, over: '→' };
        else if (emb === 17) node = { kind: 'over', base: node, over: '‾' };
        else if (emb === 8) node = { kind: 'over', base: node, over: '~' };
        else if (emb === 9) node = { kind: 'over', base: node, over: '^' };
      }
    }
    if (primes) {
      return { kind: 'row', items: [node, { kind: 'char', ch: primes }] };
    }
    return node;
  };

  const readObjectList = (isLineContainer = false, depth = 0): AstNode[] => {
    const items: AstNode[] = [];
    if (depth >= MAX_MTEF_DEPTH) return items;
    while (!cur.eof) {
      const tag = cur.u8();
      const type = tag & 0x0f;
      const opt = (tag >> 4) & 0x0f;
      if (type === 0) break;

      if (type === 1) {
        // LINE
        if (opt & 0x8) cur.skipNudge();
        if (opt & 0x4) {
          // 16-bit in later v3, ignore safe: read 2 bytes? Wait: in MTEF v3 lspace is 16-bit signed? Spec says `[line spacing] if xfLSPACE`
          cur.u16();
        }
        if (opt & 0x2) skipRulerV3();
        if (opt & 0x1) {
          // xfNULL -> placeholder line with NO object list and NO END
          items.push({ kind: 'row', items: [] });
        } else {
          items.push({ kind: 'row', items: readObjectList(true, depth + 1) });
        }
      } else if (type === 2) {
        // CHAR (opt: 0x8=nudge, 0x2=xfEMBELL, 0x1=xfAUTO)
        if (opt & 0x8) cur.skipNudge();
        const rawTface = cur.u8();
        const tface = rawTface - 128;
        const charCode = cur.u16();
        const fontName = tface < 0 ? fontNames.get(-tface) : undefined;
        const mapped = mapMtCodeAndFont(charCode, tface, fontName, undefined, false);
        const charNode: AstNode = (opt & 0x2) ? readEmbellList(mapped) : { kind: 'char', ch: mapped };
        if (mapped || charNode.kind !== 'char') {
          items.push(charNode);
        }
      } else if (type === 3) {
        // TMPL
        if (opt & 0x8) cur.skipNudge();
        const sel = cur.u8();
        const variation = cur.u8();
        cur.u8(); // template-specific options
        const subItems = readObjectList(false, depth + 1);
        applyTemplateV3(items, sel, variation, subItems);
      } else if (type === 4) {
        // PILE
        if (opt & 0x8) cur.skipNudge();
        cur.u8(); // halign
        cur.u8(); // valign
        if (opt & 0x2) skipRulerV3();
        const lines = readObjectList(false, depth + 1);
        items.push({ kind: 'pile', lines });
      } else if (type === 5) {
        // MATRIX
        if (opt & 0x8) cur.skipNudge();
        cur.u8(); // valign
        cur.u8(); // h_just
        cur.u8(); // v_just
        const rows = cur.u8();
        const cols = cur.u8();
        const rowPartBytes = Math.ceil(((rows + 1) * 2) / 8);
        const colPartBytes = Math.ceil(((cols + 1) * 2) / 8);
        for (let k = 0; k < rowPartBytes + colPartBytes; k++) cur.u8();
        const cells = readObjectList(false, depth + 1);
        items.push({ kind: 'matrix', rows, cols, cells });
      } else if (type === 7) {
        skipRulerBodyV3();
      } else if (type === 8) {
        // FONT
        const tfaceNum = cur.u8();
        cur.u8(); // style
        fontNames.set(tfaceNum, cur.cstrAscii());
      } else if (type === 9) {
        // SIZE
        const lsize = cur.u8();
        if (lsize === 101 || lsize === 100) {
          cur.u16();
        } else {
          cur.u8();
        }
      } else if (type >= 10 && type <= 14) {
        // TYPESIZE: single byte
      } else if (isLineContainer) {
        break;
      }
    }
    return items;
  };

  const skipRulerBodyV3 = () => {
    const stops = cur.u8();
    for (let i = 0; i < stops; i++) {
      cur.u8();
      cur.u16();
    }
  };
  const skipRulerV3 = () => {
    const tag = cur.u8();
    if ((tag & 0x0f) === 7) {
      skipRulerBodyV3();
    }
  };

  const applyTemplateV3 = (items: AstNode[], sel: number, variation: number, sub: AstNode[]) => {
    const emptyRow: AstNode = { kind: 'row', items: [] };
    if (sel <= 7) {
      const hasL = variation === 0 || variation === 1;
      const hasR = variation === 0 || variation === 2;
      const [l, r] = fencePairFromSelector(sel, '(', ')', hasL, hasR);
      items.push({ kind: 'fence', left: l, right: r, inner: sub[0] ?? emptyRow });
    } else if (sel >= 8 && sel <= 12) {
      items.push({ kind: 'fence', left: '{', right: '}', inner: sub[0] ?? emptyRow });
    } else if (sel === 13) {
      // tmROOT: sub[0]=radicand, sub[1]=degree (optional)
      items.push({
        kind: 'root',
        rad: sub[0] ?? emptyRow,
        deg: variation === 1 ? sub[1] : undefined,
      });
    } else if (sel === 14 || sel === 41) {
      // tmFRACT / tmSLFRACT
      items.push({
        kind: 'frac',
        num: sub[0] ?? emptyRow,
        den: sub[1] ?? emptyRow,
      });
    } else if (sel === 15) {
      // tmSCRIPT: [subSlot, supSlot] (`var=0` super, `1` sub, `2` subsup)
      const s0 = sub[0];
      const s1 = sub[1];
      const subNode = s0 && (!s0.kind || s0.kind !== 'row' || s0.items.length > 0) ? s0 : undefined;
      const supNode = s1 && (!s1.kind || s1.kind !== 'row' || s1.items.length > 0) ? s1 : undefined;
      attachPostScriptToLast(
        items,
        variation === 1 || variation === 2 ? subNode : undefined,
        variation === 0 || variation === 2 ? supNode : undefined,
      );
    } else if (sel === 44) {
      // tmLSCRIPT
      const subNode = variation === 1 || variation === 2 ? sub[0] : undefined;
      const supNode = variation === 0 || variation === 2 ? sub[1] : undefined;
      items.push({ kind: 'script', base: emptyRow, sub: subNode, sup: supNode, preceding: true });
    } else if (sel === 16) {
      items.push({ kind: 'under', base: sub[0] ?? emptyRow, under: '_' });
    } else if (sel === 17) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '‾' });
    } else if ((sel >= 21 && sel <= 26) || (sel >= 29 && sel <= 38) || sel === 42 || sel === 43) {
      let op = '∑';
      if (sel >= 21 && sel <= 26) op = '∫';
      else if (sel === 31 || sel === 32) op = '∏';
      else if (sel === 35 || sel === 36) op = '⋃';
      else if (sel === 37 || sel === 38) op = '⋂';
      items.push({
        kind: 'bigop',
        op,
        body: sub[0] ?? emptyRow,
        sup: sub[1],
        sub: sub[2],
      });
    } else if (sel === 39) {
      items.push({ kind: 'lim', base: sub[0] ?? emptyRow, sub: sub[1], sup: sub[2] });
    } else if (sel === 46 || sel === 47) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '→' });
    } else if (sel === 48) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '⌒' });
    } else {
      items.push({ kind: 'row', items: sub });
    }
  };

  const rootItems = readObjectList(false);
  return { kind: 'row', items: rootItems };
}

// ==================== MTEF v5 Parser ====================

function parseMtefV5(cur: BinaryCursor): AstNode {
  // Header: ver(1), platform(1), product(1), major(1), minor(1), appKey(cstr), eqOpts(1)
  cur.u8(); // ver=5
  cur.u8(); // platform
  cur.u8(); // product
  cur.u8(); // major
  cur.u8(); // minor
  cur.cstrAscii(); // e.g. "DSMT4" / "DSMT7"
  cur.u8(); // eqOptions

  const encodings: Record<number, string> = {
    1: 'MTCode',
    2: 'Unknown',
    3: 'Symbol',
    4: 'MTExtra',
  };
  let nextEncodingIdx = 5;
  const fonts: Array<{ encIdx: number; name: string }> = [
    { encIdx: 1, name: '' },
  ]; // 1-based!

  const readEmbellList = (baseCh: string): AstNode => {
    let node: AstNode = { kind: 'char', ch: baseCh };
    let primes = '';
    while (!cur.eof) {
      const type = cur.u8();
      if (type === 0) break;
      const opt = cur.u8();
      if (opt & 0x08) cur.skipNudge();
      if (type === 6) {
        const emb = cur.u8();
        if (emb === 5) primes += '′';
        else if (emb === 6) primes += '″';
        else if (emb === 18) primes += '‴';
        else if (emb === 11 || emb === 14) node = { kind: 'over', base: node, over: '→' };
        else if (emb === 17) node = { kind: 'over', base: node, over: '‾' };
        else if (emb === 8) node = { kind: 'over', base: node, over: '~' };
        else if (emb === 9) node = { kind: 'over', base: node, over: '^' };
      }
    }
    if (primes) {
      return { kind: 'row', items: [node, { kind: 'char', ch: primes }] };
    }
    return node;
  };

  const skipRulerBodyV5 = () => {
    const stops = cur.u8();
    for (let i = 0; i < stops; i++) {
      cur.u8();
      cur.u16();
    }
  };
  const skipRulerV5 = () => {
    const type = cur.u8();
    if (type === 7) {
      skipRulerBodyV5();
    }
  };

  const readObjectList = (isLineContainer = false, depth = 0): AstNode[] => {
    const items: AstNode[] = [];
    if (depth >= MAX_MTEF_DEPTH) return items;
    while (!cur.eof) {
      const type = cur.u8();
      if (type === 0) break;

      if (type >= 10 && type <= 14) {
        // TYPESIZE: single byte, no option byte
        continue;
      }

      if (type === 9) {
        // SIZE: no option byte
        const lsize = cur.u8();
        if (lsize === 101 || lsize === 100) {
          cur.u16();
        } else {
          cur.u8();
        }
        continue;
      }

      if (type >= 100) {
        // Future expansion record
        const skipLen = cur.mtefUint();
        for (let k = 0; k < skipLen; k++) cur.u8();
        continue;
      }

      if (type === 7) {
        // RULER (no opt byte in MTEF v5!)
        skipRulerBodyV5();
        continue;
      }

      if (type === 19) {
        // ENCODING_DEF (no opt byte!)
        const name = cur.cstrAscii();
        encodings[nextEncodingIdx++] = name;
        continue;
      }
      if (type === 17) {
        // FONT_DEF (no opt byte!)
        const encIdx = cur.mtefUint();
        const name = cur.cstrAscii();
        fonts.push({ encIdx, name });
        continue;
      }
      if (type === 8) {
        // FONT_STYLE_DEF (no opt byte!)
        cur.mtefUint();
        cur.u8();
        continue;
      }
      if (type === 15) {
        // COLOR (no opt byte!)
        cur.mtefUint();
        continue;
      }

      const opt = cur.u8();

      if (type === 16) {
        // COLOR_DEF
        const count = (opt & 0x01) ? 4 : 3;
        for (let k = 0; k < count; k++) cur.u16();
        if (opt & 0x04) cur.cstrAscii();
      } else if (type === 18) {
        // EQN_PREFS
        cur.skipDimArray(); // sizes
        cur.skipDimArray(); // spaces
        const styleCount = cur.u8();
        for (let i = 0; i < styleCount; i++) {
          const fIdx = cur.mtefUint();
          if (fIdx !== 0) cur.u8();
        }
      } else if (type === 1) {
        // LINE
        if (opt & 0x08) cur.skipNudge();
        if (opt & 0x04) cur.u16(); // lspace
        if (opt & 0x02) skipRulerV5();
        if (opt & 0x01) {
          // mtefOPT_LINE_NULL -> no object list, no END
          items.push({ kind: 'row', items: [] });
        } else {
          items.push({ kind: 'row', items: readObjectList(true, depth + 1) });
        }
      } else if (type === 2) {
        // CHAR
        if (opt & 0x08) cur.skipNudge();
        const typeface = cur.mtefSint();
        const mtcode = (opt & 0x20) ? 0 : cur.u16();
        const enc8 = (opt & 0x04) ? cur.u8() : 0;
        const enc16 = (opt & 0x10) ? cur.u16() : 0;
        const fontRec = typeface < 0 ? fonts[-typeface] : undefined;
        const encName = fontRec ? encodings[fontRec.encIdx] : undefined;
        const rawCode = mtcode !== 0 ? mtcode : enc16 !== 0 ? enc16 : enc8;
        const mapped = mapMtCodeAndFont(rawCode, typeface, fontRec?.name, encName, mtcode !== 0);
        const charNode: AstNode =
          (opt & 0x01)
            ? readEmbellList(mapped)
            : { kind: 'char', ch: mapped, isFunctionName: typeface === 2 ? true : undefined };
        if (mapped || charNode.kind !== 'char') {
          items.push(charNode);
        }
      } else if (type === 3) {
        // TMPL
        if (opt & 0x08) cur.skipNudge();
        const sel = cur.u8();
        const var1 = cur.u8();
        const variation = (var1 & 0x80) ? (var1 & 0x7f) | (cur.u8() << 8) : var1;
        cur.u8(); // template-specific options
        const sub = readObjectList(false, depth + 1);
        applyTemplateV5(items, sel, variation, sub);
      } else if (type === 4) {
        // PILE
        if (opt & 0x08) cur.skipNudge();
        cur.u8();
        cur.u8();
        if (opt & 0x02) skipRulerV5();
        const lines = readObjectList(false, depth + 1);
        items.push({ kind: 'pile', lines });
      } else if (type === 5) {
        // MATRIX
        if (opt & 0x08) cur.skipNudge();
        cur.u8();
        cur.u8();
        cur.u8();
        const rows = cur.u8();
        const cols = cur.u8();
        const rowPartBytes = Math.ceil(((rows + 1) * 2) / 8);
        const colPartBytes = Math.ceil(((cols + 1) * 2) / 8);
        for (let k = 0; k < rowPartBytes + colPartBytes; k++) cur.u8();
        const cells = readObjectList(false, depth + 1);
        items.push({ kind: 'matrix', rows, cols, cells });
      } else if (isLineContainer) {
        break;
      }
    }
    return items;
  };

  const applyTemplateV5 = (items: AstNode[], sel: number, variation: number, sub: AstNode[]) => {
    const emptyRow: AstNode = { kind: 'row', items: [] };
    if (sel >= 0 && sel <= 8) {
      // Fence template: sub[0]=main, sub[1]=left char (optional), sub[2]=right char (optional)
      const hasL = (variation & 0x0001) !== 0;
      const hasR = (variation & 0x0002) !== 0;
      const [l, r] = fencePairFromSelector(sel, '(', ')', hasL, hasR);
      items.push({ kind: 'fence', left: l, right: r, inner: sub[0] ?? emptyRow });
    } else if (sel === 9) {
      const leftMap = ['(', ')', '[', ']'];
      const rightMap = ['(', ')', '[', ']'];
      const l = leftMap[variation & 0x03] ?? '(';
      const r = rightMap[(variation >> 4) & 0x03] ?? ')';
      items.push({ kind: 'fence', left: l, right: r, inner: sub[0] ?? emptyRow });
    } else if (sel === 10) {
      // tmROOT: sub[0]=radicand, sub[1]=index
      items.push({
        kind: 'root',
        rad: sub[0] ?? emptyRow,
        deg: variation === 1 ? sub[1] : undefined,
      });
    } else if (sel === 11) {
      // tmFRACT
      items.push({
        kind: 'frac',
        num: sub[0] ?? emptyRow,
        den: sub[1] ?? emptyRow,
      });
    } else if (sel === 12) {
      items.push({ kind: 'under', base: sub[0] ?? emptyRow, under: '_' });
    } else if (sel === 13) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '‾' });
    } else if (sel >= 15 && sel <= 22) {
      let op = '∑';
      if (sel === 15) op = '∫';
      else if (sel === 17) op = '∏';
      else if (sel === 19) op = '⋃';
      else if (sel === 20) op = '⋂';
      items.push({
        kind: 'bigop',
        op,
        body: sub[0] ?? emptyRow,
        sup: sub[1],
        sub: sub[2],
      });
    } else if (sel === 23) {
      items.push({ kind: 'lim', base: sub[0] ?? emptyRow, sub: sub[1], sup: sub[2] });
    } else if (sel === 27 || sel === 28 || sel === 29) {
      // tmSUB (27), tmSUP (28), tmSUBSUP (29); sub[0]=subscript, sub[1]=superscript
      const isPreceding = (variation & 0x0001) !== 0;
      const s0 = sub[0];
      const s1 = sub[1];
      const subNode = s0 && (s0.kind !== 'row' || s0.items.length > 0) ? s0 : undefined;
      const supNode = s1 && (s1.kind !== 'row' || s1.items.length > 0) ? s1 : undefined;
      if (isPreceding) {
        items.push({ kind: 'script', base: emptyRow, sub: subNode, sup: supNode, preceding: true });
      } else {
        attachPostScriptToLast(items, subNode, supNode);
      }
    } else if (sel === 31) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '→' });
    } else if (sel === 32) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '~' });
    } else if (sel === 33) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '^' });
    } else if (sel === 34) {
      items.push({ kind: 'over', base: sub[0] ?? emptyRow, over: '⌒' });
    } else {
      items.push({ kind: 'row', items: sub });
    }
  };

  const rootItems = readObjectList(false);
  return { kind: 'row', items: rootItems };
}

export interface DecodedMtefMath extends ConvertedMath {
  mtefVersion: number;
}

/** Decode raw MTEF binary bytes (v3 or v5) into Presentation MathML + "做法 C" display text. */
export function mtefBytesToMath(mtefBytes: Uint8Array): DecodedMtefMath | null {
  if (!mtefBytes || mtefBytes.length < 6) return null;
  const ver = mtefBytes[0]!;
  const cursor = new BinaryCursor(mtefBytes);
  let ast: AstNode;
  if (ver === 3) {
    ast = parseMtefV3(cursor);
  } else if (ver === 5) {
    ast = parseMtefV5(cursor);
  } else {
    return null;
  }

  // If root is a single outer row containing one row/pile, render cleanly
  const rendered = rowToMathmlAndDisp(ast);
  const displayText = cleanDisplayText(rendered.disp);
  if (!rendered.mml && !displayText) return null;

  return {
    mtefVersion: ver,
    mathml: `<math>${rendered.mml}</math>`,
    displayText,
  };
}

/** Extract `Equation Native` from a `.docx` OLE embedding and convert to MathML + "做法 C" display text. */
export function oleObjectToMath(oleBytes: Uint8Array): DecodedMtefMath | null {
  const mtefBytes = extractEquationNativeStream(oleBytes);
  if (!mtefBytes) return null;
  return mtefBytesToMath(mtefBytes);
}

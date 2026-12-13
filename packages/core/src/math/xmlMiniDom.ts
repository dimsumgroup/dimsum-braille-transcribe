/**
 * Minimal, zero-dependency XML DOM parser for OOXML (`word/document.xml`, `.rels`)
 * and OMML (`<m:oMath>`) that safely preserves whitespace and nested elements.
 */

export interface XmlElementNode {
  kind: 'element';
  name: string;
  localName: string;
  prefix: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

export interface XmlTextNode {
  kind: 'text';
  text: string;
}

export type XmlNode = XmlElementNode | XmlTextNode;

export function decodeXmlEntities(str: string): string {
  if (!str.includes('&')) return str;
  return str.replace(/&(?:apos|quot|lt|gt|amp|#x[0-9a-fA-F]+|#[0-9]+);/g, (m) => {
    switch (m) {
      case '&apos;':
        return "'";
      case '&quot;':
        return '"';
      case '&lt;':
        return '<';
      case '&gt;':
        return '>';
      case '&amp;':
        return '&';
      default: {
        const cp = m.startsWith('&#x')
          ? parseInt(m.slice(3, -1), 16)
          : parseInt(m.slice(2, -1), 10);
        return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
    }
  });
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function splitQName(name: string): { prefix: string; localName: string } {
  const idx = name.indexOf(':');
  if (idx < 0) return { prefix: '', localName: name };
  return { prefix: name.slice(0, idx), localName: name.slice(idx + 1) };
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(attrText)) !== null) {
    attrs[m[1]!] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/** Parse an XML string into a root `XmlElementNode`. */
export function parseXml(xml: string): XmlElementNode | null {
  const stack: XmlElementNode[] = [];
  let root: XmlElementNode | null = null;
  let pos = 0;
  const len = xml.length;

  const pushText = (raw: string) => {
    if (!raw || stack.length === 0) return;
    stack[stack.length - 1]!.children.push({
      kind: 'text',
      text: decodeXmlEntities(raw),
    });
  };

  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt < 0) {
      pushText(xml.slice(pos));
      break;
    }
    if (lt > pos) {
      pushText(xml.slice(pos, lt));
    }

    // Comments
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      pos = end < 0 ? len : end + 3;
      continue;
    }

    // CDATA
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) {
        if (stack.length > 0) {
          stack[stack.length - 1]!.children.push({ kind: 'text', text: xml.slice(lt + 9) });
        }
        break;
      }
      if (stack.length > 0) {
        stack[stack.length - 1]!.children.push({ kind: 'text', text: xml.slice(lt + 9, end) });
      }
      pos = end + 3;
      continue;
    }

    // Processing instruction or DOCTYPE
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      pos = end < 0 ? len : end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      pos = end < 0 ? len : end + 1;
      continue;
    }

    // Scan tag close `>` outside attribute quotes
    let gt = -1;
    let quote: '"' | "'" | null = null;
    for (let i = lt + 1; i < len; i++) {
      const ch = xml[i]!;
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = i;
        break;
      }
    }
    if (gt < 0) break;

    const rawTag = xml.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!rawTag) continue;

    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim();
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]!.name === closeName || stack[i]!.localName === splitQName(closeName).localName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const body = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const wsMatch = /\s/.exec(body);
    const name = wsMatch ? body.slice(0, wsMatch.index) : body;
    const attrText = wsMatch ? body.slice(wsMatch.index + 1) : '';
    const { prefix, localName } = splitQName(name);

    const node: XmlElementNode = {
      kind: 'element',
      name,
      localName,
      prefix,
      attrs: attrText ? parseAttributes(attrText) : {},
      children: [],
    };

    if (stack.length > 0) {
      stack[stack.length - 1]!.children.push(node);
    } else if (!root) {
      root = node;
    }

    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root;
}

export function findChild(el: XmlElementNode, localName: string): XmlElementNode | undefined {
  for (const child of el.children) {
    if (child.kind === 'element' && child.localName === localName) {
      return child;
    }
  }
  return undefined;
}

export function findChildren(el: XmlElementNode, localName: string): XmlElementNode[] {
  const out: XmlElementNode[] = [];
  for (const child of el.children) {
    if (child.kind === 'element' && child.localName === localName) {
      out.push(child);
    }
  }
  return out;
}

export function findDescendants(el: XmlElementNode, localName: string): XmlElementNode[] {
  const out: XmlElementNode[] = [];
  const walk = (cur: XmlElementNode) => {
    for (const child of cur.children) {
      if (child.kind === 'element') {
        if (child.localName === localName) out.push(child);
        walk(child);
      }
    }
  };
  walk(el);
  return out;
}

export function getAttr(el: XmlElementNode, attrName: string): string | undefined {
  if (attrName in el.attrs) return el.attrs[attrName];
  const { localName } = splitQName(attrName);
  for (const [k, v] of Object.entries(el.attrs)) {
    if (splitQName(k).localName === localName) return v;
  }
  return undefined;
}

export function getTextContent(node: XmlNode): string {
  if (node.kind === 'text') return node.text;
  let out = '';
  for (const ch of node.children) {
    out += getTextContent(ch);
  }
  return out;
}

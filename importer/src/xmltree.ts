import { XMLParser, XMLValidator } from "fast-xml-parser";
import { BuildImportError } from "./errors.js";

/** A small, ordered XML element tree (mixed content keeps its text). */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Concatenated text content of this element (not of its descendants). */
  text: string;
}

type OrderedNode = Record<string, unknown> & { ":@"?: Record<string, string> };

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  processEntities: true,
  htmlEntities: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
  commentPropName: false as unknown as string,
  // Else the parser spells out the names of all open elements for every child: minutes for a long name.
  jPath: false,
});

/** Build XML larger than this (characters) isn't parsed; real builds are well under it. */
export const MAX_XML_CHARS = 8 * 1024 * 1024;

export function parseXml(xml: string): XmlElement {
  if (xml.length > MAX_XML_CHARS) {
    throw new BuildImportError("INVALID_XML", "The build is far too large to be a Path of Building build.");
  }
  const source = xml.replace(/^\uFEFF/, "");
  const valid = XMLValidator.validate(source);
  if (valid !== true) {
    throw new BuildImportError(
      "INVALID_XML",
      `The build XML is malformed (line ${valid.err.line}: ${valid.err.msg}).`,
    );
  }
  const ordered = parser.parse(source) as OrderedNode[];
  const roots = toElements(ordered);
  const root = roots[0];
  if (!root) throw new BuildImportError("INVALID_XML", "The build XML has no root element.");
  return root;
}

function toElements(nodes: OrderedNode[]): XmlElement[] {
  const out: XmlElement[] = [];
  for (const node of nodes) {
    const name = Object.keys(node).find((k) => k !== ":@");
    if (!name || name === "#text" || name.startsWith("?")) continue;
    const rawChildren = (node[name] as OrderedNode[]) ?? [];
    let text = "";
    for (const c of rawChildren) {
      if ("#text" in c) text += String(c["#text"]);
    }
    out.push({
      name,
      attrs: { ...(node[":@"] ?? {}) },
      children: toElements(rawChildren),
      text,
    });
  }
  return out;
}

export function child(el: XmlElement, name: string): XmlElement | undefined {
  return el.children.find((c) => c.name === name);
}

export function childrenNamed(el: XmlElement, name: string): XmlElement[] {
  return el.children.filter((c) => c.name === name);
}

export function intAttr(el: XmlElement, name: string): number | undefined {
  const v = el.attrs[name];
  if (v === undefined || v === "" || v === "nil") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function boolAttr(el: XmlElement, name: string, fallback: boolean): boolean {
  const v = el.attrs[name];
  if (v === undefined) return fallback;
  return v === "true";
}

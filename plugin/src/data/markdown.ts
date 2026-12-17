import { parseYaml, stringifyYaml } from 'obsidian';
import { splitDocument as split } from './document';

export function splitDocument(text: string) {
  return split(text, { parse: parseYaml, stringify: stringifyYaml });
}

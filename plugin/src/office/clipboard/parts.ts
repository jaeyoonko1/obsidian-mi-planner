import type { PptxPackage } from "../pptx/package";
import { ensureOverride } from "../ooxml/contentTypes";
import { relativeTarget } from "../ooxml/rels";
import { relBytes, relPath, targetPath, typesPath, type ClipPart, type ClipRel } from "./opc";

// Reserve the whole reachable graph before writing anything. Cyclic edges
// (master/layout and notes/slide) must resolve to the same destination parts.
export class PartImport {
	readonly targets = new Map<string, string>();
	readonly pending = new Map<string, ClipPart>();
	private readonly used: Set<string>;
	constructor(private pkg: PptxPackage) {
		this.used = new Set(pkg.partPaths().map(p => p.toLowerCase()));
	}

	add(part: ClipPart): void {
		if (this.targets.has(part.path)) return;
		const preferred = part.path.replace(/^(?:ppt|clipboard)\//, "ppt/");
		if (!preferred.startsWith("ppt/") || /(?:^|\/)_rels\/|\.rels$/i.test(preferred)) {
			throw Error("지원하지 않는 연결 파일입니다. 원본 파일을 확인하세요.");
		}
		const stem = preferred.replace(/\d*(\.[^./]+)$/, "");
		const ext = preferred.slice(stem.length).replace(/^\d+/, "");
		let name = preferred, n = 1;
		while (this.used.has(name.toLowerCase()) || this.used.has(relPath(name).toLowerCase())) name = stem + n++ + ext;
		this.used.add(name.toLowerCase());
		this.targets.set(part.path, name);
		this.pending.set(part.path, part);
	}

	paths(): string[] {
		return [typesPath, ...[...this.pending.keys()].flatMap(key => {
			const path = this.targets.get(key)!;
			return [path, relPath(path)];
		})];
	}

	target(owner: string, link: ClipRel): string {
		if (link.external) return link.target;
		const name = this.targets.get(targetPath(owner, link.target));
		if (!name) throw Error("연결 파일을 찾지 못했어요. 다시 복사하세요.");
		return name;
	}

	write(): void {
		for (const [source, part] of this.pending) {
			const path = this.targets.get(source)!;
			const links = part.rels.map(link => link.external ? link : {
				...link, target: relativeTarget(path, this.target(source, link)) + (link.target.match(/#.*$/)?.[0] ?? ""),
			});
			this.pkg.addPart(path, part.bytes);
			if (links.length) this.pkg.addPart(relPath(path), relBytes(links));
			ensureOverride(this.pkg, path, part.contentType);
		}
	}
}

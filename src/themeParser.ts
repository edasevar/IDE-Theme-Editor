export type ColorItem = { id: string; description?: string };
export type ColorGroup = { name: string; items: ColorItem[] };

export function parseThemeItemsMarkdown(md: string): ColorGroup[] {
	const lines = md.split(/\r?\n/);
	const groups: ColorGroup[] = [];
	let current: ColorGroup | null = null;

	const headingRe = /^## \*{3}(.+?)\*{3}\s*$/;
	const codeRe = /`([a-zA-Z0-9._-]+)`/g;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];

		const h = headingRe.exec(line);
		if (h) {
			current = { name: h[1].trim(), items: [] };
			groups.push(current);
			continue;
		}
		if (!current) continue;

		// scan tables lines below heading until next heading
		let m: RegExpExecArray | null;
		while ((m = codeRe.exec(line))) {
			const id = m[1];
			if (id && !current.items.some(it => it.id === id)) {
				current.items.push({ id });
			}
		}
	}

	// de-duplicate and sort items in each group
	for (const g of groups) {
		g.items = Array.from(new Map(g.items.map(x => [x.id, x])).values())
			.sort((a, b) => a.id.localeCompare(b.id));
	}
	return groups;
}

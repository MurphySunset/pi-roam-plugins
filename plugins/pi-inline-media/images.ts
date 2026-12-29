// A small, intentionally restricted subset of Markdown. Never resolve a URL or network share.
export function images(text: string) {
	const found = new Map<string, string>();
	let fence = "";
	for (const line of text.split(/\r?\n/)) {
		const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
		if (marker) {
			if (!fence) fence = marker;
			else if (marker.startsWith(fence)) fence = "";
			continue;
		}
		if (fence || /^(?:    |\t)/.test(line)) continue;
		for (const m of line
			.replace(/`+[^`]*`+/g, "")
			.matchAll(/(?<!\\)!\[([^\]]*)\]\((<[^>]+>|[^()]+)\)/g)) {
			let path = m[2].replace(/^<|>$/g, "");
			try {
				path = decodeURIComponent(path);
			} catch {
				continue;
			}
			if (
				!/\.(?:png|jpe?g|gif|webp|avif|bmp)$/i.test(path) ||
				/[\x00-\x1f?#]|^[\\/]{2}|(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(
					path.replace(/^\.[\\/]/, ""),
				) ||
				path.replace(/^[a-z]:[\\/]/i, "").includes(":")
			)
				continue;
			found.set(path, m[1] || path.split(/[\\/]/).at(-1)!);
			if (found.size === 4) return found;
		}
	}
	return found;
}

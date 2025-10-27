// @ts-ignore
import JSZip from 'jszip';

type ColorsMap = Record<string, string>;
type SemanticsRules = Record<string, { foreground?: string; fontStyle?: string }>;
type TokenRule = { name?: string; scope: string | string[]; settings: { foreground?: string; fontStyle?: string } };

export async function importVSIX(buf: Buffer) {
	const zip = await JSZip.loadAsync(buf);
	// Find extension/package.json
	const pkgFile = zip.file('extension/package.json') || zip.file('package.json');
	if (!pkgFile) throw new Error('VSIX missing package.json');
	const pkg = JSON.parse(await pkgFile.async('string'));
	const themes = pkg?.contributes?.themes;
	if (!Array.isArray(themes) || themes.length < 1) throw new Error('No themes in VSIX');

	// Pick first theme
	const themePath: string = themes[0].path;
	const tf = zip.file(`extension/${themePath}`) || zip.file(themePath);
	if (!tf) throw new Error(`Theme file not found in VSIX: ${themePath}`);

	const themeJson = JSON.parse(await tf.async('string'));
	const colors: ColorsMap = themeJson.colors ?? {};
	const textMateRules: TokenRule[] = themeJson.tokenColors ?? [];
	// semantic might be semanticTokenColors in theme json
	const semanticsRules: SemanticsRules = themeJson.semanticTokenColors ?? {};

	return {
		name: themeJson.name ?? themes[0].label ?? 'Imported Theme',
		colors,
		semanticsRules,
		textMateRules
	};
}

export async function exportVSIX(input: {
	name: string;
	uiTheme: 'vs-dark' | 'vs-light' | 'hc-black';
	colors: ColorsMap;
	semanticsRules: SemanticsRules;
	textMateRules: TokenRule[];
}) {
	const zip = new JSZip();
	const manifest = {
		name: slugify(input.name),
		displayName: input.name,
		publisher: 'local',
		version: '0.0.1',
		engines: { vscode: '^1.89.0' },
		contributes: {
			themes: [
				{
					label: input.name,
					uiTheme: input.uiTheme,
					path: './themes/theme.json'
				}
			]
		}
	};
	const theme = {
		name: input.name,
		type: input.uiTheme === 'vs-light' ? 'light' : input.uiTheme === 'hc-black' ? 'hc' : 'dark',
		colors: input.colors,
		semanticTokenColors: input.semanticsRules,
		tokenColors: input.textMateRules
	};
	zip.file('extension/package.json', JSON.stringify(manifest, null, 2));
	zip.file('extension/themes/theme.json', JSON.stringify(theme, null, 2));
	return await zip.generateAsync({ type: 'uint8array' });
}

function slugify(s: string) {
	return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

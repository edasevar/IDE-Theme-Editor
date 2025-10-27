// Suppress TypeScript errors for missing modules/types (for development/testing outside VS Code)
import * as vscode from 'vscode'; // @ts-ignore
import { parseThemeItemsMarkdown, ColorGroup } from './themeParser'; // @ts-ignore
import { importVSIX, exportVSIX } from './vsix'; // @ts-ignore
import * as path from 'path'; // @ts-ignore
import * as fs from 'fs'; // @ts-ignore

type ColorsMap = Record<string, string>;
type SemanticsRules = Record<string, { foreground?: string; fontStyle?: string }>;
type TokenRule = { name?: string; scope: string | string[]; settings: { foreground?: string; fontStyle?: string } };
type TokenConfig = { textMateRules: TokenRule[] };

export function activate(context: vscode.ExtensionContext) {
	const disposable = vscode.commands.registerCommand('themeEditor.open', async () => {
		const panel = vscode.window.createWebviewPanel(
			'themeEditor',
			'IDE Theme Editor',
			{ viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
			{
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, 'media'))]
			}
		);

		panel.webview.html = getWebviewHtml(context, panel.webview);

		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const themeItemsPath = workspaceRoot ? path.join(workspaceRoot, 'Theme Items.md') : undefined;

		let colorGroups: ColorGroup[] = [];
		if (themeItemsPath && fs.existsSync(themeItemsPath)) {
			try {
				const md = fs.readFileSync(themeItemsPath, 'utf8');
				colorGroups = parseThemeItemsMarkdown(md);
			} catch { /* fallback to empty */ }
		}

		panel.webview.onDidReceiveMessage(async (msg) => {
			try {
				switch (msg.type) {
					case 'ready': {
						const state = await readCurrentCustomizations();
						panel.webview.postMessage({ type: 'init', data: { colorGroups, ...state } });
						break;
					}
					case 'save': {
						await saveAllCustomizations(msg.payload);
						vscode.window.showInformationMessage('Theme customizations saved.');
						break;
					}
					case 'importJson': {
						const theme = await importJSON();
						if (theme) panel.webview.postMessage({ type: 'importedTheme', data: theme });
						break;
					}
					case 'importVsix': {
						const theme = await importVSIXFromDialog();
						if (theme) panel.webview.postMessage({ type: 'importedTheme', data: theme });
						break;
					}
					case 'importCss': {
						const theme = await importCSS();
						if (theme) panel.webview.postMessage({ type: 'importedTheme', data: theme });
						break;
					}
					case 'exportJson': {
						await exportJSON(msg.payload);
						break;
					}
					case 'exportVsix': {
						await exportVSIXFromState(msg.payload);
						break;
					}
					case 'exportCss': {
						await exportCSS(msg.payload);
						break;
					}
					default:
						break;
				}
			} catch (e: any) {
				vscode.window.showErrorMessage(`Theme Editor: ${e?.message ?? e}`);
			}
		});
	});

	context.subscriptions.push(disposable);
}

export function deactivate() {}

async function readCurrentCustomizations() {
	const wc = vscode.workspace.getConfiguration();
	const colors = (wc.get<ColorsMap>('workbench.colorCustomizations') ?? {}) as ColorsMap;

	// Note: correct key is editor.semanticTokenColorCustomizations
	const semantics = (wc.get<{ rules?: SemanticsRules }>('editor.semanticTokenColorCustomizations') ?? { rules: {} });
	const semanticsRules = (semantics.rules ?? {}) as SemanticsRules;

	const tokens = (wc.get<TokenConfig>('editor.tokenColorCustomizations') ?? { textMateRules: [] });
	const textMateRules = Array.isArray((tokens as any).textMateRules) ? tokens.textMateRules : [];

	return {
		colors,
		semanticsRules,
		textMateRules
	};
}

async function saveAllCustomizations(payload: { colors: ColorsMap; semanticsRules: SemanticsRules; textMateRules: TokenRule[] }) {
	const wc = vscode.workspace.getConfiguration();

	// Colors
	await wc.update('workbench.colorCustomizations', payload.colors ?? {}, vscode.ConfigurationTarget.Global);

	// Semantics
	const semanticValue = { rules: payload.semanticsRules ?? {} };
	await wc.update('editor.semanticTokenColorCustomizations', semanticValue, vscode.ConfigurationTarget.Global);

	// Tokens
	const tokenValue: TokenConfig = { textMateRules: payload.textMateRules ?? [] };
	await wc.update('editor.tokenColorCustomizations', tokenValue, vscode.ConfigurationTarget.Global);
}

async function importJSON() {
	const uris = await vscode.window.showOpenDialog({
		title: 'Import Theme (JSON)',
		canSelectMany: false,
		filters: { JSON: ['json'] }
	});
	if (!uris || !uris[0]) return;

	const raw = fs.readFileSync(uris[0].fsPath, 'utf8');
	const json = JSON.parse(raw);
	const colors: ColorsMap = json.colors ?? json.workbench?.colors ?? {};
	const semanticsRules: SemanticsRules = json.semanticTokenColors ?? json.semanticsRules ?? {};
	const textMateRules: TokenRule[] = json.tokenColors ?? json.textMateRules ?? json.editor?.tokenColorCustomizations?.textMateRules ?? [];

	// normalize semantics to { rules: {} } format for settings → webview expects plain map; we pass map
	return {
		colors,
		semanticsRules,
		textMateRules
	};
}

async function importVSIXFromDialog() {
	const uris = await vscode.window.showOpenDialog({
		title: 'Import Theme (VSIX)',
		canSelectMany: false,
		filters: { VSIX: ['vsix'] }
	});
	if (!uris || !uris[0]) return;
	const buf = fs.readFileSync(uris[0].fsPath);
	return await importVSIX(buf);
}

async function importCSS() {
	const uris = await vscode.window.showOpenDialog({
		title: 'Import Theme (CSS)',
		canSelectMany: false,
		filters: { CSS: ['css'] }
	});
	if (!uris || !uris[0]) return;
	const txt = fs.readFileSync(uris[0].fsPath, 'utf8');
	return parseCssTheme(txt);
}

async function exportJSON(state: { colors: ColorsMap; semanticsRules: SemanticsRules; textMateRules: TokenRule[]; name?: string }) {
	const uri = await promptSave('Export Theme (JSON)', 'json');
	if (!uri) return;
	const out = {
		name: state.name ?? 'Custom Theme',
		colors: state.colors ?? {},
		semanticTokenColors: state.semanticsRules ?? {},
		tokenColors: state.textMateRules ?? []
	};
	fs.writeFileSync(uri.fsPath, JSON.stringify(out, null, 2), 'utf8');
	vscode.window.showInformationMessage('Exported JSON theme.');
}

async function exportVSIXFromState(state: { colors: ColorsMap; semanticsRules: SemanticsRules; textMateRules: TokenRule[]; name?: string; uiTheme?: 'vs-dark' | 'vs-light' | 'hc-black' }) {
	const uri = await promptSave('Export Theme (VSIX)', 'vsix');
	if (!uri) return;
	const vsix = await exportVSIX({
		name: state.name ?? 'Custom Theme',
		uiTheme: state.uiTheme ?? 'vs-dark',
		colors: state.colors ?? {},
		semanticsRules: state.semanticsRules ?? {},
		textMateRules: state.textMateRules ?? []
	});
	fs.writeFileSync(uri.fsPath, Buffer.from(vsix));
	vscode.window.showInformationMessage('Exported VSIX theme.');
}

async function exportCSS(state: { colors: ColorsMap; semanticsRules: SemanticsRules; textMateRules: TokenRule[]; name?: string }) {
	const uri = await promptSave('Export Theme (CSS)', 'css');
	if (!uri) return;
	const css = buildCssFromState(state);
	fs.writeFileSync(uri.fsPath, css, 'utf8');
	vscode.window.showInformationMessage('Exported CSS theme.');
}

function buildCssFromState(state: { colors: ColorsMap; semanticsRules: SemanticsRules; textMateRules: TokenRule[]; name?: string }) {
	const lines: string[] = [];
	lines.push(':root {');
	lines.push(`  /* ${state.name ?? 'Custom Theme'} */`);
	// Colors
	for (const [k, v] of Object.entries(state.colors ?? {})) {
		lines.push(`  --workbench.${k}: ${v};`);
	}
	// Semantics
	for (const [k, rule] of Object.entries(state.semanticsRules ?? {})) {
		if (rule.foreground) lines.push(`  --semantic.${k}.foreground: ${rule.foreground};`);
		if (rule.fontStyle) lines.push(`  --semantic.${k}.fontStyle: ${rule.fontStyle};`);
	}
	// Tokens (flatten)
	(state.textMateRules ?? []).forEach((r, i) => {
		const idx = String(i).padStart(3, '0');
		const scope = Array.isArray(r.scope) ? r.scope.join(',') : r.scope;
		if (r.name) lines.push(`  --token.${idx}.name: ${cssEscape(r.name)};`);
		if (scope) lines.push(`  --token.${idx}.scope: ${cssEscape(scope)};`);
		if (r.settings.foreground) lines.push(`  --token.${idx}.settings.foreground: ${r.settings.foreground};`);
		if (r.settings.fontStyle) lines.push(`  --token.${idx}.settings.fontStyle: ${r.settings.fontStyle};`);
	});
	lines.push('}');
	lines.push('');
	return lines.join('\n');
}

function parseCssTheme(css: string) {
	// Expects variables as:
	// --workbench.<colorId>: #RRGGBBAA;
	// --semantic.<token>.foreground: #RRGGBBAA;
	// --token.000.scope: string,variable;
	const colors: ColorsMap = {};
	const semanticsRules: SemanticsRules = {};
	const tokenRulesMap = new Map<number, Partial<TokenRule & { settings: any }>>();

	const varRe = /--([a-zA-Z0-9_.-]+)\s*:\s*([^;]+);/g;
	let m: RegExpExecArray | null;
	while ((m = varRe.exec(css))) {
		const key = m[1].trim();
		const val = m[2].trim();

		if (key.startsWith('workbench.')) {
			const colorId = key.slice('workbench.'.length);
			colors[colorId] = normalizeHex(val);
		} else if (key.startsWith('semantic.')) {
			// semantic.<token>.(foreground|fontStyle)
			const rest = key.slice('semantic.'.length);
			const dot = rest.lastIndexOf('.');
			if (dot > 0) {
				const token = rest.slice(0, dot);
				const prop = rest.slice(dot + 1);
				const rule = semanticsRules[token] ?? {};
				if (prop === 'foreground') rule.foreground = normalizeHex(val);
				else if (prop === 'fontStyle') rule.fontStyle = val;
				semanticsRules[token] = rule;
			}
		} else if (key.startsWith('token.')) {
			// token.<idx>.(name|scope|settings.foreground|settings.fontStyle)
			const rest = key.slice('token.'.length);
			const dot = rest.indexOf('.');
			if (dot > 0) {
				const idx = Number(rest.slice(0, dot));
				const prop = rest.slice(dot + 1);
				const tgt = tokenRulesMap.get(idx) ?? { settings: {} };
				if (prop === 'name') (tgt as any).name = cssUnescape(val);
				else if (prop === 'scope') (tgt as any).scope = cssUnescape(val).split(',').map(s => s.trim()).filter(Boolean);
				else if (prop === 'settings.foreground') (tgt.settings as any).foreground = normalizeHex(val);
				else if (prop === 'settings.fontStyle') (tgt.settings as any).fontStyle = val;
				tokenRulesMap.set(idx, tgt);
			}
		}
	}

	const textMateRules: TokenRule[] = Array.from(tokenRulesMap.entries())
		.sort((a, b) => a[0] - b[0])
		.map(([_, rule]) => ({
			name: rule.name,
			scope: (rule.scope as any) ?? '',
			settings: { foreground: rule.settings?.foreground, fontStyle: rule.settings?.fontStyle }
		}));

	return { colors, semanticsRules, textMateRules };
}

function normalizeHex(v: string) {
	let s = v.trim();
	if (s.startsWith('rgba(')) {
		// rgba(r,g,b,a) -> #RRGGBBAA
		const nums = s.replace(/[rgba()]/g, '').split(',').map(x => x.trim());
		if (nums.length === 4) {
			const [r, g, b, a] = nums;
			const rr = clampHex(parseInt(r, 10));
			const gg = clampHex(parseInt(g, 10));
			const bb = clampHex(parseInt(b, 10));
			const aa = clampHex(Math.round(parseFloat(a) * 255));
			return `#${rr}${gg}${bb}${aa}`.toUpperCase();
		}
	}
	if (/^#([0-9a-fA-F]{6})$/.test(s)) return (s + 'FF').toUpperCase();
	if (/^#([0-9a-fA-F]{8})$/.test(s)) return s.toUpperCase();
	return s;
}
function clampHex(n: number) { return Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'); }
function cssEscape(s: string) { return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/\n/g, '\\n'); }
function cssUnescape(s: string) { return s.replace(/\\n/g, '\n').replace(/\\;/g, ';').replace(/\\\\/g, '\\'); }

async function promptSave(title: string, ext: string) {
	const uri = await vscode.window.showSaveDialog({
		title,
		filters: { [ext.toUpperCase()]: [ext] }
	});
	return uri;
}

function getWebviewHtml(context: vscode.ExtensionContext, webview: vscode.Webview) {
	const media = vscode.Uri.file(path.join(context.extensionPath, 'media'));
	const asWeb = (p: string) => webview.asWebviewUri(vscode.Uri.file(path.join(media.fsPath, p)));
	const csp = [
		"default-src 'none';",
		"img-src " + webview.cspSource + " https: data:;",
		"style-src " + webview.cspSource + " 'unsafe-inline';",
		"script-src " + webview.cspSource + ";",
		"font-src " + webview.cspSource + " https: data:;"
	].join(' ');
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link href="${asWeb('styles.css')}" rel="stylesheet" />
<title>IDE Theme Editor</title>
</head>
<body>
<div id="app" class="root">
  <div class="toolbar">
    <div class="left">
      <button id="btnCreate">Create New Theme</button>
      <button id="btnImportJson">Import JSON</button>
      <button id="btnImportVsix">Import VSIX</button>
      <button id="btnImportCss">Import CSS</button>
      <button id="btnEditCurrent">Edit Current</button>
    </div>
    <div class="right">
      <input id="themeName" placeholder="Theme name" />
      <select id="uiTheme">
        <option value="vs-dark">Dark</option>
        <option value="vs-light">Light</option>
        <option value="hc-black">High Contrast</option>
      </select>
      <button id="btnExportJson">Export JSON</button>
      <button id="btnExportVsix">Export VSIX</button>
      <button id="btnExportCss">Export CSS</button>
      <button id="btnSave">Save</button>
    </div>
  </div>
  <div class="panes">
    <div class="left-pane">
      <div class="tabs">
        <button class="tab active" data-tab="colors">Colors</button>
        <button class="tab" data-tab="semantics">Semantics</button>
        <button class="tab" data-tab="tokens">Tokens</button>
      </div>
      <div class="tab-content">
        <div id="tab-colors" class="tab-panel active">
          <input id="colorSearch" class="search" placeholder="Search color id or description..." />
          <div id="colorGroups" class="groups"></div>
        </div>
        <div id="tab-semantics" class="tab-panel">
          <input id="semanticSearch" class="search" placeholder="Search token (e.g., string, variable, class)..." />
          <div id="semanticList"></div>
        </div>
        <div id="tab-tokens" class="tab-panel">
          <div class="token-actions">
            <button id="addToken">Add Token Rule</button>
          </div>
          <div id="tokenList"></div>
        </div>
      </div>
    </div>
    <div class="right-pane">
      <div id="preview" class="preview">
        <div class="preview-header">
          <span>Live Preview</span>
        </div>
        <div class="preview-body">
          <div class="pv-activitybar" data-preview-key="activityBar.background">
            <div class="pv-activitybar-icon" title="activityBar.foreground">A</div>
            <div class="pv-activitybar-icon">B</div>
            <div class="pv-activitybar-icon">C</div>
          </div>
          <div class="pv-editor" data-preview-key="editor.background">
            <div class="pv-editor-tabs" data-preview-key="tab.activeBackground">
              <div class="pv-tab active" title="tab.activeForeground">app.ts</div>
              <div class="pv-tab" title="tab.inactiveForeground">index.html</div>
            </div>
            <div class="pv-editor-gutter" title="editorGutter.background">1<br/>2<br/>3</div>
            <pre class="pv-editor-content">
<span class="cm-keyword">class</span> <span class="cm-class">Person</span> {
  <span class="cm-property">name</span>: <span class="cm-type">string</span> = <span class="cm-string">"Ravin"</span>;
  <span class="cm-method">greet</span>() { <span class="cm-comment">// hello</span> }
}
</pre>
          </div>
          <div class="pv-statusbar" data-preview-key="statusBar.background">
            <span title="statusBar.foreground">Ln 1, Col 1</span>
          </div>
        </div>
      </div>
      <div class="legend">
        Click any input on the left to see where it applies here.
      </div>
    </div>
  </div>
</div>
<script src="${asWeb('main.js')}"></script>
</body>
</html>`;
}

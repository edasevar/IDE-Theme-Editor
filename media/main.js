const vscode = acquireVsCodeApi();

const state = {
  name: 'Custom Theme',
  uiTheme: 'vs-dark',
  colors: {},                // workbench.colorCustomizations
  semanticsRules: {},        // editor.semanticTokenColorCustomizations.rules
  textMateRules: []          // editor.tokenColorCustomizations.textMateRules
};

const dom = {
  tabs: document.querySelectorAll('.tab'),
  panels: {
    colors: document.getElementById('tab-colors'),
    semantics: document.getElementById('tab-semantics'),
    tokens: document.getElementById('tab-tokens')
  },
  groups: document.getElementById('colorGroups'),
  semanticList: document.getElementById('semanticList'),
  tokenList: document.getElementById('tokenList'),
  colorSearch: document.getElementById('colorSearch'),
  semanticSearch: document.getElementById('semanticSearch'),
  themeName: document.getElementById('themeName'),
  uiTheme: document.getElementById('uiTheme'),
  preview: document.getElementById('preview')
};

const SEMANTIC_KEYS = [
  'namespace','class','enum','interface','struct','typeParameter','type',
  'parameter','variable','property','enumMember','decorator','event',
  'function','method','macro','label','comment','string','keyword','number',
  'regexp','operator','boolean','declaration','definition','deprecated','async',
  'modification','documentation','defaultLibrary','static','readonly','abstract'
];

// Tabs
dom.tabs.forEach(btn => {
  btn.addEventListener('click', () => {
    dom.tabs.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

// Toolbar actions
document.getElementById('btnCreate').onclick = () => {
  state.name = 'New Theme';
  state.colors = {};
  state.semanticsRules = {};
  state.textMateRules = [];
  renderAll();
};

document.getElementById('btnImportJson').onclick = () => vscode.postMessage({ type: 'importJson' });
document.getElementById('btnImportVsix').onclick = () => vscode.postMessage({ type: 'importVsix' });
document.getElementById('btnImportCss').onclick = () => vscode.postMessage({ type: 'importCss' });

document.getElementById('btnEditCurrent').onclick = () => {
  // Simply reload from settings (extension will send init again if we ask, but we don't have API for re-init; request save->ready roundtrip)
  vscode.postMessage({ type: 'ready' });
};

document.getElementById('btnSave').onclick = () => {
  vscode.postMessage({ type: 'save', payload: currentPayload() });
};

document.getElementById('btnExportJson').onclick = () => vscode.postMessage({ type: 'exportJson', payload: currentPayload() });
document.getElementById('btnExportVsix').onclick = () => vscode.postMessage({ type: 'exportVsix', payload: currentPayload() });
document.getElementById('btnExportCss').onclick = () => vscode.postMessage({ type: 'exportCss', payload: currentPayload() });

dom.themeName.oninput = (e) => state.name = e.target.value;
dom.uiTheme.onchange = (e) => state.uiTheme = e.target.value;

dom.colorSearch.oninput = () => filterColorGroups();
dom.semanticSearch.oninput = () => renderSemantics(dom.semanticSearch.value.trim().toLowerCase());

window.addEventListener('message', (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    window.__colorGroups = msg.data.colorGroups || [];
    state.colors = msg.data.colors || {};
    state.semanticsRules = msg.data.semanticsRules || {};
    state.textMateRules = msg.data.textMateRules || [];
    renderAll();
  } else if (msg.type === 'importedTheme') {
    if (msg.data.name) state.name = msg.data.name;
    state.colors = msg.data.colors || {};
    state.semanticsRules = msg.data.semanticsRules || {};
    state.textMateRules = msg.data.textMateRules || [];
    renderAll();
  }
});

function currentPayload() {
  return {
    name: state.name,
    uiTheme: state.uiTheme,
    colors: state.colors,
    semanticsRules: state.semanticsRules,
    textMateRules: state.textMateRules
  };
}

function renderAll() {
  dom.themeName.value = state.name || '';
  dom.uiTheme.value = state.uiTheme || 'vs-dark';
  renderColorGroups();
  renderSemantics(dom.semanticSearch.value.trim().toLowerCase());
  renderTokens();
  applyPreviewTheme();
}

function renderColorGroups() {
  const groups = window.__colorGroups || [];
  dom.groups.innerHTML = '';
  groups.forEach(g => {
    const el = document.createElement('div');
    el.className = 'group';
    el.innerHTML = `
      <div class="g-head" role="button" aria-expanded="true">
        <div>${escapeHtml(g.name)}</div>
        <div class="small">${g.items.length} items</div>
      </div>
      <div class="g-body"></div>
    `;
    const body = el.querySelector('.g-body');
    (g.items || []).forEach(item => {
      const key = item.id;
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `
        <div class="id" title="${escapeHtml(key)}">${escapeHtml(key)}</div>
        <div class="picker">
          <span class="pv-swatch" data-key="${escapeHtml(key)}"></span>
          <input type="color" class="rgb" />
          <input type="range" class="alpha" min="0" max="255" value="255" />
        </div>
        <div>
          <input class="hexa" placeholder="#RRGGBBAA" />
        </div>
      `;
      const swatch = row.querySelector('.pv-swatch');
      const rgb = row.querySelector('.rgb');
      const alpha = row.querySelector('.alpha');
      const hexa = row.querySelector('.hexa');

      const initVal = normalizeHex(state.colors[key]);
      const { c6, a } = splitHex(initVal);
      rgb.value = c6;
      alpha.value = String(a);
      hexa.value = toHex8(rgb.value, Number(alpha.value));

      updateSwatch(swatch, hexa.value);
      row.addEventListener('click', () => highlightPreviewForKey(key));

      rgb.addEventListener('input', () => {
        hexa.value = toHex8(rgb.value, Number(alpha.value));
        setColor(key, hexa.value);
        updateSwatch(swatch, hexa.value);
      });
      alpha.addEventListener('input', () => {
        hexa.value = toHex8(rgb.value, Number(alpha.value));
        setColor(key, hexa.value);
        updateSwatch(swatch, hexa.value);
      });
      hexa.addEventListener('input', () => {
        const vv = normalizeHex(hexa.value);
        const parts = splitHex(vv);
        rgb.value = parts.c6;
        alpha.value = String(parts.a);
        setColor(key, vv);
        updateSwatch(swatch, vv);
      });

      body.appendChild(row);
    });

    const head = el.querySelector('.g-head');
    head.addEventListener('click', () => {
      const panel = el.querySelector('.g-body');
      const open = panel.style.display !== 'none';
      panel.style.display = open ? 'none' : 'grid';
      head.setAttribute('aria-expanded', (!open).toString());
    });
    dom.groups.appendChild(el);
  });

  filterColorGroups();
}

function filterColorGroups() {
  const q = (dom.colorSearch.value || '').trim().toLowerCase();
  document.querySelectorAll('.group').forEach(g => {
    const items = Array.from(g.querySelectorAll('.row'));
    let visibleCount = 0;
    items.forEach(r => {
      const keyText = r.querySelector('.id').textContent.toLowerCase();
      const show = keyText.includes(q);
      r.style.display = show ? 'contents' : 'none';
      if (show) visibleCount++;
    });
    g.style.display = visibleCount > 0 ? 'block' : 'none';
  });
}

function renderSemantics(filter = '') {
  const keys = SEMANTIC_KEYS.filter(k => k.toLowerCase().includes(filter));
  dom.semanticList.innerHTML = '';
  keys.forEach(k => {
    const row = document.createElement('div');
    row.className = 'row token-rule';
    const val = state.semanticsRules[k] || {};
    const hex = normalizeHex(val.foreground);
    const { c6, a } = splitHex(hex);

    row.innerHTML = `
      <div class="token-grid">
        <div><b>${escapeHtml(k)}</b></div>
        <div class="picker">
          <span class="pv-swatch" data-key="${escapeHtml(k)}"></span>
          <input type="color" class="rgb" />
          <input type="range" class="alpha" min="0" max="255" value="255" />
        </div>
        <input class="hexa" placeholder="#RRGGBBAA" />
        <input class="fontStyle" placeholder="fontStyle (italic bold underline)" />
      </div>
    `;
    const sw = row.querySelector('.pv-swatch');
    const rgb = row.querySelector('.rgb');
    const alpha = row.querySelector('.alpha');
    const hexa = row.querySelector('.hexa');
    const fontStyle = row.querySelector('.fontStyle');

    rgb.value = c6;
    alpha.value = String(a);
    hexa.value = toHex8(rgb.value, Number(alpha.value));
    fontStyle.value = val.fontStyle || '';

    updateSwatch(sw, hexa.value);
    row.addEventListener('click', () => highlightPreviewForKey('semantic:' + k));

    const setRule = () => {
      state.semanticsRules[k] = {
        foreground: hexa.value,
        fontStyle: fontStyle.value.trim() || undefined
      };
      applyPreviewTheme();
    };

    rgb.addEventListener('input', () => { hexa.value = toHex8(rgb.value, Number(alpha.value)); updateSwatch(sw, hexa.value); setRule(); });
    alpha.addEventListener('input', () => { hexa.value = toHex8(rgb.value, Number(alpha.value)); updateSwatch(sw, hexa.value); setRule(); });
    hexa.addEventListener('input', () => {
      const vv = normalizeHex(hexa.value);
      const parts = splitHex(vv);
      rgb.value = parts.c6; alpha.value = String(parts.a);
      updateSwatch(sw, vv); setRule();
    });
    fontStyle.addEventListener('input', setRule);

    dom.semanticList.appendChild(row);
  });
}

function renderTokens() {
  dom.tokenList.innerHTML = '';
  state.textMateRules.forEach((r, i) => {
    dom.tokenList.appendChild(tokenRuleRow(r, i));
  });
  document.getElementById('addToken').onclick = () => {
    state.textMateRules.push({ name: 'Custom', scope: '', settings: {} });
    renderTokens();
  };
}

function tokenRuleRow(rule, index) {
  const row = document.createElement('div');
  row.className = 'token-rule';
  const hex = normalizeHex(rule.settings.foreground);
  const { c6, a } = splitHex(hex);

  row.innerHTML = `
    <div class="token-grid">
      <input class="name" placeholder="name" value="${escapeAttr(rule.name || '')}" />
      <input class="scope" placeholder="scope (e.g. string,variable)" value="${escapeAttr(Array.isArray(rule.scope) ? rule.scope.join(',') : (rule.scope || ''))}" />
      <div class="picker">
        <span class="pv-swatch"></span>
        <input type="color" class="rgb" />
        <input type="range" class="alpha" min="0" max="255" value="255" />
      </div>
      <button class="remove">Remove</button>
    </div>
    <div style="margin-top:6px;">
      <input class="hexa" placeholder="#RRGGBBAA" value="${escapeAttr(toHex8(c6, a))}" />
      <input class="fontStyle" placeholder="fontStyle (italic bold underline)" value="${escapeAttr(rule.settings.fontStyle || '')}" />
    </div>
  `;

  const name = row.querySelector('.name');
  const scope = row.querySelector('.scope');
  const sw = row.querySelector('.pv-swatch');
  const rgb = row.querySelector('.rgb');
  const alpha = row.querySelector('.alpha');
  const hexa = row.querySelector('.hexa');
  const fs = row.querySelector('.fontStyle');
  const remove = row.querySelector('.remove');

  rgb.value = c6; alpha.value = String(a);
  updateSwatch(sw, hexa.value);

  const commit = () => {
    rule.name = name.value || undefined;
    rule.scope = (scope.value || '').split(',').map(s => s.trim()).filter(Boolean);
    rule.settings.foreground = normalizeHex(hexa.value);
    rule.settings.fontStyle = (fs.value || '').trim() || undefined;
    applyPreviewTheme();
  };

  name.oninput = commit;
  scope.oninput = commit;
  fs.oninput = commit;
  rgb.oninput = () => { hexa.value = toHex8(rgb.value, Number(alpha.value)); updateSwatch(sw, hexa.value); commit(); };
  alpha.oninput = () => { hexa.value = toHex8(rgb.value, Number(alpha.value)); updateSwatch(sw, hexa.value); commit(); };
  hexa.oninput = () => {
    const vv = normalizeHex(hexa.value);
    const p = splitHex(vv);
    rgb.value = p.c6; alpha.value = String(p.a);
    updateSwatch(sw, vv); commit();
  };
  remove.onclick = () => {
    state.textMateRules.splice(index, 1);
    renderTokens();
  };

  return row;
}

// Colors helpers
function toHex8(rgb6, alpha0to255) {
  const v = (rgb6 || '').toUpperCase();
  const r = /^#([0-9A-F]{6})$/.test(v) ? v : '#000000';
  const a = clamp(parseInt(alpha0to255, 10), 0, 255);
  return r + a.toString(16).padStart(2, '0').toUpperCase();
}
function normalizeHex(v) {
  if (!v) return '#00000000';
  const s = String(v).trim();
  if (/^#([0-9a-fA-F]{6})$/.test(s)) return s.toUpperCase() + 'FF';
  if (/^#([0-9a-fA-F]{8})$/.test(s)) return s.toUpperCase();
  return '#00000000';
}
function splitHex(h8) {
  const h = normalizeHex(h8);
  const c6 = h.slice(0, 7);
  const a = parseInt(h.slice(7, 9), 16);
  return { c6, a };
}
function updateSwatch(el, hex8) {
  el.style.background = hex8ToRgba(hex8);
}
function hex8ToRgba(h) {
  const { r, g, b, a } = parseHex8(h);
  return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
}
function parseHex8(h) {
  const n = normalizeHex(h).slice(1);
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
    a: parseInt(n.slice(6, 8), 16)
  };
}
function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

// Live preview styling based on a subset of keys
function applyPreviewTheme() {
  const c = state.colors;
  // Activity Bar
  setPreviewColor('.pv-activitybar', bg(c['activityBar.background']));
  // Editor
  setPreviewColor('.pv-editor-content', bg(c['editor.background']));
  setPreviewColor('.pv-editor-gutter', bg(c['editorGutter.background']));
  setPreviewColor('.pv-editor-tabs', bg(c['editorGroupHeader.tabsBackground']));
  setPreviewColor('.pv-tab.active', bg(c['tab.activeBackground']), fg(c['tab.activeForeground']));
  setPreviewColor('.pv-tab', bg(c['tab.inactiveBackground']), fg(c['tab.inactiveForeground']));
  // Status Bar
  setPreviewColor('.pv-statusbar', bg(c['statusBar.background']), fg(c['statusBar.foreground']));

  // Semantics tint (very rough preview via code sample)
  const s = state.semanticsRules || {};
  tint('.cm-keyword', s['keyword']);
  tint('.cm-class', s['class']);
  tint('.cm-property', s['property']);
  tint('.cm-type', s['type']);
  tint('.cm-string', s['string']);
  tint('.cm-method', s['method']);
  tint('.cm-comment', s['comment']);
}

function bg(hex) { return hex ? { backgroundColor: hex8ToRgba(hex) } : {}; }
function fg(hex) { return hex ? { color: hex8ToRgba(hex) } : {}; }
function setPreviewColor(sel, ...rules) {
  const el = document.querySelector(sel);
  if (!el) return;
  for (const r of rules) Object.assign(el.style, r || {});
}
function tint(sel, rule) {
  if (!rule) return;
  const el = document.querySelector(sel);
  if (!el) return;
  if (rule.foreground) el.style.color = hex8ToRgba(rule.foreground);
  if (rule.fontStyle) el.style.fontStyle = rule.fontStyle.includes('italic') ? 'italic' : '';
}

// Focus/highlight linkage
function highlightPreviewForKey(key) {
  document.querySelectorAll('[data-preview-key]').forEach(n => n.classList.remove('highlight'));
  const target = document.querySelector(`[data-preview-key="${cssSelEscape(key)}"]`);
  if (target) target.classList.add('highlight');
}

function cssSelEscape(s) { return s.replace(/"/g, '\\"'); }
function escapeHtml(s) { return (s || '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m])); }
function escapeAttr(s) { return escapeHtml(s); }
function setColor(key, hex8) {
  state.colors[key] = normalizeHex(hex8);
  applyPreviewTheme();
}

// init
vscode.postMessage({ type: 'ready' });

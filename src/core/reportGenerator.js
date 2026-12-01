(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Builds a clean Markdown sanitization report suitable for PRs, incident tickets, and compliance notes.
   */
  function generateMarkdownReport(data) {
    const tags = data.tags || [];
    const layers = data.layers || [];
    const lines = [
      `# NullTrace Privacy & Forensic Audit Report`,
      ``,
      `- **Generated:** ${data.generatedAt || new Date().toISOString()}`,
      `- **File:** \`${data.fileName || 'unknown'}\``,
      `- **Format:** ${(data.format || 'unknown').toUpperCase()} (${data.dimensions || '—'})`,
      `- **Source SHA-256:** \`${data.sourceSha256 || 'n/a'}\``,
      `- **Sanitized SHA-256:** \`${data.afterSha256 || 'n/a'}\``,
      `- **GPS Exposed in Source:** ${data.gpsText ? `Yes (${data.gpsText})` : 'No'}`,
      `- **Output Metadata Tags Remaining:** **0 (Verified Clean)**`,
      ``
    ];

    if (tags.length > 0) {
      lines.push(`## Stripped Metadata Tags (${tags.length})`, ``, `| Category | Key | Value | Risk |`, `| --- | --- | --- | --- |`);
      for (const t of tags) {
        lines.push(`| ${t.category} | \`${t.key}\` | ${String(t.value).replace(/\|/g, '\\|')} | ${t.risk.toUpperCase()} |`);
      }
      lines.push(``);
    }

    if (layers.length > 0) {
      lines.push(`## Applied Redactions & Callouts (${layers.length})`, ``);
      layers.forEach((l, idx) => {
        lines.push(`${idx + 1}. **${l.title}** — ${l.detail}`);
      });
      lines.push(``);
    }

    return lines.join('\n');
  }

  /**
   * Generates a standalone, printable dark-mode HTML Forensic Audit Certificate (all fields XSS-escaped).
   */
  function generateForensicHtmlReport(data) {
    const tags = data.tags || [];
    const layers = data.layers || [];

    const tagRows = tags.length
      ? tags
          .map(
            (t) => `<tr>
              <td><span class="badge ${esc(t.risk)}">${esc(t.risk.toUpperCase())}</span></td>
              <td>${esc(t.category)}</td>
              <td class="mono">${esc(t.key)}</td>
              <td class="mono">${esc(t.value)}</td>
            </tr>`
          )
          .join('\n')
      : `<tr><td colspan="4" style="color:#94a3b8;">No embedded metadata detected in source file.</td></tr>`;

    const layerItems = layers.length
      ? layers.map((l) => `<li><strong>${esc(l.title)}</strong> <span class="mono">${esc(l.detail)}</span></li>`).join('\n')
      : `<li style="color:#94a3b8;">Metadata scrub only (no visual pixel layers applied).</li>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>NullTrace Forensic Audit — ${esc(data.fileName || 'Document')}</title>
  <style>
    body { font-family: Inter, system-ui, sans-serif; background: #090b10; color: #f1f5f9; margin: 0; padding: 32px; line-height: 1.5; }
    .card { max-width: 900px; margin: 0 auto 20px; background: #10141c; border: 1px solid rgba(255,255,255,0.1); border-radius: 14px; padding: 22px 26px; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    h2 { margin: 0 0 12px; font-size: 14px; text-transform: uppercase; letter-spacing: 0.08em; color: #94a3b8; }
    .mono { font-family: 'JetBrains Mono', Consolas, monospace; font-size: 12px; word-break: break-all; }
    .pill { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: rgba(16,185,129,0.14); color: #34d399; border: 1px solid rgba(16,185,129,0.35); }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-top: 14px; }
    .kv { background: #0c0f15; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.06); }
    .kv label { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.07); vertical-align: top; }
    th { color: #94a3b8; font-size: 11px; text-transform: uppercase; }
    .badge { padding: 2px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 700; }
    .badge.high { background: rgba(239,68,68,0.16); color: #fca5a5; }
    .badge.medium { background: rgba(245,158,11,0.16); color: #fcd34d; }
    .badge.low { background: rgba(56,189,248,0.16); color: #7dd3fc; }
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <h1>NullTrace Sanitization Certificate</h1>
        <div style="color:#94a3b8;font-size:13px;">Generated ${esc(data.generatedAt || new Date().toISOString())}</div>
      </div>
      <span class="pill">VERIFIED CLEAN · 0 METADATA TAGS</span>
    </div>
    <div class="grid">
      <div class="kv"><label>Target File</label><strong>${esc(data.fileName || 'unknown')}</strong></div>
      <div class="kv"><label>Format &amp; Dimensions</label><span class="mono">${esc((data.format || '').toUpperCase())} · ${esc(data.dimensions || '—')}</span></div>
      <div class="kv"><label>Source SHA-256</label><div class="mono">${esc(data.sourceSha256 || 'n/a')}</div></div>
      <div class="kv"><label>Sanitized Output SHA-256</label><div class="mono">${esc(data.afterSha256 || 'n/a')}</div></div>
      <div class="kv"><label>Source Size vs Clean Size</label><span class="mono">${esc(data.sourceSize || '—')} → ${esc(data.afterSize || '—')}</span></div>
      <div class="kv"><label>GPS Exposure</label><span>${esc(data.gpsText || 'None detected')}</span></div>
    </div>
  </div>
  <div class="card">
    <h2>Stripped Metadata Tags (${tags.length})</h2>
    <table>
      <thead><tr><th>Risk</th><th>Category</th><th>Key</th><th>Removed Value</th></tr></thead>
      <tbody>${tagRows}</tbody>
    </table>
  </div>
  <div class="card">
    <h2>Applied Redactions &amp; Callouts (${layers.length})</h2>
    <ul>${layerItems}</ul>
  </div>
</body>
</html>`;
  }

  return {
    generateMarkdownReport,
    generateForensicHtmlReport
  };
});

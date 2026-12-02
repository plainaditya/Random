(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ZERO_WIDTH_CODEPOINTS = new Map([
    [0x200b, 'Zero-Width Space (U+200B)'],
    [0x200c, 'Zero-Width Non-Joiner (U+200C)'],
    [0x200d, 'Zero-Width Joiner (U+200D)'],
    [0x2060, 'Word Joiner (U+2060)'],
    [0xfeff, 'Zero-Width No-Break Space / BOM (U+FEFF)'],
    [0x034f, 'Combining Grapheme Joiner (U+034F)']
  ]);

  const BIDI_CODEPOINTS = new Map([
    [0x202a, 'LRE Embedding (U+202A)'],
    [0x202b, 'RLE Embedding (U+202B)'],
    [0x202c, 'PDF Pop Formatting (U+202C)'],
    [0x202d, 'LRO Override (U+202D)'],
    [0x202e, 'RLO Trojan-Source Override (U+202E)'],
    [0x2066, 'LRI Isolate (U+2066)'],
    [0x2067, 'RLI Isolate (U+2067)'],
    [0x2068, 'FSI Isolate (U+2068)'],
    [0x2069, 'PDI Pop Isolate (U+2069)']
  ]);

  const CONFUSABLE_MAP = new Map([
    ['\u0430', 'a'], ['\u0410', 'A'],
    ['\u0435', 'e'], ['\u0415', 'E'],
    ['\u043e', 'o'], ['\u041e', 'O'],
    ['\u0440', 'p'], ['\u0420', 'P'],
    ['\u0441', 'c'], ['\u0421', 'C'],
    ['\u0443', 'y'], ['\u0445', 'x'], ['\u0425', 'X'],
    ['\u0456', 'i'], ['\u0406', 'I'],
    ['\u0455', 's'], ['\u0405', 'S']
  ]);

  function isValidLuhn(digitsOnly) {
    if (!digitsOnly || digitsOnly.length < 13 || digitsOnly.length > 19) return false;
    if (/^(\d)\1+$/.test(digitsOnly)) return false;
    let sum = 0;
    let alt = false;
    for (let i = digitsOnly.length - 1; i >= 0; i--) {
      let n = digitsOnly.charCodeAt(i) - 48;
      if (alt) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  function fnv1aHex(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (c + i * 31) & 0xffff;
      h2 = Math.imul(h2, 0x01000193);
    }
    return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 10);
  }

  function decodeJwtPayloadSummary(token) {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return '';
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? b64 : b64 + '='.repeat(4 - (b64.length % 4));
      let jsonText = '';
      if (typeof atob === 'function') {
        jsonText = atob(pad);
      } else {
        jsonText = Buffer.from(pad, 'base64').toString('utf8');
      }
      const parsed = JSON.parse(jsonText);
      const keys = Object.keys(parsed || {}).slice(0, 5);
      return keys.length ? `claims: ${keys.join(', ')}` : 'valid JWT';
    } catch {
      return '';
    }
  }

  const DETECTOR_RULES = [
    {
      id: 'private_key',
      label: 'Private Key Block',
      category: 'Credentials',
      tokenPrefix: 'PRIVATE_KEY',
      severity: 'critical',
      regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]{10,4000}?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g
    },
    {
      id: 'aws_access_key',
      label: 'AWS Access Key ID',
      category: 'API Keys',
      tokenPrefix: 'AWS_KEY',
      severity: 'critical',
      regex: /\b(?:AKIA|ASIA|AROA|AIDA)[0-9A-Z]{16}\b/g
    },
    {
      id: 'aws_secret',
      label: 'AWS Secret Access Key',
      category: 'Credentials',
      tokenPrefix: 'AWS_SECRET',
      severity: 'critical',
      regex: /(?:aws_secret_access_key|AWS_SECRET_ACCESS_KEY)\s*[:=]\s*["']?([A-Za-z0-9/+=]{32,48})["']?/g,
      group: 1
    },
    {
      id: 'github_token',
      label: 'GitHub PAT / Token',
      category: 'API Keys',
      tokenPrefix: 'GITHUB_TOKEN',
      severity: 'critical',
      regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{22,255})\b/g
    },
    {
      id: 'anthropic_key',
      label: 'Anthropic API Key',
      category: 'API Keys',
      tokenPrefix: 'ANTHROPIC_KEY',
      severity: 'critical',
      regex: /\bsk-ant-(?:api\d+-)?[A-Za-z0-9_-]{20,}\b/g
    },
    {
      id: 'openai_key',
      label: 'OpenAI API Key',
      category: 'API Keys',
      tokenPrefix: 'OPENAI_KEY',
      severity: 'critical',
      regex: /\bsk-(?:proj-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{32,})\b/g
    },
    {
      id: 'google_api_key',
      label: 'Google / GCP API Key',
      category: 'API Keys',
      tokenPrefix: 'GCP_KEY',
      severity: 'high',
      regex: /\bAIza[0-9A-Za-z_-]{35}\b/g
    },
    {
      id: 'stripe_key',
      label: 'Stripe Secret / Restricted Key',
      category: 'API Keys',
      tokenPrefix: 'STRIPE_KEY',
      severity: 'critical',
      regex: /\b[rs]k_(?:live|test)_[0-9a-zA-Z]{16,}\b/g
    },
    {
      id: 'slack_token',
      label: 'Slack Bot/User Token',
      category: 'API Keys',
      tokenPrefix: 'SLACK_TOKEN',
      severity: 'critical',
      regex: /\bxox[baprs]-[0-9A-Za-z-]{12,}\b/g
    },
    {
      id: 'webhook_url',
      label: 'Slack / Discord Webhook URL',
      category: 'Credentials',
      tokenPrefix: 'WEBHOOK',
      severity: 'high',
      regex: /https:\/\/(?:hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+|discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+)/g
    },
    {
      id: 'db_uri',
      label: 'Database URI w/ Password',
      category: 'Credentials',
      tokenPrefix: 'DB_URI',
      severity: 'critical',
      regex: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:"'@]+:[^\s"@]+@[^\s"'<>]+/gi
    },
    {
      id: 'auth_header',
      label: 'Bearer / Basic Auth Secret',
      category: 'Credentials',
      tokenPrefix: 'AUTH_SECRET',
      severity: 'high',
      regex: /(?:Authorization|authorization)\s*[:=]\s*["']?(?:Bearer|Basic)\s+([A-Za-z0-9._+/=-]{16,})["']?/g,
      group: 1
    },
    {
      id: 'jwt_token',
      label: 'JSON Web Token (JWT)',
      category: 'Tokens',
      tokenPrefix: 'JWT',
      severity: 'high',
      regex: /\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{8,}\b/g,
      describe: decodeJwtPayloadSummary
    },
    {
      id: 'generic_secret_kv',
      label: 'Secret / Password Assignment',
      category: 'Credentials',
      tokenPrefix: 'SECRET',
      severity: 'high',
      regex: /\b(?:api_key|apikey|secret_key|client_secret|db_password|password|private_token|access_token)\s*[:=]\s*["']?([^\s"';]{8,128})["']?/gi,
      group: 1
    },
    {
      id: 'credit_card',
      label: 'Payment Card (Luhn Verified)',
      category: 'Financial PII',
      tokenPrefix: 'CARD',
      severity: 'critical',
      regex: /\b(?:\d[ -]*?){13,19}\b/g,
      validate: (raw) => {
        const digits = raw.replace(/\D/g, '');
        return isValidLuhn(digits);
      }
    },
    {
      id: 'ssn',
      label: 'US Social Security Number',
      category: 'Identity PII',
      tokenPrefix: 'SSN',
      severity: 'critical',
      regex: /\b(?!000|666|9\d{2})\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g
    },
    {
      id: 'email',
      label: 'Email Address',
      category: 'Identity PII',
      tokenPrefix: 'EMAIL',
      severity: 'high',
      regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
    },
    {
      id: 'ipv4',
      label: 'IPv4 Address',
      category: 'Network Telemetry',
      tokenPrefix: 'IP',
      severity: 'medium',
      regex: /\b(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b/g,
      validate: (raw) => raw !== '0.0.0.0' && raw !== '127.0.0.1'
    },
    {
      id: 'mac_addr',
      label: 'Hardware MAC Address',
      category: 'Network Telemetry',
      tokenPrefix: 'MAC',
      severity: 'medium',
      regex: /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g
    },
    {
      id: 'phone',
      label: 'Phone Number',
      category: 'Identity PII',
      tokenPrefix: 'PHONE',
      severity: 'medium',
      regex: /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
      validate: (raw) => {
        const d = raw.replace(/\D/g, '');
        return d.length >= 10 && d.length <= 15;
      }
    },
    {
      id: 'workstation_path',
      label: 'Workstation Home Path',
      category: 'System Paths',
      tokenPrefix: 'PATH',
      severity: 'medium',
      regex: /(?:[A-Za-z]:\\Users\\[^\s"'\\/:*?<>|]+(?:\\[^\s"'<>]+)*|\/Users\/[^\s"'/]+(?:\/[^\s"'<>]+)*|\/home\/[^\s"'/]+(?:\/[^\s"'<>]+)*)/g
    }
  ];

  const SEVERITY_RANK = { critical: 3, high: 2, medium: 1, low: 0 };

  /**
   * Detects invisible zero-width steganographic characters, Unicode Tags, BiDi overrides, and Cyrillic homoglyphs.
   */
  function scanUnicodeThreats(text) {
    const str = String(text || '');
    const threats = [];
    let i = 0;
    while (i < str.length) {
      const cp = str.codePointAt(i);
      const charLen = cp > 0xffff ? 2 : 1;

      if (ZERO_WIDTH_CODEPOINTS.has(cp) && !(i === 0 && cp === 0xfeff)) {
        threats.push({
          index: i,
          length: charLen,
          codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
          category: 'Zero-Width Watermark',
          name: ZERO_WIDTH_CODEPOINTS.get(cp),
          severity: 'high'
        });
      } else if (BIDI_CODEPOINTS.has(cp)) {
        threats.push({
          index: i,
          length: charLen,
          codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
          category: 'BiDi Trojan-Source',
          name: BIDI_CODEPOINTS.get(cp),
          severity: 'critical'
        });
      } else if (cp >= 0xe0000 && cp <= 0xe007f) {
        threats.push({
          index: i,
          length: charLen,
          codePoint: `U+${cp.toString(16).toUpperCase()}`,
          category: 'Unicode Tag Watermark',
          name: `Invisible Tag Char (${String.fromCodePoint(cp - 0xe0000)})`,
          severity: 'high'
        });
      } else {
        const ch = str.slice(i, i + charLen);
        if (CONFUSABLE_MAP.has(ch)) {
          const prev = i > 0 ? str[i - 1] : '';
          const next = i + 1 < str.length ? str[i + 1] : '';
          if (/[A-Za-z0-9]/.test(prev) || /[A-Za-z0-9]/.test(next)) {
            threats.push({
              index: i,
              length: charLen,
              codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
              category: 'Homoglyph Spoof',
              name: `Cyrillic '${ch}' mixed with Latin (looks like '${CONFUSABLE_MAP.get(ch)}')`,
              severity: 'high'
            });
          }
        }
      }
      i += charLen;
    }
    return threats;
  }

  function stripUnicodeThreats(text, options = {}) {
    const normalizeHomoglyphs = options.normalizeHomoglyphs !== false;
    const str = String(text || '');
    const out = [];
    let removedCount = 0;

    let i = 0;
    while (i < str.length) {
      const cp = str.codePointAt(i);
      const charLen = cp > 0xffff ? 2 : 1;
      const isZw = ZERO_WIDTH_CODEPOINTS.has(cp) && !(i === 0 && cp === 0xfeff);
      const isBidi = BIDI_CODEPOINTS.has(cp);
      const isTag = cp >= 0xe0000 && cp <= 0xe007f;

      if (isZw || isBidi || isTag) {
        removedCount += 1;
        i += charLen;
        continue;
      }

      const ch = str.slice(i, i + charLen);
      if (normalizeHomoglyphs && CONFUSABLE_MAP.has(ch)) {
        const prev = i > 0 ? str[i - 1] : '';
        const next = i + 1 < str.length ? str[i + 1] : '';
        if (/[A-Za-z0-9]/.test(prev) || /[A-Za-z0-9]/.test(next)) {
          out.push(CONFUSABLE_MAP.get(ch));
          removedCount += 1;
          i += charLen;
          continue;
        }
      }

      out.push(ch);
      i += charLen;
    }

    return { text: out.join(''), removedCount };
  }

  function buildLineStartTable(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) starts.push(i + 1);
    }
    return starts;
  }

  function offsetToLineCol(starts, offset) {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= offset) lo = mid + 1;
      else hi = mid - 1;
    }
    return { line: hi + 1, column: offset - starts[hi] + 1 };
  }

  /**
   * Scans raw text, logs, .env files, JSON, CSV, or source code for exposed secrets, credentials, PII & invisible Unicode.
   */
  function scanSecretsAndPii(inputText) {
    const text = String(inputText || '');
    const candidates = [];

    for (const rule of DETECTOR_RULES) {
      rule.regex.lastIndex = 0;
      let m;
      while ((m = rule.regex.exec(text)) !== null) {
        const val = rule.group ? m[rule.group] : m[0];
        if (!val) continue;
        const start = rule.group ? m.index + m[0].indexOf(val) : m.index;
        const end = start + val.length;
        if (rule.validate && !rule.validate(val)) continue;
        candidates.push({
          ruleId: rule.id,
          label: rule.label,
          category: rule.category,
          tokenPrefix: rule.tokenPrefix,
          severity: rule.severity,
          start,
          end,
          value: val,
          detail: rule.describe ? rule.describe(val) : ''
        });
      }
    }

    // Resolve overlaps preferring higher severity, then earlier start, then longer match
    candidates.sort((a, b) => {
      const sd = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (sd !== 0) return sd;
      if (a.start !== b.start) return a.start - b.start;
      return b.end - b.start - (a.end - a.start);
    });

    const selected = [];
    for (const c of candidates) {
      const overlaps = selected.some((s) => !(c.end <= s.start || c.start >= s.end));
      if (!overlaps) selected.push(c);
    }

    selected.sort((a, b) => a.start - b.start);

    const lineStarts = buildLineStartTable(text);
    const findings = selected.map((item, idx) => {
      const pos = offsetToLineCol(lineStarts, item.start);
      return {
        id: idx + 1,
        ...item,
        line: pos.line,
        column: pos.column
      };
    });

    const unicodeThreats = scanUnicodeThreats(text);
    const categoryCounts = {};
    for (const f of findings) {
      categoryCounts[f.category] = (categoryCounts[f.category] || 0) + 1;
    }

    return {
      findings,
      unicodeThreats,
      categoryCounts,
      totalIssues: findings.length + unicodeThreats.length
    };
  }

  function maskSingleValue(ruleId, val) {
    if (ruleId === 'email') {
      const at = val.indexOf('@');
      if (at > 1) {
        const user = val.slice(0, at);
        const dom = val.slice(at + 1);
        const dot = dom.lastIndexOf('.');
        const tld = dot >= 0 ? dom.slice(dot) : '';
        return `${user[0]}${'•'.repeat(Math.min(6, Math.max(2, user.length - 1)))}@${dom[0] || ''}•••${tld}`;
      }
    }
    if (ruleId === 'credit_card') {
      const clean = val.replace(/\D/g, '');
      return `•••• •••• •••• ${clean.slice(-4)}`;
    }
    if (ruleId === 'ssn') return `•••-••-${val.slice(-4)}`;
    if (ruleId === 'ipv4') {
      const parts = val.split('.');
      return `${parts[0]}.${parts[1]}.•••.•••`;
    }
    if (ruleId === 'private_key') return '[REDACTED_PRIVATE_KEY_BLOCK]';
    if (val.length <= 8) return '••••••••';
    const keepStart = val.length >= 16 ? 4 : 2;
    const keepEnd = val.length >= 16 ? 4 : 2;
    return `${val.slice(0, keepStart)}••••${val.slice(-keepEnd)}`;
  }

  /**
   * Sanitizes sensitive values and invisible Unicode watermarks cleanly using chosen strategy.
   * @param {string} inputText
   * @param {{ strategy?: 'mask'|'pseudonym'|'label'|'hash', excludedIds?: number[], disabledCategories?: string[], stripUnicode?: boolean }} [options]
   */
  function sanitizeSecretsAndPii(inputText, options = {}) {
    const text = String(inputText || '');
    const strategy = options.strategy || 'pseudonym';
    const excluded = new Set(options.excludedIds || []);
    const disabledCats = new Set(options.disabledCategories || []);
    const stripUni = options.stripUnicode !== false;

    const scan = scanSecretsAndPii(text);
    const activeFindings = scan.findings.filter(
      (f) => !excluded.has(f.id) && !disabledCats.has(f.category)
    );

    const valueToToken = new Map();
    const counters = new Map();
    const pseudonymMap = {};

    function getReplacement(f) {
      if (strategy === 'mask') return maskSingleValue(f.ruleId, f.value);
      if (strategy === 'label') return `[REDACTED_${f.tokenPrefix}]`;
      if (strategy === 'hash') return `TOK_${fnv1aHex(f.ruleId + ':' + f.value)}`;

      // Deterministic pseudonym strategy preserving structural links across log lines
      const cacheKey = `${f.tokenPrefix}::${f.value}`;
      if (valueToToken.has(cacheKey)) return valueToToken.get(cacheKey);
      const nextNum = (counters.get(f.tokenPrefix) || 0) + 1;
      counters.set(f.tokenPrefix, nextNum);
      const token = `<${f.tokenPrefix}_${String(nextNum).padStart(2, '0')}>`;
      valueToToken.set(cacheKey, token);
      pseudonymMap[token] = f.value;
      return token;
    }

    let cursor = 0;
    const chunks = [];
    const replacements = [];

    for (const f of activeFindings) {
      if (f.start > cursor) chunks.push(text.slice(cursor, f.start));
      const rep = getReplacement(f);
      chunks.push(rep);
      replacements.push({ id: f.id, label: f.label, originalLength: f.value.length, replacement: rep });
      cursor = f.end;
    }
    if (cursor < text.length) chunks.push(text.slice(cursor));

    let sanitizedText = chunks.join('');
    let unicodeStripped = 0;
    if (stripUni) {
      const uniRes = stripUnicodeThreats(sanitizedText);
      sanitizedText = uniRes.text;
      unicodeStripped = uniRes.removedCount;
    }

    return {
      sanitizedText,
      replacements,
      redactedCount: replacements.length,
      unicodeStripped,
      pseudonymMap,
      scanBefore: scan
    };
  }

  /**
   * RFC-4180 CSV parser supporting quoted commas, doubled quotes, and auto-detected delimiters.
   */
  function parseCsvTable(csvText) {
    const raw = String(csvText || '').replace(/^\uFEFF/, '');
    if (!raw.trim()) return { delimiter: ',', headers: [], rows: [] };

    const firstLine = raw.split(/\r?\n/)[0] || '';
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const tabCount = (firstLine.match(/\t/g) || []).length;
    const delimiter = tabCount > commaCount && tabCount >= semiCount
      ? '\t'
      : semiCount > commaCount
      ? ';'
      : ',';

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inQuotes) {
        if (ch === '"') {
          if (raw[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (raw[i + 1] === '\n') i += 1;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    const nonEmpty = rows.filter((r) => !(r.length === 1 && r[0] === ''));
    if (nonEmpty.length === 0) return { delimiter, headers: [], rows: [] };
    return {
      delimiter,
      headers: nonEmpty[0],
      rows: nonEmpty.slice(1)
    };
  }

  function serializeCsvTable(headers, rows, delimiter = ',') {
    function escCell(val) {
      const s = String(val ?? '');
      if (s.includes(delimiter) || s.includes('"') || s.includes('\n') || s.includes('\r')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    }
    return [headers.map(escCell).join(delimiter), ...rows.map((r) => r.map(escCell).join(delimiter))].join('\n') + '\n';
  }

  const SENSITIVE_COL_RE = /(email|mail|phone|mobile|tel|ssn|tax|national|passport|card|cvv|iban|account|salary|income|password|secret|token|api[_-]?key|ip|mac|address|street|zip|postal|birth|dob|lat|lon|gps|user|name)/i;

  function inspectCsvDataset(csvText) {
    const parsed = parseCsvTable(csvText);
    const columns = parsed.headers.map((header, colIdx) => {
      const byName = SENSITIVE_COL_RE.test(header);
      let piiHits = 0;
      const sampleRows = parsed.rows.slice(0, 60);
      for (const r of sampleRows) {
        const cell = r[colIdx] || '';
        if (cell && scanSecretsAndPii(cell).findings.length > 0) {
          piiHits += 1;
        }
      }
      return {
        index: colIdx,
        name: header,
        risk: byName || piiHits > 0 ? 'high' : 'clean',
        recommendedAction: byName || piiHits > 0 ? 'mask' : 'keep',
        piiSampleHits: piiHits
      };
    });

    return {
      delimiter: parsed.delimiter,
      headers: parsed.headers,
      rowCount: parsed.rows.length,
      columns
    };
  }

  /**
   * Sanitizes a CSV string column-by-column: 'keep' | 'mask' | 'pseudonym' | 'hash' | 'drop'.
   */
  function sanitizeCsvDataset(csvText, columnActions = {}) {
    const parsed = parseCsvTable(csvText);
    if (parsed.headers.length === 0) return { csv: '', rowsProcessed: 0, cellsRedacted: 0 };

    const keptIndices = [];
    const nextHeaders = [];
    parsed.headers.forEach((h, i) => {
      const act = columnActions[h] || columnActions[i] || 'keep';
      if (act !== 'drop') {
        keptIndices.push({ index: i, header: h, action: act });
        nextHeaders.push(h);
      }
    });

    const cellCounters = new Map();
    const cellTokens = new Map();
    let cellsRedacted = 0;

    const nextRows = parsed.rows.map((r) =>
      keptIndices.map((spec) => {
        const val = String(r[spec.index] ?? '');
        if (!val || spec.action === 'keep') {
          return val ? stripUnicodeThreats(val).text : val;
        }
        cellsRedacted += 1;
        if (spec.action === 'hash') return `HASH_${fnv1aHex(spec.header + ':' + val)}`;
        if (spec.action === 'pseudonym') {
          const k = `${spec.header}::${val}`;
          if (cellTokens.has(k)) return cellTokens.get(k);
          const n = (cellCounters.get(spec.header) || 0) + 1;
          cellCounters.set(spec.header, n);
          const tok = `${spec.header.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${String(n).padStart(3, '0')}`;
          cellTokens.set(k, tok);
          return tok;
        }
        // 'mask'
        if (val.includes('@')) return maskSingleValue('email', val);
        return maskSingleValue('generic', val);
      })
    );

    return {
      csv: serializeCsvTable(nextHeaders, nextRows, parsed.delimiter),
      rowsProcessed: parsed.rows.length,
      cellsRedacted
    };
  }

  /**
   * Recursively scans & scrubs structured JSON text preserving types and structure.
   */
  function sanitizeJsonText(jsonText, options = {}) {
    const parsed = JSON.parse(String(jsonText));
    const strategy = options.strategy || 'pseudonym';
    let fieldsRedacted = 0;

    function walk(node, keyHint = '') {
      if (Array.isArray(node)) {
        return node.map((item) => walk(item, keyHint));
      }
      if (node && typeof node === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(node)) {
          out[k] = walk(v, k);
        }
        return out;
      }
      if (typeof node === 'string') {
        const scanRes = sanitizeSecretsAndPii(node, { strategy, stripUnicode: true });
        if (scanRes.redactedCount > 0 || scanRes.unicodeStripped > 0) {
          fieldsRedacted += 1;
          return scanRes.sanitizedText;
        }
        if (SENSITIVE_COL_RE.test(keyHint) && node.length > 0) {
          fieldsRedacted += 1;
          return strategy === 'hash'
            ? `TOK_${fnv1aHex(keyHint + ':' + node)}`
            : maskSingleValue('generic', node);
        }
      }
      return node;
    }

    const cleanObj = walk(parsed);
    return {
      jsonText: JSON.stringify(cleanObj, null, 2),
      fieldsRedacted
    };
  }

  return {
    isValidLuhn,
    scanUnicodeThreats,
    stripUnicodeThreats,
    scanSecretsAndPii,
    sanitizeSecretsAndPii,
    parseCsvTable,
    serializeCsvTable,
    inspectCsvDataset,
    sanitizeCsvDataset,
    sanitizeJsonText
  };
});

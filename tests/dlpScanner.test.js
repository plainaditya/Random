const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isValidLuhn,
  scanUnicodeThreats,
  stripUnicodeThreats,
  scanSecretsAndPii,
  sanitizeSecretsAndPii,
  parseCsvTable,
  inspectCsvDataset,
  sanitizeCsvDataset,
  sanitizeJsonText
} = require('../src/core/dlpScanner');
const { createDemoSecretsTextSample, createDemoCsvSample } = require('../src/core/sampleGenerator');

test('validates Luhn payment cards cleanly without false positives on random numbers', () => {
  assert.equal(isValidLuhn('4532015112830366'), true);
  assert.equal(isValidLuhn('4532015112830367'), false);
  assert.equal(isValidLuhn('0000000000000000'), false);
  assert.equal(isValidLuhn('12345'), false);
});

test('detects and scrubs secrets, JWTs, DB URIs, cards, and emails across mask and pseudonym strategies', () => {
  const sample = createDemoSecretsTextSample();
  const scan = scanSecretsAndPii(sample);

  assert.ok(scan.findings.some((f) => f.ruleId === 'aws_access_key'));
  assert.ok(scan.findings.some((f) => f.ruleId === 'github_token'));
  assert.ok(scan.findings.some((f) => f.ruleId === 'stripe_key'));
  assert.ok(scan.findings.some((f) => f.ruleId === 'db_uri'));
  assert.ok(scan.findings.some((f) => f.ruleId === 'jwt_token' && f.detail.includes('email')));
  assert.ok(scan.findings.some((f) => f.ruleId === 'credit_card'));
  assert.ok(scan.findings.some((f) => f.ruleId === 'email'));
  assert.ok(scan.unicodeThreats.length >= 4); // U+200B, U+200C, U+200D, U+202E

  const pseudo = sanitizeSecretsAndPii(sample, { strategy: 'pseudonym', stripUnicode: true });
  assert.equal(pseudo.sanitizedText.includes(`AKIA${'IOSFODNN7EXAMPLE'}`), false);
  assert.equal(pseudo.sanitizedText.includes('alice.morgan@acme-finance.com'), false);
  assert.equal(pseudo.sanitizedText.includes('\u202e'), false);
  assert.ok(pseudo.sanitizedText.includes('<AWS_KEY_01>'));
  assert.equal(pseudo.pseudonymMap['<EMAIL_01>'], 'alice.morgan@acme-finance.com');

  const masked = sanitizeSecretsAndPii('Card 4532-0151-1283-0366', { strategy: 'mask' });
  assert.ok(masked.sanitizedText.includes('•••• •••• •••• 0366'));

  // Pseudonym deterministically reuses token for repeated identical email
  const repeated = sanitizeSecretsAndPii('from alice@co.io to alice@co.io vs bob@co.io', { strategy: 'pseudonym' });
  assert.equal(repeated.sanitizedText, 'from <EMAIL_01> to <EMAIL_01> vs <EMAIL_02>');
});

test('detects zero-width watermarks, BiDi overrides, tag blocks, and Cyrillic homoglyph spoofing', () => {
  const hostile = `payp\u0430l.com \u200b\u202e\u{E0041}`;
  const threats = scanUnicodeThreats(hostile);
  assert.ok(threats.some((t) => t.category === 'Homoglyph Spoof'));
  assert.ok(threats.some((t) => t.category === 'Zero-Width Watermark'));
  assert.ok(threats.some((t) => t.category === 'BiDi Trojan-Source'));
  assert.ok(threats.some((t) => t.category === 'Unicode Tag Watermark'));

  const stripped = stripUnicodeThreats(hostile);
  assert.equal(stripped.text, 'paypal.com ');
  assert.equal(stripped.removedCount, 4);
});

test('parses RFC-4180 CSV with quoted commas and sanitizes selected PII columns and JSON trees', () => {
  const quotedCsv = 'id,full_name,email,note\n1,"Singh, Aditya",aditya@corp.io,"Says ""hi"", ok"\n';
  const parsed = parseCsvTable(quotedCsv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0][1], 'Singh, Aditya');
  assert.equal(parsed.rows[0][3], 'Says "hi", ok');

  const demoCsv = createDemoCsvSample();
  const info = inspectCsvDataset(demoCsv);
  assert.equal(info.rowCount, 3);
  assert.ok(info.columns.find((c) => c.name === 'email' && c.risk === 'high'));

  const scrub = sanitizeCsvDataset(demoCsv, {
    employee_id: 'keep',
    full_name: 'pseudonym',
    email: 'mask',
    phone: 'hash',
    ip_address: 'drop',
    department: 'keep',
    salary_usd: 'keep'
  });
  assert.equal(scrub.csv.includes('ip_address'), false);
  assert.ok(scrub.csv.includes('FULL_NAME_001'));
  assert.ok(scrub.csv.includes('HASH_'));
  assert.equal(scrub.csv.includes('aditya.singh@corp.internal'), false);

  const dummyKey = ['sk', 'live', '9876543210abcdef123456'].join('_');
  const jsonRes = sanitizeJsonText(
    JSON.stringify({ user: { email: 'root@prod.dev', api_key: dummyKey }, count: 5 }),
    { strategy: 'label' }
  );
  assert.equal(jsonRes.jsonText.includes('root@prod.dev'), false);
  assert.ok(jsonRes.fieldsRedacted >= 2);
});

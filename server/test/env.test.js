/* .env loading: the AI key must be picked up from the project's .env file. */
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { parseEnv, loadEnv } = require('../src/env');

test('parses Windows-style .env files (BOM, CRLF, quotes, spaces, comments)', () => {
  const vars = parseEnv('\uFEFF# comment\r\nANTHROPIC_API_KEY = "sk-ant-abc123"\r\nAI_ASSIST=true # on\r\nexport PORT=3000\r\nEMPTY=\r\n');
  assert.deepEqual(vars, { ANTHROPIC_API_KEY: 'sk-ant-abc123', AI_ASSIST: 'true', PORT: '3000', EMPTY: '' });
});

test('values already in the environment are not overwritten', () => {
  const f = path.join(os.tmpdir(), `medeasy-env-${process.pid}`);
  fs.writeFileSync(f, 'MEDEASY_T1=fromfile\nMEDEASY_T2=fromfile\n');
  process.env.MEDEASY_T1 = 'fromshell';
  loadEnv([f]);
  assert.equal(process.env.MEDEASY_T1, 'fromshell');
  assert.equal(process.env.MEDEASY_T2, 'fromfile');
  fs.unlinkSync(f);
});

test('config turns AI on from a key in .env', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medeasy-cfg-'));
  const f = path.join(dir, '.env');
  fs.writeFileSync(f, '\uFEFFANTHROPIC_API_KEY=sk-ant-test-key\r\nAI_ASSIST=true\r\n');
  const out = execFileSync(process.execPath, ['-e', `
    require(${JSON.stringify(path.join(__dirname, '..', 'src', 'env'))}).loadEnv([${JSON.stringify(f)}]);
    const c = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'config'))});
    console.log(JSON.stringify({ ai: c.ai.available, claude: c.extraction.useClaude }));
  `], { env: { PATH: process.env.PATH, NODE_ENV: 'test' } }).toString();
  assert.deepEqual(JSON.parse(out), { ai: true, claude: true });
  fs.rmSync(dir, { recursive: true });
});

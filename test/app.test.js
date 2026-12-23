/* The program itself, run in a hidden window (see test-app/). Each check gets its own folder with a copy of the test tree. */
const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const STEPS = require('../test-app/steps.js');
let electron = null;
try { electron = require('electron'); } catch (e) { /* not installed: these are skipped */ }

describe('in the program', { concurrency: 3 }, () => { for (const name of Object.keys(STEPS)) {
  test(name, { skip: !electron && 'Electron is not installed', timeout: 60000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-app-'));
    try {
      const tree = path.join(dir, 'tree', 'test-tree.ged'), user = path.join(dir, 'user');
      fs.mkdirSync(path.dirname(tree));
      fs.mkdirSync(user);
      fs.copyFileSync(path.join(__dirname, 'test-tree.ged'), tree);
      const settings = { recent: [tree], lastFile: tree }, own = STEPS[name].settings; // settings: some of its own, or the whole text of the file
      fs.writeFileSync(path.join(user, 'settings.json'), typeof own === 'string' ? own : JSON.stringify(Object.assign(settings, own)));
      if (name.startsWith('recovery')) {
        fs.mkdirSync(path.join(user, 'recovery'));
        fs.writeFileSync(path.join(user, 'recovery', 'unsaved.ged'), '0 HEAD\r\n1 GEDC\r\n2 VERS 7.0\r\n0 @I1@ INDI\r\n1 NAME Ann /Example/\r\n0 TRLR\r\n');
        fs.writeFileSync(path.join(user, 'recovery', 'unsaved.json'), JSON.stringify({ path: tree, title: 'Test', time: Date.now() }));
      }
      const env = Object.assign({}, process.env, { FT_TEST_DIR: dir, FT_TEST_STEPS: name });
      delete env.ELECTRON_RUN_AS_NODE;
      const out = await new Promise((done) => execFile(electron, [path.join(ROOT, 'test-app', 'harness.js')], { env, timeout: 50000 }, (err, stdout, stderr) => done(stdout + (/PASSED/.test(stdout) ? '' : stderr))));
      assert.match(out, /PASSED/, out);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });
} });

/* Runs the real program (main.js) in a hidden window for test/app.test.js, with its own settings folder
 * and a copy of the test tree. The Windows dialogs are answered by the steps instead of a person.
 * Started as: electron harness.js, with FT_TEST_DIR (a temporary folder) and FT_TEST_STEPS (a name in steps.js). */
'use strict';
const { app, dialog, BrowserWindow } = require('electron');
const path = require('path');

const dir = process.env.FT_TEST_DIR;
app.setPath('userData', path.join(dir, 'user'));
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
BrowserWindow.prototype.show = () => {};

const asked = []; // what the program showed: [{ kind, options }]
const answers = []; // replies for the next dialogs, in order
for (const kind of ['showSaveDialog', 'showOpenDialog', 'showMessageBox']) {
  dialog[kind] = async (w, options) => { asked.push({ kind, options }); return answers.shift() || { canceled: true, filePaths: [], response: 0 }; };
}

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const finish = (err) => { console.log(err ? 'FAILED ' + (err.stack || err) : 'PASSED'); app.exit(err ? 1 : 0); };
app.once('browser-window-created', (e, win) => {
  // The same size on every computer: Windows keeps a window within a small screen unless it has a largest size of its own
  win.setMaximumSize(4000, 3000);
  win.setSize(1360, 880);
  win.webContents.once('did-finish-load', () => run(win));
});
async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code).catch(e => { throw new Error(e.message + '\n' + code); });
  /** Wait until a condition in the page (as text) or here (a function) holds */
  const until = async (cond) => {
    for (let i = 0; i < 100; i++) { if (typeof cond === 'function' ? cond() : await js(`!!(${cond})`)) return; await wait(50); }
    throw new Error('Never happened: ' + cond);
  };
  const helpers = {
    win, js, until, wait, asked, answers, dir, tree: path.join(dir, 'tree', 'test-tree.ged'),
    key: (key, ctrl) => js(`(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, ctrlKey: ${!!ctrl}, bubbles: true, cancelable: true })); 0`),
    /** Click the button with this label (in the dialog on top, if there is one) */
    click: (label) => js(`{ const top = [...document.querySelectorAll('.overlay')].pop() || document;
      const b = [...top.querySelectorAll('button')].find(x => x.textContent.trim() === ${JSON.stringify(label)});
      if (!b) throw new Error('No button: ' + ${JSON.stringify(label)}); b.click(); 0 }`),
    type: (selector, text) => js(`{ const x = [...document.querySelectorAll(${JSON.stringify(selector)})].pop(); x.focus(); x[x.isContentEditable ? 'textContent' : 'value'] = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input', { bubbles: true })); 0 }`),
    dialogs: () => js(`[...document.querySelectorAll('.overlay header span')].map(x => x.textContent)`),
    /** Close the window the way the × does, and say whether it really closed */
    close: async () => { let gone = false; win.once('closed', () => { gone = true; }); win.close(); await wait(400); return gone; },
  };
  try { await require('./steps.js')[process.env.FT_TEST_STEPS](helpers); finish(); } catch (err) { finish(err); }
}
app.on('will-quit', (e) => e.preventDefault()); // the steps go on after the window closes; finish() ends the program

process.argv = [process.argv[0], 'x'];
require('../main.js');

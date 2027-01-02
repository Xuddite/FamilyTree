/* mapworker.js — reads the map that comes with the program, in a thread of its own (see placeworker.js, which works the same way).
 * map.bin has the whole world in outline; detail.bin has the coast, lakes, borders and main roads in blocks, read as they are needed. */
'use strict';
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { blocksIn } = require('./js/mapfile.js');

const data = (name) => fs.readFileSync(path.join(__dirname, 'data', name));
let detail = null, where = null; // the file, and block: [start, end]
const DO = {
  map: () => zlib.brotliDecompressSync(data('map.bin')),
  /** Each block asked for, unpacked, or null where there is only sea */
  blocks: (ids) => {
    if (!detail) { detail = data('detail.bin'); where = blocksIn(detail); }
    return ids.map(id => (where.has(id) ? zlib.brotliDecompressSync(detail.subarray(...where.get(id))) : null));
  },
};
parentPort.on('message', ({ id, what, args }) => {
  try { parentPort.postMessage({ id, result: DO[what](...args) }); } catch (e) { parentPort.postMessage({ id, error: e.message }); }
});

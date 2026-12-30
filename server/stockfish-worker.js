const path = require('path');

const sfDir = path.join(__dirname, '..', 'node_modules', 'stockfish', 'src');
const sfFile = path.join(sfDir, 'stockfish-nnue-16-single.js');

let engine = null;
const pending = [];

function sendToEngine(cmd) {
  if (!engine) {
    pending.push(cmd);
    return;
  }
  try {
    if (typeof engine.onCustomMessage === 'function') {
      engine.onCustomMessage(cmd);
    } else if (typeof engine.postMessage === 'function') {
      engine.postMessage(cmd, true);
    }
  } catch (err) {
    if (process.send) {
      process.send({ type: 'error', message: String(err?.message || err) });
    }
  }
}

process.chdir(sfDir);
const factory = require(sfFile)();
factory({
  locateFile: (filename) => path.join(sfDir, filename),
})
  .then((inst) => {
    engine = inst;
    engine.addMessageListener((line) => {
      if (process.send && typeof line === 'string') {
        process.send({ type: 'line', line });
      }
    });
    while (pending.length > 0) {
      sendToEngine(pending.shift());
    }
    if (process.send) {
      process.send({ type: 'booted' });
    }
  })
  .catch((err) => {
    if (process.send) {
      process.send({ type: 'error', message: String(err?.message || err) });
    }
    process.exit(1);
  });

process.on('message', (msg) => {
  if (!msg) return;
  if (msg.type === 'cmd' && typeof msg.cmd === 'string') {
    if (msg.cmd === 'quit') {
      process.exit(0);
    }
    sendToEngine(msg.cmd);
  }
});

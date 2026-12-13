import test from 'node:test';
import assert from 'node:assert/strict';

// Fake Web Speech recogniser: plays a script of [delayMs, transcript, isFinal] events.
let script = [];
class FakeSR {
  start() {
    this.stopped = false;
    let t = 0;
    const results = [];
    for (const [delay, transcript, isFinal] of script) {
      t += delay;
      setTimeout(() => {
        if (this.stopped) return;
        const r = [{ transcript, confidence: 0.9 }];
        r.isFinal = isFinal;
        results.push(r);
        this.onresult({ resultIndex: results.length - 1, results });
      }, t);
    }
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    setTimeout(() => this.onend(), 0);
  }
  abort() { this.stop(); }
}
globalThis.window = { webkitSpeechRecognition: FakeSR };
const { listenOnce } = await import('../src/voice/speech.js');
const { parseMobile } = await import('../src/voice/parse.js');

test('stops the moment 10 mobile digits are heard (even before the engine finalises)', async () => {
  script = [[200, '98765', true], [800, '43210', false], [5000, 'trailing noise', true]];
  const t0 = Date.now();
  const r = await listenOnce({ timeoutMs: 15000, silenceMs: 3000, continuous: true, isComplete: (x) => parseMobile(x) !== null });
  assert.equal(parseMobile(r.text), '9876543210');
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
});

test('stops after a short pause instead of waiting for the timeout', async () => {
  script = [[200, 'Door 12 Temple Street', true], [400, 'Melur Madurai', true]];
  const t0 = Date.now();
  const r = await listenOnce({ timeoutMs: 15000, silenceMs: 500, continuous: true });
  assert.equal(r.text, 'Door 12 Temple Street Melur Madurai');
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
});

test('gives up at the timeout when nothing is said', async () => {
  script = [];
  const t0 = Date.now();
  const r = await listenOnce({ timeoutMs: 400 });
  assert.equal(r.text, '');
  assert.ok(Date.now() - t0 < 1000);
});

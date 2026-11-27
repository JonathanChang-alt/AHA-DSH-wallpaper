import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SPEECH_CHARS, splitForSpeech } from '../src/core/speech.mjs';

test('short replies keep their original rhythm as a single request', () => {
  const text = '你看，车窗外的灯一盏盏亮起来了。再往前走一站，就是我们上次下车的地方。如果时间还早，去街边喝一杯热茶吧。我请客啊。';
  assert.equal([...text].filter(char => /\p{Script=Han}/u.test(char)).length, 50);
  assert.deepEqual(splitForSpeech(text), [text]);
});

test('long replies start at a natural pause and keep all their text', () => {
  const text = '你看，车窗外的灯一盏盏亮起来了。再往前走一站，就是我们上次下车的地方。如果时间还早，去街边喝一杯热茶吧。先别急着起身，咱们还有一小段路要走。';
  const parts = splitForSpeech(text);
  assert.equal(parts[0], '你看，车窗外的灯一盏盏亮起来了。');
  assert.equal(parts.join(''), text);
  assert.ok(parts.every(part => [...part].length <= MAX_SPEECH_CHARS));
});

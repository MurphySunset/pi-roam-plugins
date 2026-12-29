import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import register from './extension.ts';

let run;
register({ on(name, handler) {
  assert.equal(name, 'before_agent_start');
  run = handler;
} });

function guidance(id) {
  const sections = { other: 'unchanged' };
  run({ systemPromptOptions: { sections } }, { model: id ? { id } : undefined });
  assert.equal(sections.other, 'unchanged');
  return sections.codex_working_guidance;
}

for (const id of [
  'gpt-6.2-sol',
  'gpt-6.3-astra',
  'gpt-6-luna',
  'gpt-6.1-terra',
]) {
  const expected = readFileSync(new URL(`./prompt-${id}.md`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    .replace(/^<!--[\s\S]*?-->\s*/, '').trim();
  assert.equal(guidance(id), expected);
  assert.match(expected, /^# Personality/);
  assert.equal(guidance(`${id}-preview`), undefined);
}
assert.match(guidance('gpt-6.3-astra'), /# Completing the user's task/);
assert.match(guidance('gpt-6.1-terra'), /## Technical communication/);
assert.notEqual(guidance('gpt-6-luna'), guidance('gpt-6.2-sol'));
assert.equal(guidance('gpt-5.6-terra'), undefined);
assert.equal(guidance(), undefined);

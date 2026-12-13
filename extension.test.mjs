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

const sol = readFileSync(new URL('./prompt-sol.md', import.meta.url), 'utf8')
  .replace(/^<!--[^\n]*-->\s*/, '').trim();
assert.equal(guidance('gpt-6.2-sol'), sol);
const astra = guidance('gpt-6.3-astra');
assert.match(astra, /^# Personality/);
assert.match(astra, /# Completing the user's task/);
assert.equal(guidance('gpt-6-luna'), sol);
assert.equal(guidance('gpt-6.3-astra-preview'), undefined);
assert.equal(guidance(), undefined);

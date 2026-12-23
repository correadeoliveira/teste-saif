import assert from 'node:assert/strict';
import test from 'node:test';
import { questionnaireExport } from '../../src/app/questionnaire.js';

test('only visible answers can be exported, without an identity or incomplete draft', () => {
    const visible = [{ id: 'rotina' }];
    const answers = { rotina: ['a'], hidden: ['b'], device: 'private' };
    assert.equal(questionnaireExport(visible, {}), null);
    assert.equal(questionnaireExport([], answers), null);
    const result = questionnaireExport(visible, answers);
    assert.deepEqual(result.answers, { rotina: ['a'] });
    assert.equal(result.version, 1);
    assert.ok(Number.isFinite(Date.parse(result.completed_at)));
});

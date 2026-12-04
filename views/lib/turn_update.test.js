import test from 'node:test';
import assert from 'node:assert/strict';
import { insertAssistantUpdate } from './turn_update.js';

test('progresso aparece depois da atividade anterior e antes da continuação', () => {
    const history = [{ role: 'user', content: 'pedido' }, { role: 'assistant', streaming: true, steps: ['leitura'] }];
    const update = { role: 'assistant', turnUpdateId: '1', content: 'progresso', kind: 'progress' };
    const result = insertAssistantUpdate(history, update, () => ({ role: 'assistant', streaming: true, steps: [] }));
    assert.deepEqual(result.map(m => m.content || m.steps), ['pedido', ['leitura'], 'progresso', []]);
    assert.equal(result[2].kind, 'progress');
    assert.equal(result[1].streaming, false);
    assert.equal(result[3].streaming, true);
    assert.equal(insertAssistantUpdate(result, update, () => ({})), result);
});

// Somente as respostas das perguntas visíveis participam da exportação voluntária.
export function questionnaireExport(questions, answers) {
    const visible = questions.map(({ id }) => [id, answers[id]]);
    if (!visible.length || visible.some(([, value]) => !Array.isArray(value) || !value.length)) {
        return null;
    }
    return { version: 1, completed_at: new Date().toISOString(), answers: Object.fromEntries(visible) };
}

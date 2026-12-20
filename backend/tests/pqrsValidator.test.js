const validate = require('../src/middlewares/pqrs.validator');

const id = '00000000-0000-4000-8000-000000000001';
async function validateField(field, value) {
    const req = { body: { type: 'Claim', subject: 'Zona', message: 'Consulta', [field]: value }, params: { id } };
    const chain = field === 'answer' ? validate.answer : validate.submission;
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    for (const rule of chain.slice(0, -1)) await rule.run(req);
    chain.at(-1)(req, res, jest.fn());
    return { res, value: req.body[field] };
}

describe.each([['subject', 100], ['message', 2000], ['answer', 2000]])('%s validation (#492)', (field, limit) => {
    test.each(['\u200B', '\u2800', '\u0000', '\u2060'])('rejects invisible-only input %j', async (invisible) => {
        // Arrange
        const input = ' ' + invisible + '\t';
        // Act
        const { res } = await validateField(field, input);
        // Assert
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ errors: [expect.objectContaining({ path: field })] }));
    });

    test('removes controls and keeps internal tabs and line breaks', async () => {
        // Arrange
        const input = '  Ho\u0000la\r\nuna\tfrase\u0085  ';
        // Act
        const result = await validateField(field, input);
        // Assert
        expect(result.res.status).not.toHaveBeenCalled();
        expect(result.value).toBe('Hola\r\nuna\tfrase');
    });

    test('counts supplementary letters and variation selectors as MySQL does', async () => {
        // Arrange
        const max = '🙂'.repeat(limit);
        const tooLong = '❤️'.repeat(limit / 2 + 1);
        // Act
        const accepted = await validateField(field, max);
        const rejected = await validateField(field, tooLong);
        // Assert
        expect(accepted.res.status).not.toHaveBeenCalled();
        expect(rejected.res.status).toHaveBeenCalledWith(400);
    });
});

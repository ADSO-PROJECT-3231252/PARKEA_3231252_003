const { Pqrs, Usuario, sequelize } = require('../src/models');
const { review, answer } = require('../src/controllers/pqrs.controller');
const mailer = require('../src/utils/mailer');

jest.mock('../src/models', () => ({
    Pqrs: { findByPk: jest.fn() }, Usuario: { findByPk: jest.fn() }, sequelize: { transaction: jest.fn() },
}));
jest.mock('../src/utils/mailer', () => ({ enviarRespuestaPqrs: jest.fn() }));

describe.each([['review', review], ['answer', answer]])('%s after authentication (#492)', (_name, decide) => {
    test.each([
        [{ isActive: false, roleId: 'admin' }, 'ACCOUNT_DEACTIVATED'],
        [{ isActive: true, roleId: 'user' }, 'FORBIDDEN_ROLE'],
    ])('refuses a changed account with %s', async (account, code) => {
        // Arrange
        jest.clearAllMocks();
        const transaction = { LOCK: { UPDATE: 'UPDATE' } };
        sequelize.transaction.mockImplementation(action => action(transaction));
        Usuario.findByPk.mockResolvedValue(account);
        const req = { usuario: { id: 'actor', roleId: 'admin' }, params: { id: 'item' }, body: { answer: 'Listo' } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        // Act
        await decide(req, res);

        // Assert
        expect(Usuario.findByPk).toHaveBeenCalledWith('actor', expect.objectContaining({ transaction, lock: 'UPDATE' }));
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code }));
        expect(Pqrs.findByPk).not.toHaveBeenCalled();
        expect(mailer.enviarRespuestaPqrs).not.toHaveBeenCalled();
    });
});

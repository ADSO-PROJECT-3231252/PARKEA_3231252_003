const { Pqrs, Usuario, Zona, sequelize } = require('../src/models');
const { create, review, answer } = require('../src/controllers/pqrs.controller');
const mailer = require('../src/utils/mailer');

jest.mock('../src/models', () => ({
    Pqrs: { findByPk: jest.fn(), create: jest.fn() },
    Usuario: { findByPk: jest.fn() },
    Zona: { findByPk: jest.fn() },
    sequelize: { transaction: jest.fn() },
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

test('creation locks the sender and uses the same transaction for the zone and the request', async () => {
    // Arrange
    jest.clearAllMocks();
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    sequelize.transaction.mockImplementation(action => action(transaction));
    Usuario.findByPk.mockResolvedValue({ isActive: true, roleId: 'user' });
    Zona.findByPk.mockResolvedValue({ id: 'zone' });
    const body = { type: 'Claim', subject: 'Acceso', message: 'Mensaje', zoneId: 'zone' };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    // Act
    await create({ usuario: { id: 'sender', roleId: 'user' }, body }, res);

    // Assert
    expect(Usuario.findByPk).toHaveBeenCalledWith('sender', expect.objectContaining({ transaction, lock: 'UPDATE' }));
    expect(Usuario.findByPk.mock.invocationCallOrder[0]).toBeLessThan(Zona.findByPk.mock.invocationCallOrder[0]);
    expect(Zona.findByPk).toHaveBeenCalledWith('zone', expect.objectContaining({ transaction }));
    expect(Pqrs.create).toHaveBeenCalledWith({ ...body, userId: 'sender' }, { transaction });
    expect(res.status).toHaveBeenCalledWith(201);
});

test.each([['  Ana  María', 'Ana'], [null, '']])('answer extracts the first name from %j and sends the PQRS link', async (fullName, name) => {
    // Arrange
    jest.clearAllMocks();
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    sequelize.transaction.mockImplementation(action => action(transaction));
    Usuario.findByPk.mockResolvedValueOnce({ isActive: true, roleId: 'admin' })
        .mockResolvedValueOnce({ fullName, email: 'ana@correo.test' });
    Pqrs.findByPk.mockResolvedValue({ status: 'New', userId: 'sender', subject: '**Urgente** cobro', update: jest.fn() });
    const req = { usuario: { id: 'actor', roleId: 'admin' }, params: { id: 'item' }, body: { answer: 'Listo' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const env = jest.replaceProperty(process, 'env', { ...process.env, FRONTEND_URL: 'https://example.test/' });

    try {
        // Act
        await answer(req, res);

        // Assert
        expect(mailer.enviarRespuestaPqrs).toHaveBeenCalledWith(
            'ana@correo.test', name, '**Urgente** cobro', 'Listo', 'https://example.test/pqrs',
        );
    } finally {
        env.restore();
    }
});

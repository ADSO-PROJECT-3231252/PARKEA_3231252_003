const { expireUnusedLinks } = require('../src/utils/expireLinks');

// #502, #546: the old links of an account (verification and recovery) are
// found with a read that locks nothing and expired by their id, inside the
// transaction of the caller, so no gap of the user_id index is locked. The
// races against MySQL are in integration/signUps.test.js and
// integration/passwordRecovery.test.js.
describe('expireUnusedLinks', () => {
    const transaction = { id: 'transaction-1' };
    const modelWith = (links) => ({
        findAll: jest.fn().mockResolvedValue(links),
        update: jest.fn().mockResolvedValue([links.length]),
    });

    test('finds the unused links of the account and expires them by their id, in the transaction', async () => {
        // Arrange
        const Model = modelWith([{ id: 'link-1' }, { id: 'link-2' }]);

        // Act
        await expireUnusedLinks(Model, 'user-1', transaction);

        // Assert
        expect(Model.findAll).toHaveBeenCalledWith({
            attributes: ['id'],
            where: { userId: 'user-1', usedAt: null },
            transaction,
        });
        expect(Model.update).toHaveBeenCalledTimes(1);
        expect(Model.update).toHaveBeenCalledWith(
            { usedAt: expect.any(Date) },
            { where: { id: ['link-1', 'link-2'] }, transaction }
        );
        expect(Model.findAll.mock.invocationCallOrder[0]).toBeLessThan(Model.update.mock.invocationCallOrder[0]);
    });

    test('an account with only one unused link expires that one', async () => {
        // Arrange
        const Model = modelWith([{ id: 'link-1' }]);

        // Act
        await expireUnusedLinks(Model, 'user-1', transaction);

        // Assert
        expect(Model.update).toHaveBeenCalledWith({ usedAt: expect.any(Date) }, { where: { id: ['link-1'] }, transaction });
    });

    test('an account without unused links updates nothing', async () => {
        // Arrange
        const Model = modelWith([]);

        // Act
        await expireUnusedLinks(Model, 'user-1', transaction);

        // Assert
        expect(Model.findAll).toHaveBeenCalledTimes(1);
        expect(Model.update).not.toHaveBeenCalled();
    });
});

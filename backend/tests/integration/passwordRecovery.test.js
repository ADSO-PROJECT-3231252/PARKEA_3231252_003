// #546: "¿Olvidaste tu contraseña?" of several accounts at the same time
// against a real MySQL database. Before #546 the request expired the old
// recovery links of the account with an update by user_id, which locks the
// gaps of that index next to its links, and then inserted the new link: two
// accounts next to each other in the index each locked a gap where the other
// one then inserted, and one of them ended in a deadlock. The answer is 200
// before the link is created (#199), so the person got no email at all.
jest.mock('../../src/utils/mailer');
const request = require('supertest');
const { Rol, Usuario, PasswordResetToken } = require('../../src/models');
const { enviarCorreoRecuperacion } = require('../../src/utils/mailer');
const { hashToken } = require('../../src/utils/secureToken');
const { TERMS_VERSION } = require('../../src/constants/terms');
const { app, unique, inMinutes, holdCreatesUntil, neighborIds } = require('./helpers');

const NEW_PASSWORD = 'Nueva#2026';

// An account with a recovery link that is still valid and was never used.
// `ids` can choose the id of the account and of its link; `usedAt` marks the
// link as used.
async function accountWithLink(ids = {}, { usedAt = null } = {}) {
    const rol = await Rol.findOne({ where: { name: 'user' } });
    const id = unique();
    const usuario = await Usuario.create({
        id: ids.userId,
        fullName: 'Laura Gómez',
        email: `recupera.${id}@correo.test`,
        password: 'not-used',
        documentType: 'CC',
        documentNumber: `R${id}`,
        roleId: rol.id,
        emailVerifiedAt: new Date(),
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
    });
    const oldToken = unique().repeat(8);
    const oldLink = await PasswordResetToken.create({
        id: ids.linkId,
        userId: usuario.id,
        tokenHash: hashToken(oldToken),
        expiresAt: inMinutes(30),
        usedAt,
    });
    return { usuario, oldLink, oldToken };
}

// Each burst comes from a network of its own, so the limits of the network
// (20 requests every hour) never decide the result of a test
let networks = 0;
function fromNewNetwork() {
    networks += 1;
    return `10.60.${networks}.1`;
}

const askForLink = (email, network) => request(app).post('/api/auth/forgot-password').set('X-Forwarded-For', network).send({ email });
const resetWith = (token, network) => request(app).post('/api/auth/reset-password').set('X-Forwarded-For', network).send({ token, newPassword: NEW_PASSWORD, confirmNewPassword: NEW_PASSWORD });

// The link is created after the answer: waits until `count` requests sent
// their email or logged why they could not (or 10 seconds passed)
async function untilFinished(count, errors) {
    const end = Date.now() + 10000;
    while (enviarCorreoRecuperacion.mock.calls.length + errors.mock.calls.length < count && Date.now() < end) {
        await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
}

// The token of the link sent to an email
const tokenSentTo = (email) => {
    const call = enviarCorreoRecuperacion.mock.calls.find(([to]) => to === email);
    return call && new URL(call[1]).searchParams.get('token');
};

// The links of an account: the old one, and the ones created after it
async function linksOf(userId, oldLink) {
    const links = await PasswordResetToken.findAll({ where: { userId } });
    return { old: links.find((link) => link.id === oldLink.id), created: links.filter((link) => link.id !== oldLink.id) };
}

let errors;
beforeEach(() => {
    enviarCorreoRecuperacion.mockReset().mockResolvedValue();
    errors = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('"¿Olvidaste tu contraseña?" at the same time (#546)', () => {
    test('10 accounts next to each other in the index get a new link each, held until all of them reach its insert', async () => {
        // Arrange
        const accounts = await Promise.all(neighborIds(10).map((ids) => accountWithLink(ids)));
        const network = fromNewNetwork();
        const links = holdCreatesUntil(PasswordResetToken, 10);

        // Act
        const answers = await Promise.all(accounts.map(({ usuario }) => askForLink(usuario.email, network)));
        await untilFinished(10, errors);

        // Assert: every email goes out and nothing goes to the log
        expect(links.waiting()).toBe(10);
        expect(answers.map((res) => res.status)).toEqual(Array(10).fill(200));
        expect(errors).not.toHaveBeenCalled();
        expect(enviarCorreoRecuperacion.mock.calls.map(([to]) => to).sort()).toEqual(accounts.map(({ usuario }) => usuario.email).sort());
        for (const { usuario, oldLink } of accounts) {
            const { old, created } = await linksOf(usuario.id, oldLink);
            expect(old.usedAt).toBeInstanceOf(Date);
            expect(created).toHaveLength(1);
            expect(created[0].usedAt).toBeNull();
            expect(created[0].tokenHash).toBe(hashToken(tokenSentTo(usuario.email)));
        }
    });

    test('the old link stops working and the new one changes the password (#199)', async () => {
        // Arrange
        const { usuario, oldToken } = await accountWithLink();
        const network = fromNewNetwork();
        await askForLink(usuario.email, network);
        await untilFinished(1, errors);

        // Act
        const withOld = await resetWith(oldToken, network);
        const withNew = await resetWith(tokenSentTo(usuario.email), network);

        // Assert
        expect(withOld.status).toBe(400);
        expect(withOld.body.code).toBe('RESET_TOKEN_INVALID');
        expect(withNew.status).toBe(200);
        expect(errors).not.toHaveBeenCalled();
    });

    test('a link that was already used keeps the date it was used', async () => {
        // Arrange
        const usedAt = new Date(Date.now() - 60 * 60 * 1000);
        usedAt.setMilliseconds(0);
        const { usuario, oldLink } = await accountWithLink({}, { usedAt });

        // Act
        await askForLink(usuario.email, fromNewNetwork());
        await untilFinished(1, errors);

        // Assert
        await oldLink.reload();
        expect(oldLink.usedAt).toEqual(usedAt);
        expect(await PasswordResetToken.count({ where: { userId: usuario.id, usedAt: null } })).toBe(1);
        expect(errors).not.toHaveBeenCalled();
    });
});

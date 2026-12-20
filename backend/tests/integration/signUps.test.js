// #502: sign-ups at the same time against a real MySQL database. Every
// sign-up saves its verification link in email_verification_tokens. Before
// #502 it first expired the links of the account, also when the account was
// new and had none: MySQL then locked the gap of the user_id index where its
// links would go, two sign-ups locked the same gap and both inserted into it,
// and one of them ended in a deadlock (500). With few links in the table
// there are few gaps, so it happened most on a new database.
const request = require('supertest');
const { Rol, Usuario, EmailVerificationToken, TermsAcceptance } = require('../../src/models');
const { TERMS_VERSION } = require('../../src/constants/terms');
const { app, unique, inMinutes, holdCreatesUntil, neighborIds } = require('./helpers');

const PASSWORD = 'Parkea#2026';

// The form of a new person, with an email and a document of its own
function newPerson(extra = {}) {
    const id = unique();
    return {
        fullName: 'Laura Gómez',
        email: `registro.${id}@correo.test`,
        password: PASSWORD,
        confirmPassword: PASSWORD,
        phone: '3001234567',
        documentType: 'CC',
        documentNumber: `D${id}`,
        acceptTerms: true,
        termsVersion: TERMS_VERSION,
        ...extra,
    };
}

// Each burst comes from a network of its own, so the limit of 30 new
// accounts every hour for each network (createdAccountsLimiter) never
// decides the result of a test
let networks = 0;
function fromNewNetwork() {
    networks += 1;
    return `10.50.${networks}.1`;
}

function signUp(person, network) {
    return request(app).post('/api/auth/register').set('X-Forwarded-For', network).send(person);
}

// An account that signed up more than 24 hours ago and never opened its
// link: its only link expired without being used, so a new sign-up with its
// email takes its place (HU-30). `ids` can choose the id of the account and
// of its link, and the date of its acceptance of the terms (#488).
async function expiredAccount(ids = {}) {
    const rol = await Rol.findOne({ where: { name: 'user' } });
    const person = newPerson();
    const usuario = await Usuario.create({
        id: ids.userId,
        fullName: 'Cuenta Vieja',
        email: person.email,
        password: 'not-used',
        documentType: 'CC',
        documentNumber: person.documentNumber,
        roleId: rol.id,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
    });
    // #488: the acceptance that its sign-up wrote in the history
    await TermsAcceptance.create({ userId: usuario.id, termsVersion: TERMS_VERSION, acceptedAt: ids.acceptedAt ?? usuario.termsAcceptedAt });
    const oldLink = await EmailVerificationToken.create({
        id: ids.linkId,
        userId: usuario.id,
        tokenHash: unique().repeat(8),
        expiresAt: inMinutes(-60),
    });
    return { usuario, oldLink, person };
}

// `count` expired accounts next to each other in the user_id index of
// email_verification_tokens (neighborIds in helpers.js): the deadlock of
// #502 for accounts that already had links
const neighborAccounts = (count) => Promise.all(neighborIds(count).map((ids) => expiredAccount(ids)));

const unusedLinksOf = (userId) => EmailVerificationToken.count({ where: { userId, usedAt: null } });
const acceptancesOf = (userId) => TermsAcceptance.findAll({ where: { userId }, raw: true });

afterEach(() => jest.restoreAllMocks());

describe('Sign-ups at the same time (#502)', () => {
    test('10 sign-ups that all reach the moment of saving their link together answer 201', async () => {
        // Arrange
        const people = Array.from({ length: 10 }, () => newPerson());
        const network = fromNewNetwork();
        const links = holdCreatesUntil(EmailVerificationToken, 10);

        // Act
        const answers = await Promise.all(people.map((person) => signUp(person, network)));

        // Assert
        expect(links.waiting()).toBe(10);
        expect(answers.map((res) => res.status)).toEqual(Array(10).fill(201));
        for (const person of people) {
            const usuario = await Usuario.findOne({ where: { email: person.email } });
            expect(usuario.emailVerifiedAt).toBeNull();
            expect(await unusedLinksOf(usuario.id)).toBe(1);
        }
    });

    test('3 rounds of 10 sign-ups at the same time answer 201', async () => {
        for (let round = 0; round < 3; round += 1) {
            // Arrange
            const people = Array.from({ length: 10 }, () => newPerson());
            const network = fromNewNetwork();

            // Act
            const answers = await Promise.all(people.map((person) => signUp(person, network)));

            // Assert
            expect(answers.map((res) => res.status)).toEqual(Array(10).fill(201));
            expect(await Usuario.count({ where: { email: people.map((person) => person.email) } })).toBe(10);
        }
    });

    test('a sign-up that takes the place of an expired account still expires its old links (HU-30)', async () => {
        // Arrange
        const { usuario, oldLink, person } = await expiredAccount();

        // Act
        const res = await signUp(person, fromNewNetwork());

        // Assert
        expect(res.status).toBe(201);
        expect(res.body.user.id).toBe(usuario.id);
        await oldLink.reload();
        expect(oldLink.usedAt).toBeInstanceOf(Date);
        expect(await unusedLinksOf(usuario.id)).toBe(1);
        // #488: the acceptance of the old account goes, and the new one stays
        const [acceptance, ...others] = await acceptancesOf(usuario.id);
        expect(others).toEqual([]);
        await usuario.reload();
        expect(acceptance.acceptedAt).toEqual(usuario.termsAcceptedAt);
    });

    // New sign-ups no longer lock a gap of the index, so they and a request
    // that still expires the links of its account never wait for each other
    // in a circle
    test.each([
        ['a sign-up that takes the place of an expired account', 201,
            (account, network) => signUp(account.person, network)],
        ['a new link asked again', 200,
            (account, network) => request(app).post('/api/auth/resend-verification')
                .set('X-Forwarded-For', network).send({ email: account.person.email })],
    ])('10 new sign-ups and %s, at the same time', async (_, status, send) => {
        // Arrange
        const account = await expiredAccount();
        const people = Array.from({ length: 10 }, () => newPerson());
        const network = fromNewNetwork();
        const links = holdCreatesUntil(EmailVerificationToken, 11);

        // Act
        const [expiring, ...answers] = await Promise.all([
            send(account, network),
            ...people.map((person) => signUp(person, network)),
        ]);

        // Assert
        expect(links.waiting()).toBe(11);
        expect(expiring.status).toBe(status);
        expect(answers.map((res) => res.status)).toEqual(Array(10).fill(201));
        await account.oldLink.reload();
        expect(account.oldLink.usedAt).toBeInstanceOf(Date);
        expect(await unusedLinksOf(account.usuario.id)).toBe(1);
    });

    // Accounts that already have links: they are expired by their id, so no
    // gap of the index is locked (#502)
    test.each([
        ['"Reenviar correo"', 200, (account, network) => request(app).post('/api/auth/resend-verification')
            .set('X-Forwarded-For', network).send({ email: account.person.email })],
        ['sign-ups that take the place of an expired account', 201,
            (account, network) => signUp(account.person, network)],
    ])('10 %s at the same time, of accounts next to each other in the index', async (_, status, send) => {
        // Arrange
        const accounts = await neighborAccounts(10);
        const network = fromNewNetwork();
        const links = holdCreatesUntil(EmailVerificationToken, 10);

        // Act
        const answers = await Promise.all(accounts.map((account) => send(account, network)));

        // Assert
        expect(links.waiting()).toBe(10);
        expect(answers.map((res) => res.status)).toEqual(Array(10).fill(status));
        for (const { usuario, oldLink } of accounts) {
            await oldLink.reload();
            expect(oldLink.usedAt).toBeInstanceOf(Date);
            expect(await unusedLinksOf(usuario.id)).toBe(1);
        }
    });

    // #488: the acceptances of the old accounts are found first and deleted
    // by their id. The dates place the new acceptance of every account in the
    // same gap of the index (user_id, accepted_at) as the one of its
    // neighbor: an even account accepted in the past, so its new row goes
    // after its old one; an odd account has a date ahead, so its new row goes
    // before its old one. A DELETE by user_id would lock that gap.
    test('10 sign-ups that take the place of expired accounts next to each other in the history, at the same time', async () => {
        // Arrange
        const accounts = await Promise.all(neighborIds(10).map((ids, i) => expiredAccount({
            ...ids, acceptedAt: i % 2 === 0 ? inMinutes(-60 * 24) : inMinutes(60 * 24),
        })));
        const network = fromNewNetwork();
        const acceptances = holdCreatesUntil(TermsAcceptance, 10);

        // Act
        const answers = await Promise.all(accounts.map(({ person }) => signUp(person, network)));

        // Assert
        expect(acceptances.waiting()).toBe(10);
        expect(answers.map((res) => res.status)).toEqual(Array(10).fill(201));
        for (const { usuario } of accounts) {
            await usuario.reload();
            expect((await acceptancesOf(usuario.id)).map((row) => row.acceptedAt)).toEqual([usuario.termsAcceptedAt]);
        }
    });
});

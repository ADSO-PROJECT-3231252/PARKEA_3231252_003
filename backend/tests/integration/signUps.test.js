// #502: sign-ups at the same time against a real MySQL database. Every
// sign-up saves its verification link in email_verification_tokens. Before
// #502 it first expired the links of the account, also when the account was
// new and had none: MySQL then locked the gap of the user_id index where its
// links would go, two sign-ups locked the same gap and both inserted into it,
// and one of them ended in a deadlock (500). With few links in the table
// there are few gaps, so it happened most on a new database.
const request = require('supertest');
const { Rol, Usuario, EmailVerificationToken } = require('../../src/models');
const { TERMS_VERSION } = require('../../src/constants/terms');
const { app, unique, inMinutes } = require('./helpers');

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

// Holds every new link until `count` of them are waiting (or 5 seconds
// passed), so every request has done the rest of its transaction before any
// of them saves its link: the order that ended in a deadlock before #502.
// waiting() says how many were held when they were let go.
function holdLinksUntil(count) {
    const create = EmailVerificationToken.create.bind(EmailVerificationToken);
    let held = 0;
    let heldWhenReleased = 0;
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    const letGo = () => {
        heldWhenReleased = held;
        release();
    };
    const timer = setTimeout(letGo, 5000);
    jest.spyOn(EmailVerificationToken, 'create').mockImplementation(async (...args) => {
        held += 1;
        if (held === count) {
            clearTimeout(timer);
            letGo();
        }
        await released;
        return create(...args);
    });
    return { waiting: () => heldWhenReleased };
}

// An account that signed up more than 24 hours ago and never opened its
// link: its only link expired without being used, so a new sign-up with its
// email takes its place (HU-30). `ids` can choose the id of the account and
// of its link.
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
    const oldLink = await EmailVerificationToken.create({
        id: ids.linkId,
        userId: usuario.id,
        tokenHash: unique().repeat(8),
        expiresAt: inMinutes(-60),
    });
    return { usuario, oldLink, person };
}

// `count` expired accounts whose ids come one after the other in the user_id
// index of email_verification_tokens. The old link of every other account
// sorts before any new link and the rest sort after, so every new link goes
// into the gap between two neighbors. With an update by user_id, two
// neighbors each locked the gap where the other one then inserted its link:
// the deadlock of #502 for accounts that already had links, in every run.
function neighborAccounts(count) {
    const prefix = unique();
    const number = (i, length) => String(i).padStart(length, '0');
    return Promise.all(Array.from({ length: count }, (_, i) => expiredAccount({
        userId: `${prefix}-0000-4000-8000-${number(i, 12)}`,
        linkId: i % 2 === 0
            ? `00000000-0000-4000-8000-${prefix}${number(i, 4)}`
            : `ffffffff-ffff-4fff-bfff-${prefix}${number(i, 4)}`,
    })));
}

const unusedLinksOf = (userId) => EmailVerificationToken.count({ where: { userId, usedAt: null } });

afterEach(() => jest.restoreAllMocks());

describe('Sign-ups at the same time (#502)', () => {
    test('10 sign-ups that all reach the moment of saving their link together answer 201', async () => {
        // Arrange
        const people = Array.from({ length: 10 }, () => newPerson());
        const network = fromNewNetwork();
        const links = holdLinksUntil(10);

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
        const links = holdLinksUntil(11);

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
        const links = holdLinksUntil(10);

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
});

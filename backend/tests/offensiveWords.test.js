const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const { Usuario } = require('../src/models');
const { TERMS_VERSION } = require('../src/constants/terms');
const { hasOffensiveWord } = require('../src/utils/offensiveWords');

describe('Whole words in the submitted name (#281)', () => {
    test.each(['Ana puta', 'Ana ＰＵＴＡ', 'Ana-PÚTA', 'PuuuTa', 'Mar1c0n', 'V3rg4', 'GONORREA', "Ana'MIERDA", 'pu\u0301ta'])('recognizes %s', name => {
        expect(hasOffensiveWord(name)).toBe(true);
    });

    test.each([
        'putas', 'putos', 'pendejos', 'pendejas', 'maricones', 'cabrones', 'cabrona', 'cabronas', 'gonorreas',
        'hijueputas', 'hijodeputas', 'mierdas', 'vergas', 'malparido', 'malparida',
        'malparidos', 'malparidas', 'HP', 'hps', 'M4LPÁÁRIDAS',
    ])('blocks the whole word %s', word => {
        expect(hasOffensiveWord(`Ana ${word}`)).toBe(true);
    });

    test.each(['Carlos Rojas', 'Ana Torres', 'Luis Reyes', 'Ana Vergara', 'Concha', 'Amputado', 'Ana1', '', null, {}, undefined])('allows %p through the word check', name => {
        expect(hasOffensiveWord(name)).toBe(false);
    });
});

describe('Offensive full names at the API (#281)', () => {
    afterEach(() => jest.restoreAllMocks());

    test('registration rejects a disguised word before creating an account', async () => {
        const create = jest.spyOn(Usuario, 'create');
        const res = await request(app).post('/api/auth/register').send({
            fullName: 'Ana V3rg4', email: 'ana@example.test', password: 'Clave123*',
            confirmPassword: 'Clave123*', phone: '3001234567', documentType: 'CC',
            documentNumber: '1001', acceptTerms: true, termsVersion: TERMS_VERSION,
        });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('NAME_NOT_ALLOWED');
        expect(create).not.toHaveBeenCalled();
    });

    test('the authenticated profile rejects a whole word before updating the account', async () => {
        const update = jest.fn();
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue({
            isActive: true, passwordVersion: 0, termsVersion: TERMS_VERSION, role: { name: 'user' }, update,
        });
        const token = jwt.sign({ id: 'user-ana' }, process.env.JWT_SECRET);
        const res = await request(app).put('/api/users/me').set('Authorization', `Bearer ${token}`)
            .send({ fullName: 'Ana-PÚÚTA', phone: '3001234567' });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('NAME_NOT_ALLOWED');
        expect(update).not.toHaveBeenCalled();
    });

    test('a user with a blocked name can update only the phone', async () => {
        const account = {
            fullName: 'Ana Puta', phone: '3001234567', isActive: true, passwordVersion: 0,
            termsVersion: TERMS_VERSION, role: { name: 'user' },
            update: jest.fn(async ({ phone }) => { account.phone = phone; }),
        };
        jest.spyOn(Usuario, 'findByPk').mockResolvedValue(account);
        const token = jwt.sign({ id: 'user-ana' }, process.env.JWT_SECRET);
        const phone = '3109876543';

        const res = await request(app).put('/api/users/me').set('Authorization', `Bearer ${token}`)
            .send({ phone });

        expect(res.status).toBe(200);
        expect(res.body.user).toMatchObject({ fullName: 'Ana Puta', phone });
        expect(account.update).toHaveBeenCalledWith({ fullName: undefined, phone });
    });
});

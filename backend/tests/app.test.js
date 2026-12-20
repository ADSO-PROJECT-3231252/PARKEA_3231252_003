const zlib = require('zlib');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { sequelize } = require('../src/models');

// These requests are answered before any controller reads the database:
// by app.js itself, by the validators or by the token check.

// #378: the health check asks the database, which these tests replace
describe('GET /api/health', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('answers 200 while the database answers', async () => {
        // Arrange
        const query = jest.spyOn(sequelize, 'query').mockResolvedValue([[{ 1: 1 }]]);

        // Act
        const res = await request(app).get('/api/health');

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'ok', service: 'PARKEA API' });
        expect(query).toHaveBeenCalledWith('SELECT 1');
    });

    test('answers 503 and logs why when the database does not answer', async () => {
        // Arrange
        jest.spyOn(sequelize, 'query').mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:3306'));
        const log = jest.spyOn(console, 'error').mockImplementation(() => {});

        // Act
        const res = await request(app).get('/api/health');

        // Assert
        expect(res.status).toBe(503);
        expect(res.body).toEqual({ status: 'error', service: 'PARKEA API' });
        expect(log.mock.calls).toEqual([['GET /api/health\nHealth check: the database did not answer: connect ECONNREFUSED 127.0.0.1:3306']]);
    });
});

describe('Errors handled by app.js', () => {
    test('a route that does not exist answers 404 ROUTE_NOT_FOUND', async () => {
        // Act
        const res = await request(app).get('/api/route-that-does-not-exist');

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('ROUTE_NOT_FOUND');
    });

    test('a body that is not valid JSON answers 400 INVALID_JSON without parser details (#185)', async () => {
        // Arrange
        const brokenJson = '{"email": "admin@parkea.com", ';

        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/json')
            .send(brokenJson);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 'INVALID_JSON', message: 'The request body is not valid JSON' });
    });

    test('a body larger than 100 kB answers 413 PAYLOAD_TOO_LARGE (#185)', async () => {
        // Arrange
        const bigBody = { email: 'admin@parkea.com', password: 'x'.repeat(110 * 1024) };

        // Act
        const res = await request(app).post('/api/auth/login').send(bigBody);

        // Assert
        expect(res.status).toBe(413);
        expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
    });
});

describe('The body of the routes that take a photo (HU-35)', () => {
    // A photo and its small version at their limits are about 587 kB in base64
    const withPhoto = { photo: 'A'.repeat(546136), thumbnail: 'A'.repeat(54616) };
    const tooLarge = { photo: 'A'.repeat(701 * 1024) };

    test.each([
        ['PUT', '/api/zones/zona-1/photo'],
        ['POST', '/api/zone-requests'],
    ])('%s %s reads up to 700 kB, and then checks the session', async (method, path) => {
        // Act
        const res = await request(app)[method.toLowerCase()](path).send(withPhoto);

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('NO_TOKEN');
    });

    test.each([
        ['PUT', '/api/zones/zona-1/photo'],
        ['POST', '/api/zone-requests'],
    ])('%s %s with more than 700 kB answers 413 PAYLOAD_TOO_LARGE', async (method, path) => {
        // Act
        const res = await request(app)[method.toLowerCase()](path).send(tooLarge);

        // Assert
        expect(res.status).toBe(413);
        expect(res.body).toEqual({ code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large' });
    });

    test.each([
        ['PUT', '/api/zones/zona-1'],
        ['POST', '/api/zone-requests/otra'],
        ['PATCH', '/api/zones/zona-1/photo'],
        ['POST', '/api/zones'],
    ])('%s %s keeps the 100 kB', async (method, path) => {
        // Act
        const res = await request(app)[method.toLowerCase()](path).send(withPhoto);

        // Assert
        expect(res.status).toBe(413);
        expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
    });
});

describe('Damaged or unsupported request bodies (#258)', () => {
    // The answer has the project's code and message only, never the parser's
    // (for example "Z_DATA_ERROR" or "unsupported charset").
    const INVALID_JSON = { code: 'INVALID_JSON', message: 'The request body is not valid JSON' };
    const UNSUPPORTED = {
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'The request body uses an unsupported encoding or charset',
    };

    test.each(['gzip', 'deflate', 'br'])('a damaged %s body answers 400 INVALID_JSON', async (encoding) => {
        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/json')
            .set('Content-Encoding', encoding)
            .send('this is not compressed');

        // Assert
        expect(res.status).toBe(400);
        expect(res.body).toEqual(INVALID_JSON);
    });

    test('an unsupported Content-Encoding answers 415 UNSUPPORTED_MEDIA_TYPE', async () => {
        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/json')
            .set('Content-Encoding', 'zip')
            .send('{}');

        // Assert
        expect(res.status).toBe(415);
        expect(res.body).toEqual(UNSUPPORTED);
    });

    test('an unsupported charset answers 415 UNSUPPORTED_MEDIA_TYPE', async () => {
        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/json; charset=latin9')
            .send('{}');

        // Assert
        expect(res.status).toBe(415);
        expect(res.body).toEqual(UNSUPPORTED);
    });

    test('a form with more than 1000 fields answers 413 PAYLOAD_TOO_LARGE', async () => {
        // Arrange
        const manyFields = Array.from({ length: 1001 }, (_, i) => `field${i}=1`).join('&');

        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/x-www-form-urlencoded')
            .send(manyFields);

        // Assert
        expect(res.status).toBe(413);
        expect(res.body).toEqual({ code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large' });
    });

    test('a valid gzip body is still read', async () => {
        // Arrange: the empty fields reach the validator, so the body was read
        const compressed = zlib.gzipSync(JSON.stringify({ email: '', password: '' }));

        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/json')
            .set('Content-Encoding', 'gzip')
            .serialize((body) => body)
            .send(compressed);

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
    });
});

describe('POST /api/auth/login validation', () => {
    test('empty fields answer 400 VALIDATION_ERROR naming both fields', async () => {
        // Act
        const res = await request(app).post('/api/auth/login').send({ email: '', password: '' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        const fields = res.body.errors.map((error) => error.path);
        expect(fields).toEqual(expect.arrayContaining(['email', 'password']));
    });

    test('an email sent as a list answers 400 VALIDATION_ERROR instead of 500 (#184)', async () => {
        // Act
        const res = await request(app)
            .post('/api/auth/login')
            .send({ email: ['admin@parkea.com'], password: 'unused-in-this-test' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.errors[0]).toMatchObject({ path: 'email', msg: 'Email must be text' });
    });
});

describe('Protected routes without a valid token', () => {
    test('no token answers 401 NO_TOKEN', async () => {
        // Act
        const res = await request(app).get('/api/admin/users');

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('NO_TOKEN');
    });

    test('a token that is not a JWT answers 401 INVALID_TOKEN', async () => {
        // Act
        const res = await request(app).get('/api/admin/users').set('Authorization', 'Bearer not-a-real-token');

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('INVALID_TOKEN');
    });

    test('a token signed with another secret answers 401 INVALID_TOKEN', async () => {
        // Arrange: an admin token made by someone who doesn't know JWT_SECRET
        const forgedToken = jwt.sign({ id: 1, rol: 'admin' }, 'someone-elses-secret');

        // Act
        const res = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${forgedToken}`);

        // Assert
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('INVALID_TOKEN');
    });

    // #378: the API only accepts HS256, the algorithm it signs with
    test.each([
        ['an expired token', () => jwt.sign({ id: 1, rol: 'admin', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET)],
        ['a token signed with HS512, even with the right secret', () => jwt.sign({ id: 1, rol: 'admin' }, process.env.JWT_SECRET, { algorithm: 'HS512' })],
        ['a token without signature (alg none)', () => jwt.sign({ id: 1, rol: 'admin' }, null, { algorithm: 'none' })],
    ])('%s answers 401 INVALID_TOKEN', async (name, makeToken) => {
        // Act
        const res = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${makeToken()}`);

        // Assert
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 'INVALID_TOKEN', message: 'Invalid or expired token' });
    });
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { configErrors, EXAMPLE_JWT_SECRET } = require('../src/config/checkEnv');

// #378: the server checks JWT_SECRET and DATABASE_URL before it starts
const DATABASE_URL = 'mysql://parkea:parkea@127.0.0.1:3306/parkea_db';
const SECRET_32 = 'a'.repeat(32);

describe('configErrors', () => {
    test('a secret of 32 characters and a database answer no errors', () => {
        // Act
        const errors = configErrors({ JWT_SECRET: SECRET_32, DATABASE_URL });

        // Assert
        expect(errors).toEqual([]);
    });

    test.each([
        ['missing', undefined, 'JWT_SECRET is missing'],
        ['empty', '', 'JWT_SECRET is missing'],
        ['the example value', EXAMPLE_JWT_SECRET, 'JWT_SECRET is the example value of .env.example, which is public'],
        ['31 characters', 'a'.repeat(31), 'JWT_SECRET must have at least 32 characters'],
        ['only spaces', ' '.repeat(32), 'JWT_SECRET is missing'],
        ['31 characters between spaces', ` ${'a'.repeat(31)} `, 'JWT_SECRET must have at least 32 characters'],
        ['the example value between spaces', ` ${EXAMPLE_JWT_SECRET}\t`, 'JWT_SECRET is the example value of .env.example, which is public'],
        ['16 emojis (32 UTF-16 units)', '🔑'.repeat(16), 'JWT_SECRET must have at least 32 characters'],
    ])('a secret that is %s is an error', (name, JWT_SECRET, message) => {
        // Act
        const errors = configErrors({ JWT_SECRET, DATABASE_URL });

        // Assert
        expect(errors).toEqual([message]);
    });

    test('a secret of 32 characters that are not ASCII is valid, as it has 32 characters', () => {
        // Act
        const errors = configErrors({ JWT_SECRET: 'ñ'.repeat(31) + '🔑', DATABASE_URL });

        // Assert
        expect(errors).toEqual([]);
    });

    test('without DATABASE_URL, with only spaces in it, and with both wrong, it names each one', () => {
        // Act
        const withoutDatabase = configErrors({ JWT_SECRET: SECRET_32 });
        const spacesOnly = configErrors({ JWT_SECRET: SECRET_32, DATABASE_URL: '   ' });
        const both = configErrors({});

        // Assert
        expect(withoutDatabase).toEqual(['DATABASE_URL is missing']);
        expect(spacesOnly).toEqual(['DATABASE_URL is missing']);
        expect(both).toEqual(['JWT_SECRET is missing', 'DATABASE_URL is missing']);
    });

    test('the example value is still the one of .env.example', () => {
        // Arrange
        const example = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');

        // Act
        const line = example.split('\n').find((text) => text.startsWith('JWT_SECRET='));

        // Assert
        expect(line.trim()).toBe(`JWT_SECRET=${EXAMPLE_JWT_SECRET}`);
    });
});

describe('npm start with a wrong configuration', () => {
    // The server runs from an empty folder, so dotenv finds no .env and only
    // these variables exist
    const start = (env) => spawnSync(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
        cwd: os.tmpdir(),
        env: { PATH: process.env.PATH, DOTENV_CONFIG_QUIET: 'true', ...env },
        encoding: 'utf8',
        timeout: 15000,
    });

    test.each([
        ['without JWT_SECRET', { DATABASE_URL }, 'PARKEA cannot start: JWT_SECRET is missing.'],
        ['with the example value', { DATABASE_URL, JWT_SECRET: EXAMPLE_JWT_SECRET }, 'PARKEA cannot start: JWT_SECRET is the example value of .env.example, which is public.'],
        ['without DATABASE_URL', { JWT_SECRET: SECRET_32 }, 'PARKEA cannot start: DATABASE_URL is missing.'],
    ])('%s it ends with a message that names the variable', (name, env, message) => {
        // Act
        const result = start(env);

        // Assert
        expect(result.status).toBe(1);
        expect(result.stderr.trim()).toBe(message);
        expect(result.stdout).toBe('');
    });
});

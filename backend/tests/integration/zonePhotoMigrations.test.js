// HU-35 (#489): the migration of the photos of the zones and of the requests,
// on a database of its own migrated up to the migration before it. It is
// done, run again without changes, undone (refused while there are photos)
// and done again, and the database keeps its rules.
const fs = require('fs');
const path = require('path');
const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

const PHOTOS = '20261213200000-create-zone-photos.js';
const MIGRATION = require(`../../src/migrations/${PHOTOS}`);
// The one before it in the folder, also when other migrations are added
const MIGRATIONS = fs.readdirSync(path.join(__dirname, '../../src/migrations')).filter((name) => name.endsWith('.js')).sort();
const BEFORE = MIGRATIONS[MIGRATIONS.indexOf(PHOTOS) - 1];

const CHECK_VIOLATED = 3819;
const DUPLICATE = 1062;
const NO_PARENT_ROW = 1452;
const NOT_A_VALUE_OF_THE_ENUM = 1265;
const NO_DEFAULT_VALUE = 1364;
const KB = 1024;

const url = new URL(testDatabaseUrl());
url.pathname = `/${decodeURIComponent(url.pathname.slice(1)).replace(/_test$/, '')}_zone_photo_test`;
const URL_ = url.toString();
let db;
const run = (sql, replacements) => db.query(sql, { replacements });
const rows = async (sql, replacements) => (await run(sql, replacements))[0];
const tables = async () => (await rows('SHOW TABLES')).map((row) => Object.values(row)[0]).sort();
const createOf = async (table) => (await rows(`SHOW CREATE TABLE ${table}`))[0]['Create Table'];
const schema = async () => {
    const all = await tables();
    const mine = all.filter((name) => ['zone_photos', 'zone_request_photos'].includes(name));
    return { tables: all, ...Object.fromEntries(await Promise.all(mine.map(async (name) => [name, await createOf(name)]))) };
};
const migrateTo = (name) => sequelizeCli('db:migrate', URL_, ['--to', name]);
const undo = (name) => sequelizeCli('db:migrate:undo', URL_, ['--name', name]);

async function errnoOf(sql, replacements) {
    try {
        await run(sql, replacements);
        return null;
    } catch (error) {
        return error.parent?.errno ?? error.original?.errno;
    }
}

// The statements of `action` that are not a read
async function writesOf(action) {
    const statements = [];
    const query = db.query.bind(db);
    const spy = jest.spyOn(db, 'query').mockImplementation((sql, options) => {
        statements.push(String(sql));
        return query(sql, options);
    });
    try {
        await action(db.getQueryInterface(), Sequelize);
    } finally {
        spy.mockRestore();
    }
    return statements.filter((sql) => !/^\s*SELECT\b/i.test(sql));
}

const ROLE = '20000000-0000-4000-8000-000000000035';
const USER = '30000000-0000-4000-8000-000000000035';
// The account that uploads the photo of a zone, deleted in a test
const UPLOADER = '30000000-0000-4000-8000-000000000036';
const REQUEST = '40000000-0000-4000-8000-000000000035';
const REJECTED = '40000000-0000-4000-8000-000000000036';
const ZONES = ['50000000-0000-4000-8000-000000000351', '50000000-0000-4000-8000-000000000352', '50000000-0000-4000-8000-000000000353'];

// A row of zone_photos by SQL: a photo of `photo` bytes, a small version of
// `thumbnail` bytes, its type and its version. null leaves a column empty.
const zonePhoto = (zone, { photo = 2 * KB, thumbnail = KB, type = "'image/jpeg'", version = 1, user = 'NULL' } = {}) => errnoOf(`
    INSERT INTO zone_photos (zone_id, photo, thumbnail, content_type, version, updated_by)
    VALUES ('${zone}', ${photo === null ? 'NULL' : `REPEAT('a', ${photo})`}, ${thumbnail === null ? 'NULL' : `REPEAT('b', ${thumbnail})`}, ${type}, ${version}, ${user})`);
const requestPhoto = (request, { photo = 2 * KB, thumbnail = KB, type = "'image/webp'" } = {}) => errnoOf(`
    INSERT INTO zone_request_photos (request_id, photo, thumbnail, content_type)
    VALUES ('${request}', REPEAT('a', ${photo}), REPEAT('b', ${thumbnail}), ${type})`);

let before;
let after;

beforeAll(async () => {
    for (const command of ['db:drop', 'db:create']) sequelizeCli(command, URL_);
    migrateTo(BEFORE);
    db = new Sequelize(URL_, { logging: false });
    await run(`INSERT INTO roles (id, name) VALUES ('${ROLE}', 'user')`);
    for (const [id, number] of [[USER, '1000000035'], [UPLOADER, '1000000036']]) {
        await run(`INSERT INTO users (id, full_name, email, password, document_type, document_number, role_id, is_active, is_primary_admin, created_at)
                   VALUES ('${id}', 'Cuenta', 'cuenta${number}@correo.test', 'x', 'CC', '${number}', '${ROLE}', 1, 0, UTC_TIMESTAMP())`);
    }
    for (const [i, zone] of ZONES.entries()) {
        await run(`INSERT INTO zones (id, name, address, latitude, longitude, is_active, open_24h) VALUES ('${zone}', 'Zona ${i}', 'Calle 1', 4.8, -75.6, 1, 1)`);
    }
    await run(`INSERT INTO zone_requests (id, user_id, name, address, latitude, longitude, open_24h, description)
               VALUES ('${REQUEST}', '${USER}', 'Parqueadero', 'Calle 1', 4.8, -75.6, 1, 'Cubierto')`);
    await run(`INSERT INTO zone_requests (id, user_id, name, address, latitude, longitude, open_24h, description, status, reviewed_at, rejection_reason)
               VALUES ('${REJECTED}', '${USER}', 'Parqueadero', 'Calle 1', 4.8, -75.6, 1, 'Cubierto', 'Rejected', UTC_TIMESTAMP(), '${'r'.repeat(20)}')`);
    before = await schema();
}, 180000);

afterAll(async () => {
    await db?.close();
    sequelizeCli('db:drop', URL_);
}, 60000);

describe('The migration of the photos, on MySQL (HU-35)', () => {
    test('it adds the photos of the zones and of the requests, each one with its row and its rules', async () => {
        // Act
        migrateTo(PHOTOS);
        after = await schema();

        // Assert
        expect(after.tables).toEqual([...before.tables, 'zone_photos', 'zone_request_photos'].sort());
        expect(after.zone_photos).toMatch('`zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL');
        expect(after.zone_photos).toMatch('`photo` mediumblob,');
        expect(after.zone_photos).toMatch('`thumbnail` blob,');
        expect(after.zone_photos).toMatch("`content_type` enum('image/jpeg','image/webp') DEFAULT NULL");
        expect(after.zone_photos).toMatch('`version` int NOT NULL');
        expect(after.zone_photos).toMatch('PRIMARY KEY (`zone_id`)');
        expect(after.zone_photos).toMatch('FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE');
        expect(after.zone_photos).toMatch('FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL');
        expect(after.zone_request_photos).toMatch('`photo` mediumblob NOT NULL');
        expect(after.zone_request_photos).toMatch('`thumbnail` blob NOT NULL');
        expect(after.zone_request_photos).toMatch("`content_type` enum('image/jpeg','image/webp') NOT NULL");
        expect(after.zone_request_photos).toMatch('PRIMARY KEY (`request_id`)');
        expect(after.zone_request_photos).toMatch('FOREIGN KEY (`request_id`) REFERENCES `zone_requests` (`id`) ON DELETE CASCADE');
    }, 120000);

    test('up again over the migrated database only reads', async () => {
        // Act
        const writes = await writesOf(MIGRATION.up);

        // Assert
        expect(writes).toEqual([]);
        expect(await schema()).toEqual(after);
    });

    test('the database keeps one photo for each zone, with its small version and its type, or none of the three', async () => {
        // Act
        const results = {
            photo: await zonePhoto(ZONES[0]),
            secondOfTheZone: await zonePhoto(ZONES[0]),
            removed: await zonePhoto(ZONES[1], { photo: null, thumbnail: null, type: 'NULL', version: 2 }),
            withoutThumbnail: await zonePhoto(ZONES[2], { thumbnail: null }),
            onlyThumbnail: await zonePhoto(ZONES[2], { photo: null }),
            withoutType: await zonePhoto(ZONES[2], { type: 'NULL' }),
            onlyType: await zonePhoto(ZONES[2], { photo: null, thumbnail: null }),
            png: await zonePhoto(ZONES[2], { type: "'image/png'" }),
            versionZero: await zonePhoto(ZONES[2], { version: 0 }),
            emptyPhoto: await zonePhoto(ZONES[2], { photo: 0 }),
            photoOver: await zonePhoto(ZONES[2], { photo: 400 * KB + 1 }),
            thumbnailOver: await zonePhoto(ZONES[2], { thumbnail: 40 * KB + 1 }),
            noZone: await zonePhoto('50000000-0000-4000-8000-000000000999'),
            limits: await zonePhoto(ZONES[2], { photo: 400 * KB, thumbnail: 40 * KB, user: `'${UPLOADER}'` }),
        };

        // Assert
        expect(results).toEqual({
            photo: null,
            secondOfTheZone: DUPLICATE,
            removed: null,
            withoutThumbnail: CHECK_VIOLATED,
            onlyThumbnail: CHECK_VIOLATED,
            withoutType: CHECK_VIOLATED,
            onlyType: CHECK_VIOLATED,
            png: NOT_A_VALUE_OF_THE_ENUM,
            versionZero: CHECK_VIOLATED,
            emptyPhoto: CHECK_VIOLATED,
            photoOver: CHECK_VIOLATED,
            thumbnailOver: CHECK_VIOLATED,
            noZone: NO_PARENT_ROW,
            limits: null,
        });
    });

    test('a request has one photo, with its small version and its type, and it goes with the request', async () => {
        // Act
        const results = {
            photo: await requestPhoto(REQUEST),
            second: await requestPhoto(REQUEST),
            noRequest: await requestPhoto('40000000-0000-4000-8000-000000000999'),
            withoutThumbnail: await errnoOf(`INSERT INTO zone_request_photos (request_id, photo, content_type) VALUES ('${REQUEST}', 'a', 'image/jpeg')`),
        };
        await run(`DELETE FROM zone_request_photos WHERE request_id = '${REQUEST}'`);
        const sizes = {
            emptyPhoto: await requestPhoto(REQUEST, { photo: 0 }),
            photoOver: await requestPhoto(REQUEST, { photo: 400 * KB + 1 }),
            thumbnailOver: await requestPhoto(REQUEST, { thumbnail: 40 * KB + 1 }),
            png: await requestPhoto(REQUEST, { type: "'image/png'" }),
            limits: await requestPhoto(REQUEST, { photo: 400 * KB, thumbnail: 40 * KB }),
        };

        // Assert
        expect(results).toEqual({ photo: null, second: DUPLICATE, noRequest: NO_PARENT_ROW, withoutThumbnail: NO_DEFAULT_VALUE });
        expect(sizes).toEqual({ emptyPhoto: CHECK_VIOLATED, photoOver: CHECK_VIOLATED, thumbnailOver: CHECK_VIOLATED, png: NOT_A_VALUE_OF_THE_ENUM, limits: null });
    });

    test('a photo goes with its zone and with its request, and stays when the account that uploaded it is deleted', async () => {
        // Arrange
        expect(await requestPhoto(REJECTED)).toBeNull();

        // Act
        await run(`DELETE FROM users WHERE id = '${UPLOADER}'`);
        const uploader = await rows(`SELECT updated_by AS updatedBy, OCTET_LENGTH(photo) AS bytes FROM zone_photos WHERE zone_id = '${ZONES[2]}'`);
        await run(`DELETE FROM zones WHERE id = '${ZONES[2]}'`);
        await run(`DELETE FROM zone_requests WHERE id = '${REJECTED}'`);

        // Assert
        expect(uploader).toEqual([{ updatedBy: null, bytes: 400 * KB }]);
        expect(await rows('SELECT zone_id AS id FROM zone_photos ORDER BY zone_id')).toEqual([{ id: ZONES[0] }, { id: ZONES[1] }]);
        expect(await rows('SELECT request_id AS id FROM zone_request_photos')).toEqual([{ id: REQUEST }]);
    });

    test('undoing it is refused while there are photos, and then nothing changes', async () => {
        // Act and assert: the photos of the tests before
        expect(() => undo(PHOTOS)).toThrow(/2 row\(s\) in zone_photos, 1 row\(s\) in zone_request_photos/);
        expect(await schema()).toEqual(after);

        // Only the row of a removed photo also stops it: it keeps the version
        await run(`DELETE FROM zone_photos WHERE zone_id <> '${ZONES[1]}'`);
        await run('DELETE FROM zone_request_photos');
        expect(() => undo(PHOTOS)).toThrow(/Remove the photos before undoing this migration, nothing was changed: 1 row\(s\) in zone_photos$/m);
        expect(await schema()).toEqual(after);

        await run('DELETE FROM zone_photos');
        undo(PHOTOS);
        expect(await schema()).toEqual(before);

        // Down again only reads
        expect(await writesOf(MIGRATION.down)).toEqual([]);
    }, 120000);

    test('up runs again after stopping halfway, and gives the same database', async () => {
        // Arrange: the photos of the zones without two of their rules, and
        // without the table of the requests
        migrateTo(PHOTOS);
        await run('ALTER TABLE zone_photos DROP CHECK zone_photos_all_or_nothing, DROP CHECK zone_photos_version_positive');
        await run('DROP TABLE zone_request_photos');
        await run('DELETE FROM SequelizeMeta WHERE name = ?', [PHOTOS]);

        // Act
        migrateTo(PHOTOS);

        // Assert
        expect(await schema()).toEqual(after);
    }, 180000);
});

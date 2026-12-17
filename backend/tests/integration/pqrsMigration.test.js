const { Sequelize } = require('sequelize');
const { testDatabaseUrl, sequelizeCli } = require('./globalSetup');

const file = '20261215100000-create-pqrs.js';
const url = new URL(testDatabaseUrl());
url.pathname = url.pathname.replace(/_test$/, '_migration_pqrs_test');
const db = new Sequelize(url.href, { logging: false });
const cli = (command, args) => sequelizeCli(command, url.href, args);

beforeEach(() => {
    cli('db:drop');
    cli('db:create');
});

afterAll(async () => {
    await db.close();
    cli('db:drop');
});

test('the PQRS migration creates the columns, indexes and foreign keys and can be undone and reapplied', async () => {
    // Arrange
    cli('db:migrate', ['--to', file]);

    // Act
    const ddl = async () => (await db.query('SHOW CREATE TABLE pqrs'))[0][0]['Create Table'];
    const first = await ddl();
    cli('db:migrate:undo', ['--name', file]);
    const [tables] = await db.query("SHOW TABLES LIKE 'pqrs'");
    cli('db:migrate', ['--to', file]);

    // Assert
    expect(tables).toHaveLength(0);
    expect(await ddl()).toBe(first);
    expect(first).toContain('KEY `pqrs_user_created` (`user_id`,`created_at`)');
    expect(first).toContain('KEY `pqrs_status_created` (`status`,`created_at`)');
    expect(first).toMatch(/FOREIGN KEY \(`answered_by`\) REFERENCES `users` \(`id`\) ON DELETE SET NULL/i);
    const [rules] = await db.query(`SELECT DELETE_RULE AS rule FROM information_schema.REFERENTIAL_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'pqrs' AND REFERENCED_TABLE_NAME = 'users'`);
    expect(rules.map(row => row.rule).sort()).toEqual(['RESTRICT', 'SET NULL']);
    expect(first).toContain('`answer` varchar(2000)');
    expect(first).toContain('CONSTRAINT `pqrs_status_fields` CHECK');
}, 120000);

test('an existing pqrs table is rejected before changing its schema or data', async () => {
    // Arrange
    const migration = require('../../src/migrations/20261215100000-create-pqrs');
    await db.query('CREATE TABLE pqrs (marker INT PRIMARY KEY)');
    await db.query('INSERT INTO pqrs VALUES (42)');

    // Act
    const attempt = migration.up(db.getQueryInterface(), Sequelize);

    // Assert
    await expect(attempt).rejects.toThrow('The pqrs table already exists. Check its schema before migrating.');
    const [rows] = await db.query('SELECT * FROM pqrs');
    expect(rows).toEqual([{ marker: 42 }]);
});

test('a failed second index leaves no partial table and the next migration succeeds', async () => {
    // Arrange
    cli('db:migrate', ['--to', '20261213200000-create-zone-photos.js']);
    const migration = require('../../src/migrations/20261215100000-create-pqrs');
    const qi = db.getQueryInterface();
    const addIndex = qi.addIndex.bind(qi);
    const failure = new Error('Second index failed');
    const spy = jest.spyOn(qi, 'addIndex')
        .mockImplementationOnce(addIndex)
        .mockRejectedValueOnce(failure);

    // Act
    try {
        await expect(migration.up(qi, Sequelize)).rejects.toBe(failure);
    } finally {
        spy.mockRestore();
    }
    const [left] = await db.query("SHOW TABLES LIKE 'pqrs%'");
    cli('db:migrate', ['--to', file]);

    // Assert
    expect(left).toHaveLength(0);
    const [[table]] = await db.query('SHOW CREATE TABLE pqrs');
    expect(table['Create Table']).toContain('KEY `pqrs_user_created`');
    expect(table['Create Table']).toContain('KEY `pqrs_status_created`');
    expect(table['Create Table']).toContain('CONSTRAINT `pqrs_status_fields` CHECK');
}, 120000);

test('the table gets the name pqrs only after its indexes and check are in place', async () => {
    // Arrange
    cli('db:migrate', ['--to', '20261213200000-create-zone-photos.js']);
    const migration = require('../../src/migrations/20261215100000-create-pqrs');
    const qi = db.getQueryInterface();
    const addIndex = qi.addIndex.bind(qi);
    const query = qi.sequelize.query.bind(qi.sequelize);
    const visible = [];
    const indexSpy = jest.spyOn(qi, 'addIndex').mockImplementation(async (...args) => {
        visible.push(await qi.tableExists('pqrs'));
        return addIndex(...args);
    });
    const checkSpy = jest.spyOn(qi.sequelize, 'query').mockImplementation(async (sql, ...args) => {
        if (String(sql).includes('ADD CONSTRAINT pqrs_status_fields')) visible.push(await qi.tableExists('pqrs'));
        return query(sql, ...args);
    });

    // Act
    try {
        await migration.up(qi, Sequelize);
    } finally {
        indexSpy.mockRestore();
        checkSpy.mockRestore();
    }

    // Assert
    expect(visible).toEqual([false, false, false]);
    const [[table]] = await db.query('SHOW CREATE TABLE pqrs');
    expect(table['Create Table']).toContain('CONSTRAINT `pqrs_status_fields` CHECK');
    const [left] = await db.query("SHOW TABLES LIKE 'pqrs\\_stage\\_%'");
    expect(left).toHaveLength(0);
}, 120000);

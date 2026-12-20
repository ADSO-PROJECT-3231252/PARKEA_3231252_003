const fs = require('fs');
const path = require('path');

// #508: at each release the version goes in package.json and package-lock.json
// with `npm version`, which changes both. A version written by hand in only one
// of them is caught here. The files are read from the disk, as npm reads them.
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
const { version } = readJson('package.json');

describe('The version of the backend (#508)', () => {
    test('has the form of a release, such as 0.5.0', () => {
        expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    test('is the same in package-lock.json', () => {
        // Arrange
        const lock = readJson('package-lock.json');

        // Assert
        expect([lock.version, lock.packages[''].version]).toEqual([version, version]);
    });
});

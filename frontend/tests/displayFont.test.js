import { markDisplayFontReady, markHeaderFontReady } from '../src/utils/displayFont';

describe('Barlow Condensed loading for the admin home (#506)', () => {
    let root;

    beforeEach(() => {
        root = document.createElement('html');
    });

    test('adds the class when both font weights load', async () => {
        // Arrange
        const fonts = {
            load: jest.fn().mockResolvedValue([{}]),
        };

        // Act
        const ready = await markDisplayFontReady(root, fonts);

        // Assert
        expect(ready).toBe(true);
        expect(fonts.load).toHaveBeenCalledTimes(2);
        expect(fonts.load).toHaveBeenCalledWith('600 1em "Barlow Condensed"');
        expect(fonts.load).toHaveBeenCalledWith('700 1em "Barlow Condensed"');
        expect(root).toHaveClass('display-font-ready');
    });

    test.each(['600', '700'])(
        'waits for weight %s before adding the class',
        async (weight) => {
            // Arrange
            let finishLoading;

            const delayed = new Promise((resolve) => {
                finishLoading = resolve;
            });

            const fonts = {
                load: jest.fn((font) =>
                    font.startsWith(weight) ? delayed : Promise.resolve([{}]),
                ),
            };

            // Act
            const loading = markDisplayFontReady(root, fonts);
            await Promise.resolve();

            // Assert
            expect(root).not.toHaveClass('display-font-ready');

            finishLoading([{}]);

            expect(await loading).toBe(true);
            expect(root).toHaveClass('display-font-ready');
        },
    );

    test.each(['600', '700'])(
        'does not add the class when weight %s has no matching face',
        async (weight) => {
            // Arrange
            const fonts = {
                load: jest.fn((font) =>
                    Promise.resolve(font.startsWith(weight) ? [] : [{}]),
                ),
            };

            // Act
            const ready = await markDisplayFontReady(root, fonts);

            // Assert
            expect(ready).toBe(false);
            expect(root).not.toHaveClass('display-font-ready');
        },
    );

    test.each(['600', '700'])(
        'does not add the class when weight %s fails to load',
        async (weight) => {
            // Arrange
            const fonts = {
                load: jest.fn((font) =>
                    font.startsWith(weight)
                        ? Promise.reject(new Error('Font loading failed'))
                        : Promise.resolve([{}]),
                ),
            };

            // Act
            const ready = await markDisplayFontReady(root, fonts);

            // Assert
            expect(ready).toBe(false);
            expect(root).not.toHaveClass('display-font-ready');
        },
    );

    test('does not add the class when neither font face exists', async () => {
        // Arrange
        const fonts = {
            load: jest.fn().mockResolvedValue([]),
        };

        // Act
        const ready = await markDisplayFontReady(root, fonts);

        // Assert
        expect(ready).toBe(false);
        expect(root).not.toHaveClass('display-font-ready');
    });

    test('does not add the class when the Font Loading API is unavailable', async () => {
        // Arrange
        const fonts = null;

        // Act
        const ready = await markDisplayFontReady(root, fonts);

        // Assert
        expect(ready).toBe(false);
        expect(root).not.toHaveClass('display-font-ready');
    });
});

describe('Barlow loading for the super administrator header (#506)', () => {
    let root;

    beforeEach(() => {
        root = document.createElement('html');
    });

    test('adds the header class when Barlow 500 loads', async () => {
        // Arrange
        const fonts = {
            load: jest.fn().mockResolvedValue([{}]),
        };

        // Act
        const ready = await markHeaderFontReady(root, fonts);

        // Assert
        expect(ready).toBe(true);
        expect(fonts.load).toHaveBeenCalledTimes(1);
        expect(fonts.load).toHaveBeenCalledWith('500 1em "Barlow"');
        expect(root).toHaveClass('header-font-ready');
        expect(root).not.toHaveClass('display-font-ready');
    });

    test('waits for Barlow before adding the header class', async () => {
        // Arrange
        let finishLoading;

        const delayed = new Promise((resolve) => {
            finishLoading = resolve;
        });

        const fonts = {
            load: jest.fn().mockReturnValue(delayed),
        };

        // Act
        const loading = markHeaderFontReady(root, fonts);
        await Promise.resolve();

        // Assert
        expect(root).not.toHaveClass('header-font-ready');

        finishLoading([{}]);

        expect(await loading).toBe(true);
        expect(root).toHaveClass('header-font-ready');
    });

    test('keeps the fallback menu when Barlow has no matching face', async () => {
        // Arrange
        const fonts = {
            load: jest.fn().mockResolvedValue([]),
        };

        // Act
        const ready = await markHeaderFontReady(root, fonts);

        // Assert
        expect(ready).toBe(false);
        expect(root).not.toHaveClass('header-font-ready');
    });

    test('keeps the fallback menu when Barlow fails to load', async () => {
        // Arrange
        const fonts = {
            load: jest.fn().mockRejectedValue(new Error('Font loading failed')),
        };

        // Act
        const ready = await markHeaderFontReady(root, fonts);

        // Assert
        expect(ready).toBe(false);
        expect(root).not.toHaveClass('header-font-ready');
    });

    test('works without the Font Loading API', async () => {
        // Arrange
        const fonts = null;

        // Act
        const ready = await markHeaderFontReady(root, fonts);

        // Assert
        expect(ready).toBe(false);
        expect(root).not.toHaveClass('header-font-ready');
    });
});

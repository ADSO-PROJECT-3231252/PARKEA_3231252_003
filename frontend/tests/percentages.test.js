import { wholePercentages } from '../src/utils/percentages';

const sum = (values) => values.reduce((total, value) => total + value, 0);

describe('Whole percentages that add up to 100 (#377)', () => {
    test.each([
        [[1, 1, 1], [34, 33, 33]],
        [[1, 7], [13, 87]],
        [[3, 1, 2], [50, 17, 33]],
        [[2, 1, 0], [67, 33, 0]],
        [[1, 1, 1, 1, 1, 1], [17, 17, 17, 17, 16, 16]],
    ])('%j gives %j', (counts, expected) => {
        // Act
        const result = wholePercentages(counts);

        // Assert
        expect(result).toEqual(expected);
        expect(sum(result)).toBe(100);
    });

    test('rounding each one on its own would not add up to 100 with these counts', () => {
        // Arrange
        const rounded = (counts) => counts.map((count) => Math.round((count * 100) / sum(counts)));

        // Assert: what the bars showed before (#377)
        expect(sum(rounded([1, 1, 1]))).toBe(99);
        expect(sum(rounded([1, 7]))).toBe(101);
    });

    test('the exact ones stay as they are', () => {
        // Act + Assert
        expect(wholePercentages([1, 1, 2])).toEqual([25, 25, 50]);
        expect(wholePercentages([5, 0, 0])).toEqual([100, 0, 0]);
    });

    test('without any count, every percentage is 0', () => {
        // Act + Assert
        expect(wholePercentages([0, 0, 0])).toEqual([0, 0, 0]);
        expect(wholePercentages([])).toEqual([]);
    });
});

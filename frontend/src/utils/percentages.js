// #377: whole percentages that always add up to 100, like the bars of
// "Estado de pagos" (HU-22 AC-06). Rounding each one on its own does not: 1, 1
// and 1 give 33 + 33 + 33 = 99, and 1 and 7 give 13 + 88 = 101. So each one
// is first rounded down, and the points
// still missing go one by one to the biggest decimals (largest remainder
// method). A tie goes to the one that comes first, so the result never moves
// between two renders with the same counts.
export function wholePercentages(counts) {
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total === 0) return counts.map(() => 0);

    const exact = counts.map((count) => (count * 100) / total);
    const result = exact.map(Math.floor);
    const missing = 100 - result.reduce((sum, pct) => sum + pct, 0);

    exact
        .map((pct, index) => ({ index, decimals: pct - Math.floor(pct) }))
        .sort((a, b) => b.decimals - a.decimals || a.index - b.index)
        .slice(0, missing)
        .forEach(({ index }) => {
            result[index] += 1;
        });
    return result;
}

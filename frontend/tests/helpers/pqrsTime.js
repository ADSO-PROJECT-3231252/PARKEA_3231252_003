// HU-37 #493: default to UTC while preserving explicit time zones.
export async function inUtc(run) {
    const toLocaleDateString = Date.prototype.toLocaleDateString;
    const toLocaleTimeString = Date.prototype.toLocaleTimeString;
    const date = jest.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (locale, options = {}) {
        return toLocaleDateString.call(this, locale, { ...options, timeZone: options.timeZone ?? 'UTC' });
    });
    const time = jest.spyOn(Date.prototype, 'toLocaleTimeString').mockImplementation(function (locale, options = {}) {
        return toLocaleTimeString.call(this, locale, { ...options, timeZone: options.timeZone ?? 'UTC' });
    });
    try {
        return await run();
    } finally {
        date.mockRestore();
        time.mockRestore();
    }
}

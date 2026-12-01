import { act, render, screen } from '@testing-library/react';
import api, { wakeUpApi } from '../src/services/api';
import { SLOW_AFTER_MS, isServerSlow, settleRequest, startRequest, subscribeToSlowRequests } from '../src/services/slowRequests';
import SlowServerNotice from '../src/components/SlowServerNotice';

// #385: a request that waits 10 seconds or more shows that the server is
// waking up, and the notice leaves when every slow request has ended.

const NOTICE = 'El servidor se está despertando. Puede tardar hasta un minuto.';

// Every request of api.js goes to this adapter, which answers only when the
// test says so. Requests are kept in order of arrival.
let requests;
const realAdapter = api.defaults.adapter;

beforeEach(() => {
    jest.useFakeTimers();
    requests = [];
    api.defaults.adapter = (config) =>
        new Promise((resolve, reject) => {
            const request = {
                config,
                answer: () => resolve({ data: {}, status: 200, statusText: 'OK', headers: {}, config }),
                fail: () => reject(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', config, isAxiosError: true })),
            };
            config.signal?.addEventListener('abort', () =>
                reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED', name: 'CanceledError', config })),
            );
            requests.push(request);
        });
});

afterEach(() => {
    api.defaults.adapter = realAdapter;
    jest.useRealTimers();
});

// Lets the interceptors and the adapter run
const flush = () => act(async () => {});

async function wait(ms) {
    await act(async () => {
        jest.advanceTimersByTime(ms);
    });
}

function renderNotice() {
    render(<SlowServerNotice />);
    return screen.getByRole('status');
}

describe('slow server notice', () => {
    test('waits 60 seconds at most for an answer, and calls a request slow at 10 seconds', () => {
        expect(api.defaults.timeout).toBe(60000);
        expect(SLOW_AFTER_MS).toBe(10000);
    });

    test('the live region is on the page and empty before any request is slow', () => {
        // Arrange and Act
        const region = renderNotice();

        // Assert
        expect(region).toHaveAttribute('aria-live', 'polite');
        expect(region).toBeEmptyDOMElement();
    });

    test('appears at 10 seconds, not before, and leaves when the answer arrives', async () => {
        // Arrange
        const region = renderNotice();
        const done = api.get('/zones');
        await flush();

        // Act and Assert
        await wait(SLOW_AFTER_MS - 1);
        expect(region).toBeEmptyDOMElement();
        await wait(1);
        expect(region).toHaveTextContent(NOTICE);
        expect(region.textContent).toBe(NOTICE);
        // It covers the bottom of the page but never takes its clicks, it
        // stays above the dialogs (z-50), and the icon stops turning for
        // people who ask for less motion
        expect(region).toHaveClass('pointer-events-none', 'fixed', 'z-60');
        expect(region.querySelector('svg')).toHaveClass('animate-spin', 'motion-reduce:animate-none');
        expect(region.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');

        requests[0].answer();
        await act(() => done);
        expect(region).toBeEmptyDOMElement();
    });

    test('a request answered before 10 seconds never shows it', async () => {
        // Arrange
        const region = renderNotice();
        const done = api.get('/zones');
        await flush();

        // Act
        await wait(SLOW_AFTER_MS - 1);
        requests[0].answer();
        await act(() => done);
        await wait(SLOW_AFTER_MS);

        // Assert
        expect(region).toBeEmptyDOMElement();
        expect(isServerSlow()).toBe(false);
    });

    test('stays while another slow request is still waiting', async () => {
        // Arrange
        const region = renderNotice();
        const first = api.get('/zones');
        const second = api.get('/vehicles');
        await flush();
        await wait(SLOW_AFTER_MS);

        // Act
        requests[0].answer();
        await act(() => first);

        // Assert
        expect(region).toHaveTextContent(NOTICE);
        requests[1].answer();
        await act(() => second);
        expect(region).toBeEmptyDOMElement();
    });

    test('a slow request that fails also takes it away', async () => {
        // Arrange
        const region = renderNotice();
        const done = api.get('/zones').catch((error) => error);
        await flush();
        await wait(SLOW_AFTER_MS);

        // Act
        requests[0].fail();
        const error = await act(() => done);

        // Assert
        expect(error.code).toBe('ERR_NETWORK');
        expect(region).toBeEmptyDOMElement();
    });

    test('a slow request that the screen cancels also takes it away', async () => {
        // Arrange
        const region = renderNotice();
        const controller = new AbortController();
        const done = api.get('/zones/1/availability', { signal: controller.signal }).catch((error) => error);
        await flush();
        await wait(SLOW_AFTER_MS);
        expect(region).toHaveTextContent(NOTICE);

        // Act
        controller.abort();
        await act(() => done);

        // Assert
        expect(region).toBeEmptyDOMElement();
    });

    test('a request cancelled before 10 seconds never shows it', async () => {
        // Arrange
        const region = renderNotice();
        const controller = new AbortController();
        const done = api.get('/zones/1/availability', { signal: controller.signal }).catch((error) => error);
        await flush();

        // Act
        controller.abort();
        await act(() => done);
        await wait(SLOW_AFTER_MS);

        // Assert
        expect(region).toBeEmptyDOMElement();
    });

    test('a request with slowNotice: false is not counted', async () => {
        // Arrange
        const region = renderNotice();
        api.get('/health', { slowNotice: false });
        await flush();

        // Act
        await wait(SLOW_AFTER_MS);

        // Assert
        expect(requests).toHaveLength(1);
        expect(region).toBeEmptyDOMElement();
    });

    test('ending a request that was never counted changes nothing', () => {
        // Arrange
        const id = startRequest();
        jest.advanceTimersByTime(SLOW_AFTER_MS);

        // Act
        settleRequest(undefined);
        settleRequest(id + 1);

        // Assert
        expect(isServerSlow()).toBe(true);
        settleRequest(id);
        expect(isServerSlow()).toBe(false);
    });

    test('a screen that stops listening is no longer told', () => {
        // Arrange
        const listener = jest.fn();
        const stopListening = subscribeToSlowRequests(listener);

        // Act
        stopListening();
        const id = startRequest();
        jest.advanceTimersByTime(SLOW_AFTER_MS);
        settleRequest(id);

        // Assert
        expect(listener).not.toHaveBeenCalled();
    });
});

describe('wakeUpApi', () => {
    test('asks for /health without the notice', async () => {
        // Arrange
        const region = renderNotice();

        // Act
        const done = wakeUpApi();
        await flush();
        await wait(SLOW_AFTER_MS);

        // Assert
        expect(requests).toHaveLength(1);
        expect(requests[0].config.method).toBe('get');
        expect(requests[0].config.url).toBe('/health');
        expect(region).toBeEmptyDOMElement();
        requests[0].answer();
        await act(() => done);
    });

    test('never fails, even when the API does not answer', async () => {
        // Arrange
        const done = wakeUpApi();
        await flush();

        // Act
        requests[0].fail();

        // Assert
        await expect(act(() => done)).resolves.toBeUndefined();
    });
});

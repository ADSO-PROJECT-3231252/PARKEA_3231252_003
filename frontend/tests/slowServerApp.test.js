import { act, render, screen } from '@testing-library/react';
import App from '../src/App';
import { SLOW_AFTER_MS, settleRequest, startRequest } from '../src/services/slowRequests';

// #385: the whole app shows the notice of a slow server, on any page, and
// opening the app wakes the API up once.

jest.mock('../src/pages/Home', () => ({ __esModule: true, default: () => 'Page Home' }));

afterEach(() => {
    jest.useRealTimers();
});

test('the app shows the notice while a request is slow', async () => {
    // Arrange
    jest.useFakeTimers();
    render(<App />);
    await screen.findByText('Page Home');

    // Act
    const id = startRequest();
    act(() => {
        jest.advanceTimersByTime(SLOW_AFTER_MS);
    });

    // Assert
    expect(screen.getByText('El servidor se está despertando. Puede tardar hasta un minuto.')).toBeInTheDocument();
    act(() => settleRequest(id));
    expect(screen.queryByText(/El servidor se está despertando/)).toBeNull();
});

test('opening the app wakes the API up once', async () => {
    // Arrange: main.jsx with its own copies of the API and of react-dom
    document.body.innerHTML = '<div id="root"></div>';
    const wakeUpApi = jest.fn();
    const render = jest.fn();
    await jest.isolateModulesAsync(async () => {
        jest.doMock('../src/services/api', () => ({ __esModule: true, default: {}, wakeUpApi }));
        jest.doMock('react-dom/client', () => ({ createRoot: () => ({ render }) }));

        // Act
        await import('../src/main.jsx');
    });

    // Assert
    expect(wakeUpApi).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(1);
});

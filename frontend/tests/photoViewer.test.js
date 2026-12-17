import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PhotoThumbnail from '../src/components/PhotoThumbnail';
import RequestPhoto from '../src/components/RequestPhoto';
import ZonePhoto from '../src/components/ZonePhoto';

// HU-35 AC-03, AC-04 and AC-06 (#489): the small photo, which opens the photo
// large over a dark background, and closes with the X, Escape or a click
// outside, with the focus back on the small photo.

const API = 'http://localhost:3000/api';
const CENTRO = { id: 'zona-1', name: 'Centro', photoVersion: 2 };

// jsdom does not load images: the tests say when one loaded or failed
const loadImage = (img) => fireEvent.load(img);

function renderZonePhoto(zone = CENTRO, props = {}) {
    return render(
        <div>
            <button type="button">Antes</button>
            <ZonePhoto zone={zone} className="h-40 w-full" {...props} />
            <button type="button">Después</button>
        </div>,
    );
}

describe('The small photo of a zone (HU-35 AC-03)', () => {
    test('shows the small version, named "Foto de <zona>", as a button that opens a dialog', () => {
        // Act
        renderZonePhoto();

        // Assert
        const button = screen.getByRole('button', { name: 'Foto de Centro' });
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        const img = screen.getByRole('img', { name: 'Foto de Centro' });
        expect(img).toHaveAttribute('src', `${API}/zones/zona-1/photo/thumbnail?v=2`);
        expect(img).toHaveAttribute('loading', 'lazy');
    });

    test('without a photo nothing shows, or what the screen shows today (AC-06)', () => {
        // Act
        const { rerender } = renderZonePhoto({ id: 'zona-1', name: 'Centro', photoVersion: null });

        // Assert
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
        expect(screen.getAllByRole('button')).toHaveLength(2);

        rerender(<ZonePhoto zone={{ id: 'zona-1', name: 'Centro', photoVersion: null }} fallback={<span>Icono</span>} />);
        expect(screen.getByText('Icono')).toBeInTheDocument();
    });

    test('a small photo that cannot be loaded is taken out, and the fallback shows (AC-06)', () => {
        // Arrange
        render(<ZonePhoto zone={CENTRO} fallback={<span>Icono</span>} />);

        // Act
        fireEvent.error(screen.getByRole('img', { name: 'Foto de Centro' }));

        // Assert
        expect(screen.queryByRole('button', { name: 'Foto de Centro' })).not.toBeInTheDocument();
        expect(screen.getByText('Icono')).toBeInTheDocument();
    });

    test('a new version of the photo shows again, also after the old one failed (AC-05)', () => {
        // Arrange
        const { rerender } = render(<ZonePhoto zone={CENTRO} />);
        fireEvent.error(screen.getByRole('img'));

        // Act
        rerender(<ZonePhoto zone={{ ...CENTRO, photoVersion: 3 }} />);

        // Assert
        expect(screen.getByRole('img', { name: 'Foto de Centro' })).toHaveAttribute('src', `${API}/zones/zona-1/photo/thumbnail?v=3`);
    });
});

describe('The photo large (HU-35 AC-04)', () => {
    test('a click opens the photo over a dark background, with the focus on the X; only then the large one is asked for', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZonePhoto();
        expect(document.querySelector(`img[src="${API}/zones/zona-1/photo?v=2"]`)).toBeNull();

        // Act
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));

        // Assert
        const dialog = screen.getByRole('dialog', { name: 'Foto de Centro' });
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        expect(dialog.parentElement).toBe(document.body);
        expect(dialog).toHaveClass('bg-neutral-900/90');
        expect(screen.getByRole('button', { name: 'Cerrar foto' })).toHaveFocus();
        expect(screen.getByRole('status')).toHaveTextContent('Cargando la foto…');
        const large = dialog.querySelector('img');
        expect(large).toHaveAttribute('src', `${API}/zones/zona-1/photo?v=2`);
        expect(large).toHaveAttribute('alt', 'Foto de Centro');

        loadImage(large);
        expect(screen.queryByText('Cargando la foto…')).not.toBeInTheDocument();
        expect(document.body.style.overflow).toBe('hidden');
    });

    test.each([
        ['the X', (user) => user.click(screen.getByRole('button', { name: 'Cerrar foto' }))],
        ['Escape', (user) => user.keyboard('{Escape}')],
        ['a click outside the photo', (user) => user.click(screen.getByRole('dialog'))],
    ])('%s closes it, and the focus goes back to the small photo', async (_case, close) => {
        // Arrange
        const user = userEvent.setup();
        renderZonePhoto();
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));

        // Act
        await close(user);

        // Assert
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Foto de Centro' })).toHaveFocus();
        expect(document.body.style.overflow).toBe('');
    });

    test('a click on the photo does not close it, and the keyboard still works', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZonePhoto();
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));
        const large = screen.getByRole('dialog').querySelector('img');
        loadImage(large);

        // Act
        await user.click(large);

        // Assert: it is still open, and Escape closes it
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    test('Tab and Shift+Tab stay on the X', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZonePhoto();
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));

        // Act and assert
        await user.tab();
        expect(screen.getByRole('button', { name: 'Cerrar foto' })).toHaveFocus();
        await user.tab({ shift: true });
        expect(screen.getByRole('button', { name: 'Cerrar foto' })).toHaveFocus();
    });

    test('Escape closes the photo and does not reach the window that holds it (the map)', async () => {
        // Arrange: like the window of the map, which closes with Escape
        const user = userEvent.setup();
        const closeWindow = jest.fn();
        render(
            <div onKeyDown={(e) => e.key === 'Escape' && closeWindow()}>
                <ZonePhoto zone={CENTRO} />
            </div>,
        );
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));

        // Act
        await user.keyboard('{Escape}');

        // Assert
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(closeWindow).not.toHaveBeenCalled();
    });

    test('a large photo that cannot be loaded says so', async () => {
        // Arrange
        const user = userEvent.setup();
        renderZonePhoto();
        await user.click(screen.getByRole('button', { name: 'Foto de Centro' }));

        // Act
        fireEvent.error(screen.getByRole('dialog').querySelector('img'));

        // Assert
        expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar la foto. Inténtalo de nuevo más tarde.');
        expect(screen.getByRole('button', { name: 'Cerrar foto' })).toBeInTheDocument();
    });
});

describe('A private photo, read when it is opened', () => {
    test('loadLarge is asked once, the dialog waits for it, and then shows it', async () => {
        // Arrange
        const user = userEvent.setup();
        let answer;
        const loadLarge = jest.fn(() => new Promise((resolve) => {
            answer = resolve;
        }));
        render(<PhotoThumbnail src="data:image/webp;base64,AAAA" loadLarge={loadLarge} alt="Foto de El Lago" />);

        // Act
        await user.click(screen.getByRole('button', { name: 'Foto de El Lago' }));

        // Assert: waiting
        expect(screen.getByRole('status')).toHaveTextContent('Cargando la foto…');
        expect(screen.getByRole('dialog').querySelector('img')).toBeNull();

        answer('data:image/webp;base64,BBBB');
        await waitFor(() => expect(screen.getByRole('dialog').querySelector('img')).toHaveAttribute('src', 'data:image/webp;base64,BBBB'));

        // Opened again, it is not read again
        await user.keyboard('{Escape}');
        await user.click(screen.getByRole('button', { name: 'Foto de El Lago' }));
        expect(loadLarge).toHaveBeenCalledTimes(1);
    });

    test('if it cannot be read, the dialog says so', async () => {
        // Arrange
        const user = userEvent.setup();
        render(<PhotoThumbnail src="data:image/webp;base64,AAAA" loadLarge={() => Promise.reject(new Error('network'))} alt="Foto de El Lago" />);

        // Act
        await user.click(screen.getByRole('button', { name: 'Foto de El Lago' }));

        // Assert
        expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar la foto.');
    });
});

describe('A private photo opened again before it loads (#489)', () => {
    test('a late failure of the first reading never hides the photo of the second', async () => {
        // Arrange: two readings, answered in the order the test says
        const answers = [];
        const loadLarge = jest.fn(() => new Promise((resolve, reject) => {
            answers.push({ resolve, reject });
        }));
        const user = userEvent.setup();
        render(<PhotoThumbnail src="data:image/webp;base64,PEQUENA" loadLarge={loadLarge} alt="Foto de La 30" />);
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));
        await user.keyboard('{Escape}');
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));

        // Act: the second one answers first, then the first one fails
        await act(async () => {
            answers[1].resolve('data:image/webp;base64,GRANDE');
        });
        await act(async () => {
            answers[0].reject(new Error('network'));
        });

        // Assert
        expect(loadLarge).toHaveBeenCalledTimes(2);
        expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'Foto de La 30' })).toHaveAttribute('src', 'data:image/webp;base64,GRANDE');
        expect(screen.queryByText(/No pudimos cargar la foto/)).not.toBeInTheDocument();
    });

    test('a photo of the first reading that arrives after the second failed is shown', async () => {
        // Arrange
        const answers = [];
        const loadLarge = jest.fn(() => new Promise((resolve, reject) => {
            answers.push({ resolve, reject });
        }));
        const user = userEvent.setup();
        render(<PhotoThumbnail src="data:image/webp;base64,PEQUENA" loadLarge={loadLarge} alt="Foto de La 30" />);
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));
        await user.keyboard('{Escape}');
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));

        // Act: the second one fails first, then the first one answers
        await act(async () => {
            answers[1].reject(new Error('network'));
        });
        await act(async () => {
            answers[0].resolve('data:image/webp;base64,GRANDE');
        });

        // Assert
        expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'Foto de La 30' })).toHaveAttribute('src', 'data:image/webp;base64,GRANDE');
        expect(screen.queryByText(/No pudimos cargar la foto/)).not.toBeInTheDocument();
    });
    test('a failure of the first reading while the second is still read keeps waiting for the second', async () => {
        // Arrange
        const answers = [];
        const loadLarge = jest.fn(() => new Promise((resolve, reject) => {
            answers.push({ resolve, reject });
        }));
        const user = userEvent.setup();
        render(<PhotoThumbnail src="data:image/webp;base64,PEQUENA" loadLarge={loadLarge} alt="Foto de La 30" />);
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));
        await user.keyboard('{Escape}');
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));

        // Act: the first one fails
        await act(async () => {
            answers[0].reject(new Error('network'));
        });

        // Assert: no error while the second is read, and then its photo
        expect(screen.queryByText(/No pudimos cargar la foto/)).not.toBeInTheDocument();
        await act(async () => {
            answers[1].resolve('data:image/webp;base64,GRANDE');
        });
        expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'Foto de La 30' })).toHaveAttribute('src', 'data:image/webp;base64,GRANDE');
    });

    test('a failure of the second reading after the first one answered keeps the photo', async () => {
        // Arrange
        const answers = [];
        const loadLarge = jest.fn(() => new Promise((resolve, reject) => {
            answers.push({ resolve, reject });
        }));
        const user = userEvent.setup();
        render(<PhotoThumbnail src="data:image/webp;base64,PEQUENA" loadLarge={loadLarge} alt="Foto de La 30" />);
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));
        await user.keyboard('{Escape}');
        await user.click(screen.getByRole('button', { name: 'Foto de La 30' }));

        // Act: the first one answers, then the second one fails
        await act(async () => {
            answers[0].resolve('data:image/webp;base64,GRANDE');
        });
        await act(async () => {
            answers[1].reject(new Error('network'));
        });

        // Assert
        expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'Foto de La 30' })).toHaveAttribute('src', 'data:image/webp;base64,GRANDE');
        expect(screen.queryByText(/No pudimos cargar la foto/)).not.toBeInTheDocument();
    });
});

describe('The photo of a request (RequestPhoto)', () => {
    test('a late answer for the request before never takes the place of the photo of the one shown now', async () => {
        // Arrange: the photo of r-1 answers after the one of r-2
        const answers = {};
        const load = jest.fn((id) => new Promise((resolve) => {
            answers[id] = resolve;
        }));
        const { rerender } = render(<RequestPhoto requestId="r-1" name="La 30" load={load} loading={<p>Cargando la foto…</p>} />);
        rerender(<RequestPhoto requestId="r-2" name="El Lago" load={load} loading={<p>Cargando la foto…</p>} />);

        // Act
        answers['r-2']('data:image/webp;base64,DOS');
        await screen.findByRole('img', { name: 'Foto de El Lago' });
        await act(async () => {
            answers['r-1']('data:image/webp;base64,UNO');
        });

        // Assert
        expect(screen.getByRole('img', { name: 'Foto de El Lago' })).toHaveAttribute('src', 'data:image/webp;base64,DOS');
        expect(screen.queryByText('Cargando la foto…')).not.toBeInTheDocument();
    });
});

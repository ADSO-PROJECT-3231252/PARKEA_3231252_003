import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AccessibilityPanel from '../src/components/AccessibilityPanel';
import SlowServerNotice from '../src/components/SlowServerNotice';
import Footer from '../src/components/Footer';
import App from '../src/App';
import { A11Y_STORAGE_KEY, DEFAULT_A11Y_PREFS, setA11yPrefs } from '../src/utils/a11yPrefs';

// #431: the button "Accesibilidad" on every page and the panel it opens

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('../src/pages/Home', () => ({ __esModule: true, default: () => 'Page Home' }));
jest.mock('../src/pages/Login', () => ({ __esModule: true, default: () => 'Page Login' }));

const root = document.documentElement;
const saved = () => JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY));

beforeEach(() => {
    localStorage.clear();
    setA11yPrefs(DEFAULT_A11Y_PREFS);
    localStorage.clear();
    document.body.style.overflow = '';
});

async function openPanel() {
    const user = userEvent.setup();
    render(<AccessibilityPanel />);
    const button = screen.getByRole('button', { name: 'Accesibilidad' });
    await user.click(button);
    return { user, button, dialog: screen.getByRole('dialog', { name: 'Accesibilidad' }) };
}

describe('the button', () => {
    test('is on a page with the header and on a page without it (signing in)', async () => {
        // Arrange and Act: the home has the header; the sign in has not
        window.history.pushState({}, '', '/');
        const { unmount } = render(<App />);
        await screen.findByText('Page Home');
        expect(screen.getByRole('button', { name: 'Accesibilidad' })).toBeInTheDocument();
        unmount();

        window.history.pushState({}, '', '/login');
        render(<App />);
        await screen.findByText('Page Login');

        // Assert
        expect(screen.getByRole('button', { name: 'Accesibilidad' })).toBeInTheDocument();
        window.history.pushState({}, '', '/');
    });

    test('sits at the bottom left, under the dialogs, says it opens a dialog, and is not printed', () => {
        // Act
        render(<AccessibilityPanel />);

        // Assert
        const button = screen.getByRole('button', { name: 'Accesibilidad' });
        expect(button).toHaveClass('fixed', 'bottom-4', 'left-4', 'z-40', 'h-12', 'w-12', 'print:hidden');
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(button).toHaveAttribute('title', 'Accesibilidad');
        expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    test('shows the person figure of universal access, not the wheelchair (#465)', () => {
        // Act
        render(<AccessibilityPanel />);

        // Assert: one icon, lucide PersonStanding, the size of before
        const icons = screen.getByRole('button', { name: 'Accesibilidad' }).querySelectorAll('svg');
        expect(icons).toHaveLength(1);
        expect(icons[0]).toHaveClass('lucide-person-standing', 'h-6', 'w-6');
        expect(icons[0]).not.toHaveClass('lucide-accessibility');
    });
});

describe('the panel', () => {
    test('is a modal dialog with its description, and the focus goes to "Cerrar"', async () => {
        // Act
        const { button, dialog } = await openPanel();

        // Assert
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        expect(dialog).toHaveAccessibleDescription('Los cambios se aplican de una vez y se guardan en este navegador.');
        expect(within(dialog).getByRole('button', { name: 'Cerrar' })).toHaveFocus();
        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(document.body.style.overflow).toBe('hidden');
    });

    test.each([
        ['Escape', async (user) => user.keyboard('{Escape}')],
        ['"Cerrar"', async (user) => user.click(screen.getByRole('button', { name: 'Cerrar' }))],
        ['"Listo"', async (user) => user.click(screen.getByRole('button', { name: 'Listo' }))],
        ['the dark background', async (user) => user.click(document.querySelector('.bg-neutral-900\\/50'))],
    ])('%s closes it, and the focus goes back to the button', async (name, close) => {
        // Arrange
        const { user, button } = await openPanel();

        // Act
        await close(user);

        // Assert
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(button).toHaveFocus();
        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(document.body.style.overflow).toBe('');
    });

    test('Tab and Shift+Tab stay inside it', async () => {
        // Arrange
        const { user, dialog } = await openPanel();
        const close = within(dialog).getByRole('button', { name: 'Cerrar' });
        const done = within(dialog).getByRole('button', { name: 'Listo' });

        // Act and Assert: from the first to the last, and from the last to the first
        await user.keyboard('{Shift>}{Tab}{/Shift}');
        expect(done).toHaveFocus();
        await user.tab();
        expect(close).toHaveFocus();
    });

    test('has the four sizes and the five options, in order', async () => {
        // Act
        const { dialog } = await openPanel();

        // Assert
        const sizes = within(within(dialog).getByRole('group', { name: 'Tamaño del texto' })).getAllByRole('radio');
        expect(sizes.map((radio) => radio.parentElement.textContent)).toEqual(['100 %', '115 %', '130 %', '150 %']);
        expect(sizes[0]).toBeChecked();
        expect(within(dialog).getAllByRole('checkbox').map((box) => box.closest('label').querySelector('span span').textContent)).toEqual([
            'Alto contraste',
            'Subrayar los enlaces',
            'Más espacio en el texto',
            'Detener las animaciones',
            'Foco del teclado más visible',
        ]);
        expect(within(dialog).getByRole('checkbox', { name: 'Alto contraste' })).toHaveAccessibleDescription(
            'Textos y bordes más oscuros, y enlaces subrayados',
        );
        expect(within(dialog).getByRole('checkbox', { name: 'Más espacio en el texto' })).toHaveAccessibleDescription(
            'Entre líneas, letras y palabras',
        );
        expect(within(dialog).getByRole('checkbox', { name: 'Subrayar los enlaces' })).not.toHaveAttribute('aria-describedby');
    });

    test.each([
        ['115 %', 115, 'a11y-text-115'],
        ['130 %', 130, 'a11y-text-130'],
        ['150 %', 150, 'a11y-text-150'],
    ])('the size %s applies and is saved at once', async (label, textSize, className) => {
        // Arrange
        const { user } = await openPanel();

        // Act
        await user.click(screen.getByRole('radio', { name: label }));

        // Assert
        expect([...root.classList]).toEqual([className]);
        expect(saved()).toEqual({ ...DEFAULT_A11Y_PREFS, textSize });
        expect(screen.getByRole('radio', { name: label })).toBeChecked();
    });

    test.each([
        ['Alto contraste', 'contrast', 'a11y-contrast'],
        ['Subrayar los enlaces', 'underline', 'a11y-underline'],
        ['Más espacio en el texto', 'spacing', 'a11y-spacing'],
        ['Detener las animaciones', 'noMotion', 'a11y-no-motion'],
        ['Foco del teclado más visible', 'focus', 'a11y-focus'],
    ])('"%s" turns on and off, and is saved', async (label, option, className) => {
        // Arrange
        const { user } = await openPanel();
        const box = screen.getByRole('checkbox', { name: label });

        // Act and Assert
        await user.click(box);
        expect(box).toBeChecked();
        expect([...root.classList]).toEqual([className]);
        expect(saved()).toEqual({ ...DEFAULT_A11Y_PREFS, [option]: true });

        await user.click(box);
        expect(box).not.toBeChecked();
        expect([...root.classList]).toEqual([]);
        expect(saved()).toEqual(DEFAULT_A11Y_PREFS);
    });

    test('shows the options already chosen', async () => {
        // Arrange
        setA11yPrefs({ ...DEFAULT_A11Y_PREFS, textSize: 130, focus: true });

        // Act
        await openPanel();

        // Assert
        expect(screen.getByRole('radio', { name: '130 %' })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Foco del teclado más visible' })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Alto contraste' })).not.toBeChecked();
    });

    test('open, it shows at once what another tab changed', async () => {
        // Arrange
        await openPanel();
        localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify({ ...DEFAULT_A11Y_PREFS, textSize: 115, underline: true }));

        // Act: the browser tells this tab that the other one saved
        act(() => {
            window.dispatchEvent(new StorageEvent('storage', { key: A11Y_STORAGE_KEY }));
        });

        // Assert
        expect(screen.getByRole('radio', { name: '115 %' })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Subrayar los enlaces' })).toBeChecked();
    });

    test('"Restablecer" goes back to the defaults and keeps the focus in the panel', async () => {
        // Arrange
        setA11yPrefs({ textSize: 150, contrast: true, underline: true, spacing: true, noMotion: true, focus: true });
        const { user, dialog } = await openPanel();
        const reset = within(dialog).getByRole('button', { name: 'Restablecer' });

        // Act
        await user.click(reset);

        // Assert
        expect([...root.classList]).toEqual([]);
        expect(saved()).toEqual(DEFAULT_A11Y_PREFS);
        expect(screen.getByRole('radio', { name: '100 %' })).toBeChecked();
        within(dialog).getAllByRole('checkbox').forEach((box) => expect(box).not.toBeChecked());
        expect(reset).toBeEnabled();
        expect(reset).toHaveFocus();
    });
});

describe('the room for the button', () => {
    test('on a phone the notice of a slow server (#385) sits above it, and from 640 px at the bottom', () => {
        render(<SlowServerNotice />);
        expect(screen.getByRole('status')).toHaveClass('bottom-20', 'sm:bottom-4');
        expect(screen.getByRole('status')).not.toHaveClass('bottom-4');
    });

    test('the footer leaves its height free at the end', () => {
        const { container } = render(
            <MemoryRouter>
                <Footer />
            </MemoryRouter>,
        );
        expect(container.firstChild).toHaveClass('pb-16');
    });
});

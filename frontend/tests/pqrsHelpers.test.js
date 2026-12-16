import { act, render, renderHook, screen } from '@testing-library/react';
import PqrsBadge from '../src/components/PqrsBadge';
import { usePqrsList } from '../src/hooks/usePqrsList';
import { cleanText } from '../src/utils/pqrs';

describe('Shared PQRS behavior (HU-37, #493)', () => {
    test('keeps internal line breaks and tabs when cleaning text', () => {
        // Arrange
        const value = '  Primera\n\tSegunda\r\nTercera\u0000  ';

        // Act
        const clean = cleanText(value);

        // Assert
        expect(clean).toBe('Primera\n\tSegunda\r\nTercera');
    });

    test.each(['success', 'failure'])('reset ignores a late %s even without another request', async (outcome) => {
        // Arrange
        let complete;
        const request = new Promise((resolve, reject) => {
            complete = () => outcome === 'success' ? resolve({ data: { pqrs: [{ id: 'old' }] } }) : reject(new Error());
        });
        const read = () => request;
        const { result } = renderHook(() => usePqrsList(read));

        // Act
        act(() => result.current.reset());
        await act(async () => { complete(); });

        // Assert
        expect(result.current.loading).toBe(true);
        expect(result.current.items).toEqual([]);
        expect(result.current.failure).toBeUndefined();
    });

    test.each([
        ['New', 'Nueva', 'inbox', 'bg-neutral-100', 'text-neutral-700'],
        ['InReview', 'En revisión', 'clock', 'bg-warning-soft', 'text-warning'],
        ['Answered', 'Respondida', 'circle-check', 'bg-parkea-50', 'text-parkea-700'],
    ])('%s has a label, a decorative icon and its colors', (status, label, icon, background, color) => {
        // Act
        render(<PqrsBadge status={status} />);

        // Assert
        const badge = screen.getByText(label);
        expect(badge).toHaveClass(background, color, 'rounded-full', 'border');
        expect(badge.querySelector('svg')).toHaveClass('lucide-' + icon);
        expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });
});

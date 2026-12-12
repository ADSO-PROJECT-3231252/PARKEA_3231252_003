import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import useZoneForm from '../src/hooks/useZoneForm';
import ZoneFormFields from '../src/components/ZoneFormFields';
import { EMPTY_ZONE_FORM } from '../src/utils/zoneForm';

// HU-33: the phone of the parking lot in the shared zone fields. It shows only
// when the form has it (a parking request), so "Crear zona" and "Editar zona"
// neither show nor send it.
describe('The phone field of the zone form (AC-02)', () => {
    // The fields as a screen shows them, with the form it starts with
    function Fields({ initialForm }) {
        const zoneForm = useZoneForm(initialForm);
        return <ZoneFormFields zoneForm={zoneForm} hints={{}} typeHints={{}} />;
    }

    test('"Crear zona" and "Editar zona", whose form has no phone, do not show it', () => {
        // Act
        render(<MemoryRouter><Fields initialForm={EMPTY_ZONE_FORM} /></MemoryRouter>);

        // Assert
        expect(screen.getByLabelText(/^Nombre de la zona \*/)).toBeInTheDocument();
        expect(screen.queryByLabelText(/^Teléfono del parqueadero/)).not.toBeInTheDocument();
    });

    test('a form with the phone shows it, optional, after the address', () => {
        // Act
        render(<MemoryRouter><Fields initialForm={{ ...EMPTY_ZONE_FORM, contactPhone: '' }} /></MemoryRouter>);

        // Assert
        const phone = screen.getByLabelText('Teléfono del parqueadero (opcional)');
        expect(phone).toHaveAttribute('type', 'tel');
        expect(phone).toHaveAttribute('autocomplete', 'tel');
        const fields = [...document.querySelectorAll('input[type="text"], input[type="tel"]')].map((input) => input.id);
        expect(fields.slice(0, 3)).toEqual(['name', 'address', 'contactPhone']);
    });
});

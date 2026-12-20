import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { getZoneRequests } from '../src/services/adminService';
import { answer } from './helpers/zoneRequests';

// #485: the code of the map cannot be downloaded (a lost chunk after a deploy)
jest.mock('../src/components/LocationPicker', () => {
    throw new Error('Failed to fetch dynamically imported module');
});

jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
}));

test('a map that cannot be downloaded says so, and the coordinates above it and Google Maps stay (#485)', async () => {
    // Arrange
    getZoneRequests.mockResolvedValue(answer());
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);

    // Act
    await user.click(await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' }));

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
        'No pudimos cargar el mapa. La latitud y la longitud de la zona están arriba.',
    );
    const coordinates = screen.getByText('4.8391, -75.6721');
    expect(coordinates.compareDocumentPosition(screen.getByRole('alert')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver en Google Maps (se abre en una pestaña nueva)' })).toBeInTheDocument();
});

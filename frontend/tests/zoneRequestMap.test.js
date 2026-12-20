import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminParkingRequests from '../src/pages/AdminParkingRequests';
import { getZoneRequests } from '../src/services/adminService';
import { answer } from './helpers/zoneRequests';

// #485 (HU-33): the detail of a request shows where the parking lot is on the
// read-only map of #525. Leaflet is downloaded only when a detail opens.

// The map records what it gets
const mockMapProps = [];
jest.mock('../src/components/LocationPicker', () => ({
    __esModule: true,
    default: (props) => {
        mockMapProps.push(props);
        return <div data-testid="map">Mapa de la zona</div>;
    },
}));

jest.mock('../src/services/adminService', () => ({
    getZoneRequests: jest.fn(),
    approveZoneRequest: jest.fn(),
    rejectZoneRequest: jest.fn(),
}));

test('the map is not drawn until the detail opens, and then shows the pin without letting it move (#485)', async () => {
    // Arrange
    getZoneRequests.mockResolvedValue(answer());
    const user = userEvent.setup();
    render(<MemoryRouter><AdminParkingRequests /></MemoryRouter>);
    const toggle = await screen.findByRole('button', { name: 'Ver detalle de Parqueadero La Pradera' });
    expect(screen.queryByTestId('map')).not.toBeInTheDocument();
    expect(mockMapProps).toHaveLength(0);

    // Act
    await user.click(toggle);

    // Assert: the coordinates as numbers, not as the text of MySQL. The map
    // is downloaded apart (lazy), so on a slow computer it takes more than
    // the default second of findByTestId
    expect(await screen.findByTestId('map', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(mockMapProps.at(-1)).toEqual({ position: [4.8391, -75.6721], readOnly: true });
    // The coordinates go above the map, where its message of error says they are
    const coordinates = screen.getByText('4.8391, -75.6721');
    expect(coordinates.compareDocumentPosition(screen.getByTestId('map')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

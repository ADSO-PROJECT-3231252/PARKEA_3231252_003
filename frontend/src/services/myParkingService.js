import api from './api';

// HU-34 (#486): "Mi parqueadero", the panel of a zone administrator. The list
// of their zones is getAllZones (GET /zones/all), which only brings them
// their own zones. A zone of someone else answers 404 ZONE_NOT_FOUND.

// AC-02: the spots taken now of each vehicle type, the reservations of today
// and the income of today of one of their zones
export const getParkingSummary = (zoneId) => api.get(`/my-parking/zones/${zoneId}/summary`);

// AC-03 / AC-04: "Reservas de hoy", with the search by plate or by the serial
// of a bicycle. An empty search is not sent. `signal` cancels the request
// when another search starts before it answers.
export function getTodaysReservations(zoneId, search = '', { signal } = {}) {
    const term = search.trim();
    const params = term ? { search: term } : {};
    return api.get(`/my-parking/zones/${zoneId}/reservations`, signal ? { params, signal } : { params });
}

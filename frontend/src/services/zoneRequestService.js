import api from './api';

// HU-33: the requests to register a parking lot, from a user session
export const sendZoneRequest = (request) => api.post('/zone-requests', request);
export const getMyZoneRequests = () => api.get('/zone-requests/mine');

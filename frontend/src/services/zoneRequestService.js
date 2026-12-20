import api from './api';
import { dataUrlOf } from '../utils/photoResize';

// HU-33: the requests to register a parking lot, from a user session
export const sendZoneRequest = (request) => api.post('/zone-requests', request);
export const getMyZoneRequests = () => api.get('/zone-requests/mine');

// HU-35 (#489): the photo of one of my requests while it is Pending, or its
// small version. It is private, so it is read with the token, and not by the
// address of an <img>. It is shown as a data: address, which the CSP of the
// site already allows for images (a blob: address would need one more source).
export const getMyRequestPhoto = (id, size = 'thumbnail') =>
    api
        .get(`/zone-requests/${id}/${size === 'photo' ? 'photo' : 'photo/thumbnail'}`, { responseType: 'blob', slowNotice: false })
        .then(({ data }) => dataUrlOf(data));

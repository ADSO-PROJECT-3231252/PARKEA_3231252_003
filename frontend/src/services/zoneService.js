import api from './api';

export const getZones = () => api.get('/zones');
export const getZone = (id) => api.get(`/zones/${id}`);

// #375: how many spots of the zone are free for some hours, with the same
// values as POST /reservations: { startTime, endTime }, or { startTime,
// openEnded: true } for a stay without an exit time. HU-31: also the
// vehicleType whose spots are counted. `signal` cancels the request when the
// hours change again before it answers.
export const getAvailabilityForHours = (id, hours, { signal } = {}) =>
    api.get(`/zones/${id}/availability`, { params: hours, signal });

// HU-19: admin list with active and inactive zones, and the activate/deactivate toggle
export const getAllZones = () => api.get('/zones/all');
export const toggleZone = (id, isActive) => api.patch(`/zones/${id}/toggle`, { isActive });

// HU-20: create a zone (admin)
export const createZone = (zone) => api.post('/zones', zone);

// HU-21: edit a zone (admin)
export const updateZone = (id, zone) => api.put(`/zones/${id}`, zone);

// HU-35 (#489): the photo of a zone. Its administrator uploads it (the photo
// and its small version in base64, made by utils/photoResize.js) and removes
// it; the super admin removes it too. Both answer the new photoVersion.
export const uploadZonePhoto = (id, { photo, thumbnail }) => api.put(`/zones/${id}/photo`, { photo, thumbnail });
export const removeZonePhoto = (id) => api.delete(`/zones/${id}/photo`);

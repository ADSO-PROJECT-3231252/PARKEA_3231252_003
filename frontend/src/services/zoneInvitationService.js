import api from './api';

// HU-38 (#494): the invitations to administer a zone.

// "Mis invitaciones" (user session): the ones the account can still answer
// and the accepted ones that wait for the super admin
export const getMyInvitations = () => api.get('/zone-invitations');
export const acceptInvitation = (id) => api.post(`/zone-invitations/${id}/accept`);
export const rejectInvitation = (id) => api.post(`/zone-invitations/${id}/reject`);

// "Administradores" of a zone in "Mi parqueadero" (a zone administrator):
// short names, never an email, and only the accepted invitations
export const getZoneAdminsForPanel = (zoneId) => api.get(`/my-parking/zones/${zoneId}/admins`);
export const inviteFromPanel = (zoneId, email) => api.post(`/my-parking/zones/${zoneId}/invitations`, { email });

// The super admin: the administrators and open invitations of any zone,
// inviting (no approval needed) and removing one administrator from one zone
export const getZoneAdmins = (zoneId) => api.get(`/admin/zones/${zoneId}/admins`);
export const inviteToZone = (zoneId, email) => api.post(`/admin/zones/${zoneId}/invitations`, { email });
export const removeZoneAdmin = (zoneId, userId) => api.delete(`/admin/zones/${zoneId}/admins/${userId}`);

// "Unirse a una zona" in "Solicitudes"
export const getJoinRequests = (params) => api.get('/admin/zone-invitations', { params });
export const approveJoinRequest = (id) => api.post(`/admin/zone-invitations/${id}/approve`);
export const rejectJoinRequest = (id) => api.post(`/admin/zone-invitations/${id}/reject`);

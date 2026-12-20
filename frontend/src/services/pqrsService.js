import api from './api';

export const createPqrs = (data) => api.post('/pqrs', data);

export const getMyPqrs = () => api.get('/pqrs/mine');

export const getAdminPqrs = (status) =>
    api.get('/admin/pqrs', {
        params: status ? { status } : {},
    });

export const markPqrsInReview = (id) =>
    api.patch(`/admin/pqrs/${id}/review`);

export const answerPqrs = (id, answer) =>
    api.patch(`/admin/pqrs/${id}/answer`, { answer });

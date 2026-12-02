import api from './api';

export const getProfile = () => {
    return api.get('/users/me');
};

export const updateProfile = (data) => {
    return api.put('/users/me', data);
};

export const changePassword = (data) => {
    return api.put('/users/me/password', data);
};

// #376: accept the current version of the terms. An account with TI also
// declares the authorization of the legal representative.
export const acceptTerms = (data) => {
    return api.post('/users/me/terms', data);
};

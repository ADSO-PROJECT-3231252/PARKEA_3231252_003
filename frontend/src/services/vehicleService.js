import api from './api';

export const getVehicles = () => {
    return api.get('/vehicles');
};

// #429: the brands of a vehicle type, as { vehicleType, brands: [{ name, aliases }] },
// for the combobox of the brand
export const getVehicleBrands = (vehicleType, config = {}) => {
    return api.get('/vehicles/brands', { ...config, params: { type: vehicleType } });
};

export const getVehicle = (id) => {
    return api.get(`/vehicles/${id}`);
};

export const createVehicle = (vehicleData) => {
    return api.post('/vehicles', vehicleData);
};

export const updateVehicle = (id, vehicleData) => {
    return api.put(`/vehicles/${id}`, vehicleData);
};

export const setDefaultVehicle = (id) => {
    return api.patch(`/vehicles/${id}/default`);
};

export const deleteVehicle = (id) => {
    return api.delete(`/vehicles/${id}`);
};

// #428: how a vehicle is told apart on the screens. A bicycle has no plate:
// "Mis vehículos" tells it apart by the serial of its frame (its reference).

export const isBicycle = (vehicle) => vehicle?.vehicleType === 'bicycle';

// The names of the buttons of a vehicle and the delete dialog: "placa
// ABC123", or for a bicycle "referencia WTU123-X" or "sin referencia"
export function vehicleIdText(vehicle) {
    if (!isBicycle(vehicle)) return `placa ${vehicle.plate}`;
    return vehicle.frameSerial ? `referencia ${vehicle.frameSerial}` : 'sin referencia';
}

// The text that goes where the plate goes on every other screen: the plate,
// or "Sin placa" for a vehicle without one (a bicycle), and a dash when the
// vehicle is not known. One place, so no screen checks the type by itself.
export const NO_PLATE = 'Sin placa';
export function plateText(vehicle) {
    if (!vehicle) return '—';
    return vehicle.plate || NO_PLATE;
}

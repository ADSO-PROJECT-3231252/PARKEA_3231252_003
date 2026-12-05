// #428: how a vehicle is told apart on the screens. A bicycle has no plate:
// "Mis vehículos" tells it apart by the serial of its frame (its reference).

export const isBicycle = (vehicle) => vehicle?.vehicleType === 'bicycle';

// The names of the buttons of a vehicle and the delete dialog: "placa
// ABC123", or for a bicycle "referencia WTU123-X" or "sin referencia"
export function vehicleIdText(vehicle) {
    if (!isBicycle(vehicle)) return `placa ${vehicle.plate}`;
    return vehicle.frameSerial ? `referencia ${vehicle.frameSerial}` : 'sin referencia';
}

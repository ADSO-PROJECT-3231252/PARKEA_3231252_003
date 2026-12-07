import { Bike, Car, Motorbike, Truck } from 'lucide-react';
import MotocarroIcon from '../components/MotocarroIcon';

// The vehicle types of PARKEA (vehicle_type ENUM of the backend), in the
// order every screen shows them. HU-31: one place for their names and
// icons, so a vehicle, a zone and a spot always say the same: "Moto".
// #428: bicycles and motocarros (tricycle), and the truck is called
// "Vehículo pesado". Every sentence takes the name from here, never written
// by hand.
export const VEHICLE_TYPES = ['car', 'motorcycle', 'bicycle', 'tricycle', 'truck'];

// label: the name of one ("Moto"); plural: in a sentence ("no recibe motos");
// help: what the type takes in, next to its name where it is chosen (#428)
export const VEHICLE_TYPE_INFO = {
    car: { label: 'Carro', plural: 'carros', help: 'Automóvil, campero, camioneta o van', icon: Car },
    motorcycle: { label: 'Moto', plural: 'motos', help: 'Motocicleta', icon: Motorbike },
    bicycle: { label: 'Bicicleta', plural: 'bicicletas', help: 'Sin placa', icon: Bike },
    tricycle: { label: 'Motocarro', plural: 'motocarros', help: 'De tres ruedas, placa como 123ABC', icon: MotocarroIcon },
    truck: { label: 'Vehículo pesado', plural: 'vehículos pesados', help: 'Camión, bus, buseta o volqueta', icon: Truck },
};

// #428: the name with its help, as the select of the vehicle forms shows it:
// "Carro - (Automóvil, campero, camioneta o van)"
export const vehicleTypeOptionLabel = (type) => `${VEHICLE_TYPE_INFO[type].label} - (${VEHICLE_TYPE_INFO[type].help})`;

// The options of the select of a vehicle: [{ value: 'car', label: 'Carro - (…)' }, ...]
export const VEHICLE_TYPE_OPTIONS = VEHICLE_TYPES.map((value) => ({ value, label: vehicleTypeOptionLabel(value) }));

// The names alone, as a lookup table: { car: 'Carro', ... }
export const VEHICLE_TYPE_LABELS = Object.fromEntries(VEHICLE_TYPES.map((value) => [value, VEHICLE_TYPE_INFO[value].label]));

// The name of a type, or the value itself when it is not one of PARKEA
export const vehicleTypeLabel = (type) => VEHICLE_TYPE_INFO[type]?.label ?? type;
export const vehicleTypePlural = (type) => VEHICLE_TYPE_INFO[type]?.plural ?? type;

// HU-31 AC-03: a spot is always shown with its type, since the spots are
// numbered per type (car 3 and motorcycle 3 are two spots). spotText is the
// value of a field already called "Cupo" ("3 · Moto"); spotLabel says it
// alone ("Cupo 3 · Moto"). Without its type, only the number.
export const spotText = (spotNumber, vehicleType) => {
    const number = spotNumber ?? '—';
    return vehicleType ? `${number} · ${vehicleTypeLabel(vehicleType)}` : `${number}`;
};
export const spotLabel = (spotNumber, vehicleType) => `Cupo ${spotText(spotNumber, vehicleType)}`;

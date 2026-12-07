import { plateText } from '../utils/vehicleIdentity';

// #428: the plate of a vehicle in the font of the plates, or "Sin placa" in
// normal text, since it is not a plate (plateText decides which). className
// adds the size and the color of each screen.
export default function PlateText({ vehicle, className = '' }) {
    const font = vehicle?.plate ? 'font-mono' : 'font-sans';
    return <span className={`${font} ${className}`.trim()}>{plateText(vehicle)}</span>;
}

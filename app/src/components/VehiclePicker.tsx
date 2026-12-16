import type { VehicleType } from '../data/types';
import { VEHICLE_PROFILES, VEHICLE_TYPES } from '../lib/vehicleProfile';
import { strings } from '../strings';

type VehiclePickerProps = {
  value: VehicleType;
  onChange: (type: VehicleType) => void;
  name?: string;
};

export function VehiclePicker({ value, onChange, name = 'vehicle-type' }: VehiclePickerProps) {
  return (
    <fieldset className="vehicle-picker">
      <legend className="vehicle-picker__legend">{strings.vehicle.pickerLabel}</legend>
      {VEHICLE_TYPES.map((type) => (
        <label key={type} className="vehicle-picker__option">
          <input
            type="radio"
            name={name}
            value={type}
            checked={value === type}
            onChange={() => onChange(type)}
          />
          <span className="vehicle-picker__text">
            <span className="vehicle-picker__name">{strings.vehicle.types[type]}</span>
            <span className="vehicle-picker__hint">
              {strings.vehicle.alertsFrom[VEHICLE_PROFILES[type].alertsFrom]}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

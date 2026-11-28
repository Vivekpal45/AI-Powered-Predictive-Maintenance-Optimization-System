# Thermal Management & Heat Dissipation SOP (SOP-102)

## 1. Heat Dissipation Failure (HDF) Criteria
- Heat dissipation failure occurs when the temperature difference between process temperature and ambient air temperature (`temp_diff_c`) drops below 8.6 °C while rotational speed (`rpm`) is below 1380 RPM.
- When cooling airflow drops at low RPM, heat accumulates inside the motor stator and spindle housing.

## 2. Cooling System Troubleshooting Steps
- Inspect intake air filters and cooling fins for dust or coolant mist blockage; clean with compressed air (max 4 bar).
- Verify cooling fan impeller rotation and check coolant pump flow rate (minimum 12 L/min).
- If ambient air temperature (`air_temp_c`) exceeds 34 °C, activate auxiliary enclosure chiller units.
- Emergency rule: If `process_temp_c` exceeds 43 °C with low RPM, initiate controlled cooldown cycle before resuming load.
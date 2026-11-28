import pandas as pd
import numpy as np

# 1. Load raw dataset
df = pd.read_csv("data/ai4i2020.csv")

print("=== DATASET OVERVIEW ===")
print("Shape:", df.shape)
print("\nMissing Values:\n", df.isnull().sum())
print("\nDuplicate Rows:", df.duplicated().sum())
print("\nMachine Failure Distribution:\n", df["Machine failure"].value_counts())

# 2. Rename columns to clean snake_case format
df = df.rename(columns={
    "UDI": "udi",
    "Product ID": "product_id",
    "Type": "machine_type",
    "Air temperature [K]": "air_temp_k",
    "Process temperature [K]": "process_temp_k",
    "Rotational speed [rpm]": "rpm",
    "Torque [Nm]": "torque",
    "Tool wear [min]": "tool_wear",
    "Machine failure": "machine_failure",
    "TWF": "twf",
    "HDF": "hdf",
    "PWF": "pwf",
    "OSF": "osf",
    "RNF": "rnf"
})

# 3. Feature Engineering
# Convert Kelvin to Celsius for easier human readability
df["air_temp_c"] = (df["air_temp_k"] - 273.15).round(2)
df["process_temp_c"] = (df["process_temp_k"] - 273.15).round(2)

# Temperature difference between process and ambient air
df["temp_diff_c"] = (df["process_temp_c"] - df["air_temp_c"]).round(2)

# Mechanical Power (Watts) = Torque (Nm) * Angular Velocity (rad/s)
df["power_w"] = (df["torque"] * (df["rpm"] * 2 * np.pi / 60)).round(2)

# Encode machine quality type (L=0, M=1, H=2)
type_map = {"L": 0, "M": 1, "H": 2}
df["machine_type_encoded"] = df["machine_type"].map(type_map)

# 4. Drop non-sensor identifier columns for ML readiness
cleaned_df = df.drop(columns=["udi", "product_id", "air_temp_k", "process_temp_k"])

# 5. Save cleaned dataset
cleaned_df.to_csv("data/cleaned_ai4i2020.csv", index=False)
print("\nCleaned dataset saved successfully to: data/cleaned_ai4i2020.csv")
print("Final Columns:", list(cleaned_df.columns))
import {
  BODY_METRIC_FIELDS,
  type AppointmentStatus,
  type BodyMetric,
  type BodyMetricField,
  type ImageKind,
} from "./api";

export const PRIMARY_BUTTON =
  "px-4 py-2 bg-emerald-900 text-stone-50 text-sm hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed";
export const INPUT = "mt-1 w-full border border-stone-300 px-3 py-2 text-sm bg-white";

export const KIND_LABEL: Record<ImageKind, string> = {
  tamizaje: "Tamizaje",
  evolucion: "Evolución",
  otro: "Otro",
};
export const KIND_BADGE: Record<ImageKind, string> = {
  tamizaje: "bg-emerald-100 text-emerald-800",
  evolucion: "bg-blue-100 text-blue-700",
  otro: "bg-stone-100 text-stone-600",
};

export const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  "pendiente",
  "contactada",
  "agendada",
  "cancelada",
];
export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  pendiente: "Pendiente",
  contactada: "Contactada",
  agendada: "Agendada",
  cancelada: "Cancelada",
};
/** Badge colors per the task spec: amber / blue / green / stone. */
export const STATUS_BADGE: Record<AppointmentStatus, string> = {
  pendiente: "bg-amber-100 text-amber-700",
  contactada: "bg-blue-100 text-blue-700",
  agendada: "bg-green-100 text-green-700",
  cancelada: "bg-stone-100 text-stone-600",
};

/** Row property (camelCase, GET) for one of the 17 wire fields. */
export type MetricValueKey = Exclude<
  keyof BodyMetric,
  "id" | "customerId" | "measuredAt" | "source" | "notes" | "createdAt"
>;

export interface MetricFieldDef {
  field: BodyMetricField; // wire name (snake_case, POST body)
  key: MetricValueKey; // row property (camelCase, GET response)
  label: string;
  unit?: string;
}

/** Spanish labels for the 17 RENPHO-style fields (badge + form share them). */
export const METRIC_FIELDS: MetricFieldDef[] = [
  { field: "weight_kg", key: "weightKg", label: "Peso", unit: "kg" },
  { field: "bmi", key: "bmi", label: "IMC" },
  { field: "body_fat_pct", key: "bodyFatPct", label: "Grasa corporal", unit: "%" },
  { field: "fat_mass_kg", key: "fatMassKg", label: "Masa de grasa", unit: "kg" },
  {
    field: "subcutaneous_fat_pct",
    key: "subcutaneousFatPct",
    label: "Grasa subcutánea",
    unit: "%",
  },
  { field: "visceral_fat", key: "visceralFat", label: "Grasa visceral" },
  { field: "muscle_pct", key: "musclePct", label: "Músculo", unit: "%" },
  { field: "muscle_mass_kg", key: "muscleMassKg", label: "Masa muscular", unit: "kg" },
  {
    field: "skeletal_muscle_pct",
    key: "skeletalMusclePct",
    label: "Músculo esquelético",
    unit: "%",
  },
  {
    field: "skeletal_muscle_mass_kg",
    key: "skeletalMuscleMassKg",
    label: "Masa muscular esquelética",
    unit: "kg",
  },
  { field: "bone_pct", key: "bonePct", label: "Hueso", unit: "%" },
  { field: "bone_mass_kg", key: "boneMassKg", label: "Masa ósea", unit: "kg" },
  {
    field: "fat_free_mass_kg",
    key: "fatFreeMassKg",
    label: "Masa libre de grasa",
    unit: "kg",
  },
  { field: "metabolic_age", key: "metabolicAge", label: "Edad metabólica" },
  { field: "bmr_kcal", key: "bmrKcal", label: "BMR", unit: "kcal" },
  { field: "water_pct", key: "waterPct", label: "Agua", unit: "%" },
  { field: "protein_pct", key: "proteinPct", label: "Proteína", unit: "%" },
];

/** "2026-01-10" → fecha local; un timestamp ISO → fecha y hora local. */
export function formatDateTime(value: string): string {
  const dateOnly = value.length <= 10;
  const date = dateOnly ? new Date(`${value}T00:00:00`) : new Date(value);
  return dateOnly ? date.toLocaleDateString() : date.toLocaleString();
}

/** File → data URI (the wire `data` field the backend proxy accepts). */
export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo"));
    reader.readAsDataURL(file);
  });
}

export function emptyMetricForm(): Record<BodyMetricField, string> {
  return Object.fromEntries(
    BODY_METRIC_FIELDS.map((f) => [f, ""]),
  ) as Record<BodyMetricField, string>;
}

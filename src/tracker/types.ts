// Ironnote data model. Every record carries `updatedAt` (ms) and an optional
// `deleted` flag so copies on different machines can be merged record by
// record (newest change wins).

export type BodyPart =
  | 'Core' | 'Arms' | 'Back' | 'Chest' | 'Legs' | 'Shoulders' | 'Other' | 'Olympic' | 'Full Body' | 'Cardio';

export type Category =
  | 'Barbell' | 'Dumbbell' | 'Machine/Other' | 'Weighted Bodyweight' | 'Assisted Bodyweight'
  | 'Reps Only' | 'Cardio' | 'Duration';

export const BODY_PARTS: BodyPart[] = ['Core', 'Arms', 'Back', 'Chest', 'Legs', 'Shoulders', 'Other', 'Olympic', 'Full Body', 'Cardio'];
export const CATEGORIES: Category[] = ['Barbell', 'Dumbbell', 'Machine/Other', 'Weighted Bodyweight', 'Assisted Bodyweight', 'Reps Only', 'Cardio', 'Duration'];

interface Rec { id: string; updatedAt: number; deleted?: boolean }

export interface Exercise extends Rec {
  name: string;
  bodyPart: BodyPart;
  category: Category;
  instructions?: string;
  custom?: boolean;
}

export type SetKind = 'normal' | 'warmup' | 'drop' | 'failure';

export interface SetEntry {
  id: string;
  kind: SetKind;
  weight?: number;   // always stored in kg
  reps?: number;
  distance?: number; // km
  seconds?: number;
  rpe?: number;
  done: boolean;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  note?: string;
  restSeconds: number;
  supersetId?: string;
  sets: SetEntry[];
}

export interface Workout extends Rec {
  name: string;
  startedAt: number;
  finishedAt?: number;
  note?: string;
  templateId?: string;
  exercises: WorkoutExercise[];
}

export interface Template extends Rec {
  name: string;
  folderId?: string;
  note?: string;
  archived?: boolean;
  exercises: WorkoutExercise[];
}

export interface Folder extends Rec { name: string; order: number }

export type MeasureKey =
  | 'weight' | 'bodyfat' | 'calories'
  | 'neck' | 'shoulders' | 'chest' | 'bicepL' | 'bicepR' | 'forearmL' | 'forearmR'
  | 'upperAbs' | 'waist' | 'lowerAbs' | 'hips' | 'thighL' | 'thighR' | 'calfL' | 'calfR';

export interface Measurement extends Rec { key: MeasureKey; value: number; at: number }

export interface SyncSettings {
  folderEnabled: boolean;
  folderName?: string;      // shown in the UI
  folderPath?: string;      // desktop app only
  writeCsv: boolean;
  serverEnabled: boolean;
  serverUrl: string;
  serverToken: string;
  lastFolderSync?: number;
  lastServerSync?: number;
  lastError?: string;
}

export interface Settings {
  profileName: string;
  weightUnit: 'kg' | 'lb';
  distanceUnit: 'km' | 'mi';
  sizeUnit: 'cm' | 'in';
  weekStart: 0 | 1;
  theme: 'dark' | 'light' | 'system';
  defaultRest: number;
  weeklyGoal: number;
  previousFrom: 'any' | 'template';
  sync: SyncSettings;
}

export interface Db {
  format: 'ironnote';
  version: 1;
  deviceId: string;
  exercises: Exercise[];
  workouts: Workout[];
  templates: Template[];
  folders: Folder[];
  measurements: Measurement[];
  settings: Settings;
  settingsUpdatedAt: number;
}

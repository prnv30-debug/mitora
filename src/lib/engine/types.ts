export type Muscle =
  | 'quads' | 'hamstrings' | 'glutes' | 'calves'
  | 'chest' | 'back' | 'front_delts' | 'side_delts' | 'rear_delts'
  | 'biceps' | 'triceps' | 'forearms' | 'abs';

export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'other';
export type Role = 'coach' | 'athlete';
export type Pain = 'none' | 'mild' | 'sharp';

export interface Exercise {
  id: string;
  name: string;
  primary: Muscle[];
  secondary: Muscle[];
  equipment: Equipment;
}

export interface Prescription {
  id: string;
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
  rirByWeek: number[]; // index 0 = week 1
  loadKg: number;
  stepKg: number;
  restSec: number;
  notes?: string;
}

export interface DayPlan {
  id: string;
  name: string; // e.g. "Pull"
  prescriptions: Prescription[];
}

export interface Mesocycle {
  id: string;
  workspaceId: string;
  name: string;
  weeks: number;
  days: DayPlan[];
  createdBy: string;
  createdAt: string;
}

export interface Assignment {
  id: string;
  mesocycleId: string;
  athleteId: string;
  startDate: string; // ISO date
  active: boolean;
}

export interface SetLog {
  id: string;
  sessionId: string;
  prescriptionId: string;
  exerciseId: string;
  setIndex: number; // 0-based
  weightKg: number;
  reps: number;
  rir: number; // 0-5
  completed: boolean;
  pain: Pain;
  loggedAt: string;
}

export interface Session {
  id: string;
  assignmentId: string;
  athleteId: string;
  mesocycleId: string;
  week: number; // 1-based
  dayId: string;
  date: string; // ISO date
  status: 'planned' | 'in_progress' | 'done' | 'skipped';
  note?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  createdAt: string;
}

export interface Membership {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  joinedAt: string;
}

export interface ProgressionDecision {
  action: 'increase' | 'hold_reps' | 'hold' | 'reduce' | 'deload';
  nextLoadKg: number;
  nextRepTarget: string; // e.g. "8-10"
  reason: string;
}

export interface MuscleTarget {
  muscle: Muscle;
  mev: number;
  mavLow: number;
  mavHigh: number;
  mrv: number;
}

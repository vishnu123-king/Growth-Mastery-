import { User, UserRole } from "../../src/types";

export const VALID_ROLES: readonly UserRole[] = ["student", "teacher", "admin"] as const;

export type AppPermission =
  | "student:dashboard"
  | "student:courses"
  | "student:tutor"
  | "student:assessments"
  | "student:progress"
  | "teacher:portal"
  | "courses:create"
  | "courses:manage"
  | "resources:manage"
  | "reports:view"
  | "admin:users"
  | "admin:roles"
  | "admin:reports"
  | "admin:config"
  | "admin:features"
  | "admin:claims";

const ROLE_PERMISSION_MAP: Record<UserRole, readonly AppPermission[]> = {
  student: [
    "student:dashboard",
    "student:courses",
    "student:tutor",
    "student:assessments",
    "student:progress",
  ],
  teacher: [
    "student:dashboard",
    "student:courses",
    "student:tutor",
    "student:assessments",
    "student:progress",
    "teacher:portal",
    "courses:create",
    "courses:manage",
    "resources:manage",
    "reports:view",
  ],
  admin: [
    "student:dashboard",
    "student:courses",
    "student:tutor",
    "student:assessments",
    "student:progress",
    "teacher:portal",
    "courses:create",
    "courses:manage",
    "resources:manage",
    "reports:view",
    "admin:users",
    "admin:roles",
    "admin:reports",
    "admin:config",
    "admin:features",
    "admin:claims",
  ],
};

export function normalizeRole(input: unknown): UserRole {
  const val = String(input ?? "").trim().toLowerCase();
  if (val === "admin" || val === "teacher" || val === "student") {
    return val;
  }
  return "student";
}

export function hasRole(userRole: UserRole | undefined, allowedRoles: readonly UserRole[]): boolean {
  if (!userRole) return false;
  return allowedRoles.includes(userRole);
}

export function hasPermission(userRole: UserRole | undefined, permission: AppPermission): boolean {
  if (!userRole) return false;
  return ROLE_PERMISSION_MAP[userRole]?.includes(permission) ?? false;
}

export function sanitizeUserForClient(user: User): User {
  const { passwordHash: _omitted, ...safe } = user;
  return safe;
}

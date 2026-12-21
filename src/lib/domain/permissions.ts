import { DEFAULT_ROLE_PERMISSIONS, OPERATIONS, ROLES } from "../constants";
import type { Member, Operation, Role, RolePermission } from "../types";

export function isPermissionLocked(role: Role, operation: Operation): { locked: boolean; fixedValue: boolean } {
  // 4.3: 「自分の申請」（全員○固定）、「権限設定」（会計のみ○固定）、会計列は常にすべて○固定
  if (operation === "own_requests") {
    return { locked: true, fixedValue: true };
  }
  if (operation === "manage_permissions") {
    return { locked: true, fixedValue: role === "会計" };
  }
  if (role === "会計") {
    return { locked: true, fixedValue: true };
  }
  return { locked: false, fixedValue: false };
}

export function buildPermissionMapForRole(role: Role, rows: RolePermission[]): Record<Operation, boolean> {
  const result = { ...DEFAULT_ROLE_PERMISSIONS[role] };
  for (const row of rows) {
    if (row.role === role) {
      result[row.operation] = row.allowed;
    }
  }
  // Enforce fixed rules unconditionally
  for (const op of OPERATIONS) {
    const lock = isPermissionLocked(role, op.key);
    if (lock.locked) {
      result[op.key] = lock.fixedValue;
    }
  }
  return result;
}

export function buildFullPermissionMatrix(rows: RolePermission[]): Record<Role, Record<Operation, boolean>> {
  const matrix = {} as Record<Role, Record<Operation, boolean>>;
  for (const role of ROLES) {
    matrix[role] = buildPermissionMapForRole(role, rows);
  }
  return matrix;
}

/**
 * 4.5 安全策: 権限者が0名にならないことを検証
 * - 会計が0名になる変更は不可
 * - 会計・会計補佐が0名になる変更は不可
 * - 管理者が0名になる変更は不可
 */
export function validateMinimumAuthorities(members: Pick<Member, "id" | "role" | "is_admin" | "status">[]): void {
  const active = members.filter((m) => m.status === "active");
  const kaikeiCount = active.filter((m) => m.role === "会計").length;
  if (kaikeiCount === 0) {
    throw new Error("会計が0名になる変更はできません。別の団員を会計に設定してから変更してください。");
  }
  const approverCount = active.filter((m) => m.role === "会計" || m.role === "会計補佐").length;
  if (approverCount === 0) {
    throw new Error("会計・会計補佐が0名になる変更はできません。");
  }
  const adminCount = active.filter((m) => m.is_admin).length;
  if (adminCount === 0) {
    throw new Error("管理者が0名になる変更はできません。別の団員に管理者ステータスを付与してから解除してください。");
  }
}

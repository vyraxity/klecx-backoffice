"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  createCustomRole,
  updateCustomRole,
  type RoleInput,
} from "@/server/services/roles";

/** Roles screen actions (`admins.manage` + step-up, checked by the services). */

export async function createRoleAction(input: RoleInput) {
  return runAdminAction((actor) => createCustomRole(actor, input));
}

export async function updateRoleAction(roleId: string, input: RoleInput) {
  return runAdminAction((actor) => updateCustomRole(actor, roleId, input));
}

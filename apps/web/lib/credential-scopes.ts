export const permissionModules = [
  { label: "Timeline 简报", detail: "发布、更新简报", read: "reports:read", write: "reports:write" },
  { label: "Todo 任务", detail: "新建、更新、归档任务", read: "todos:read", write: "todos:write", writeNeedsRead: true },
  { label: "Milestone 里程碑", detail: "制定计划、关联工作、记录指标和进展", read: "milestones:read", write: "milestones:write", writeNeedsRead: true },
  { label: "Calendar 日历", detail: "新建、更新、归档日历节点", read: "calendar:read", write: "calendar:write", writeNeedsRead: true },
  { label: "Context 知识", detail: "新建、更新、归档知识", read: "context:read", write: "context:write", writeNeedsRead: true },
  { label: "评论与协作", detail: "发表评论、处理协作请求", read: null, write: "comments:write" },
  { label: "Activity 动态", detail: "查看动态和收件箱，管理关注和已读状态", read: "activity:read", write: "activity:write", writeNeedsRead: true },
] as const;
type PermissionModule = (typeof permissionModules)[number];

export function hasBusinessRead(scopes: string[]) {
  return permissionModules.some(({ read }) =>
    read && read !== "activity:read" && scopes.includes(read),
  );
}

export function toggleScope(scopes: string[], module: PermissionModule, action: "read" | "write", checked: boolean) {
  const scope = module[action];
  if (!scope) return scopes;
  const needsRead = "writeNeedsRead" in module;
  if (!checked) {
    return scopes.filter((value) =>
      value !== scope && !(needsRead && action === "read" && value === module.write),
    );
  }
  const next = new Set(scopes);
  if (needsRead && action === "write") next.add(module.read);
  next.add(scope);
  return [...next];
}

export function scopeChanges(original: string[], draft: string[]) {
  const added = draft.filter((value) => !original.includes(value));
  const removed = original.filter((value) => !draft.includes(value));
  return { added, removed, changed: added.length + removed.length > 0 };
}

const validScopes = new Set<string>(permissionModules.flatMap(({ read, write }) =>
  read ? [read, write] : [write],
));

function validScopeSet(list: unknown): list is string[] {
  if (!Array.isArray(list) || list.length > validScopes.size || new Set(list).size !== list.length
    || !list.every((scope) => validScopes.has(scope)) || !hasBusinessRead(list)) return false;
  return permissionModules.every((module) =>
    !("writeNeedsRead" in module) || !list.includes(module.write) || list.includes(module.read),
  );
}

// Never trust a pasted or linked summary of changes. Recompute it from the
// same exact sets that the server compares under the token's row lock.
export function permissionReview(path: string, body?: Record<string, unknown>) {
  if (!/^\/tokens\/[0-9a-f]{32}$/.test(path) || !body ||
    Object.keys(body).some((key) => !["scopes", "expected_scopes", "confirm_expansion"].includes(key)) ||
    !validScopeSet(body.expected_scopes) || !validScopeSet(body.scopes)) {
    throw new Error("Invalid permission request");
  }
  const { added, removed, changed } = scopeChanges(body.expected_scopes, body.scopes);
  if (!changed || body.confirm_expansion !== (added.length > 0)) {
    throw new Error("Invalid permission changes");
  }
  return { id: path.slice("/tokens/".length), expected: body.expected_scopes, added, removed };
}

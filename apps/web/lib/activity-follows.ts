import { request } from "./types";

export type ActivityFollow = { kind: "project" | "member" | "report" | "todo"; target_id: string; title?: string };

export function listActivityFollows() {
  return request<{ items: ActivityFollow[] }>("/activity/follows");
}

export const activityFollowsChanged = "coflow:activity-follows-changed";

export async function setActivityFollow(kind: ActivityFollow["kind"], id: string, following: boolean) {
  const result = await request<{ following: boolean }>(`/activity/follows/${kind}/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ following }),
  });
  window.dispatchEvent(new Event(activityFollowsChanged));
  return result;
}

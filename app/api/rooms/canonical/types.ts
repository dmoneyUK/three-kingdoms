export type ReadControlRow = {
  room_uuid: string;
  room_protocol: number;
  control_protocol: number | null;
  lifecycle: string | null;
  projection_revision: number | null;
  invalid_scope: 0 | 1;
};

export type Control =
  | { kind: "legacy"; roomUuid: string; protocol: 0 }
  | { kind: "protected"; roomUuid: string; protocol: 1; projectionRevision: number }
  | { kind: "missing" | "unsupported" | "invalid_control" };

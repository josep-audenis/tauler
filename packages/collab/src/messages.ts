import { ColorSchema, IdSchema, type TaulerIssue } from "@tauler/core";
import { z } from "zod";
import { ChangeSchema } from "./change.js";

const Version = z.int().min(0);
/** Commands in one change of a client. The server's own changes have no limit. */
const MAX_COMMANDS = 1000;
const Presence = {
  name: z.string().max(100),
  color: ColorSchema,
  /** The widget this person has selected. */
  selected: IdSchema.nullable(),
};
const Issue = z.object({
  code: z.string(),
  message: z.string(),
  path: z.string(),
  severity: z.enum(["error", "warning"]),
  details: z.record(z.string(), z.unknown()).optional(),
}) as z.ZodType<TaulerIssue>;

/** What a client sends. `version`: the one its document is at. */
export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("change"),
    version: Version,
    change: ChangeSchema.refine(
      (change) => !("commands" in change) || change.commands.length <= MAX_COMMANDS,
    ),
  }),
  /** Asks for the changes since `version`. */
  z.strictObject({ type: z.literal("catchup"), version: Version }),
  z.strictObject({ type: z.literal("presence"), ...Presence }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/** What the hub sends. */
export const HubMessageSchema = z.discriminatedUnion("type", [
  /** The first message of a connection, and the answer to a client too far behind for the log. */
  z.object({
    type: z.literal("snapshot"),
    clientID: z.int(),
    version: Version,
    document: z.unknown(),
  }),
  /** Accepted changes, to everyone; `version` is the one before them. */
  z.object({ type: z.literal("changes"), version: Version, changes: z.array(ChangeSchema) }),
  /** The client's change was not made. REVISION_CONFLICT: it was behind, and may send it again. */
  z.object({ type: z.literal("refused"), version: Version, errors: z.array(Issue).min(1) }),
  z.object({ type: z.literal("presence"), clientID: z.int(), ...Presence }),
  z.object({ type: z.literal("left"), clientID: z.int() }),
]);
export type HubMessage = z.infer<typeof HubMessageSchema>;

/** Another person on the dashboard. */
export type Peer = Omit<Extract<HubMessage, { type: "presence" }>, "type">;

/** The message in `text`, or undefined when it is not one. */
export function read<T>(schema: z.ZodType<T>, text: string): T | undefined {
  try {
    return schema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

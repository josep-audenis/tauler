import { issue, pointer, type TaulerIssue } from "@tauler/core";
import { z } from "zod";

/**
 * A validator of any library with the Standard Schema interface (https://standardschema.dev):
 * Zod, Valibot, ArkType and others, or an object written by hand.
 */
export interface StandardSchema<Output = unknown> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: { readonly input: unknown; readonly output: Output } | undefined;
  };
}

export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] };

export interface StandardIssue {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
}

/** Validate `value`; a synchronous schema answers at once. */
export const validateStandard = <Output>(schema: StandardSchema<Output>, value: unknown) =>
  schema["~standard"].validate(value);

/** Path of an issue from the validated value, as keys. */
export const issuePath = (i: StandardIssue) =>
  (i.path ?? []).map((p) => String(typeof p === "object" ? p.key : p));

export function fromStandardIssues(
  issues: readonly StandardIssue[],
  basePath: string,
  code: string,
): TaulerIssue[] {
  return issues.map((i) =>
    issue(
      code,
      i.message,
      basePath + pointer(...issuePath(i)),
      "code" in i ? { zodCode: i.code } : undefined,
    ),
  );
}

/** What agents are told a query looks like: the adapter's own JSON Schema, or its Zod schema's. */
export function queryJsonSchema(adapter: {
  querySchema: StandardSchema;
  queryJsonSchema?: Record<string, unknown>;
}): Record<string, unknown> | undefined {
  if (adapter.queryJsonSchema) return adapter.queryJsonSchema;
  return "_zod" in adapter.querySchema
    ? z.toJSONSchema(adapter.querySchema as unknown as z.ZodType, {
        io: "input",
        unrepresentable: "any",
      })
    : undefined;
}

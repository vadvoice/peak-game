import { z } from 'zod';

export type ParseIssue = {
  path: string;
  message: string;
};

/** Flatten Zod issues for logs and API error `details`. */
export function formatZodIssues(
  error: z.ZodError,
): readonly ParseIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.join('.') : '(root)',
    message: issue.message,
  }));
}

/**
 * Parse unknown JSON at app boundaries. Throws `Error` with flattened issues.
 * API routes: catch and map to `ApiErrorSchema` + 400.
 */
export function parseOrThrow<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  data: unknown,
): z.infer<TSchema> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const summary = formatZodIssues(result.error)
    .map((i) => `${i.path}: ${i.message}`)
    .join('; ');
  throw new Error(`Validation failed: ${summary}`);
}
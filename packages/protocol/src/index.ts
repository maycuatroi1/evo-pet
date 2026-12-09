import { z } from "zod";

const MAX_CONTENT_BYTES = 524288;

export const slug = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/);

const httpUrl = z.url().regex(/^https?:\/\//);
const timestamp = z.iso.datetime({ offset: true });

export const noteKind = z.enum(["decide", "do", "fyi", "step", "visual"]);
export const noteSize = z.enum(["small", "medium", "large"]);
export const stepStatus = z.enum(["pending", "running", "done", "failed", "skipped"]);

export const option = z.strictObject({
  id: slug,
  label: z.string().min(1).max(80),
});

export const reply = z.strictObject({ url: httpUrl });

export const step = z.strictObject({
  id: slug,
  label: z.string().min(1).max(120),
  status: stepStatus.default("pending"),
});

export const note = z
  .strictObject({
    kind: noteKind,
    key: slug,
    title: z.string().min(1).max(200),
    body: z.string().max(MAX_CONTENT_BYTES).optional(),
    source: z.string().min(1).max(80).optional(),
    link: httpUrl.optional(),
    urgent: z.boolean().default(false),
    due: timestamp.optional(),
    options: z.array(option).min(1).max(8).optional(),
    recommended: slug.optional(),
    reply: reply.optional(),
    steps: z.array(step).min(1).max(50).optional(),
    content: z.string().max(MAX_CONTENT_BYTES).optional(),
    size: noteSize.default("medium"),
  })
  .superRefine((n, ctx) => {
    const need = (field: string) =>
      ctx.addIssue({ code: "custom", path: [field], message: `${field} is required` });
    if (n.kind === "decide" && !n.options) need("options");
    if (n.kind === "step" && !n.steps) need("steps");
    if (n.kind === "visual" && n.body === undefined && n.content === undefined) need("body");
    if (n.recommended !== undefined && !n.options) need("options");
  });

export const stepUpdate = z.strictObject({
  status: stepStatus,
  detail: z.string().max(500).optional(),
});

export const answer = z
  .strictObject({
    key: slug,
    option: slug.optional(),
    text: z.string().min(1).max(4000).optional(),
    answered_at: timestamp,
  })
  .refine((a) => a.option !== undefined || a.text !== undefined, {
    message: "option or text is required",
  });

export const chatMessage = z.strictObject({
  id: slug,
  chat: slug,
  from: z.enum(["owner", "source"]),
  name: z.string().min(1).max(80).optional(),
  text: z.string().min(1).max(8000),
  sent_at: timestamp,
});

export type NoteKind = z.infer<typeof noteKind>;
export type Note = z.infer<typeof note>;
export type StepUpdate = z.infer<typeof stepUpdate>;
export type Answer = z.infer<typeof answer>;
export type ChatMessage = z.infer<typeof chatMessage>;

export const schemas = { Note: note, StepUpdate: stepUpdate, Answer: answer, ChatMessage: chatMessage };

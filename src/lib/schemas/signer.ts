import { z } from "zod";

import {
  MAX_COPY_RECIPIENTS_PER_ENVELOPE,
  MAX_SIGNERS_CEILING,
  recipientRoles,
  signatureMeanings,
  signerStatuses,
} from "../types/domain.ts";
import { isValidBrazilPhone, normalizeBrazilPhone } from "../phone.ts";
import { isValidTaxId, normalizeTaxId } from "../tax-id.ts";
import {
  emailSchema,
  idSchema,
  nameSchema,
  optionalTrimmedString,
  unixTimestampSchema,
} from "./common.ts";

export const signerStatusSchema = z.enum(signerStatuses);
export const recipientRoleSchema = z.enum(recipientRoles);
export const duplicateSignerEmailMessage =
  "Cada signatário deve ter um endereço de e-mail único.";
export const duplicateCopyRecipientEmailMessage =
  "Este endereço já é um signatário ou um destinatário em cópia.";
export const invalidTaxIdMessage = "Informe um CPF ou CNPJ válido.";
export const invalidPhoneMessage =
  "Informe um número de WhatsApp válido com DDD (ex.: (11) 99999-9999).";

export const optionalPhoneSchema = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .transform((value) => {
    if (value === null || value === "") {
      return null;
    }
    return value;
  })
  .refine((value) => value === null || isValidBrazilPhone(value), {
    message: invalidPhoneMessage,
  })
  .transform((value) => (value === null ? null : normalizeBrazilPhone(value)))
  .optional();

export const optionalTaxIdSchema = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .transform((value) => {
    if (value === null || value === "") {
      return null;
    }
    return value;
  })
  .refine((value) => value === null || isValidTaxId(value), {
    message: invalidTaxIdMessage,
  })
  .transform((value) => (value === null ? null : normalizeTaxId(value)))
  .optional();

/** Someone who receives the finished document without signing it. */
export const copyRecipientSchema = z.object({
  id: idSchema.optional(),
  name: nameSchema,
  email: emailSchema,
});

export const draftSignerSchema = z.object({
  id: idSchema.optional(),
  envelopeId: idSchema.optional(),
  name: nameSchema,
  email: emailSchema,
  signOrder: z.number().int().positive().optional(),
  // A signer, or an approver who reviews the document and approves or
  // rejects it without fields of their own. Left out means a signer.
  role: recipientRoleSchema.optional(),
  // The step of the signing order this signer is in. Signers who share a
  // step sign at the same time; see signing-steps.ts. Left out for every
  // signer, they sign one after the other in the order of the list.
  signingStep: z
    .number()
    .int()
    .positive()
    .max(MAX_SIGNERS_CEILING)
    .nullable()
    .optional(),
  // Extra checks before signing. accessCode: a string sets it, null removes
  // it, and leaving it out keeps the code already saved.
  accessCode: z.string().trim().min(4).max(64).nullable().optional(),
  requireEmailCode: z.boolean().optional(),
  // What the signature means, for Part 11 envelopes. Null clears it, and
  // leaving it out keeps the one already saved.
  signatureMeaning: z.enum(signatureMeanings).nullable().optional(),
  // Optional Brazilian tax ID (CPF or CNPJ).
  taxId: optionalTaxIdSchema,
  // Optional Brazilian WhatsApp phone number (normalized with DDI 55).
  phone: optionalPhoneSchema,
  // Optional attachment requests for this signer/witness.
  attachments: z
    .array(
      z.object({
        id: idSchema.optional(),
        label: z.string().trim().min(1, "Informe o nome do documento solicitado.").max(120),
        required: z.boolean().default(true),
      }),
    )
    .max(10)
    .optional(),
});

export const signerListSchema = z
  .array(draftSignerSchema)
  .min(1)
  // The install's own limit, which can be lower, is checked when the list
  // is saved (signer-limit.ts).
  .max(MAX_SIGNERS_CEILING)
  .superRefine((signers, ctx) => {
    const emails = new Set<string>();
    const signOrders = new Set<number>();

    for (const [index, signer] of signers.entries()) {
      const normalizedEmail = signer.email.toLowerCase();

      if (emails.has(normalizedEmail)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: duplicateSignerEmailMessage,
          path: [index, "email"],
        });
      }

      emails.add(normalizedEmail);

      if (signer.signOrder === undefined) {
        continue;
      }

      if (signOrders.has(signer.signOrder)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Cada signatário deve ter uma ordem de envio única",
          path: [index, "signOrder"],
        });
      }

      signOrders.add(signer.signOrder);
    }
  });

export const replaceSignersSchema = z
  .object({
    // Left out keeps the copy recipients already saved.
    copyRecipients: z
      .array(copyRecipientSchema)
      .max(MAX_COPY_RECIPIENTS_PER_ENVELOPE)
      .optional(),
    signers: signerListSchema,
  })
  .superRefine((value, ctx) => {
    const emails = new Set(
      value.signers.map((signer) => signer.email.toLowerCase()),
    );

    for (const [index, recipient] of (value.copyRecipients ?? []).entries()) {
      const normalizedEmail = recipient.email.toLowerCase();

      if (emails.has(normalizedEmail)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: duplicateCopyRecipientEmailMessage,
          path: ["copyRecipients", index, "email"],
        });
      }

      emails.add(normalizedEmail);
    }
  });

export const replaceSignersResponseSchema = z.object({
  copyRecipients: z.array(
    z.object({ email: emailSchema, id: idSchema, name: nameSchema }),
  ),
  envelopeId: idSchema,
  redirectPath: z.string().trim().min(1),
  signers: z.array(
    z.object({
      email: emailSchema,
      id: idSchema,
      hasAccessCode: z.boolean(),
      name: nameSchema,
      requireEmailCode: z.boolean(),
      role: recipientRoleSchema,
      signatureMeaning: z.enum(signatureMeanings).nullable(),
      signOrder: z.number().int().positive(),
      signingStep: z.number().int().positive(),
      taxId: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
      attachments: z
        .array(
          z.object({
            id: idSchema,
            label: z.string(),
            required: z.boolean(),
          }),
        )
        .optional(),
    }),
  ),
  updatedAt: unixTimestampSchema,
});

export const signerRecordSchema = draftSignerSchema.extend({
  status: signerStatusSchema,
  signingTokenExpiresAt: unixTimestampSchema.nullable().optional(),
  signingTokenHash: z.string().trim().length(64).nullable().optional(),
  turnStartedAt: unixTimestampSchema.nullable().optional(),
  lastNotifiedAt: unixTimestampSchema.nullable().optional(),
  lastNudgedAt: unixTimestampSchema.nullable().optional(),
  signedAt: unixTimestampSchema.nullable().optional(),
  declinedAt: unixTimestampSchema.nullable().optional(),
  declineReason: optionalTrimmedString(1000).nullable().optional(),
  geoLat: z.number().nullable().optional(),
  geoLng: z.number().nullable().optional(),
  geoAccuracy: z.number().nullable().optional(),
  geoStatus: z
    .enum([
      "captured",
      "granted",
      "denied",
      "timeout",
      "unavailable",
      "opted_out",
      "skipped",
    ])
    .nullable()
    .optional(),
  signedInPerson: z.boolean().optional(),
  inPersonHostId: z.string().nullable().optional(),
  signedIp: z.string().trim().max(128).nullable().optional(),
  createdAt: unixTimestampSchema,
  updatedAt: unixTimestampSchema,
});

export const declineEnvelopeSchema = z.object({
  reason: z
    .string({ error: "Informe o motivo da recusa (mínimo de 10 caracteres)." })
    .trim()
    .min(10, "Informe o motivo da recusa com pelo menos 10 caracteres.")
    .max(1000, "O motivo da recusa pode ter no máximo 1000 caracteres."),
});

export const missingCorrectedSignerFieldsMessage =
  "Informe um nome, um endereço de e-mail ou um número de WhatsApp.";

/** Name, email and/or WhatsApp for a signer who has not signed or declined. */
export const correctSentSignerSchema = z
  .object({
    email: emailSchema.optional(),
    name: nameSchema.optional(),
    phone: optionalPhoneSchema,
    resendInvite: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.email === undefined &&
      value.name === undefined &&
      value.phone === undefined &&
      value.resendInvite !== true
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: missingCorrectedSignerFieldsMessage,
      });
    }
  });

export const correctSentSignerResponseSchema = z.object({
  email: emailSchema,
  envelopeId: idSchema,
  invitationSent: z.boolean(),
  name: nameSchema,
  phone: z.string().nullable().optional(),
  signerId: idSchema,
  whatsappSent: z.boolean().optional(),
});

export type CopyRecipient = z.infer<typeof copyRecipientSchema>;
/** A copy recipient as stored: it always has an id. */
export type CopyRecipientRecord = { email: string; id: string; name: string };
export type DraftSigner = z.infer<typeof draftSignerSchema>;
export type ReplaceSignersInput = z.infer<typeof replaceSignersSchema>;
export type ReplaceSignersResponse = z.infer<
  typeof replaceSignersResponseSchema
>;
export type SignerRecord = z.infer<typeof signerRecordSchema>;
export type DeclineEnvelopeInput = z.infer<typeof declineEnvelopeSchema>;
export type CorrectSentSignerInput = z.infer<typeof correctSentSignerSchema>;
export type CorrectSentSignerResponse = z.infer<
  typeof correctSentSignerResponseSchema
>;

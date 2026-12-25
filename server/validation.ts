import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password is too long.')
  .regex(/[A-Z]/, 'Include at least one uppercase letter.')
  .regex(/[a-z]/, 'Include at least one lowercase letter.')
  .regex(/[0-9]/, 'Include at least one number.')
  .regex(/[^A-Za-z0-9]/, 'Include at least one special character (e.g., !@#$%).');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(160, 'Email address is too long.');

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(80, 'Full name is too long.'),
  email: emailSchema,
  phone: z.string().trim().max(30).optional().default(''),
  district: z.string().trim().min(2).max(60).optional().default('Saddar'),
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(128),
});

export const adminSetupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Admin name must be at least 2 characters.')
    .max(80, 'Admin name is too long.'),
  email: emailSchema,
  password: passwordSchema,
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  email: emailSchema,
  resetCode: z
    .string()
    .trim()
    .min(6, 'Enter the reset code.')
    .max(64),
  newPassword: passwordSchema,
});

export const totpCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

export const verifyTwoFactorLoginSchema = z.object({
  challengeToken: z.string().min(10),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit authenticator code.'),
});

export const disableTwoFactorSchema = z.object({
  password: z.string().min(1, 'Password is required to disable 2FA.'),
});

export const alertCategorySchema = z.enum([
  'Weather',
  'Traffic',
  'Medical',
  'Crime',
  'Utility',
]);

export const alertSeveritySchema = z.enum(['Critical', 'Advisory', 'Notice']);

export const createAlertSchema = z.object({
  title: z.string().trim().min(6, 'Title must be at least 6 characters.').max(160),
  category: alertCategorySchema,
  severity: alertSeveritySchema,
  district: z.string().trim().min(2).max(60),
  expiresAt: z.string().trim().min(2).max(80),
  summary: z.string().trim().min(12, 'Summary must be at least 12 characters.').max(400),
  details: z.string().trim().min(15, 'Details must be at least 15 characters.').max(2000),
  guidance: z.array(z.string().trim().min(3).max(300)).min(1).max(8),
  authority: z.string().trim().min(2).max(120).optional().default('CivicShield Operations Desk'),
});

export const updateAlertSchema = createAlertSchema.partial();

export const incidentCategorySchema = z.enum([
  'Suspicious Activity',
  'Road Hazard',
  'Fire or Smoke',
  'Medical Emergency',
  'Streetlight or Infrastructure',
  'Missing Person',
  'Lost Property',
]);

export const incidentUrgencySchema = z.enum(['Emergency', 'Urgent', 'Routine']);

export const reportStatusSchema = z.enum([
  'Submitted',
  'Under Review',
  'Dispatched',
  'Resolved',
]);

export const createReportSchema = z
  .object({
    category: incidentCategorySchema,
    urgency: incidentUrgencySchema,
    district: z.string().trim().min(2).max(60),
    location: z.string().trim().min(4, 'Location must be at least 4 characters.').max(200),
    occurredAt: z.string().trim().min(4).max(60),
    description: z
      .string()
      .trim()
      .min(15, 'Description must be at least 15 characters.')
      .max(2000),
    anonymous: z.boolean().default(true),
    reporterName: z.string().trim().max(80).optional(),
    reporterPhone: z.string().trim().max(30).optional(),
    reporterEmail: z.string().trim().max(160).optional(),
    photoDataUrl: z
      .string()
      .max(4_500_000, 'Photo payload is too large.')
      .refine(
        (val) => !val || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val),
        'Only standard image uploads are permitted.'
      )
      .optional(),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.anonymous) {
      if (!data.reporterName || data.reporterName.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reporterName'],
          message: 'Reporter name is required when not filing anonymously.',
        });
      }
      if (data.reporterEmail && !z.string().email().safeParse(data.reporterEmail).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reporterEmail'],
          message: 'Enter a valid email address.',
        });
      }
      if (!data.reporterPhone && !data.reporterEmail) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reporterPhone'],
          message: 'Provide either a phone number or email address.',
        });
      }
    }
  });

export const adminUpdateReportSchema = z.object({
  status: reportStatusSchema,
  adminNote: z.string().trim().max(600).optional(),
});

export const subscriptionSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(160).optional().default(''),
    phone: z.string().trim().max(30).optional().default(''),
    district: z.string().trim().min(2).max(60),
    categories: z.array(alertCategorySchema).min(1, 'Select at least one category.'),
  })
  .superRefine((data, ctx) => {
    if (!data.email && !data.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Provide an email address or mobile number.',
      });
    }
    if (data.email && !z.string().email().safeParse(data.email).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Enter a valid email address.',
      });
    }
  });

export const sosLogSchema = z.object({
  regionCode: z.enum(['PK', 'US', 'UK', 'EU']),
  locationLabel: z.string().trim().min(2).max(200),
  note: z.string().trim().min(2).max(400),
});

export const userStatusSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

export const adminDepartmentSchema = z.enum([
  'all',
  'police',
  'fire',
  'medical',
  'municipal',
]);

export const updateUserRoleSchema = z.object({
  role: z.enum(['citizen', 'admin']),
  department: adminDepartmentSchema.optional().default('all'),
});

export const createCheckInSchema = z.object({
  displayName: z.string().trim().min(2, 'Enter your name.').max(80),
  status: z.enum(['safe', 'need_help']),
  locationLabel: z.string().trim().min(2, 'Enter your area or use GPS.').max(200),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  message: z.string().trim().max(400).optional().default(''),
});

export const testNotificationSchema = z
  .object({
    channel: z.enum(['email', 'sms']),
    recipient: z.string().trim().min(4, 'Enter a valid recipient.').max(160),
    message: z.string().trim().min(5).max(400).optional().default('Test alert from CivicShield Karachi Operations Desk.'),
  })
  .superRefine((data, ctx) => {
    if (data.channel === 'email' && !z.string().email().safeParse(data.recipient).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recipient'],
        message: 'Enter a valid email address.',
      });
    }
  });

export const createFacilitySchema = z.object({
  name: z.string().trim().min(3, 'Facility name is required.').max(120),
  type: z.enum(['police', 'fire', 'hospital', 'shelter']),
  district: z.string().trim().min(2).max(60),
  address: z.string().trim().min(4, 'Enter the real street address.').max(220),
  phone: z.string().trim().max(40).optional().default(''),
  hours: z.string().trim().max(80).optional().default('Open 24 hours'),
  capacityNote: z.string().trim().max(260).optional().default(''),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
});

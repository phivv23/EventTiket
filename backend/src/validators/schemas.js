const { z } = require("zod");

// === Auth ===
const registerSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(10, "Mật khẩu tối thiểu 10 ký tự"),
  fullName: z.string().min(2, "Họ tên tối thiểu 2 ký tự"),
  phone: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(1, "Mật khẩu không được trống"),
});

const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token không được trống"),
});

const emailTokenSchema = z.object({
  token: z.string().min(32, "Token xác minh không hợp lệ"),
});

const forgotPasswordSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
});

const resetPasswordSchema = z.object({
  token: z.string().min(32, "Token đặt lại mật khẩu không hợp lệ"),
  password: z.string().min(10, "Mật khẩu tối thiểu 10 ký tự"),
});

const updateRoleSchema = z.object({
  role: z.enum(["ADMIN", "ORGANIZER", "STAFF", "CUSTOMER"]),
});

// === Tickets ===
const purchaseRTBSchema = z.object({
  eventId: z.string().min(1, "eventId không được trống"),
  categoryId: z.string().min(1, "categoryId không được trống"),
  quantity: z.number().int().min(1, "Số lượng tối thiểu 1").max(10, "Số lượng tối đa 10"),
  paymentMethod: z.enum(["VIETQR", "VNPAY", "PAYOS", "MOCK_BANK"], {
    errorMap: () => ({ message: "Phương thức thanh toán không hợp lệ" }),
  }),
  seatId: z.string().min(1).optional(),
  lockToken: z.string().min(1).optional(),
  accessPass: z.string().min(16).max(100).optional(),
}).refine((data) => (!data.seatId && !data.lockToken) || (data.seatId && data.lockToken && data.quantity === 1), {
  message: "Seat purchase requires seatId, lockToken and quantity 1",
});

const assignAttendeeSchema = z.object({
  attendeeName: z.string().min(2, "Tên người tham dự tối thiểu 2 ký tự"),
  attendeeIdCard: z.string().regex(/^\d{12}$/, "Số CCCD phải gồm 12 chữ số"),
});

const transferRTTSchema = z.object({
  recipientEmail: z.string().email("Email không hợp lệ").optional(),
  recipientAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Địa chỉ ví không hợp lệ").optional(),
}).refine(
  (data) => data.recipientEmail || data.recipientAddress,
  { message: "Phải cung cấp email hoặc địa chỉ ví người nhận" }
);

// === Marketplace ===
const listAssetSchema = z.object({
  assetType: z.enum(["RTB", "RTT"], {
    errorMap: () => ({ message: "assetType phải là RTB hoặc RTT" }),
  }),
  assetId: z.string().min(1, "assetId không được trống"),
  listingPrice: z.number().positive("Giá rao bán phải lớn hơn 0"),
});

// === Events ===
const lockSeatSchema = z.object({
  seatId: z.string().min(1, "seatId không được trống"),
});

const unlockSeatSchema = z.object({
  seatId: z.string().min(1, "seatId không được trống"),
  lockToken: z.string().min(1, "lockToken không được trống"),
});

// === Organizer ===
const createEventSchema = z.object({
  name: z.string().min(3, "Tên sự kiện tối thiểu 3 ký tự"),
  description: z.string().optional().default(""),
  venueName: z.string().optional(),
  totalCapacity: z.number().int().positive().optional(),
  bannerUrl: z.string().url().optional(),
  startAt: z.string().min(1, "Thời gian bắt đầu không được trống"),
  endAt: z.string().min(1, "Thời gian kết thúc không được trống"),
  maxPerUser: z.number().int().min(1).max(20).optional().default(4),
  categories: z.array(z.object({
    name: z.string().min(1),
    basePrice: z.number().min(0),
    totalQuantity: z.number().int().positive(),
    maxPerUser: z.number().int().min(1).optional(),
    hasSeatAssignment: z.boolean().optional(),
  })).optional().default([]),
});

const updateBankSettingsSchema = z.object({
  bankId: z.string().min(1, "Mã ngân hàng không được trống"),
  accountNumber: z.string().min(1, "Số tài khoản không được trống"),
  accountHolderName: z.string().min(1, "Tên chủ tài khoản không được trống"),
  payosClientId: z.string().optional().nullable(),
  payosApiKey: z.string().optional().nullable(),
  payosChecksumKey: z.string().optional().nullable(),
}).superRefine((data, context) => {
  const credentials = [data.payosClientId, data.payosApiKey, data.payosChecksumKey]
    .map((value) => String(value || "").trim());
  const supplied = credentials.filter(Boolean).length;
  if (supplied !== 0 && supplied !== credentials.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["payosClientId"],
      message: "PayOS credentials must be supplied together",
    });
  }
});

const updateEventStatusSchema = z.object({
  salesStatus: z.enum(["PRESALE", "GENERAL_SALE", "PAUSED", "SOLD_OUT", "ENDED"], {
    errorMap: () => ({ message: "Trạng thái bán vé không hợp lệ" }),
  }),
});

// === M2 Payments / Refunds ===
const refundRequestSchema = z.object({
  amount: z.number().positive("Số tiền hoàn phải lớn hơn 0"),
  reason: z.string().min(5, "Lý do hoàn tiền tối thiểu 5 ký tự").max(500),
});

const completeRefundSchema = z.object({
  providerReference: z.string().min(3, "Mã đối soát hoàn tiền không hợp lệ").max(191),
});

const completeResaleRefundSchema = z.object({
  providerReference: z.string().min(3).max(191),
  reason: z.string().min(5).max(500),
});

const completeResalePayoutSchema = z.object({
  providerReference: z.string().min(3).max(191),
  paymentProof: z.string().max(2000).optional(),
});

// === Checkin ===
const verifyQRSchema = z.object({
  qrPayload: z.union([z.string(), z.object({}).passthrough()]),
  gateId: z.string().min(1, "gateId không được trống"),
  deviceId: z.string().min(3).max(100),
  scanId: z.string().uuid(),
});

const syncOfflineSchema = z.object({
  deviceId: z.string().min(1),
  catalog: z.object({
    eventId: z.string().min(1),
    gateId: z.string().min(1),
    deviceId: z.string().min(1),
    revision: z.string().length(64),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    keyVersion: z.string().min(1),
    signature: z.string().min(20),
    tickets: z.array(z.object({ id: z.string(), code: z.string(), hash: z.string() })),
  }).passthrough(),
  scans: z.array(z.object({
    scanId: z.string().uuid(),
    ticketId: z.string().min(1),
    eventId: z.string().min(1),
    gateId: z.string().min(1),
    deviceId: z.string().min(1),
    scannedAt: z.string().datetime(),
    catalogRevision: z.string().length(64),
    sequence: z.number().int().positive(),
    qrHash: z.string().length(64).regex(/^[0-9a-f]+$/i),
    deviceSignature: z.string().min(20),
    qrPayload: z.union([z.string(), z.object({}).passthrough()]),
  })).min(1, "Phải có ít nhất 1 bản ghi scan"),
});

const provisionScannerSchema = z.object({
  deviceId: z.string().min(3).max(100),
  name: z.string().min(2).max(150),
  publicKey: z.string().min(40).max(2000),
  staffId: z.string().min(1).max(36),
  eventId: z.string().min(1).max(36),
  gateId: z.string().min(1).max(100),
});

// === Waiting Room ===
const dischargeBatchSchema = z.object({
  batchSize: z.number().int().min(1, "batchSize tối thiểu 1").max(500).optional().default(50),
});

module.exports = {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  emailTokenSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateRoleSchema,
  purchaseRTBSchema,
  assignAttendeeSchema,
  transferRTTSchema,
  listAssetSchema,
  lockSeatSchema,
  unlockSeatSchema,
  createEventSchema,
  updateBankSettingsSchema,
  updateEventStatusSchema,
  refundRequestSchema,
  completeRefundSchema,
  completeResaleRefundSchema,
  completeResalePayoutSchema,
  verifyQRSchema,
  syncOfflineSchema,
  provisionScannerSchema,
  dischargeBatchSchema,
};

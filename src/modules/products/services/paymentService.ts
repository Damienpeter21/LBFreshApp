// src/modules/products/services/paymentService.ts
import axios from 'axios';
import { callOdooCustomApi, callOdooRpc, RAZORPAY_SETTINGS } from '../../../app/config';

export interface LiveRazorpayConfig {
  providerId?: number;
  state?: string;
  keyId: string;
  keySecret: string;
}

const RAZORPAY_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedRazorpayConfig: { config: LiveRazorpayConfig; fetchedAt: number } | null = null;
let inFlightRazorpayConfig: Promise<LiveRazorpayConfig> | null = null;

// Defensively resolve RazorpayCheckout to prevent crash if native bridge is not yet linked
let RazorpayCheckout: any = null;
try {
  const RazorpayPackage = require('react-native-razorpay');
  RazorpayCheckout = RazorpayPackage.default || RazorpayPackage;
} catch (err) {
  console.warn('react-native-razorpay could not be imported:', err);
}

/** Safe Base64 encoding compatible across React Native / Hermes / JSC */
const toBase64 = (input: string): string => {
  const globalBtoa = (globalThis as any)?.btoa;
  if (typeof globalBtoa === 'function') {
    return globalBtoa(input);
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let output = '';
  for (
    let block = 0, charCode, idx = 0, map = chars;
    input.charAt(idx | 0) || ((map = '='), idx % 1);
    output += map.charAt(63 & (block >> (8 - (idx % 1) * 8)))
  ) {
    charCode = input.charCodeAt((idx += 3 / 4));
    if (charCode > 0xff) {
      throw new Error("'btoa' failed: The string contains characters outside Latin1 range.");
    }
    block = (block << 8) | charCode;
  }
  return output;
};

export type GatewayPaymentStatus =
  | 'initiated'
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'unknown';

export type OdooProcessingStatus =
  | 'pending'
  | 'processing'
  | 'reconciliation_pending'
  | 'reconciled'
  | 'failed';

export type PaymentErrorCategory =
  | 'network'
  | 'validation'
  | 'duplicate'
  | 'auth'
  | 'odoo_processing'
  | 'gateway_uncaptured'
  | 'cancelled';

export interface OdooPaymentProcessResult {
  success: boolean;
  status: GatewayPaymentStatus;
  processing_status: OdooProcessingStatus;
  already_processed?: boolean;
  order_id?: number;
  payment_id?: string;
  transaction_id?: number;
  invoice_id?: number;
  invoice_number?: string;
  payment_state?: string;
  error_category?: PaymentErrorCategory;
  retryable?: boolean;
  message: string;
}

export interface RazorpayVerificationExpectations {
  expectedAmountRupees?: number;
  expectedCurrency?: string;
  expectedRazorpayOrderId?: string | null;
}

export interface RazorpayPaymentVerificationResult {
  success: boolean;
  status: GatewayPaymentStatus;
  amountPaise?: number;
  currency?: string;
  razorpayOrderId?: string;
  uncertain?: boolean;
  errorCategory?: PaymentErrorCategory;
  error?: string;
  payment?: any;
}

export interface RazorpayOrderPaymentsCheckResult {
  checked: boolean;
  capturedPayment?: any;
  authorizedPayment?: any;
  failedPayment?: any;
  uncertain?: boolean;
  error?: string;
}

export interface RazorpayCheckoutOptions {
  amount: number; // in Rupees, will be converted to paise
  orderId: string | number;
  name?: string;
  email?: string;
  contact?: string;
  description?: string;
  notes?: Record<string, string>;
  method?: string;
  key?: string;
  secret?: string;
  onRazorpayOrderCreated?: (razorpayOrderId: string) => void;
}

export interface RazorpayPaymentSuccessResult {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
}

export interface RazorpayPaymentErrorResult {
  code: number | string;
  description: string;
  source?: string;
  step?: string;
  reason?: string;
}

export interface CreatePaymentPayload {
  partnerId: number | string;
  amount: number;
  journalId?: number;
  paymentMethodLineId?: number;
  memo?: string;
}

export interface RetryPaymentPayload {
  orderId: number | string;
  partnerId: number | string;
  amount: number;
  reference: string;
  currencyId?: number;
  providerId?: number;
}

export interface RefundPaymentPayload {
  partnerId: number | string;
  amount: number;
  journalId?: number;
}

export class PaymentService {
  // ── 0. Fetch Live Razorpay Config (/api/v1/sale/razorpay_config) ────────
  /**
   * Clears in-memory cached Razorpay credentials (forces fresh fetch on next checkout).
   */
  static clearRazorpayConfigCache(): void {
    cachedRazorpayConfig = null;
  }

  /**
   * Fetches active Razorpay Key ID, Secret, provider_id, and mode dynamically from Odoo:
   * POST /api/v1/sale/razorpay_config
   * Uses an in-flight promise deduplicator + short-lived session cache so concurrent
   * calls never duplicate requests and keys are never hardcoded in app config.
   */
  static async fetchRazorpayConfig(forceRefresh = false): Promise<LiveRazorpayConfig> {
    const now = Date.now();
    if (
      !forceRefresh &&
      cachedRazorpayConfig &&
      cachedRazorpayConfig.config.keyId &&
      now - cachedRazorpayConfig.fetchedAt < RAZORPAY_CONFIG_CACHE_TTL_MS
    ) {
      return cachedRazorpayConfig.config;
    }

    if (!forceRefresh && inFlightRazorpayConfig) {
      return inFlightRazorpayConfig;
    }

    let fetchTask: Promise<LiveRazorpayConfig> | null = null;
    fetchTask = (async (): Promise<LiveRazorpayConfig> => {
      try {
        const response = await callOdooCustomApi('/api/v1/sale/razorpay_config');
        const result = (response as any)?.result;
        if (result?.status === 'error') {
          throw new Error(
            result?.message || 'Online payment configuration is currently unavailable.',
          );
        }

        const data = result?.data || result || {};
        const keyId = String(data.key_id || data.key || '').trim();
        const keySecret = String(
          data.razorpay_key_secret || data.key_secret || data.secret || '',
        ).trim();
        const rawProviderId = Number(data.provider_id);
        const providerId =
          Number.isInteger(rawProviderId) && rawProviderId > 0 ? rawProviderId : undefined;
        const state = data.state ? String(data.state).trim() : undefined;

        if (!keyId) {
          throw new Error(
            'Online payment gateway key is missing from server configuration. Please try again or use Cash on Delivery.',
          );
        }

        const liveConfig: LiveRazorpayConfig = {
          providerId,
          state,
          keyId,
          keySecret,
        };

        cachedRazorpayConfig = {
          config: liveConfig,
          fetchedAt: Date.now(),
        };

        return liveConfig;
      } finally {
        if (inFlightRazorpayConfig === fetchTask) {
          inFlightRazorpayConfig = null;
        }
      }
    })();

    inFlightRazorpayConfig = fetchTask;
    return fetchTask;
  }

  // ── 1. Create Payment (Odoo account.payment create) ──────────────────────
  /**
   * Creates an account payment in Odoo.
   * Postman: "POST Create Payment" (Payment item 1)
   */
  static async createPayment(payload: CreatePaymentPayload): Promise<any> {
    const paymentValues: Record<string, any> = {
      payment_type: 'inbound',
      partner_type: 'customer',
      partner_id: Number(payload.partnerId),
      amount: Number(payload.amount),
      journal_id: payload.journalId || 7,
      payment_method_line_id: payload.paymentMethodLineId || 1,
    };

    if (payload.memo) {
      paymentValues.memo = payload.memo;
    }

    return callOdooRpc('account.payment', 'create', [paymentValues]);
  }

  // ── 2. Get Payment Details (Odoo account.payment search_read) ───────────
  /**
   * Fetches payment details.
   * Postman: "GET Payment Details" (Payment item 2)
   */
  static async getPaymentDetails(paymentId: number | string): Promise<any> {
    return callOdooRpc(
      'account.payment',
      'search_read',
      [[['id', '=', Number(paymentId)]]],
      {
        fields: [
          'id',
          'name',
          'partner_id',
          'amount',
          'payment_type',
          'state',
          'date',
          'journal_id',
          'memo',
          'reconciled_invoice_ids',
        ],
      },
    );
  }

  // ── 3. Get Payment Status (Odoo payment.transaction search_read) ─────────
  /**
   * Fetches payment transaction status.
   * Postman: "GET Payment Status" (Payment item 3)
   */
  static async getPaymentStatus(transactionId: number | string): Promise<any> {
    return callOdooRpc(
      'payment.transaction',
      'search_read',
      [[['id', '=', Number(transactionId)]]],
      {
        fields: [
          'id',
          'reference',
          'amount',
          'currency_id',
          'state',
          'provider_id',
          'provider_reference',
          'sale_order_ids',
        ],
      },
    );
  }

  // ── 4. Verify Payment (Odoo account.payment action_post) ─────────────────
  /**
   * Confirms / posts payment in Odoo.
   * Postman: "POST Verify Payment (Post/Confirm)" (Payment item 4)
   */
  static async verifyPayment(paymentId: number | string): Promise<any> {
    return callOdooRpc(
      'account.payment',
      'action_post',
      [[Number(paymentId)]],
    );
  }

  // ── 5. Retry Payment (Odoo payment.transaction create) ───────────────────
  /**
   * Creates a retry transaction record in Odoo.
   * Postman: "POST Retry Payment" (Payment item 5)
   */
  static async retryPayment(payload: RetryPaymentPayload): Promise<any> {
    return callOdooRpc(
      'payment.transaction',
      'create',
      [
        {
          sale_order_ids: [[4, Number(payload.orderId)]],
          partner_id: Number(payload.partnerId),
          amount: Number(payload.amount),
          currency_id: payload.currencyId || 20,
          provider_id: payload.providerId || 1,
          reference: payload.reference,
        },
      ],
    );
  }

  // ── 5B. Record Payment Transaction (Odoo payment.transaction create) ──────
  /**
   * Records a completed online payment transaction in Odoo linked to the sale order.
   */
  static async recordPaymentTransaction(payload: {
    orderId: number | string;
    partnerId: number | string;
    amount: number;
    providerReference: string;
    reference: string;
    currencyId?: number;
    providerId?: number;
    paymentMethodId?: number;
  }): Promise<any> {
    return callOdooRpc(
      'payment.transaction',
      'create',
      [
        {
          sale_order_ids: [[4, Number(payload.orderId)]],
          partner_id: Number(payload.partnerId),
          amount: Number(payload.amount),
          currency_id: payload.currencyId || 20,
          provider_id: payload.providerId || 12, // 12 = Razorpay in Odoo
          payment_method_id: payload.paymentMethodId || 157, // 157 = UPI in Odoo
          provider_reference: payload.providerReference,
          reference: payload.reference,
          state: 'done',
        },
      ],
    );
  }

  // ── 5C. Confirm Razorpay Payment to Odoo (Custom Controller) ─────────────
  /**
   * Sends verified Razorpay payment data to the Odoo backend controller.
   * Endpoint: /api/v1/sale/process_razorpay_payment
   *
   * Returns a structured OdooPaymentProcessResult distinguishing gateway status,
   * Odoo reconciliation status, error category, and safe retryability.
   * Never returns null or silently swallows errors on successful captures.
   */
  static async processRazorpayPaymentToOdoo(payload: {
    orderId: number | string;
    razorpayPaymentId?: string | null;
    razorpayOrderId?: string | null;
    razorpaySignature?: string | null;
    paymentStatus?: 'success' | 'failed' | 'cancelled';
    attemptId?: string;
    expectedAmount?: number;
    currency?: string;
    journalId?: number;
  }): Promise<OdooPaymentProcessResult> {
    const numericOrderId = Number(payload.orderId);
    const requestedStatus = payload.paymentStatus || 'success';
    const fallbackGatewayStatus: GatewayPaymentStatus =
      requestedStatus === 'success'
        ? 'captured'
        : requestedStatus === 'cancelled'
          ? 'cancelled'
          : 'failed';
    debugger
    try {
      const response = await callOdooCustomApi('/api/v1/sale/process_razorpay_payment', {
        order_id: numericOrderId,
        journal_id: payload.journalId ?? 6, // 6 = Bank / Online Payment Journal
        razorpay_payment_id: payload.razorpayPaymentId || '',
        razorpay_order_id: payload.razorpayOrderId || '',
        razorpay_signature: payload.razorpaySignature || '',
        payment_status: requestedStatus,
        ...(payload.attemptId ? { attempt_id: payload.attemptId } : {}),
        ...(payload.expectedAmount !== undefined ? { amount: Number(payload.expectedAmount) } : {}),
        ...(payload.currency ? { currency: payload.currency } : {}),
      });

      const result = (response as any)?.result;
      if (!result || typeof result !== 'object') {
        return {
          success: false,
          status: fallbackGatewayStatus,
          processing_status: requestedStatus === 'success' ? 'reconciliation_pending' : 'failed',
          order_id: numericOrderId,
          payment_id: payload.razorpayPaymentId || undefined,
          error_category: 'odoo_processing',
          retryable: true,
          message: 'Server returned an empty payment response. Please retry order confirmation.',
        };
      }

      const rawStatus = String(result.status || '').toLowerCase();
      const rawProcStatus = String(result.processing_status || '').toLowerCase();
      const isDuplicate =
        Boolean(result.already_processed) ||
        rawStatus === 'duplicate' ||
        rawStatus === 'already_processed';
      const isExplicitSuccess =
        result.success === true ||
        rawStatus === 'success' ||
        rawStatus === 'captured' ||
        rawStatus === 'reconciled' ||
        isDuplicate;
      const isExplicitError = result.success === false || rawStatus === 'error' || rawStatus === 'failed';

      if (requestedStatus === 'success') {
        if (isExplicitSuccess && !isExplicitError) {
          const processingStatus: OdooProcessingStatus =
            rawProcStatus === 'reconciliation_pending'
              ? 'reconciliation_pending'
              : 'reconciled';
          return {
            success: processingStatus === 'reconciled',
            status: 'captured',
            processing_status: processingStatus,
            already_processed: isDuplicate || undefined,
            order_id: result.order_id ? Number(result.order_id) : numericOrderId,
            payment_id: result.payment_id || payload.razorpayPaymentId || undefined,
            transaction_id: result.transaction_id ? Number(result.transaction_id) : undefined,
            invoice_id: result.invoice_id ? Number(result.invoice_id) : undefined,
            invoice_number: result.invoice_number,
            payment_state: result.payment_state,
            message:
              result.message ||
              (processingStatus === 'reconciled'
                ? 'Payment successfully processed and reconciled.'
                : 'Payment captured; Odoo reconciliation is pending.'),
          };
        }

        const errMsg = String(result.message || 'Backend payment reconciliation failed.');
        const lowerErr = errMsg.toLowerCase();
        const errorCategory: PaymentErrorCategory = lowerErr.includes('duplicate') || lowerErr.includes('already used')
          ? 'duplicate'
          : lowerErr.includes('signature') || lowerErr.includes('unauthorized') || lowerErr.includes('auth')
            ? 'auth'
            : lowerErr.includes('invalid') || lowerErr.includes('mismatch') || lowerErr.includes('amount')
              ? 'validation'
              : 'odoo_processing';

        return {
          success: false,
          status: 'captured',
          processing_status: 'reconciliation_pending',
          order_id: numericOrderId,
          payment_id: payload.razorpayPaymentId || undefined,
          error_category: errorCategory,
          retryable: errorCategory === 'odoo_processing',
          message: errMsg,
        };
      }

      // Failed or cancelled status audit response
      return {
        success: !isExplicitError,
        status: fallbackGatewayStatus,
        processing_status: 'failed',
        order_id: result.order_id ? Number(result.order_id) : numericOrderId,
        payment_id: payload.razorpayPaymentId || undefined,
        message: result.message || `Payment ${fallbackGatewayStatus} recorded.`,
      };
    } catch (err: any) {
      const rawMsg = String(err?.message || 'Backend payment communication failed.');
      const lower = rawMsg.toLowerCase();
      const isNetwork =
        lower.includes('network') ||
        lower.includes('timeout') ||
        lower.includes('internet') ||
        lower.includes('econn') ||
        err?.code === 'ECONNABORTED';
      const isAuth = lower.includes('access denied') || lower.includes('unauthorized') || err?.response?.status === 401;
      const isValidation = err?.response?.status === 400 || lower.includes('invalid') || lower.includes('mismatch');
      const errorCategory: PaymentErrorCategory = isNetwork
        ? 'network'
        : isAuth
          ? 'auth'
          : isValidation
            ? 'validation'
            : 'odoo_processing';

      return {
        success: false,
        status: fallbackGatewayStatus,
        processing_status: requestedStatus === 'success' ? 'reconciliation_pending' : 'failed',
        order_id: numericOrderId,
        payment_id: payload.razorpayPaymentId || undefined,
        error_category: errorCategory,
        retryable: isNetwork || errorCategory === 'odoo_processing',
        message: rawMsg,
      };
    }
  }

  /**
   * Alias for backwards compatibility.
   */
  static async confirmRazorpayPaymentToOdoo(payload: {
    orderId: number | string;
    razorpayPaymentId: string;
    razorpayOrderId?: string | null;
    razorpaySignature?: string | null;
    paymentStatus?: 'success' | 'failed' | 'cancelled';
  }): Promise<OdooPaymentProcessResult> {
    return PaymentService.processRazorpayPaymentToOdoo(payload);
  }

  // ── 6. Refund Payment (Odoo account.payment create outbound) ─────────────
  /**
   * Initiates payment refund in Odoo.
   * Postman: "POST Refund Payment" (Payment item 6)
   */
  static async refundPayment(payload: RefundPaymentPayload): Promise<any> {
    return callOdooRpc(
      'account.payment',
      'create',
      [
        {
          payment_type: 'outbound',
          partner_type: 'customer',
          partner_id: Number(payload.partnerId),
          amount: Number(payload.amount),
          journal_id: payload.journalId || 7,
        },
      ],
    );
  }

  // ── 7. Sale Order Invoices (Odoo account.move search_read) ───────────────
  /**
   * Fetches invoices related to a sale order origin.
   * Postman: "Sale Order Payment" (sale item 15)
   */
  static async getOrderInvoices(originName: string): Promise<any> {
    return callOdooRpc(
      'account.move',
      'search_read',
      [
        [
          ['invoice_origin', '=', originName],
          ['move_type', '=', 'out_invoice'],
        ],
      ],
      {
        fields: [
          'id',
          'name',
          'invoice_date',
          'invoice_date_due',
          'amount_untaxed',
          'amount_tax',
          'amount_total',
          'amount_residual',
          'state',
        ],
      },
    );
  }

  // ── 8. Razorpay Checkout & Order Integration ────────────────────────────
  /**
   * Creates an official Razorpay Order via the Razorpay Orders API.
   * Basic Auth: Base64(key:secret)
   * Postman: "Razor pay" (Payment item 8)
   */
  static async createRazorpayOrder(params: {
    amount: number; // in Rupees
    receipt: string;
    key?: string;
    secret?: string;
    notes?: Record<string, string>;
  }): Promise<string | null> {
    let key = params.key;
    let secret = params.secret;
    if (!key || !secret) {
      try {
        const liveCfg = await PaymentService.fetchRazorpayConfig();
        key = key || liveCfg.keyId;
        secret = secret || liveCfg.keySecret;
      } catch {
        return null;
      }
    }

    if (!key || !secret) {
      return null;
    }

    try {
      const amountPaise = Math.round(Number(params.amount) * 100);
      const authHeader = `Basic ${toBase64(`${key}:${secret}`)}`;

      const res = await axios.post(
        'https://api.razorpay.com/v1/orders',
        {
          amount: amountPaise,
          currency: RAZORPAY_SETTINGS.currency || 'INR',
          receipt: params.receipt.substring(0, 40),
          notes: params.notes || {},
        },
        {
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          timeout: 4000,
          skipAuth: true,
        },
      );

      if (res?.data?.id) {
        console.log('Razorpay server order created successfully:', res.data.id);
        return res.data.id;
      }
    } catch (err: any) {
      console.warn('Razorpay order creation note:', err?.response?.data || err?.message || err);
    }
    return null;
  }

  /**
   * Fetches payments associated with a Razorpay order to recover uncertain checkout outcomes
   * (e.g. SDK timeout, network drop, or sheet dismissal after UPI authorization/capture).
   */
  static async fetchRazorpayOrderPayments(
    razorpayOrderId: string,
    key?: string,
    secret?: string,
    expectations?: RazorpayVerificationExpectations,
  ): Promise<RazorpayOrderPaymentsCheckResult> {
    if (!razorpayOrderId) {
      return { checked: false, uncertain: true, error: 'Missing Razorpay order ID.' };
    }

    let k = key;
    let s = secret;
    if (!k || !s) {
      try {
        const liveCfg = await PaymentService.fetchRazorpayConfig();
        k = k || liveCfg.keyId;
        s = s || liveCfg.keySecret;
      } catch {
        return {
          checked: false,
          uncertain: true,
          error: 'Could not load payment gateway configuration to check order status.',
        };
      }
    }

    if (!k || !s) {
      return {
        checked: false,
        uncertain: true,
        error: 'Payment gateway verification credentials are unavailable.',
      };
    }

    try {
      const authHeader = `Basic ${toBase64(`${k}:${s}`)}`;
      const res = await axios.get(
        `https://api.razorpay.com/v1/orders/${razorpayOrderId}/payments`,
        {
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          timeout: 6000,
          skipAuth: true,
        },
      );

      const items: any[] = Array.isArray(res?.data?.items) ? res.data.items : [];
      const expectedPaise =
        expectations?.expectedAmountRupees !== undefined
          ? Math.round(Number(expectations.expectedAmountRupees) * 100)
          : undefined;
      const expectedCurrency = (
        expectations?.expectedCurrency ||
        RAZORPAY_SETTINGS.currency ||
        'INR'
      ).toUpperCase();

      const matchesAmountAndCurrency = (p: any) => {
        if (expectedPaise !== undefined && Number(p.amount) !== expectedPaise) {
          return false;
        }
        if (
          p.currency &&
          String(p.currency).toUpperCase() !== expectedCurrency
        ) {
          return false;
        }
        return true;
      };

      const capturedPayment = items.find(
        p => p?.status === 'captured' && matchesAmountAndCurrency(p),
      );
      const authorizedPayment = items.find(
        p => p?.status === 'authorized' && matchesAmountAndCurrency(p),
      );
      const failedPayment = items.find(p => p?.status === 'failed');

      return {
        checked: true,
        capturedPayment,
        authorizedPayment,
        failedPayment,
      };
    } catch (err: any) {
      return {
        checked: false,
        uncertain: true,
        error: err?.message || 'Unable to verify Razorpay order payments.',
      };
    }
  }

  /**
   * Verifies payment status directly with Razorpay API.
   * Requires authoritative confirmation (`status === 'captured'`) plus exact
   * amount, currency, and Razorpay order_id validation.
   * Never marks uncaptured ('authorized') or offline/unverified payments as paid.
   */
  static async verifyRazorpayPayment(
    paymentId: string,
    key?: string,
    secret?: string,
    expectations?: RazorpayVerificationExpectations,
  ): Promise<RazorpayPaymentVerificationResult> {
    const cleanPaymentId = String(paymentId || '').trim();
    if (!cleanPaymentId || !cleanPaymentId.startsWith('pay_')) {
      return {
        success: false,
        status: 'failed',
        errorCategory: 'validation',
        error: 'Invalid or missing Razorpay payment identifier.',
      };
    }

    let k = key;
    let s = secret;
    if (!k || !s) {
      try {
        const liveCfg = await PaymentService.fetchRazorpayConfig();
        k = k || liveCfg.keyId;
        s = s || liveCfg.keySecret;
      } catch (cfgErr: any) {
        return {
          success: false,
          status: 'unknown',
          uncertain: true,
          errorCategory: 'network',
          error: cfgErr?.message || 'Could not load gateway verification configuration.',
        };
      }
    }

    if (!k || !s) {
      return {
        success: false,
        status: 'unknown',
        uncertain: true,
        errorCategory: 'auth',
        error: 'Authoritative gateway verification credentials are unavailable.',
      };
    }

    try {
      const authHeader = `Basic ${toBase64(`${k}:${s}`)}`;
      const res = await axios.get(`https://api.razorpay.com/v1/payments/${cleanPaymentId}`, {
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        timeout: 6000,
        skipAuth: true,
      });

      const paymentData = res.data;
      if (!paymentData || typeof paymentData !== 'object') {
        return {
          success: false,
          status: 'unknown',
          uncertain: true,
          errorCategory: 'network',
          error: 'Empty payment verification response from Razorpay.',
        };
      }

      const gatewayStatus = String(paymentData.status || 'unknown').toLowerCase();
      const amountPaise = Number(paymentData.amount);
      const currency = String(paymentData.currency || '').toUpperCase();
      const paymentRzpOrderId = paymentData.order_id ? String(paymentData.order_id) : undefined;

      // 1. Validate Razorpay order ID binding if provided
      if (
        expectations?.expectedRazorpayOrderId &&
        paymentRzpOrderId &&
        paymentRzpOrderId !== expectations.expectedRazorpayOrderId
      ) {
        return {
          success: false,
          status: 'failed',
          amountPaise,
          currency,
          razorpayOrderId: paymentRzpOrderId,
          errorCategory: 'validation',
          error: 'Payment belongs to a different Razorpay order.',
          payment: paymentData,
        };
      }

      // 2. Validate exact payment amount in paise
      if (expectations?.expectedAmountRupees !== undefined) {
        const expectedPaise = Math.round(Number(expectations.expectedAmountRupees) * 100);
        if (!Number.isFinite(amountPaise) || amountPaise !== expectedPaise) {
          return {
            success: false,
            status: 'failed',
            amountPaise,
            currency,
            razorpayOrderId: paymentRzpOrderId,
            errorCategory: 'validation',
            error: `Payment amount mismatch (expected ₹${expectations.expectedAmountRupees}).`,
            payment: paymentData,
          };
        }
      }

      // 3. Validate currency
      const expectedCurrency = (
        expectations?.expectedCurrency ||
        RAZORPAY_SETTINGS.currency ||
        'INR'
      ).toUpperCase();
      if (currency && currency !== expectedCurrency) {
        return {
          success: false,
          status: 'failed',
          amountPaise,
          currency,
          razorpayOrderId: paymentRzpOrderId,
          errorCategory: 'validation',
          error: `Currency mismatch (expected ${expectedCurrency}, got ${currency}).`,
          payment: paymentData,
        };
      }

      // 4. Only 'captured' is considered paid; 'authorized' alone is uncaptured!
      if (gatewayStatus === 'captured') {
        return {
          success: true,
          status: 'captured',
          amountPaise,
          currency,
          razorpayOrderId: paymentRzpOrderId,
          payment: paymentData,
        };
      }

      if (gatewayStatus === 'authorized') {
        return {
          success: false,
          status: 'authorized',
          amountPaise,
          currency,
          razorpayOrderId: paymentRzpOrderId,
          uncertain: true,
          errorCategory: 'gateway_uncaptured',
          error:
            'Payment is authorized by your bank but not yet captured. Please check status before paying again.',
          payment: paymentData,
        };
      }

      const mappedStatus: GatewayPaymentStatus =
        gatewayStatus === 'created'
          ? 'pending'
          : gatewayStatus === 'refunded'
            ? 'failed'
            : 'failed';

      return {
        success: false,
        status: mappedStatus,
        amountPaise,
        currency,
        razorpayOrderId: paymentRzpOrderId,
        errorCategory: 'gateway_uncaptured',
        error: paymentData?.error_description || `Payment status is ${gatewayStatus}.`,
        payment: paymentData,
      };
    } catch (err: any) {
      if (err?.response?.data?.error) {
        return {
          success: false,
          status: 'failed',
          errorCategory: 'validation',
          error: err.response.data.error.description || 'Payment verification failed at gateway.',
        };
      }
      return {
        success: false,
        status: 'unknown',
        uncertain: true,
        errorCategory: 'network',
        error: err?.message || 'Network error while verifying payment with Razorpay.',
      };
    }
  }

  /**
   * Opens Razorpay Mobile Checkout bottomsheet SDK.
   * Dynamically fetches live Razorpay Key ID and Secret from `/api/v1/sale/razorpay_config`
   * when not explicitly provided.
   * Postman: "Razor pay" (Payment item 8)
   */
  static async openRazorpayCheckout(
    options: RazorpayCheckoutOptions,
  ): Promise<RazorpayPaymentSuccessResult> {
    const amountInPaise = Math.round(Number(options.amount) * 100);
    let key = options.key;
    let secret = options.secret;
    if (!key || !secret) {
      const liveCfg = await PaymentService.fetchRazorpayConfig();
      key = key || liveCfg.keyId;
      secret = secret || liveCfg.keySecret;
    }

    if (!key) {
      throw new Error(
        'Payment gateway configuration could not be loaded. Please try again or use Cash on Delivery.',
      );
    }

    // 1. Defensively attempt to generate an official Razorpay server order
    let razorpayOrderId: string | null = null;
    if (key && secret) {
      try {
        razorpayOrderId = await PaymentService.createRazorpayOrder({
          amount: options.amount,
          receipt: `rcpt_${options.orderId}`,
          key,
          secret,
          notes: {
            app_order_id: String(options.orderId),
            ...(options.notes || {}),
          },
        });
      } catch (err) {
        console.warn('Could not pre-create Razorpay order, proceeding with direct checkout:', err);
      }
    }

    // 2. Sanitize and include prefill fields.
    // NOTE: Do not inject `method` into prefill, as Razorpay Android SDK will attempt
    // to directly invoke an external intent rather than opening the checkout sheet.
    const prefill: Record<string, string> = {
      name: (options.name && options.name.trim()) || 'Customer',
    };
    if (options.email && options.email.trim() && options.email.includes('@')) {
      prefill.email = options.email.trim();
    }
    if (options.contact && options.contact.trim()) {
      const cleanDigits = options.contact.replace(/\D/g, '');
      if (cleanDigits.length >= 10) {
        prefill.contact = cleanDigits.slice(-10);
      }
    }

    // 3. Build checkout configuration
    // Passing amount as a String prevents floating point / double-casting errors on Android
    const checkoutConfig: any = {
      key,
      key_id: key,
      amount: String(amountInPaise),
      currency: RAZORPAY_SETTINGS.currency || 'INR',
      name: RAZORPAY_SETTINGS.merchantName || 'LB Fresh Basket',
      description: options.description || RAZORPAY_SETTINGS.description || 'Groceries & Essentials',
      theme: {
        color: RAZORPAY_SETTINGS.themeColor || '#063B00',
      },
      prefill,
      notes: {
        order_id: String(options.orderId),
        payment_method: options.method || 'upi',
        ...(options.notes || {}),
      },
    };

    if (razorpayOrderId) {
      checkoutConfig.order_id = razorpayOrderId;
      options.onRazorpayOrderCreated?.(razorpayOrderId);
    }

    // Call native Razorpay SDK with safe exception boundary
    return new Promise<RazorpayPaymentSuccessResult>((resolve, reject) => {
      if (RazorpayCheckout == null || typeof RazorpayCheckout.open !== 'function') {
        console.warn('Native Razorpay module not available');
        reject({
          code: 2,
          description: 'Payment gateway is not initialized. Please try again or select Cash on Delivery.',
        } as RazorpayPaymentErrorResult);
        return;
      }

      try {
        RazorpayCheckout.open(checkoutConfig)
          .then((data: RazorpayPaymentSuccessResult) => {
            console.log('Razorpay checkout callback received:', {
              razorpay_payment_id: data?.razorpay_payment_id,
              razorpay_order_id: data?.razorpay_order_id,
              hasSignature: Boolean(data?.razorpay_signature),
            });
            resolve(data);
          })
          .catch((error: RazorpayPaymentErrorResult) => {
            console.warn('Razorpay checkout returned error:', error);
            reject(error);
          });
      } catch (nativeErr: any) {
        console.warn('Native RazorpayCheckout.open caught error:', nativeErr);
        reject({
          code: 2,
          description: nativeErr?.message || 'Native Razorpay module could not be opened',
        });
      }
    });
  }
}

export default PaymentService;

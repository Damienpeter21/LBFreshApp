import { storage } from '../../../storage/AsyncStorage';
import { RAZORPAY_SETTINGS } from '../../../app/config/razorpaySettings';
import { CartService } from './cartService';
import {
  GatewayPaymentStatus,
  LiveRazorpayConfig,
  OdooPaymentProcessResult,
  OdooProcessingStatus,
  PaymentErrorCategory,
  PaymentService,
} from './paymentService';

/**
 * Separated payment attempt lifecycle states (distinct from Sale Order state).
 */
export type PaymentAttemptStatus =
  | 'initiated'
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'processing'
  | 'reconciliation_pending'
  | 'reconciled';

/**
 * Distinct frontend UI states so PaymentScreen never conflates processing,
 * pending reconciliation, uncertain status, cancellation, and failure.
 */
export type PaymentUiStatus =
  | 'idle'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'cancelled'
  | 'unknown'
  | 'reconciliation_pending';

export interface PaymentAttemptRecord {
  attemptId: string;
  orderId: number;
  amount: number;
  currency: string;
  method: string;
  status: PaymentAttemptStatus;
  gatewayStatus: GatewayPaymentStatus;
  odooProcessingStatus: OdooProcessingStatus;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  hasSignature?: boolean;
  transactionId?: number;
  invoiceId?: number;
  invoiceNumber?: string;
  errorCategory?: PaymentErrorCategory;
  retryCount: number;
  message?: string;
  odooReconciled: boolean;
  orderConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrderPaymentState {
  orderId: number;
  status: PaymentAttemptStatus;
  capturedPaymentId?: string;
  capturedRazorpayOrderId?: string;
  reconciled: boolean;
  orderConfirmed: boolean;
  activeAttemptId?: string;
  attempts: PaymentAttemptRecord[];
  updatedAt: string;
}

export interface PaymentRegistrySnapshot {
  orders: Record<string, OrderPaymentState>;
  paymentToOrder: Record<string, number>;
}

export interface PaymentAuditEvent {
  timestamp: string;
  orderId: number;
  attemptId?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  transactionId?: number;
  stage: string;
  gatewayStatus: GatewayPaymentStatus | string;
  odooProcessingStatus: OdooProcessingStatus | string;
  errorCategory?: PaymentErrorCategory | string;
  retryCount: number;
  message: string;
}

export interface ExecuteOnlineCheckoutInput {
  orderId: number;
  partnerId: number;
  amount: number;
  currency?: string;
  carrierId?: number;
  customerName: string;
  customerEmail: string;
  customerContact: string;
  description: string;
  method: 'upi' | 'card' | 'netbanking';
  journalId?: number;
  onAttemptStateChange?: (uiStatus: PaymentUiStatus, message?: string) => void;
}

export interface OrchestratedPaymentOutcome {
  ok: boolean;
  uiStatus: PaymentUiStatus;
  attempt: PaymentAttemptRecord;
  orderConfirmed: boolean;
  odooResult?: OdooPaymentProcessResult;
  errorCategory?: PaymentErrorCategory;
  title: string;
  message: string;
  allowRetryPayment: boolean;
  allowRetryReconciliation: boolean;
}

const REGISTRY_STORAGE_KEY = '@lb_fresh_payment_registry_v1';
const AUDIT_STORAGE_KEY = '@lb_fresh_payment_audit_v1';
const MAX_AUDIT_EVENTS = 100;

const emptyRegistry = (): PaymentRegistrySnapshot => ({
  orders: {},
  paymentToOrder: {},
});

const parseRazorpayErrorDetails = (rpErr: any) => {
  let parsedErrorObj: any = null;
  let rawErrorStr = '';

  try {
    if (typeof rpErr === 'string') {
      rawErrorStr = rpErr;
      if (rpErr.trim().startsWith('{')) {
        parsedErrorObj = JSON.parse(rpErr);
      }
    } else if (rpErr && typeof rpErr === 'object') {
      rawErrorStr = JSON.stringify(rpErr);
      if (typeof rpErr.description === 'string' && rpErr.description.trim().startsWith('{')) {
        try {
          parsedErrorObj = JSON.parse(rpErr.description);
        } catch {}
      }
      if (!parsedErrorObj && rpErr.error && typeof rpErr.error === 'object') {
        parsedErrorObj = rpErr.error;
      } else if (!parsedErrorObj && typeof rpErr.error === 'string' && rpErr.error.trim().startsWith('{')) {
        try {
          parsedErrorObj = JSON.parse(rpErr.error);
        } catch {}
      }
    }
  } catch {}

  const lowerRaw = (
    rawErrorStr +
    ' ' +
    (rpErr?.description || '') +
    ' ' +
    (rpErr?.message || '')
  ).toLowerCase();
  const errSource = String(parsedErrorObj?.error?.source || parsedErrorObj?.source || rpErr?.source || '');
  const errStep = String(parsedErrorObj?.error?.step || parsedErrorObj?.step || rpErr?.step || '');
  const errReason = String(parsedErrorObj?.error?.reason || parsedErrorObj?.reason || rpErr?.reason || '');
  const errCode = parsedErrorObj?.error?.code || parsedErrorObj?.code || rpErr?.code;

  const isUserCancelled =
    rpErr?.code === 0 ||
    errCode === 0 ||
    lowerRaw.includes('cancel') ||
    lowerRaw.includes('dismiss') ||
    lowerRaw.includes('back press') ||
    lowerRaw.includes('user_cancelled') ||
    lowerRaw.includes('payment cancelled') ||
    errSource.toLowerCase() === 'customer' ||
    (errStep === 'payment_authentication' &&
      (errReason === 'payment_error' || errSource.toLowerCase() === 'customer')) ||
    (lowerRaw.includes('"source":"customer"') && lowerRaw.includes('payment_authentication'));

  const isExpired = lowerRaw.includes('expired') || lowerRaw.includes('timeout');
  const humanDesc =
    parsedErrorObj?.error?.description ||
    parsedErrorObj?.description ||
    (typeof rpErr?.description === 'string' && !rpErr.description.trim().startsWith('{')
      ? rpErr.description
      : '') ||
    rpErr?.message ||
    '';

  return {
    isUserCancelled,
    isExpired,
    humanDesc: String(humanDesc || '').trim(),
  };
};

/**
 * Centralized Razorpay -> Odoo Payment Lifecycle Orchestrator.
 *
 * Responsibilities:
 * - Separate payment-attempt lifecycle from `sale.order` lifecycle.
 * - Enforce client-side concurrency locks (per orderId and per paymentId) so rapid
 *   double-taps or simultaneous callbacks cannot duplicate payment or Odoo sync calls.
 * - Enforce authoritative Razorpay verification (`status === 'captured'`) and amount/currency/order checks.
 * - Recover uncertain outcomes (dismissal/SDK error/network timeout) via Razorpay Order Payments API.
 * - Track `reconciliation_pending` when payment is captured at Razorpay but Odoo confirmation fails/times out,
 *   enabling safe idempotent retries without re-charging the customer.
 * - Reject delayed failure/cancel notifications once an order is already `captured` or `reconciled`.
 * - Produce structured audit logs with secrets, full signatures, tokens, and PII stripped.
 */
export class PaymentOrchestrator {
  /**
   * Safety gate for external Odoo backend deployment state:
   * Current production `/api/v1/sale/process_razorpay_payment` has been observed confirming
   * `sale.order` even on `payment_status: "cancelled"` / `"failed"`.
   * Keep `false` until the backend controller patch (strict status validation + non-mutating failed audit)
   * is deployed, or enable in integration tests validating the patched controller contract.
   */
  static supportsBackendNonSuccessAudit = false;

  private static inFlightByOrder = new Map<number, Promise<OrchestratedPaymentOutcome>>();
  private static inFlightSyncByPayment = new Map<string, Promise<OrchestratedPaymentOutcome>>();
  private static ephemeralSignatures = new Map<string, string>();
  private static memoryAuditTrail: PaymentAuditEvent[] = [];

  private static async loadRegistry(): Promise<PaymentRegistrySnapshot> {
    const stored = await storage.getJson<PaymentRegistrySnapshot>(REGISTRY_STORAGE_KEY);
    if (!stored || typeof stored !== 'object' || !stored.orders || !stored.paymentToOrder) {
      return emptyRegistry();
    }
    return stored;
  }

  private static async saveRegistry(registry: PaymentRegistrySnapshot): Promise<void> {
    // Prune oldest order records if storage grows large (keep most recent 40 orders)
    const keys = Object.keys(registry.orders);
    if (keys.length > 40) {
      const sorted = keys.sort((a, b) => {
        const ta = registry.orders[a]?.updatedAt || '';
        const tb = registry.orders[b]?.updatedAt || '';
        return ta.localeCompare(tb);
      });
      for (const removeKey of sorted.slice(0, keys.length - 40)) {
        const removedOrder = registry.orders[removeKey];
        if (removedOrder) {
          for (const att of removedOrder.attempts) {
            if (att.razorpayPaymentId && registry.paymentToOrder[att.razorpayPaymentId] === removedOrder.orderId) {
              delete registry.paymentToOrder[att.razorpayPaymentId];
            }
          }
        }
        delete registry.orders[removeKey];
      }
    }
    await storage.setJson(REGISTRY_STORAGE_KEY, registry);
  }

  static async logPaymentEvent(event: Omit<PaymentAuditEvent, 'timestamp'>): Promise<PaymentAuditEvent> {
    const sanitized: PaymentAuditEvent = {
      timestamp: new Date().toISOString(),
      orderId: Number(event.orderId),
      attemptId: event.attemptId,
      razorpayOrderId: event.razorpayOrderId,
      razorpayPaymentId: event.razorpayPaymentId,
      transactionId: event.transactionId,
      stage: event.stage,
      gatewayStatus: event.gatewayStatus,
      odooProcessingStatus: event.odooProcessingStatus,
      errorCategory: event.errorCategory,
      retryCount: Number(event.retryCount || 0),
      message: String(event.message || '').replace(/rzp_(live|test)_[A-Za-z0-9]+/g, '[RZP_KEY_REDACTED]'),
    };

    PaymentOrchestrator.memoryAuditTrail = [
      ...PaymentOrchestrator.memoryAuditTrail.slice(-(MAX_AUDIT_EVENTS - 1)),
      sanitized,
    ];

    try {
      await storage.setJson(AUDIT_STORAGE_KEY, PaymentOrchestrator.memoryAuditTrail);
    } catch {
      // Logging must never crash checkout
    }

    if (event.errorCategory && event.errorCategory !== 'cancelled') {
      console.warn('[PaymentAudit]', JSON.stringify(sanitized));
    } else {
      console.log('[PaymentAudit]', JSON.stringify(sanitized));
    }
    return sanitized;
  }

  static async getAuditTrail(): Promise<PaymentAuditEvent[]> {
    if (PaymentOrchestrator.memoryAuditTrail.length > 0) {
      return [...PaymentOrchestrator.memoryAuditTrail];
    }
    const stored = await storage.getJson<PaymentAuditEvent[]>(AUDIT_STORAGE_KEY);
    return Array.isArray(stored) ? stored : [];
  }

  static async clearStateForTests(): Promise<void> {
    PaymentOrchestrator.inFlightByOrder.clear();
    PaymentOrchestrator.inFlightSyncByPayment.clear();
    PaymentOrchestrator.ephemeralSignatures.clear();
    PaymentOrchestrator.memoryAuditTrail = [];
    await storage.delete(REGISTRY_STORAGE_KEY);
    await storage.delete(AUDIT_STORAGE_KEY);
  }

  static async getOrderPaymentState(orderId: number | string): Promise<OrderPaymentState | null> {
    const numId = Number(orderId);
    if (!numId || isNaN(numId)) return null;
    const registry = await PaymentOrchestrator.loadRegistry();
    return registry.orders[String(numId)] || null;
  }

  static async isOrderProtectedFromMutation(orderId: number | string): Promise<boolean> {
    const state = await PaymentOrchestrator.getOrderPaymentState(orderId);
    if (!state) return false;
    return (
      state.reconciled ||
      state.orderConfirmed ||
      state.status === 'captured' ||
      state.status === 'reconciliation_pending' ||
      state.status === 'reconciled'
    );
  }

  private static async upsertAttempt(
    record: PaymentAttemptRecord,
    signature?: string | null,
  ): Promise<void> {
    if (record.razorpayPaymentId && signature) {
      PaymentOrchestrator.ephemeralSignatures.set(record.razorpayPaymentId, signature);
    }
    const registry = await PaymentOrchestrator.loadRegistry();
    const orderKey = String(record.orderId);
    const existing = registry.orders[orderKey] || {
      orderId: record.orderId,
      status: record.status,
      reconciled: false,
      orderConfirmed: false,
      attempts: [],
      updatedAt: record.updatedAt,
    };

    const idx = existing.attempts.findIndex(a => a.attemptId === record.attemptId);
    if (idx >= 0) {
      existing.attempts[idx] = { ...record };
    } else {
      existing.attempts.push({ ...record });
    }

    // Never downgrade an already captured/reconciled order status via a late failure attempt
    const alreadyProtected =
      existing.reconciled ||
      existing.orderConfirmed ||
      existing.status === 'reconciled' ||
      existing.status === 'reconciliation_pending' ||
      existing.status === 'captured';

    if (!alreadyProtected || record.status === 'reconciled' || record.status === 'reconciliation_pending' || record.status === 'captured') {
      existing.status = record.status;
    }

    if (record.razorpayPaymentId && (record.status === 'captured' || record.status === 'reconciliation_pending' || record.status === 'reconciled')) {
      existing.capturedPaymentId = record.razorpayPaymentId;
      existing.capturedRazorpayOrderId = record.razorpayOrderId || existing.capturedRazorpayOrderId;
      registry.paymentToOrder[record.razorpayPaymentId] = record.orderId;
    }

    if (record.odooReconciled) {
      existing.reconciled = true;
    }
    if (record.orderConfirmed) {
      existing.orderConfirmed = true;
    }
    existing.activeAttemptId = record.attemptId;
    existing.updatedAt = new Date().toISOString();

    registry.orders[orderKey] = existing;
    await PaymentOrchestrator.saveRegistry(registry);
  }

  private static createAttemptRecord(params: {
    orderId: number;
    amount: number;
    currency: string;
    method: string;
    attemptId?: string;
    retryCount?: number;
  }): PaymentAttemptRecord {
    const now = new Date().toISOString();
    return {
      attemptId:
        params.attemptId ||
        `ATT-${params.orderId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      orderId: Number(params.orderId),
      amount: Number(params.amount),
      currency: params.currency,
      method: params.method,
      status: 'initiated',
      gatewayStatus: 'initiated',
      odooProcessingStatus: 'pending',
      retryCount: params.retryCount ?? 0,
      odooReconciled: false,
      orderConfirmed: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Executes online checkout inside a per-order concurrency lock.
   * Rejects duplicate in-flight submissions and prevents re-charging an order
   * that already has a captured payment awaiting Odoo reconciliation or confirmation.
   */
  static async executeOnlineCheckout(
    input: ExecuteOnlineCheckoutInput,
  ): Promise<OrchestratedPaymentOutcome> {
    const orderId = Number(input.orderId);
    const currency = input.currency || RAZORPAY_SETTINGS.currency || 'INR';

    const existingFlight = PaymentOrchestrator.inFlightByOrder.get(orderId);
    if (existingFlight) {
      await PaymentOrchestrator.logPaymentEvent({
        orderId,
        stage: 'duplicate_checkout_blocked',
        gatewayStatus: 'pending',
        odooProcessingStatus: 'processing',
        errorCategory: 'duplicate',
        retryCount: 0,
        message: 'Duplicate online checkout request blocked while existing attempt is in progress.',
      });
      return existingFlight;
    }

    const runner = PaymentOrchestrator.runOnlineCheckoutInternal({
      ...input,
      orderId,
      currency,
    }).finally(() => {
      PaymentOrchestrator.inFlightByOrder.delete(orderId);
    });

    PaymentOrchestrator.inFlightByOrder.set(orderId, runner);
    return runner;
  }

  private static async runOnlineCheckoutInternal(
    input: ExecuteOnlineCheckoutInput & { orderId: number; currency: string },
  ): Promise<OrchestratedPaymentOutcome> {
    const { orderId, currency, onAttemptStateChange } = input;
    const existingState = await PaymentOrchestrator.getOrderPaymentState(orderId);

    // Guard 1: Already captured / pending reconciliation / reconciled -> never charge Razorpay twice!
    if (existingState && (existingState.reconciled || existingState.status === 'reconciliation_pending' || existingState.status === 'captured')) {
      const pendingAttempt =
        [...existingState.attempts].reverse().find(
          a =>
            a.status === 'reconciliation_pending' ||
            a.status === 'captured' ||
            a.status === 'reconciled',
        ) || existingState.attempts[existingState.attempts.length - 1];

      if (pendingAttempt) {
        onAttemptStateChange?.('processing', 'Verifying and completing your existing captured payment...');
        await PaymentOrchestrator.logPaymentEvent({
          orderId,
          attemptId: pendingAttempt.attemptId,
          razorpayOrderId: pendingAttempt.razorpayOrderId,
          razorpayPaymentId: pendingAttempt.razorpayPaymentId,
          stage: 'existing_capture_resumed',
          gatewayStatus: 'captured',
          odooProcessingStatus: pendingAttempt.odooProcessingStatus,
          retryCount: pendingAttempt.retryCount,
          message: 'Resuming reconciliation for previously captured payment instead of re-charging.',
        });

        return PaymentOrchestrator.reconcileCapturedPayment({
          attempt: {
            ...pendingAttempt,
            retryCount: pendingAttempt.retryCount + 1,
          },
          carrierId: input.carrierId,
          journalId: input.journalId ?? 6,
        });
      }
    }

    const attempt = PaymentOrchestrator.createAttemptRecord({
      orderId,
      amount: input.amount,
      currency,
      method: input.method,
      retryCount: existingState ? existingState.attempts.length : 0,
    });
    await PaymentOrchestrator.upsertAttempt(attempt);
    await PaymentOrchestrator.logPaymentEvent({
      orderId,
      attemptId: attempt.attemptId,
      stage: 'attempt_initiated',
      gatewayStatus: 'initiated',
      odooProcessingStatus: 'pending',
      retryCount: attempt.retryCount,
      message: `Initiated ${input.method} payment attempt for ₹${input.amount}.`,
    });

    onAttemptStateChange?.('processing', 'Connecting securely to payment gateway...');

    // Step 1: Fetch live Razorpay config
    let rzpConfig: LiveRazorpayConfig;
    try {
      rzpConfig = await PaymentService.fetchRazorpayConfig();
    } catch (cfgErr: any) {
      attempt.status = 'failed';
      attempt.gatewayStatus = 'failed';
      attempt.odooProcessingStatus = 'failed';
      attempt.errorCategory = 'auth';
      attempt.message =
        cfgErr?.message ||
        'Unable to load payment gateway configuration from server. Please check your internet connection or choose Cash on Delivery (COD).';
      attempt.updatedAt = new Date().toISOString();
      await PaymentOrchestrator.upsertAttempt(attempt);
      await PaymentOrchestrator.logPaymentEvent({
        orderId,
        attemptId: attempt.attemptId,
        stage: 'config_fetch_failed',
        gatewayStatus: 'failed',
        odooProcessingStatus: 'failed',
        errorCategory: 'auth',
        retryCount: attempt.retryCount,
        message: attempt.message || 'Gateway config error',
      });
      return {
        ok: false,
        uiStatus: 'failed',
        attempt,
        orderConfirmed: false,
        errorCategory: 'auth',
        title: 'Payment Gateway Unavailable',
        message: attempt.message || 'Gateway unavailable.',
        allowRetryPayment: true,
        allowRetryReconciliation: false,
      };
    }

    // Step 2: Open Razorpay Checkout and track created Razorpay Order ID
    try {
      const razorpayRes = await PaymentService.openRazorpayCheckout({
        amount: input.amount,
        orderId,
        name: input.customerName,
        email: input.customerEmail,
        contact: input.customerContact,
        description: input.description,
        method: input.method,
        key: rzpConfig.keyId,
        secret: rzpConfig.keySecret,
        onRazorpayOrderCreated: rzpOrderId => {
          attempt.status = 'pending';
          attempt.gatewayStatus = 'pending';
          attempt.razorpayOrderId = rzpOrderId;
          attempt.updatedAt = new Date().toISOString();
          PaymentOrchestrator.upsertAttempt(attempt).catch(() => {});
          PaymentOrchestrator.logPaymentEvent({
            orderId,
            attemptId: attempt.attemptId,
            razorpayOrderId: rzpOrderId,
            stage: 'razorpay_order_created',
            gatewayStatus: 'pending',
            odooProcessingStatus: 'pending',
            retryCount: attempt.retryCount,
            message: 'Created Razorpay gateway order and opened checkout.',
          }).catch(() => {});
        },
      });

      // Case A / Case D: SDK returned a razorpay_payment_id
      if (razorpayRes?.razorpay_payment_id) {
        return PaymentOrchestrator.verifyAndFinalizePayment({
          attempt,
          razorpayPaymentId: razorpayRes.razorpay_payment_id,
          razorpayOrderId: razorpayRes.razorpay_order_id || attempt.razorpayOrderId || '',
          razorpaySignature: razorpayRes.razorpay_signature || '',
          rzpConfig,
          carrierId: input.carrierId,
          journalId: input.journalId ?? 6,
          onAttemptStateChange,
        });
      }

      // Case B: Checkout resolved without a payment ID -> check Razorpay order before declaring failure
      return PaymentOrchestrator.handleMissingPaymentIdOrSdkError({
        attempt,
        rzpConfig,
        carrierId: input.carrierId,
        journalId: input.journalId ?? 6,
        isUserCancelled: false,
        reasonMessage:
          'Online transaction was not completed before returning to the app.',
        stage: 'checkout_dismissed_without_payment_id',
        onAttemptStateChange,
      });
    } catch (rpErr: any) {
      // Case C: SDK threw exception, user dismissed/cancelled, or authentication interrupted
      const parsed = parseRazorpayErrorDetails(rpErr);
      return PaymentOrchestrator.handleMissingPaymentIdOrSdkError({
        attempt,
        rzpConfig,
        carrierId: input.carrierId,
        journalId: input.journalId ?? 6,
        isUserCancelled: parsed.isUserCancelled,
        isExpired: parsed.isExpired,
        reasonMessage:
          parsed.humanDesc ||
          (parsed.isUserCancelled
            ? 'You cancelled the payment before completing it.'
            : 'The payment could not be completed.'),
        stage: parsed.isUserCancelled ? 'checkout_sdk_cancelled' : 'checkout_sdk_error',
        onAttemptStateChange,
      });
    }
  }

  /**
   * Verifies a received Razorpay payment ID strictly (signature flag, order/amount/currency match,
   * cross-order payment reuse guard, and `status === 'captured'` enforcement) before reconciling Odoo.
   */
  static async verifyAndFinalizePayment(params: {
    attempt: PaymentAttemptRecord;
    razorpayPaymentId: string;
    razorpayOrderId?: string;
    razorpaySignature?: string;
    rzpConfig: Pick<LiveRazorpayConfig, 'keyId' | 'keySecret'>;
    carrierId?: number;
    journalId?: number;
    onAttemptStateChange?: (uiStatus: PaymentUiStatus, message?: string) => void;
  }): Promise<OrchestratedPaymentOutcome> {
    const { attempt, razorpayPaymentId, razorpayOrderId, razorpaySignature, rzpConfig, onAttemptStateChange } = params;
    const registry = await PaymentOrchestrator.loadRegistry();

    // Prevent reusing a payment ID across different sale orders
    const boundOrderId = registry.paymentToOrder[razorpayPaymentId];
    if (boundOrderId !== undefined && Number(boundOrderId) !== Number(attempt.orderId)) {
      attempt.status = 'failed';
      attempt.gatewayStatus = 'failed';
      attempt.odooProcessingStatus = 'failed';
      attempt.errorCategory = 'duplicate';
      attempt.razorpayPaymentId = razorpayPaymentId;
      attempt.razorpayOrderId = razorpayOrderId || attempt.razorpayOrderId;
      attempt.hasSignature = Boolean(razorpaySignature);
      attempt.message = `Payment ${razorpayPaymentId} is already bound to another order (#${boundOrderId}).`;
      attempt.updatedAt = new Date().toISOString();
      await PaymentOrchestrator.upsertAttempt(attempt);
      await PaymentOrchestrator.logPaymentEvent({
        orderId: attempt.orderId,
        attemptId: attempt.attemptId,
        razorpayOrderId: attempt.razorpayOrderId,
        razorpayPaymentId,
        stage: 'payment_reuse_rejected',
        gatewayStatus: 'failed',
        odooProcessingStatus: 'failed',
        errorCategory: 'duplicate',
        retryCount: attempt.retryCount,
        message: attempt.message,
      });
      return {
        ok: false,
        uiStatus: 'failed',
        attempt,
        orderConfirmed: false,
        errorCategory: 'duplicate',
        title: 'Duplicate Payment Reference',
        message: attempt.message,
        allowRetryPayment: true,
        allowRetryReconciliation: false,
      };
    }

    attempt.razorpayPaymentId = razorpayPaymentId;
    attempt.razorpayOrderId = razorpayOrderId || attempt.razorpayOrderId;
    attempt.hasSignature = Boolean(razorpaySignature);
    attempt.updatedAt = new Date().toISOString();
    await PaymentOrchestrator.upsertAttempt(attempt, razorpaySignature);

    onAttemptStateChange?.('processing', 'Confirming payment status with Razorpay...');

    const verification = await PaymentService.verifyRazorpayPayment(
      razorpayPaymentId,
      rzpConfig.keyId,
      rzpConfig.keySecret,
      {
        expectedAmountRupees: attempt.amount,
        expectedCurrency: attempt.currency,
        expectedRazorpayOrderId: attempt.razorpayOrderId || undefined,
      },
    );

    if (!verification.success) {
      if (verification.uncertain) {
        const isAuthorized = verification.status === 'authorized';
        attempt.status = isAuthorized ? 'authorized' : 'pending';
        attempt.gatewayStatus = isAuthorized ? 'authorized' : 'pending';
        attempt.odooProcessingStatus = 'pending';
        attempt.errorCategory =
          verification.errorCategory || (isAuthorized ? 'gateway_uncaptured' : 'network');
        attempt.message =
          verification.error ||
          (isAuthorized
            ? 'Payment is authorized by your bank but not yet captured. Please check status before paying again.'
            : 'Payment confirmation is currently uncertain due to a temporary connection issue. Please check payment status before retrying payment.');
        attempt.updatedAt = new Date().toISOString();
        await PaymentOrchestrator.upsertAttempt(attempt, razorpaySignature);
        await PaymentOrchestrator.logPaymentEvent({
          orderId: attempt.orderId,
          attemptId: attempt.attemptId,
          razorpayOrderId: attempt.razorpayOrderId,
          razorpayPaymentId,
          stage: isAuthorized ? 'verification_authorized_uncaptured' : 'verification_uncertain',
          gatewayStatus: attempt.gatewayStatus,
          odooProcessingStatus: 'pending',
          errorCategory: attempt.errorCategory,
          retryCount: attempt.retryCount,
          message: attempt.message,
        });

        return {
          ok: false,
          uiStatus: 'unknown',
          attempt,
          orderConfirmed: false,
          errorCategory: attempt.errorCategory,
          title: isAuthorized ? 'Payment Authorization Pending Capture' : 'Payment Status Pending Check',
          message: attempt.message,
          allowRetryPayment: false,
          allowRetryReconciliation: false,
        };
      }

      const gatewaySt: GatewayPaymentStatus =
        verification.status === 'authorized'
          ? 'authorized'
          : verification.status === 'failed'
          ? 'failed'
          : verification.status === 'cancelled'
          ? 'cancelled'
          : 'failed';

      const mappedAttemptStatus: PaymentAttemptStatus =
        gatewaySt === 'authorized'
          ? 'authorized'
          : gatewaySt === 'cancelled'
          ? 'cancelled'
          : 'failed';

      // Delayed failure guard: never overwrite an order already marked captured/reconciled
      if (await PaymentOrchestrator.isOrderProtectedFromMutation(attempt.orderId)) {
        const currentState = await PaymentOrchestrator.getOrderPaymentState(attempt.orderId);
        await PaymentOrchestrator.logPaymentEvent({
          orderId: attempt.orderId,
          attemptId: attempt.attemptId,
          razorpayOrderId: attempt.razorpayOrderId,
          razorpayPaymentId,
          stage: 'delayed_failure_ignored_already_paid',
          gatewayStatus: currentState?.status || 'captured',
          odooProcessingStatus: currentState?.reconciled ? 'reconciled' : 'reconciliation_pending',
          errorCategory: 'duplicate',
          retryCount: attempt.retryCount,
          message: 'Ignored non-success callback because order already has a confirmed/captured payment.',
        });
        const capturedAttempt =
          currentState?.attempts.find(a => a.status === 'reconciled' || a.status === 'reconciliation_pending' || a.status === 'captured') || attempt;
        return {
          ok: Boolean(currentState?.reconciled && currentState?.orderConfirmed),
          uiStatus: currentState?.reconciled ? 'successful' : 'reconciliation_pending',
          attempt: capturedAttempt,
          orderConfirmed: Boolean(currentState?.orderConfirmed),
          title: currentState?.reconciled ? 'Payment Confirmed' : 'Order Confirmation Pending',
          message:
            currentState?.reconciled
              ? 'Your order has already been paid and confirmed.'
              : 'Your payment is captured and awaiting order confirmation.',
          allowRetryPayment: false,
          allowRetryReconciliation: !currentState?.orderConfirmed,
        };
      }

      attempt.status = mappedAttemptStatus;
      attempt.gatewayStatus = gatewaySt;
      attempt.odooProcessingStatus = 'failed';
      attempt.errorCategory = verification.errorCategory || 'gateway_uncaptured';
      const failureMsg =
        verification.error ||
        (gatewaySt === 'authorized'
          ? 'Payment was authorized by your bank but not yet captured. Order cannot be confirmed yet.'
          : 'Payment verification failed. No amount was captured.');
      attempt.message = failureMsg;
      attempt.updatedAt = new Date().toISOString();
      await PaymentOrchestrator.upsertAttempt(attempt);

      await PaymentOrchestrator.recordNonSuccessAuditOnly({
        attempt,
        paymentStatus: gatewaySt === 'cancelled' ? 'cancelled' : 'failed',
        reasonMessage: failureMsg,
      });

      return {
        ok: false,
        uiStatus: gatewaySt === 'authorized' ? 'unknown' : 'failed',
        attempt,
        orderConfirmed: false,
        errorCategory: attempt.errorCategory,
        title: gatewaySt === 'authorized' ? 'Payment Authorization Incomplete' : 'Payment Incomplete',
        message: failureMsg,
        allowRetryPayment: gatewaySt !== 'authorized',
        allowRetryReconciliation: false,
      };
    }

    // Payment is authoritatively CAPTURED!
    attempt.status = 'captured';
    attempt.gatewayStatus = 'captured';
    attempt.odooProcessingStatus = 'processing';
    attempt.errorCategory = undefined;
    attempt.updatedAt = new Date().toISOString();
    await PaymentOrchestrator.upsertAttempt(attempt, razorpaySignature);

    await PaymentOrchestrator.logPaymentEvent({
      orderId: attempt.orderId,
      attemptId: attempt.attemptId,
      razorpayOrderId: attempt.razorpayOrderId,
      razorpayPaymentId,
      stage: 'gateway_payment_captured',
      gatewayStatus: 'captured',
      odooProcessingStatus: 'processing',
      retryCount: attempt.retryCount,
      message: `Verified captured Razorpay payment (${verification.payment?.method || 'online'}).`,
    });

    onAttemptStateChange?.('processing', 'Finalizing your order with store backend...');

    return PaymentOrchestrator.reconcileCapturedPayment({
      attempt,
      razorpaySignature,
      carrierId: params.carrierId,
      journalId: params.journalId ?? 6,
    });
  }

  /**
   * Handles Case B (no payment_id returned) and Case C (SDK exception/cancel/dismissal).
   * Always checks Razorpay Order payments first so silent/background captures are recovered
   * rather than misclassified as failures.
   */
  private static async handleMissingPaymentIdOrSdkError(params: {
    attempt: PaymentAttemptRecord;
    rzpConfig: Pick<LiveRazorpayConfig, 'keyId' | 'keySecret'>;
    carrierId?: number;
    journalId: number;
    isUserCancelled: boolean;
    isExpired?: boolean;
    reasonMessage: string;
    stage: string;
    onAttemptStateChange?: (uiStatus: PaymentUiStatus, message?: string) => void;
  }): Promise<OrchestratedPaymentOutcome> {
    const { attempt, rzpConfig, isUserCancelled, isExpired, reasonMessage, onAttemptStateChange } = params;

    // Delayed failure guard: never mark an already paid/reconciled order failed/cancelled
    if (await PaymentOrchestrator.isOrderProtectedFromMutation(attempt.orderId)) {
      const currentState = await PaymentOrchestrator.getOrderPaymentState(attempt.orderId);
      const capturedAttempt =
        currentState?.attempts.find(a => a.status === 'reconciled' || a.status === 'reconciliation_pending' || a.status === 'captured') || attempt;
      await PaymentOrchestrator.logPaymentEvent({
        orderId: attempt.orderId,
        attemptId: attempt.attemptId,
        razorpayOrderId: attempt.razorpayOrderId,
        razorpayPaymentId: capturedAttempt.razorpayPaymentId,
        stage: 'delayed_error_ignored_already_paid',
        gatewayStatus: 'captured',
        odooProcessingStatus: capturedAttempt.odooProcessingStatus,
        errorCategory: 'duplicate',
        retryCount: attempt.retryCount,
        message: 'Ignored delayed dismissal/failure because captured payment already exists.',
      });
      return {
        ok: Boolean(currentState?.reconciled && currentState?.orderConfirmed),
        uiStatus: currentState?.reconciled ? 'successful' : 'reconciliation_pending',
        attempt: capturedAttempt,
        orderConfirmed: Boolean(currentState?.orderConfirmed),
        title: currentState?.reconciled ? 'Order Already Confirmed' : 'Payment Captured - Pending Confirmation',
        message: 'Your payment was already received for this order.',
        allowRetryPayment: false,
        allowRetryReconciliation: !currentState?.orderConfirmed,
      };
    }

    // Attempt recovery via Razorpay Order Payments API when a razorpayOrderId exists
    if (attempt.razorpayOrderId) {
      onAttemptStateChange?.('processing', 'Checking payment status before cancelling...');
      const orderCheck = await PaymentService.fetchRazorpayOrderPayments(
        attempt.razorpayOrderId,
        rzpConfig.keyId,
        rzpConfig.keySecret,
        {
          expectedAmountRupees: attempt.amount,
          expectedCurrency: attempt.currency,
          expectedRazorpayOrderId: attempt.razorpayOrderId,
        },
      );

      const capturedId = orderCheck.capturedPayment?.id ? String(orderCheck.capturedPayment.id) : '';
      if (capturedId) {
        await PaymentOrchestrator.logPaymentEvent({
          orderId: attempt.orderId,
          attemptId: attempt.attemptId,
          razorpayOrderId: attempt.razorpayOrderId,
          razorpayPaymentId: capturedId,
          stage: 'recovered_captured_payment_after_dismissal',
          gatewayStatus: 'captured',
          odooProcessingStatus: 'processing',
          retryCount: attempt.retryCount,
          message: 'Recovered captured payment from Razorpay Order after SDK dismissal/error.',
        });

        attempt.status = 'captured';
        attempt.gatewayStatus = 'captured';
        attempt.odooProcessingStatus = 'processing';
        attempt.razorpayPaymentId = capturedId;
        attempt.updatedAt = new Date().toISOString();
        await PaymentOrchestrator.upsertAttempt(attempt);

        return PaymentOrchestrator.reconcileCapturedPayment({
          attempt,
          carrierId: params.carrierId,
          journalId: params.journalId,
        });
      }

      const authorizedId = orderCheck.authorizedPayment?.id
        ? String(orderCheck.authorizedPayment.id)
        : '';
      if (authorizedId) {
        attempt.status = 'authorized';
        attempt.gatewayStatus = 'authorized';
        attempt.odooProcessingStatus = 'pending';
        attempt.razorpayPaymentId = authorizedId;
        attempt.errorCategory = 'gateway_uncaptured';
        attempt.message =
          'Your bank authorized this payment, but capture is pending. Please verify status in a moment before paying again.';
        attempt.updatedAt = new Date().toISOString();
        await PaymentOrchestrator.upsertAttempt(attempt);

        await PaymentOrchestrator.logPaymentEvent({
          orderId: attempt.orderId,
          attemptId: attempt.attemptId,
          razorpayOrderId: attempt.razorpayOrderId,
          razorpayPaymentId: authorizedId,
          stage: 'recovered_authorized_uncaptured_payment',
          gatewayStatus: 'authorized',
          odooProcessingStatus: 'pending',
          errorCategory: 'gateway_uncaptured',
          retryCount: attempt.retryCount,
          message: attempt.message,
        });

        return {
          ok: false,
          uiStatus: 'unknown',
          attempt,
          orderConfirmed: false,
          errorCategory: 'gateway_uncaptured',
          title: 'Payment Verification In Progress',
          message: attempt.message,
          allowRetryPayment: false,
          allowRetryReconciliation: false,
        };
      }

      if (orderCheck.uncertain && !isUserCancelled) {
        attempt.status = 'pending';
        attempt.gatewayStatus = 'unknown';
        attempt.odooProcessingStatus = 'pending';
        attempt.errorCategory = 'network';
        attempt.message =
          'Could not reach Razorpay to confirm payment outcome. Please check status or retry carefully.';
        attempt.updatedAt = new Date().toISOString();
        await PaymentOrchestrator.upsertAttempt(attempt);
        await PaymentOrchestrator.logPaymentEvent({
          orderId: attempt.orderId,
          attemptId: attempt.attemptId,
          razorpayOrderId: attempt.razorpayOrderId,
          stage: 'checkout_outcome_uncertain',
          gatewayStatus: 'unknown',
          odooProcessingStatus: 'pending',
          errorCategory: 'network',
          retryCount: attempt.retryCount,
          message: attempt.message,
        });

        return {
          ok: false,
          uiStatus: 'unknown',
          attempt,
          orderConfirmed: false,
          errorCategory: 'network',
          title: 'Payment Status Uncertain',
          message: attempt.message,
          allowRetryPayment: true,
          allowRetryReconciliation: false,
        };
      }
    }

    const gatewaySt: GatewayPaymentStatus = isUserCancelled
      ? 'cancelled'
      : isExpired
      ? 'expired'
      : 'failed';
    const attemptSt: PaymentAttemptStatus = isUserCancelled
      ? 'cancelled'
      : isExpired
      ? 'expired'
      : 'failed';

    attempt.status = attemptSt;
    attempt.gatewayStatus = gatewaySt;
    attempt.odooProcessingStatus = 'failed';
    attempt.errorCategory = isUserCancelled ? 'cancelled' : 'gateway_uncaptured';
    attempt.message = reasonMessage;
    attempt.updatedAt = new Date().toISOString();
    await PaymentOrchestrator.upsertAttempt(attempt);

    await PaymentOrchestrator.recordNonSuccessAuditOnly({
      attempt,
      paymentStatus: isUserCancelled ? 'cancelled' : 'failed',
      reasonMessage,
      stage: params.stage,
    });

    return {
      ok: false,
      uiStatus: isUserCancelled ? 'cancelled' : 'failed',
      attempt,
      orderConfirmed: false,
      errorCategory: attempt.errorCategory,
      title: isUserCancelled ? 'Payment Cancelled' : 'Payment Failed',
      message: isUserCancelled
        ? 'You cancelled the payment. No amount was deducted. You can retry payment or switch to Cash on Delivery.'
        : `${reasonMessage || 'The payment could not be completed.'} You can retry payment or choose Cash on Delivery.`,
      allowRetryPayment: true,
      allowRetryReconciliation: false,
    };
  }

  /**
   * Records failed/cancelled payment attempts WITHOUT creating accounting entries or confirming sale orders.
   */
  private static async recordNonSuccessAuditOnly(params: {
    attempt: PaymentAttemptRecord;
    paymentStatus: 'failed' | 'cancelled';
    reasonMessage: string;
    stage?: string;
  }): Promise<void> {
    const { attempt, paymentStatus, reasonMessage } = params;

    await PaymentOrchestrator.logPaymentEvent({
      orderId: attempt.orderId,
      attemptId: attempt.attemptId,
      razorpayOrderId: attempt.razorpayOrderId,
      razorpayPaymentId: attempt.razorpayPaymentId,
      stage: params.stage || `payment_${paymentStatus}`,
      gatewayStatus: attempt.gatewayStatus,
      odooProcessingStatus: 'failed',
      errorCategory: attempt.errorCategory,
      retryCount: attempt.retryCount,
      message: reasonMessage,
    });

    if (PaymentOrchestrator.supportsBackendNonSuccessAudit) {
      await PaymentService.processRazorpayPaymentToOdoo({
        orderId: attempt.orderId,
        razorpayPaymentId: attempt.razorpayPaymentId || '',
        razorpayOrderId: attempt.razorpayOrderId || '',
        paymentStatus,
        attemptId: attempt.attemptId,
        expectedAmount: attempt.amount,
        currency: attempt.currency,
      });
    }

    // Only annotate draft order ref if order is genuinely still in draft & unpaid
    try {
      const checkRes = await CartService.fetchCartDetails(attempt.orderId);
      const order = Array.isArray(checkRes?.result) ? checkRes.result[0] : null;
      if (order && order.state === 'draft') {
        await CartService.updateSaleOrderRef(
          attempt.orderId,
          paymentStatus === 'cancelled' ? 'PAYMENT_CANCELLED' : 'PAYMENT_FAILED',
        );
      }
    } catch {
      // Best-effort draft reference update only; keep order eligible for retry
    }
  }

  /**
   * Idempotently reconciles a CAPTURED Razorpay payment with Odoo (single authoritative path).
   * Coalesces simultaneous reconciliation calls for the same payment ID via `inFlightSyncByPayment`.
   */
  static async reconcileCapturedPayment(params: {
    attempt: PaymentAttemptRecord;
    razorpaySignature?: string | null;
    carrierId?: number;
    journalId?: number;
  }): Promise<OrchestratedPaymentOutcome> {
    const paymentKey =
      params.attempt.razorpayPaymentId || `order_${params.attempt.orderId}_${params.attempt.attemptId}`;

    const existingSync = PaymentOrchestrator.inFlightSyncByPayment.get(paymentKey);
    if (existingSync) {
      await PaymentOrchestrator.logPaymentEvent({
        orderId: params.attempt.orderId,
        attemptId: params.attempt.attemptId,
        razorpayOrderId: params.attempt.razorpayOrderId,
        razorpayPaymentId: params.attempt.razorpayPaymentId,
        stage: 'simultaneous_reconcile_coalesced',
        gatewayStatus: 'captured',
        odooProcessingStatus: 'processing',
        errorCategory: 'duplicate',
        retryCount: params.attempt.retryCount,
        message: 'Coalesced simultaneous Odoo reconciliation request for captured payment.',
      });
      return existingSync;
    }

    const runner = PaymentOrchestrator.runReconcileCapturedInternal(params).finally(() => {
      PaymentOrchestrator.inFlightSyncByPayment.delete(paymentKey);
    });

    PaymentOrchestrator.inFlightSyncByPayment.set(paymentKey, runner);
    return runner;
  }

  private static async runReconcileCapturedInternal(params: {
    attempt: PaymentAttemptRecord;
    razorpaySignature?: string | null;
    carrierId?: number;
    journalId?: number;
  }): Promise<OrchestratedPaymentOutcome> {
    const attempt: PaymentAttemptRecord = { ...params.attempt };
    const signature =
      params.razorpaySignature ||
      (attempt.razorpayPaymentId
        ? PaymentOrchestrator.ephemeralSignatures.get(attempt.razorpayPaymentId)
        : undefined) ||
      '';

    // Step 1: Single authoritative Odoo payment reconciliation call (unless already done)
    let odooRes: OdooPaymentProcessResult | undefined;
    if (!attempt.odooReconciled) {
      attempt.status = 'processing';
      attempt.odooProcessingStatus = 'processing';
      attempt.updatedAt = new Date().toISOString();
      await PaymentOrchestrator.upsertAttempt(attempt, signature);

      odooRes = await PaymentService.processRazorpayPaymentToOdoo({
        orderId: attempt.orderId,
        journalId: params.journalId ?? 6,
        razorpayPaymentId: attempt.razorpayPaymentId || '',
        razorpayOrderId: attempt.razorpayOrderId || '',
        razorpaySignature: signature,
        paymentStatus: 'success',
        attemptId: attempt.attemptId,
        expectedAmount: attempt.amount,
        currency: attempt.currency,
      });

      if (!odooRes.success || odooRes.processing_status === 'reconciliation_pending') {
        attempt.status = 'reconciliation_pending';
        attempt.gatewayStatus = 'captured';
        attempt.odooProcessingStatus = 'reconciliation_pending';
        attempt.errorCategory = odooRes.error_category || 'odoo_processing';
        attempt.transactionId = odooRes.transaction_id || attempt.transactionId;
        attempt.invoiceId = odooRes.invoice_id || attempt.invoiceId;
        attempt.invoiceNumber = odooRes.invoice_number || attempt.invoiceNumber;
        attempt.message =
          odooRes.message ||
          'Your payment was captured by Razorpay, but store order sync is still pending.';
        attempt.updatedAt = new Date().toISOString();
        await PaymentOrchestrator.upsertAttempt(attempt, signature);

        await PaymentOrchestrator.logPaymentEvent({
          orderId: attempt.orderId,
          attemptId: attempt.attemptId,
          razorpayOrderId: attempt.razorpayOrderId,
          razorpayPaymentId: attempt.razorpayPaymentId,
          transactionId: attempt.transactionId,
          stage: 'odoo_reconciliation_pending',
          gatewayStatus: 'captured',
          odooProcessingStatus: 'reconciliation_pending',
          errorCategory: attempt.errorCategory,
          retryCount: attempt.retryCount,
          message: attempt.message,
        });

        return {
          ok: false,
          uiStatus: 'reconciliation_pending',
          attempt,
          orderConfirmed: false,
          odooResult: odooRes,
          errorCategory: attempt.errorCategory,
          title: 'Payment Received — Order Confirmation Pending',
          message:
            `Your payment (${attempt.razorpayPaymentId || 'verified'}) was captured successfully, ` +
            'but store confirmation is taking longer than expected. Do NOT pay again — tap Retry Order Confirmation.',
          allowRetryPayment: false,
          allowRetryReconciliation: odooRes.retryable !== false,
        };
      }

      attempt.odooReconciled = true;
      attempt.transactionId = odooRes.transaction_id || attempt.transactionId;
      attempt.invoiceId = odooRes.invoice_id || attempt.invoiceId;
      attempt.invoiceNumber = odooRes.invoice_number || attempt.invoiceNumber;
    }

    // Step 2: Best-effort reference + shipping updates (must not duplicate payment!)
    if (attempt.razorpayPaymentId) {
      try {
        await CartService.updateSaleOrderRef(attempt.orderId, `UPI: ${attempt.razorpayPaymentId}`);
      } catch {}
    }

    if (params.carrierId) {
      try {
        await CartService.calculateShipping(attempt.orderId, params.carrierId);
      } catch {}
    }

    // Step 3: Ensure Sale Order confirmation (`action_confirm`), idempotently handling already-confirmed orders
    if (!attempt.orderConfirmed) {
      try {
        await CartService.confirmSaleOrder(attempt.orderId);
        attempt.orderConfirmed = true;
      } catch (confirmErr: any) {
        const msg = String(confirmErr?.message || '');
        if (msg.toLowerCase().includes('not in a state requiring confirmation')) {
          attempt.orderConfirmed = true;
        } else {
          // Accounting succeeded or was triggered, but SO confirmation failed -> keep reconciliation_pending
          // so retries ONLY confirm the SO without duplicating payment creation!
          attempt.status = 'reconciliation_pending';
          attempt.gatewayStatus = 'captured';
          attempt.odooProcessingStatus = 'reconciliation_pending';
          attempt.errorCategory = 'odoo_processing';
          attempt.message =
            msg || 'Payment received, but finalizing the order on the server failed. Please retry confirmation.';
          attempt.updatedAt = new Date().toISOString();
          await PaymentOrchestrator.upsertAttempt(attempt, signature);

          await PaymentOrchestrator.logPaymentEvent({
            orderId: attempt.orderId,
            attemptId: attempt.attemptId,
            razorpayOrderId: attempt.razorpayOrderId,
            razorpayPaymentId: attempt.razorpayPaymentId,
            transactionId: attempt.transactionId,
            stage: 'sale_order_confirm_pending',
            gatewayStatus: 'captured',
            odooProcessingStatus: 'reconciliation_pending',
            errorCategory: 'odoo_processing',
            retryCount: attempt.retryCount,
            message: attempt.message,
          });

          return {
            ok: false,
            uiStatus: 'reconciliation_pending',
            attempt,
            orderConfirmed: false,
            odooResult: odooRes,
            errorCategory: 'odoo_processing',
            title: 'Payment Received — Retry Order Confirmation',
            message:
              'Your payment is safely recorded, but order confirmation could not finish. Tap Retry Order Confirmation (no duplicate charge).',
            allowRetryPayment: false,
            allowRetryReconciliation: true,
          };
        }
      }
    }

    attempt.status = 'reconciled';
    attempt.gatewayStatus = 'captured';
    attempt.odooProcessingStatus = 'reconciled';
    attempt.errorCategory = undefined;
    attempt.message = odooRes?.message || 'Payment captured and order confirmed.';
    attempt.updatedAt = new Date().toISOString();
    await PaymentOrchestrator.upsertAttempt(attempt, signature);

    await PaymentOrchestrator.logPaymentEvent({
      orderId: attempt.orderId,
      attemptId: attempt.attemptId,
      razorpayOrderId: attempt.razorpayOrderId,
      razorpayPaymentId: attempt.razorpayPaymentId,
      transactionId: attempt.transactionId,
      stage: 'payment_reconciled_and_order_confirmed',
      gatewayStatus: 'captured',
      odooProcessingStatus: 'reconciled',
      retryCount: attempt.retryCount,
      message: attempt.message,
    });

    return {
      ok: true,
      uiStatus: 'successful',
      attempt,
      orderConfirmed: true,
      odooResult: odooRes,
      title: 'Order Confirmed',
      message: attempt.message,
      allowRetryPayment: false,
      allowRetryReconciliation: false,
    };
  }

  /**
   * Retries Odoo reconciliation / SO confirmation for an order that already has a captured payment.
   */
  static async reconcilePendingPayment(
    orderId: number | string,
    carrierId?: number,
    journalId: number = 6,
  ): Promise<OrchestratedPaymentOutcome | null> {
    const numId = Number(orderId);
    const state = await PaymentOrchestrator.getOrderPaymentState(numId);
    if (!state) return null;

    const targetAttempt = [...state.attempts].reverse().find(
      a =>
        a.status === 'reconciliation_pending' ||
        a.status === 'captured' ||
        (a.status === 'reconciled' && !a.orderConfirmed),
    );
    if (!targetAttempt) return null;

    return PaymentOrchestrator.reconcileCapturedPayment({
      attempt: {
        ...targetAttempt,
        retryCount: targetAttempt.retryCount + 1,
      },
      carrierId,
      journalId,
    });
  }
}

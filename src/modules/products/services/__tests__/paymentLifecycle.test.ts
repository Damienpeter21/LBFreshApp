import axios from 'axios';
import { callOdooCustomApi, callOdooRpc } from '../../../../app/config/odooConfig';
import { CartService } from '../cartService';
import { PaymentService } from '../paymentService';
import { PaymentOrchestrator } from '../paymentOrchestrator';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  create: jest.fn(() => ({
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
    get: jest.fn(),
    post: jest.fn(),
  })),
}));

const mockRazorpayOpen = jest.fn();
jest.mock('react-native-razorpay', () => ({
  __esModule: true,
  default: {
    open: (...args: any[]) => mockRazorpayOpen(...args),
  },
}));

const mockedRazorpay = {
  open: mockRazorpayOpen,
};

jest.mock('../../../../app/config/odooConfig', () => ({
  ODOO_CONFIG: {
    baseUrl: 'https://lbfreshbasket.com',
    db: 'test_db',
    login: 'test@example.com',
    password: 'REDACTED_TEST_PASSWORD',
  },
  callOdooRpc: jest.fn(),
  callOdooCustomApi: jest.fn(),
}));

jest.mock('../../../../app/config', () => {
  const odoo = jest.requireMock('../../../../app/config/odooConfig');
  return {
    ...odoo,
    RAZORPAY_SETTINGS: {
      merchantName: 'LB Fresh Basket',
      currency: 'INR',
      themeColor: '#063B00',
    },
  };
});

jest.mock('../cartService', () => ({
  CartService: {
    fetchCartDetails: jest.fn(),
    updateSaleOrderRef: jest.fn(),
    calculateShipping: jest.fn(),
    confirmSaleOrder: jest.fn(),
  },
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedCustomApi = callOdooCustomApi as jest.MockedFunction<typeof callOdooCustomApi>;
const mockedRpc = callOdooRpc as jest.MockedFunction<typeof callOdooRpc>;
const mockedCartService = CartService as jest.Mocked<typeof CartService>;

const BASE_CHECKOUT_INPUT = {
  orderId: 391,
  partnerId: 42,
  amount: 326.6,
  currency: 'INR',
  carrierId: 2,
  customerName: 'Felix Kumar',
  customerEmail: 'felix@example.com',
  customerContact: '9876543210',
  description: 'Order #391 - Groceries & Essentials',
  method: 'upi' as const,
};

const setupLiveConfigMock = () => {
  mockedCustomApi.mockImplementation(async (endpoint: string) => {
    if (endpoint === '/api/v1/sale/razorpay_config') {
      return {
        result: {
          status: 'success',
          data: {
            provider_id: 12,
            state: 'test',
            key_id: 'rzp_test_TdOidiEvuXTPfe',
            razorpay_key_secret: 'TEST_SECRET_VALUE_999',
          },
        },
      };
    }
    if (endpoint === '/api/v1/sale/process_razorpay_payment') {
      return {
        result: {
          success: true,
          status: 'captured',
          processing_status: 'reconciled',
          order_id: 391,
          payment_id: 'pay_CAPTURED_391',
          transaction_id: 123,
          invoice_id: 456,
          invoice_number: 'INV/2026/001',
          payment_state: 'paid',
          message: 'Payment successfully processed',
        },
      };
    }
    return { result: null };
  });
};

describe('Payment Lifecycle & PaymentOrchestrator', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    PaymentService.clearRazorpayConfigCache();
    PaymentOrchestrator.supportsBackendNonSuccessAudit = false;
    await PaymentOrchestrator.clearStateForTests();

    mockedCartService.fetchCartDetails.mockResolvedValue({
      result: [{ id: 391, state: 'draft', order_line: [1] }],
    });
    mockedCartService.updateSaleOrderRef.mockResolvedValue({ result: true });
    mockedCartService.calculateShipping.mockResolvedValue({ result: true });
    mockedCartService.confirmSaleOrder.mockResolvedValue({ result: true });
  });

  it('completes captured payment via single authoritative Odoo sync without duplicate client accounting calls', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_391' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_CAPTURED_391',
      razorpay_order_id: 'order_RZP_391',
      razorpay_signature: 'sig_secret_abc123',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_CAPTURED_391',
        order_id: 'order_RZP_391',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
        method: 'upi',
      },
    } as any);

    const outcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(outcome.ok).toBe(true);
    expect(outcome.uiStatus).toBe('successful');
    expect(outcome.orderConfirmed).toBe(true);
    expect(outcome.attempt.status).toBe('reconciled');
    expect(outcome.attempt.transactionId).toBe(123);
    expect(outcome.attempt.invoiceNumber).toBe('INV/2026/001');

    // Legacy client-side account.payment / payment.transaction dual-writes must NOT execute
    expect(mockedRpc).not.toHaveBeenCalled();

    // Backend process_razorpay_payment must be called exactly once with expected metadata
    const syncCalls = mockedCustomApi.mock.calls.filter(
      ([ep]) => ep === '/api/v1/sale/process_razorpay_payment',
    );
    expect(syncCalls).toHaveLength(1);
    expect(syncCalls[0][1]).toMatchObject({
      order_id: 391,
      journal_id: 6,
      razorpay_payment_id: 'pay_CAPTURED_391',
      razorpay_order_id: 'order_RZP_391',
      razorpay_signature: 'sig_secret_abc123',
      payment_status: 'success',
      amount: 326.6,
      currency: 'INR',
    });

    expect(mockedCartService.updateSaleOrderRef).toHaveBeenCalledWith(391, 'UPI: pay_CAPTURED_391');
    expect(mockedCartService.calculateShipping).toHaveBeenCalledWith(391, 2);
    expect(mockedCartService.confirmSaleOrder).toHaveBeenCalledWith(391);
  });

  it('rejects authorized-but-not-captured payment and does not confirm sale order or create accounting payment', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_AUTH' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_AUTH_ONLY',
      razorpay_order_id: 'order_RZP_AUTH',
      razorpay_signature: 'sig_auth',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_AUTH_ONLY',
        order_id: 'order_RZP_AUTH',
        amount: 32660,
        currency: 'INR',
        status: 'authorized',
      },
    } as any);

    const outcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(outcome.ok).toBe(false);
    expect(outcome.uiStatus).toBe('unknown');
    expect(outcome.attempt.status).toBe('authorized');
    expect(outcome.errorCategory).toBe('gateway_uncaptured');
    expect(outcome.orderConfirmed).toBe(false);
    expect(mockedCartService.confirmSaleOrder).not.toHaveBeenCalled();
    expect(mockedRpc).not.toHaveBeenCalled();
    const syncCalls = mockedCustomApi.mock.calls.filter(
      ([ep]) => ep === '/api/v1/sale/process_razorpay_payment',
    );
    expect(syncCalls).toHaveLength(0);
  });

  it('rejects mismatched Razorpay order_id, amount, and currency during verification', async () => {
    setupLiveConfigMock();
    // 1. Order ID mismatch
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_MISMATCH_ORD',
        order_id: 'order_DIFFERENT',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);
    const badOrder = await PaymentService.verifyRazorpayPayment(
      'pay_MISMATCH_ORD',
      'rzp_test_key',
      'rzp_test_secret',
      { expectedAmountRupees: 326.6, expectedCurrency: 'INR', expectedRazorpayOrderId: 'order_EXPECTED' },
    );
    expect(badOrder.success).toBe(false);
    expect(badOrder.errorCategory).toBe('validation');

    // 2. Amount mismatch (> 1 INR difference)
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_MISMATCH_AMT',
        order_id: 'order_EXPECTED',
        amount: 10000, // 100 INR instead of 326.60
        currency: 'INR',
        status: 'captured',
      },
    } as any);
    const badAmount = await PaymentService.verifyRazorpayPayment(
      'pay_MISMATCH_AMT',
      'rzp_test_key',
      'rzp_test_secret',
      { expectedAmountRupees: 326.6, expectedCurrency: 'INR', expectedRazorpayOrderId: 'order_EXPECTED' },
    );
    expect(badAmount.success).toBe(false);
    expect(badAmount.errorCategory).toBe('validation');

    // 3. Currency mismatch
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_MISMATCH_CUR',
        order_id: 'order_EXPECTED',
        amount: 32660,
        currency: 'USD',
        status: 'captured',
      },
    } as any);
    const badCurrency = await PaymentService.verifyRazorpayPayment(
      'pay_MISMATCH_CUR',
      'rzp_test_key',
      'rzp_test_secret',
      { expectedAmountRupees: 326.6, expectedCurrency: 'INR', expectedRazorpayOrderId: 'order_EXPECTED' },
    );
    expect(badCurrency.success).toBe(false);
    expect(badCurrency.errorCategory).toBe('validation');
  });

  it('handles explicit user cancellation without confirming order and gates non-success backend audit safely', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_CAN' } } as any);
    mockedRazorpay.open.mockRejectedValueOnce({
      code: 0,
      source: 'customer',
      description: 'Payment cancelled by user',
    });
    mockedAxios.get.mockResolvedValueOnce({ data: { items: [] } } as any);

    const outcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(outcome.ok).toBe(false);
    expect(outcome.uiStatus).toBe('cancelled');
    expect(outcome.attempt.status).toBe('cancelled');
    expect(outcome.allowRetryPayment).toBe(true);
    expect(mockedCartService.confirmSaleOrder).not.toHaveBeenCalled();
    expect(mockedCartService.updateSaleOrderRef).toHaveBeenCalledWith(391, 'PAYMENT_CANCELLED');
    // Guard against unpatched Odoo backend confirming order on cancelled payload
    const syncCalls = mockedCustomApi.mock.calls.filter(
      ([ep]) => ep === '/api/v1/sale/process_razorpay_payment',
    );
    expect(syncCalls).toHaveLength(0);

    // When backend controller patch flag is enabled, it submits cancelled audit status explicitly
    PaymentOrchestrator.supportsBackendNonSuccessAudit = true;
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_CAN_2' } } as any);
    mockedRazorpay.open.mockRejectedValueOnce({ code: 0, description: 'User cancelled' });
    mockedAxios.get.mockResolvedValueOnce({ data: { items: [] } } as any);

    await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    const syncCallsAfterFlag = mockedCustomApi.mock.calls.filter(
      ([ep]) => ep === '/api/v1/sale/process_razorpay_payment',
    );
    expect(syncCallsAfterFlag).toHaveLength(1);
    expect(syncCallsAfterFlag[0][1]).toMatchObject({
      order_id: 391,
      payment_status: 'cancelled',
    });
  });

  it('handles checkout dismissed without payment ID cleanly and allows retry when no payment captured', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_EMPTY' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({} as any);
    mockedAxios.get.mockResolvedValueOnce({ data: { items: [] } } as any);

    const outcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(outcome.ok).toBe(false);
    expect(outcome.uiStatus).toBe('failed');
    expect(outcome.allowRetryPayment).toBe(true);
    expect(mockedCartService.confirmSaleOrder).not.toHaveBeenCalled();
  });

  it('recovers a silently captured payment when SDK throws or dismisses without returning payment_id', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_RECOVER' } } as any);
    // Customer closed sheet right as UPI bank callback captured funds
    mockedRazorpay.open.mockRejectedValueOnce(new Error('WebView timeout after bank approval'));
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 'pay_CAPTURED_391',
            order_id: 'order_RZP_RECOVER',
            amount: 32660,
            currency: 'INR',
            status: 'captured',
          },
        ],
      },
    } as any);

    const outcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(outcome.ok).toBe(true);
    expect(outcome.uiStatus).toBe('successful');
    expect(outcome.attempt.razorpayPaymentId).toBe('pay_CAPTURED_391');
    expect(mockedCartService.confirmSaleOrder).toHaveBeenCalledWith(391);
  });

  it('rejects reuse of the same Razorpay payment_id against a different sale order', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_391' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_REUSE_1',
      razorpay_order_id: 'order_RZP_391',
      razorpay_signature: 'sig_1',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_REUSE_1',
        order_id: 'order_RZP_391',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);

    const first = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    expect(first.ok).toBe(true);

    // Now attempt to bind pay_REUSE_1 to a DIFFERENT Sale Order 999
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_999' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_REUSE_1',
      razorpay_order_id: 'order_RZP_999',
      razorpay_signature: 'sig_reused',
    });

    const second = await PaymentOrchestrator.executeOnlineCheckout({
      ...BASE_CHECKOUT_INPUT,
      orderId: 999,
    });

    expect(second.ok).toBe(false);
    expect(second.errorCategory).toBe('duplicate');
    expect(second.attempt.errorCategory).toBe('duplicate');
    expect(mockedCartService.confirmSaleOrder).toHaveBeenCalledTimes(1); // only Order 391
  });

  it('coalesces duplicate frontend submissions and simultaneous reconciliation requests', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValue({ data: { id: 'order_RZP_CONC' } } as any);
    mockedRazorpay.open.mockImplementation(
      () =>
        new Promise(resolve => {
          setTimeout(() => {
            resolve({
              razorpay_payment_id: 'pay_CAPTURED_391',
              razorpay_order_id: 'order_RZP_CONC',
              razorpay_signature: 'sig_conc',
            });
          }, 20);
        }),
    );
    mockedAxios.get.mockResolvedValue({
      data: {
        id: 'pay_CAPTURED_391',
        order_id: 'order_RZP_CONC',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);

    const [res1, res2] = await Promise.all([
      PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT),
      PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT),
    ]);

    expect(res1.ok).toBe(true);
    expect(res2.ok).toBe(true);
    expect(mockedRazorpay.open).toHaveBeenCalledTimes(1);

    const syncCalls = mockedCustomApi.mock.calls.filter(
      ([ep]) => ep === '/api/v1/sale/process_razorpay_payment',
    );
    expect(syncCalls).toHaveLength(1);
  });

  it('retains reconciliation_pending on Odoo timeout and resumes safely without re-opening Razorpay', async () => {
    let customCallCount = 0;
    mockedCustomApi.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/api/v1/sale/razorpay_config') {
        return {
          result: {
            status: 'success',
            data: { provider_id: 12, state: 'test', key_id: 'rzp_test_k', razorpay_key_secret: 'sec' },
          },
        };
      }
      if (endpoint === '/api/v1/sale/process_razorpay_payment') {
        customCallCount += 1;
        if (customCallCount === 1) {
          const timeoutErr: any = new Error('timeout of 25000ms exceeded');
          timeoutErr.code = 'ECONNABORTED';
          throw timeoutErr;
        }
        return {
          result: {
            success: true,
            status: 'captured',
            processing_status: 'reconciled',
            order_id: 391,
            payment_id: 'pay_TIMEOUT_391',
            transaction_id: 888,
            message: 'Reconciled on retry',
          },
        };
      }
      return { result: null };
    });

    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_TMO' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_TIMEOUT_391',
      razorpay_order_id: 'order_RZP_TMO',
      razorpay_signature: 'sig_tmo',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_TIMEOUT_391',
        order_id: 'order_RZP_TMO',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);

    const firstAttempt = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(firstAttempt.ok).toBe(false);
    expect(firstAttempt.uiStatus).toBe('reconciliation_pending');
    expect(firstAttempt.attempt.status).toBe('reconciliation_pending');
    expect(firstAttempt.allowRetryPayment).toBe(false);
    expect(firstAttempt.allowRetryReconciliation).toBe(true);
    expect(mockedCartService.confirmSaleOrder).not.toHaveBeenCalled();

    // Retry checkout for the same order -> must NOT open Razorpay again!
    const retryOutcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(retryOutcome.ok).toBe(true);
    expect(retryOutcome.uiStatus).toBe('successful');
    expect(retryOutcome.orderConfirmed).toBe(true);
    expect(mockedRazorpay.open).toHaveBeenCalledTimes(1);
    expect(mockedCartService.confirmSaleOrder).toHaveBeenCalledTimes(1);
  });

  it('handles sale.order confirmation failure gracefully and retries ONLY confirmSaleOrder without re-syncing Odoo payment', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_CONF_FAIL' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_CAPTURED_391',
      razorpay_order_id: 'order_RZP_CONF_FAIL',
      razorpay_signature: 'sig_conf',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_CAPTURED_391',
        order_id: 'order_RZP_CONF_FAIL',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);

    mockedCartService.confirmSaleOrder
      .mockRejectedValueOnce(new Error('Temporary Odoo confirmation lock'))
      .mockResolvedValueOnce({ result: true });

    const first = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    expect(first.ok).toBe(false);
    expect(first.uiStatus).toBe('reconciliation_pending');
    expect(first.attempt.odooReconciled).toBe(true);
    expect(first.orderConfirmed).toBe(false);

    const retry = await PaymentOrchestrator.reconcilePendingPayment(391, 2);
    expect(retry?.ok).toBe(true);
    expect(retry?.orderConfirmed).toBe(true);
    // process_razorpay_payment must still have been called only ONCE!
    const syncCalls = mockedCustomApi.mock.calls.filter(
      ([ep]) => ep === '/api/v1/sale/process_razorpay_payment',
    );
    expect(syncCalls).toHaveLength(1);
    expect(mockedCartService.confirmSaleOrder).toHaveBeenCalledTimes(2);
  });

  it('does not treat network error during Razorpay verification as automatic captured success', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_NETERR' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_NET_UNCERTAIN',
      razorpay_order_id: 'order_RZP_NETERR',
      razorpay_signature: 'sig_net',
    });
    mockedAxios.get.mockRejectedValueOnce(new Error('Network Error'));

    const outcome = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    expect(outcome.ok).toBe(false);
    expect(outcome.uiStatus).toBe('unknown');
    expect(outcome.errorCategory).toBe('network');
    expect(outcome.allowRetryPayment).toBe(false);
    expect(mockedCartService.confirmSaleOrder).not.toHaveBeenCalled();
  });

  it('ignores delayed failure callback after an order has already been captured and reconciled', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_391' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_CAPTURED_391',
      razorpay_order_id: 'order_RZP_391',
      razorpay_signature: 'sig_391',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_CAPTURED_391',
        order_id: 'order_RZP_391',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);

    const paid = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    expect(paid.ok).toBe(true);

    // Delayed failed callback arrives for another payment attempt ID on the same order
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_DELAYED_FAIL',
        order_id: 'order_RZP_391',
        amount: 32660,
        currency: 'INR',
        status: 'failed',
      },
    } as any);

    const delayed = await PaymentOrchestrator.verifyAndFinalizePayment({
      attempt: {
        ...paid.attempt,
        attemptId: 'ATT-DELAYED',
        status: 'pending',
        odooReconciled: false,
        orderConfirmed: false,
      },
      razorpayPaymentId: 'pay_DELAYED_FAIL',
      razorpayOrderId: 'order_RZP_391',
      razorpaySignature: '',
      rzpConfig: { keyId: 'rzp_test_TdOidiEvuXTPfe', keySecret: 'TEST_SECRET_VALUE_999' },
    });

    expect(delayed.ok).toBe(true);
    expect(delayed.uiStatus).toBe('successful');
    expect(mockedCartService.updateSaleOrderRef).not.toHaveBeenCalledWith(391, 'PAYMENT_FAILED');
  });

  it('supports multiple failed attempts followed by a successful captured attempt on the same order', async () => {
    setupLiveConfigMock();

    // Attempt 1: cancelled
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_A1' } } as any);
    mockedRazorpay.open.mockRejectedValueOnce({ code: 0, description: 'Cancelled' });
    mockedAxios.get.mockResolvedValueOnce({ data: { items: [] } } as any);
    const a1 = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    expect(a1.uiStatus).toBe('cancelled');

    // Attempt 2: failed verification
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_A2' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_FAIL_A2',
      razorpay_order_id: 'order_RZP_A2',
      razorpay_signature: 'sig_a2',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_FAIL_A2',
        order_id: 'order_RZP_A2',
        amount: 32660,
        currency: 'INR',
        status: 'failed',
      },
    } as any);
    const a2 = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    expect(a2.uiStatus).toBe('failed');

    // Attempt 3: succeeds cleanly
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_A3' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_CAPTURED_391',
      razorpay_order_id: 'order_RZP_A3',
      razorpay_signature: 'sig_a3',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_CAPTURED_391',
        order_id: 'order_RZP_A3',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);
    const a3 = await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);
    expect(a3.ok).toBe(true);
    expect(a3.uiStatus).toBe('successful');

    const state = await PaymentOrchestrator.getOrderPaymentState(391);
    expect(state?.attempts).toHaveLength(3);
    expect(state?.reconciled).toBe(true);
  });

  it('never leaks Razorpay secrets, signatures, or passwords in audit logs or registry storage', async () => {
    setupLiveConfigMock();
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'order_RZP_391' } } as any);
    mockedRazorpay.open.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_CAPTURED_391',
      razorpay_order_id: 'order_RZP_391',
      razorpay_signature: 'SUPER_SENSITIVE_SIGNATURE_987654321',
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        id: 'pay_CAPTURED_391',
        order_id: 'order_RZP_391',
        amount: 32660,
        currency: 'INR',
        status: 'captured',
      },
    } as any);

    await PaymentOrchestrator.executeOnlineCheckout(BASE_CHECKOUT_INPUT);

    const auditTrail = await PaymentOrchestrator.getAuditTrail();
    const orderState = await PaymentOrchestrator.getOrderPaymentState(391);
    const serialized = JSON.stringify({ auditTrail, orderState });

    expect(serialized).not.toContain('TEST_SECRET_VALUE_999');
    expect(serialized).not.toContain('SUPER_SENSITIVE_SIGNATURE_987654321');
    expect(serialized).not.toContain('REDACTED_TEST_PASSWORD');
  });
});

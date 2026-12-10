export interface RazorpayDisplayConfig {
  /** Merchant display name on checkout bottom sheet */
  merchantName: string;
  /** Checkout description */
  description: string;
  /** Base currency */
  currency: 'INR';
  /** Primary brand header color */
  themeColor: string;
}

export const RAZORPAY_SETTINGS: RazorpayDisplayConfig = {
  merchantName: 'LB Fresh Basket',
  description: '15-Min Fast Grocery & Essentials Delivery',
  currency: 'INR',
  themeColor: '#063B00',
};

export default RAZORPAY_SETTINGS;
